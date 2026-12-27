// A backup destination as restic writes it (ADR 0099): a restic repository, encrypted by restic's
// own key, which the backup's key opens, made at the first backup that finds none. Each backup
// hands it the archive whole and unlocked, by its standard input, under the site's name, so that a
// snapshot stores only what changed since the last; its level's counts let go of the snapshots it
// no longer keeps, and their data with them. Beside its snapshots it holds the record of purges a
// restore makes again (purges.js), a snapshot for each purge, so that noting one writes what no
// other run writes, and no run reads, changes and writes back what another may write at once.
//
// restic reaches a destination of rclone's through rclone, which it starts itself, and one over
// SFTP through ssh, by the backup's SSH key and the server's list of known hosts alone. What reaches
// a destination comes from its access file, the KEY=value lines restic and rclone read, and nothing
// else of the backup's environment.
//
// restic locks a repository while it works in it, and one that is killed leaves its lock, which every
// later call that lets go of a snapshot, and after a killed one of those every call, waits for in
// vain. So a restic that runs as the program is stopped by a signal is ended by it too, and takes its
// lock away; and one left all the same, as by a power cut, is taken away once it is half an hour old,
// as restic's `unlock` does, a restic that runs renewing its own every few minutes.
//
// restic locks nothing while it makes a repository. Two that make one within the same few seconds,
// as the backup's program noting a purge and a backup asked for by hand may, each find none, and
// each say that they made it; but it then holds a key of each and the configuration of one, and does
// not open where restic tries the other's key first. So the runs of the program make one each in
// turn, by a lock of their own.

import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { lockOnceFree } from '../file-lock.js';
import { Unreadable } from './diagnostics.js';
import { forgetArguments } from './levels.js';
import { purgeMade, recordWith } from './purges.js';
import { asVariables } from './rclone.js';
import { REASON } from './reasons.js';

// The tags a destination's snapshots go by: the archives, and each purge of the record of purges.
export const ARCHIVE_TAG = 'konzilo-archive';
export const PURGE_TAG = 'konzilo-purge';
// The file a purge's snapshot holds, by the purge's identity.
const purgeFile = (id) => `purge-${id}.json`;
// How long a call waits for another's lock on the repository, in ms, and as restic writes a duration:
// as long as a lock nobody renews stands before restic counts it as left behind.
const LOCK_WAIT = 30 * 60_000;
const RETRY_LOCK = `${LOCK_WAIT / 60_000}m`;
// The file in restic's cache, which the program's runs on a server share, that one has locked while it
// makes a repository.
const MAKING = 'making-lock';
// The status restic ends with where it waited for that long in vain.
const LOCKED = 11;
// How long a restic that is ended may take to let its lock go, in ms: within the ten seconds Docker
// gives the program (compose/compose.yaml, `stop_grace_period`).
const ENDS_WITHIN = 8000;

// Why a destination was not written, by its reason (reasons.js), and what restic said.
export class ResticFailure extends Error {
  constructor(reason, message) {
    super(message);
    this.reason = reason;
  }
}

// The reason restic's failure says, by its exit status and what it wrote.
function resticFailure(status, said) {
  const last = said.trim().split('\n').filter(Boolean).at(-1) ?? `restic ended with ${status}`;
  if (status === 12) return new ResticFailure(REASON.key, last);
  if (status === 10) return new ResticFailure(REASON.none, last);
  if (/dial tcp|no such host|connection refused|i\/o timeout|network is unreachable|connection reset|could not resolve|Connection timed out|ssh: (?:connect|Could not resolve)|Host key verification failed/i.test(said)) return new ResticFailure(REASON.unreachable, last);
  return new ResticFailure(REASON.restic, last);
}

// The moment `time` to the second, in UTC, as restic's `--time` takes it.
const secondOf = (time) => new Date(time).toISOString().slice(0, 19).replace('T', ' ');

// Readies the home folder `home` for ssh: the backup's SSH key, `sshKey`, copied where only its
// user reads it, as ssh asks, and the server's list of known hosts, `knownHosts`, the one ssh
// takes, every other host refused. The key is read before anything is made, so that one that is
// not there leaves nothing behind; one that cannot be read throws an Unreadable.
export async function readySsh({ home, sshKey, knownHosts }) {
  const key = await readFile(sshKey).catch((error) => {
    throw error.path ? new Unreadable(error) : error;
  });
  const ssh = join(home, '.ssh');
  await mkdir(ssh, { recursive: true, mode: 0o700 });
  await writeFile(join(ssh, 'id'), key, { mode: 0o600 });
  await chmod(join(ssh, 'id'), 0o600);
  await writeFile(sshConfigIn(home), `Host *\n  IdentityFile ${join(ssh, 'id')}\n  IdentitiesOnly yes\n  UserKnownHostsFile ${knownHosts}\n  StrictHostKeyChecking yes\n  BatchMode yes\n  ServerAliveInterval 30\n`, { mode: 0o600 });
}

