// A backup destination as restic writes it (ADR 0099): a restic repository, encrypted by restic's
// own key, which the backup's key opens, made at the first backup that finds none. Each backup
// hands it the archive whole and unlocked, by its standard input, under the site's name, so that a
// snapshot stores only what changed since the last; its level's counts let go of the snapshots it
// no longer keeps, and their data with them. Beside its snapshots it holds the record of purges a
// restore makes again (purges.js), a snapshot of its own of which only the newest is kept.
//
// restic reaches a destination of rclone's through rclone, which it starts itself, and one over
// SFTP through ssh, by the backup's SSH key and the server's list of known hosts alone. What reaches
// a destination comes from its access file, the KEY=value lines restic and rclone read, and nothing
// else of the backup's environment.

import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { chmod, copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { forgetArguments } from './levels.js';

// The tags a destination's snapshots go by: the archives, and the record of purges.
export const ARCHIVE_TAG = 'konzilo-archive';
export const PURGES_TAG = 'konzilo-purges';
const PURGES_FILE = 'purges.json';

// What a destination's access file may set: what restic reads for S3, Azure, Google Cloud Storage,
// OpenStack Swift and its REST server, and what rclone reads of a remote's settings.
const ACCESS = /^(?:AWS_[A-Z0-9_]+|AZURE_[A-Z0-9_]+|GOOGLE_[A-Z0-9_]+|OS_[A-Z0-9_]+|ST_[A-Z0-9_]+|SWIFT_[A-Z0-9_]+|RESTIC_REST_(?:USERNAME|PASSWORD)|RCLONE_[A-Z0-9_]+)$/;

// Why a destination was not written, by a reason the editor names it by: `key`, the backup's key
// does not open its repository; `none`, it holds no repository, as before its first backup;
// `unreachable`, it could not be reached; and `restic`, anything else restic said, which `message`
// holds.
export class ResticFailure extends Error {
  constructor(reason, message) {
    super(message);
    this.reason = reason;
  }
}

// The variables the access file `text` sets, { variables, unknown }: each KEY=value line, a value
// in quotes taken without them, but `unknown`, the names neither restic nor rclone reads for a
// destination, which are left out.
export function accessOf(text) {
  const variables = {};
  const unknown = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const [, name, raw] = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed) ?? [];
    if (!name) {
      unknown.push(trimmed.split('=')[0].slice(0, 40));
      continue;
    }
    if (!ACCESS.test(name)) {
      unknown.push(name);
      continue;
    }
    variables[name] = /^(["']).*\1$/.test(raw) ? raw.slice(1, -1) : raw;
  }
  return { variables, unknown };
}

// What refuses a destination of rclone's, `repository`, with the access `variables`: a remote of
// FTP without TLS, which a backup never takes, or null.
export function plainFtp(repository, variables) {
  const remote = /^rclone:([^:]+):/.exec(repository)?.[1];
  if (!remote) return null;
  const setting = (name) => String(variables[`RCLONE_CONFIG_${remote.toUpperCase().replaceAll('-', '_')}_${name}`] ?? '').toLowerCase();
  if (setting('TYPE') !== 'ftp' || setting('TLS') === 'true' || setting('EXPLICIT_TLS') === 'true') return null;
  return `the remote ${remote} is FTP without TLS, which sends everything in the clear: set RCLONE_CONFIG_${remote.toUpperCase()}_EXPLICIT_TLS=true or _TLS=true, or name another destination`;
}

// The reason restic's failure says, by its exit status and what it wrote.
function resticFailure(status, said) {
  const last = said.trim().split('\n').filter(Boolean).at(-1) ?? `restic ended with ${status}`;
  if (status === 12) return new ResticFailure('key', last);
  if (status === 10) return new ResticFailure('none', last);
  if (/dial tcp|no such host|connection refused|i\/o timeout|network is unreachable|connection reset|could not resolve|Connection timed out|ssh: (?:connect|Could not resolve)|Host key verification failed/i.test(said)) return new ResticFailure('unreachable', last);
  return new ResticFailure('restic', last);
}

// Readies the home folder `home` for ssh: the backup's SSH key, `sshKey`, copied where only its
// user reads it, as ssh asks, and the server's list of known hosts, `knownHosts`, the one ssh
// takes, every other host refused.
export async function readySsh({ home, sshKey, knownHosts }) {
  const ssh = join(home, '.ssh');
  await mkdir(ssh, { recursive: true, mode: 0o700 });
  await copyFile(sshKey, join(ssh, 'id'));
  await chmod(join(ssh, 'id'), 0o600);
  await writeFile(sshConfigIn(home), `Host *\n  IdentityFile ${join(ssh, 'id')}\n  IdentitiesOnly yes\n  UserKnownHostsFile ${knownHosts}\n  StrictHostKeyChecking yes\n  BatchMode yes\n  ServerAliveInterval 30\n`, { mode: 0o600 });
}

// The file of ssh's settings readySsh() writes in the home folder `home`.
export const sshConfigIn = (home) => join(home, '.ssh', 'config');

// restic for the destination `repository`, by the file of the backup's key, `key`, with the access
// `variables`, its cache in `cache` and its home in `home`, for the site `site`. ssh reads its own
// settings from the home folder its user has in the system's list of users, whatever `HOME` says,
// so an SFTP destination's ssh is told readySsh()'s file. `command`: the program run as restic.
export function resticOf({ repository, key, variables = {}, cache, home, site, command = 'restic' }) {
  const environment = {
    PATH: process.env.PATH,
    HOME: home,
    RESTIC_REPOSITORY: repository,
    RESTIC_PASSWORD_FILE: key,
    RESTIC_CACHE_DIR: cache,
    // The time zone restic reads a snapshot's `--time` in.
    TZ: 'UTC',
    // rclone reads its remotes from the access file alone, never from a file of its own.
    RCLONE_CONFIG: '/dev/null',
    ...variables,
  };
  // Runs restic with `args`, its standard input from `input`, a stream, where given, and its
  // standard output to `output`, a stream, where given; gives { status, out, said, fed }, `fed` the
  // error that cut its standard input off, or null.
  const options = repository.startsWith('sftp:') ? ['-o', `sftp.args=-F${sshConfigIn(home)}`] : [];
  const restic = (args, { input = null, output = null } = {}) => new Promise((resolve, reject) => {
    const child = spawn(command, [...options, ...args], { env: environment, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    const out = [];
    const said = [];
    child.stdout.on('data', (chunk) => (output ? output.write(chunk) : out.push(chunk)));
    child.stderr.on('data', (chunk) => said.push(chunk));
    child.on('error', reject);
    const fed = input ? pipeline(input, child.stdin).then(() => null, (error) => error) : Promise.resolve(null);
    child.on('close', async (status) => resolve({ status, out: Buffer.concat(out).toString('utf8'), said: Buffer.concat(said).toString('utf8'), fed: await fed }));
  });
  const must = async (args, options) => {
    const done = await restic(args, options);
    if (done.status !== 0) throw resticFailure(done.status, done.said);
    if (done.fed) throw new ResticFailure('cut', `what restic was handed was cut off: ${done.fed.message}`);
    return done.out;
  };
  // restic's JSON lines, the last of each kind it wrote.
  const lines = (text) => text.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
  const name = `${site}.konzilo`;
  return {
    // Opens the repository, or makes it where there is none: gives `opened` or `made`.
    async ready() {
      const done = await restic(['cat', 'config', '--quiet']);
      if (done.status === 0) return 'opened';
      if (done.status !== 10) throw resticFailure(done.status, done.said);
      await must(['init', '--quiet']);
      return 'made';
    },
    // Sends the archive in the file `file`, its snapshot taken at `time`, when its parts were
    // collected, so that a purge is told from it by that moment (purges.js), and gives { snapshot,
    // added }, its snapshot's ID and how many bytes it added to the repository. A snapshot of less
    // than the whole archive, as a read cut off leaves it, is let go, and the send fails.
    async send(file, { time }) {
      const at = `${new Date(time).toISOString().slice(0, 19).replace('T', ' ')}`;
      const out = await must(['backup', '--json', '--quiet', '--tag', ARCHIVE_TAG, '--host', site, '--time', at, '--stdin', '--stdin-filename', name], { input: createReadStream(file) });
      const summary = lines(out).findLast((line) => line.message_type === 'summary') ?? {};
      const { size } = await stat(file);
      if (summary.total_bytes_processed !== size) {
        if (summary.snapshot_id) await must(['forget', '--quiet', '--prune', summary.snapshot_id]);
        throw new ResticFailure('cut', `restic read ${summary.total_bytes_processed ?? 'none'} of the archive's ${size} bytes, so the snapshot it saved is let go`);
      }
      return { snapshot: summary.snapshot_id ?? null, added: summary.data_added ?? null };
    },
    // Lets go of the snapshots the counts `keep` do not keep, and of their data.
    forget: (keep) => must(['forget', '--quiet', '--tag', ARCHIVE_TAG, '--host', site, ...forgetArguments(keep), '--prune']),
    // The archives' snapshots, oldest first, each { id, time }.
    async snapshots() {
      const out = await must(['snapshots', '--json', '--tag', ARCHIVE_TAG, '--host', site]);
      return JSON.parse(out || '[]').map(({ id, short_id: short, time }) => ({ id, short, time })).sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    },
    // Writes the archive the snapshot `id` holds into `output`, a stream.
    dump: (id, output) => must(['dump', '--quiet', id, `/${name}`], { output }),
    // The text of the newest record of purges the repository holds, or null where it holds none.
    async purges() {
      const held = JSON.parse(await must(['snapshots', '--json', '--tag', PURGES_TAG, '--host', site, '--latest', '1']) || '[]');
      if (held.length === 0) return null;
      return must(['dump', '--quiet', held.at(-1).id, `/${PURGES_FILE}`]);
    },
    // Writes the record of purges `text`, and lets go of every older one.
    async sendPurges(text) {
      await must(['backup', '--quiet', '--tag', PURGES_TAG, '--host', site, '--stdin', '--stdin-filename', PURGES_FILE], { input: Readable.from([text]) });
      await must(['forget', '--quiet', '--tag', PURGES_TAG, '--host', site, '--keep-last', '1', '--prune']);
    },
  };
}