// The file of ssh's settings readySsh() writes in the home folder `home`.
export const sshConfigIn = (home) => join(home, '.ssh', 'config');

// The calls of restic's that run, for the program that makes them to end as a signal stops it: { end() },
// which ends each by the same signal, and settles once they have ended, or after `within` ms. From then
// on none begins, and what one ended with is never given, so that nothing is said of it.
export function resticCalls() {
  const running = new Set();
  let ended = false;
  return {
    hasEnded: () => ended,
    began(child) {
      const over = new Promise((go) => child.on('close', go)).then(() => running.delete(one));
      const one = { child, over };
      running.add(one);
    },
    async end(within = ENDS_WITHIN) {
      ended = true;
      for (const { child } of running) child.kill('SIGTERM');
      let bound;
      await Promise.race([Promise.all([...running].map(({ over }) => over)), new Promise((go) => {
        bound = setTimeout(go, within);
      })]);
      clearTimeout(bound);
    },
  };
}

// restic for the destination `repository`, by the file of the backup's key, `key`, with the access
// `variables`, its cache in `cache` and its home in `home`, for the site `site`. ssh reads its own
// settings from the home folder its user has in the system's list of users, whatever `HOME` says,
// so an SFTP destination's ssh is told readySsh()'s file. `running`: the calls, as resticCalls() gives
// them, this one's are among. `onWait({ atMost })`: told before a call waits for another's lock on the
// repository, or for another run that makes one, for how long at the most, in ms. `command`: the
// program run as restic.
export function resticOf({ repository, key, variables = {}, cache, home, site, running = resticCalls(), onWait = () => {}, command = 'restic' }) {
  const given = asVariables(repository, variables);
  const environment = {
    PATH: process.env.PATH,
    HOME: home,
    RESTIC_REPOSITORY: given.repository,
    RESTIC_PASSWORD_FILE: key,
    RESTIC_CACHE_DIR: cache,
    // The time zone restic reads a snapshot's `--time` in.
    TZ: 'UTC',
    ...given.variables,
    // rclone reads its remotes from the access file alone, never from a file of its own, whatever
    // the access file says.
    RCLONE_CONFIG: '/dev/null',
  };
  // Runs restic with `args`, its standard input from the stream `input()` gives, where given, and its
  // standard output to `output`, a stream, where given; gives { status, out, said, fed }, `fed` the
  // error that cut its standard input off, or null.
  // Where `waits`, it waits for another's lock on the repository.
  const options = [...(repository.startsWith('sftp:') ? ['-o', `sftp.args=-F${sshConfigIn(home)}`] : [])];
  const once = (args, { input = null, output = null, waits = true } = {}) => new Promise((resolve, reject) => {
    if (running.hasEnded()) return;
    const child = spawn(command, [...(waits ? ['--retry-lock', RETRY_LOCK] : []), ...options, ...args], { env: environment, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    running.began(child);
    const out = [];
    const said = [];
    child.stdout.on('data', (chunk) => (output ? output.write(chunk) : out.push(chunk)));
    child.stderr.on('data', (chunk) => said.push(chunk));
    child.on('error', reject);
    const fed = input ? pipeline(input(), child.stdin).then(() => null, (error) => error) : Promise.resolve(null);
    child.on('close', async (status) => {
      const done = { status, out: Buffer.concat(out).toString('utf8'), said: Buffer.concat(said).toString('utf8'), fed: await fed };
      if (!running.hasEnded()) resolve(done);
    });
  });
  // The same, and again where another has the repository locked, as the backup at its time and one
  // asked for by `konzilo-backup now` may send to it at once, and one prunes what the other reads: it
  // then waits, which restic itself says nothing of here, and tries once more where it waited in vain,
  // once the locks left behind are away.
  const unlock = () => once(['unlock', '--quiet']);
  const restic = async (args, given) => {
    const free = await once(args, { ...given, waits: false });
    if (free.status !== LOCKED) return free;
    onWait({ atMost: LOCK_WAIT });
    const done = await once(args, given);
    if (done.status !== LOCKED) return done;
    await unlock();
    return once(args, given);
  };
  const must = async (args, options) => {
    const done = await restic(args, options);
    if (done.status !== 0) throw resticFailure(done.status, done.said);
    if (done.fed) throw new ResticFailure(REASON.cut, `what restic was handed was cut off: ${done.fed.message}`);
    return done.out;
  };
  // restic's JSON lines, the last of each kind it wrote.
  const lines = (text) => text.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
  const name = `${site}.konzilo`;
  // The snapshots of the record of purges, each { id, time, paths }.
  const purgeSnapshots = async () => JSON.parse(await must(['snapshots', '--json', '--tag', PURGE_TAG, '--host', site]) || '[]');
  return {
    // Opens the repository, taking away any lock left behind, or makes it where there is none: gives
    // `opened` or `made`.
    async ready() {
      const opens = async () => {
        const done = await unlock();
        if (done.status !== 0 && done.status !== 10) throw resticFailure(done.status, done.said);
        return done.status === 0;
      };
      if (await opens()) return 'opened';
      await mkdir(cache, { recursive: true });
      const making = await lockOnceFree(join(cache, MAKING), { atMost: LOCK_WAIT, onWait: () => onWait({ atMost: LOCK_WAIT }) });
      if (making === null) throw new ResticFailure(REASON.restic, `another run of the backup's program has been making a repository for ${LOCK_WAIT / 60_000} minutes`);
      try {
        // Another run may have made it meanwhile.
        if (await opens()) return 'opened';
        await must(['init', '--quiet']);
        return 'made';
      } finally {
        making.release();
      }
    },
    // Sends the archive in the file `file`, its snapshot taken at `time`, when its parts were
    // collected, so that a purge is told from it by that moment (purges.js), and gives { snapshot,
    // added }, its snapshot's ID and how many bytes it added to the repository. A snapshot of less
    // than the whole archive, as a read cut off leaves it, is let go, and the send fails.
    async send(file, { time }) {
      const at = secondOf(time);
      const out = await must(['backup', '--json', '--quiet', '--tag', ARCHIVE_TAG, '--host', site, '--time', at, '--stdin', '--stdin-filename', name], { input: () => createReadStream(file) });
      const summary = lines(out).findLast((line) => line.message_type === 'summary') ?? {};
      const { size } = await stat(file);
      if (summary.total_bytes_processed !== size) {
        if (summary.snapshot_id) await must(['forget', '--quiet', '--prune', summary.snapshot_id]);
        throw new ResticFailure(REASON.cut, `restic read ${summary.total_bytes_processed ?? 'none'} of the archive's ${size} bytes, so the snapshot it saved is let go`);
      }
      return { snapshot: summary.snapshot_id ?? null, added: summary.data_added ?? null };
    },
    // Lets go of the snapshots the counts `keep` do not keep, and of their data.
    forget: (keep) => must(['forget', '--quiet', '--tag', ARCHIVE_TAG, '--host', site, ...forgetArguments(keep), '--prune']),
    // The archives' snapshots, oldest first, each { id, time }, or those of every site the repository
    // holds any of, each with the name of its own, `site`.
    async snapshots({ everySite = false } = {}) {
      const out = await must(['snapshots', '--json', '--tag', ARCHIVE_TAG, ...(everySite ? [] : ['--host', site])]);
      return JSON.parse(out || '[]').map(({ id, short_id: short, time, hostname }) => ({ id, short, time, ...(everySite ? { site: hostname } : {}) })).sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    },
    // Writes the archive the snapshot `id` holds into `output`, a stream.
    dump: (id, output) => must(['dump', '--quiet', id, `/${name}`], { output }),
    // Notes the purge `made`, as purges.js reads one, in the record: a snapshot of its own, its file
    // named by the purge's identity, dated when it was done, to the second; none where the
    // destination holds one of it already.
    async notePurge(made) {
      const purge = purgeMade(made);
      if (purge === null) return;
      if ((await purgeSnapshots()).some(({ paths }) => paths?.[0] === `/${purgeFile(purge.id)}`)) return;
      await must(['backup', '--quiet', '--tag', PURGE_TAG, '--host', site, '--time', secondOf(purge.done), '--stdin', '--stdin-filename', purgeFile(purge.id)], { input: () => Readable.from([`${JSON.stringify(purge)}\n`]) });
    },
    // The record of purges the repository holds, { purges }, as purges.js reads it, each purge once.
    async purges() {
      let record = { purges: [] };
      const read = new Set();
      for (const { id, paths } of await purgeSnapshots()) {
        const [path] = paths ?? [];
        if (!path || read.has(path)) continue;
        read.add(path);
        try {
          record = recordWith(record, JSON.parse(await must(['dump', '--quiet', id, path])));
        } catch (error) {
          // One let go since it was listed says nothing.
          if (!(error instanceof ResticFailure)) throw error;
          if ((await purgeSnapshots()).some((one) => one.id === id)) throw error;
        }
      }
      return record;
    },
    // Lets go of each purge dated before the second of the moment `before`, by its snapshot's ID
    // alone, so that one another run notes meanwhile stays; where another run let one of them go
    // first, which fails the whole call, it lets go of those still there.
    async forgetPurges(before) {
      const bound = Math.floor(before.valueOf() / 1000) * 1000;
      for (let tries = 2; ; tries -= 1) {
        const ids = (await purgeSnapshots()).filter(({ time }) => Date.parse(time) < bound).map(({ id }) => id);
        if (ids.length === 0) return;
        const done = await restic(['forget', '--quiet', '--prune', ...ids]);
        if (done.status === 0) return;
        if (tries === 1) throw resticFailure(done.status, done.said);
      }
    },
  };
}
