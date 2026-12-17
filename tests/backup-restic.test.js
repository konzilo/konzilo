// A backup destination as restic writes it (ADR 0099), with a stand-in for restic that keeps a
// repository as a folder: made at the first backup that finds none, the archive handed over by its
// standard input under the site's name, the level's counts given to `forget`, the backup's key and
// the destination's access in restic's environment and nothing else of the backup's, and a wrong
// key told from a destination that cannot be reached.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';
import { after, test } from 'node:test';

import { accessOf } from '../src/backup/destinations.js';
import { readySsh, resticOf } from '../src/backup/restic.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-backup-restic-'));
after(() => rmSync(folder, { recursive: true, force: true }));

// The stand-in: a repository is a folder, `config` its mark, each call noted in `calls.jsonl`.
const RESTIC = join(folder, 'restic');
writeFileSync(RESTIC, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const repository = process.env.RESTIC_REPOSITORY;
const args = process.argv.slice(2);
fs.appendFileSync(path.join(${JSON.stringify(folder)}, 'calls.jsonl'), JSON.stringify({ args, environment: process.env }) + '\\n');
if (fs.readFileSync(process.env.RESTIC_PASSWORD_FILE, 'utf8').trim() !== 'the-backups-key') { process.stderr.write('Fatal: wrong password or no key found\\n'); process.exit(12); }
if (repository.startsWith('sftp:nowhere')) { process.stderr.write('Fatal: unable to open repository: ssh: Could not resolve hostname nowhere\\n'); process.exit(1); }
const made = fs.existsSync(path.join(repository, 'config'));
const [command] = args.filter((one, at) => !one.startsWith('-') && args[at - 1] !== '-o' && args[at - 1] !== '--retry-lock');
if (command === 'cat') process.exit(made ? 0 : 10);
if (command === 'init') { fs.mkdirSync(repository, { recursive: true }); fs.writeFileSync(path.join(repository, 'config'), ''); process.exit(0); }
if (command === 'backup') {
  const name = args[args.indexOf('--stdin-filename') + 1];
  const chunks = [];
  process.stdin.on('data', (chunk) => chunks.push(chunk));
  process.stdin.on('end', () => {
    const read = Buffer.concat(chunks);
    fs.writeFileSync(path.join(repository, name), read);
    // A destination named \`short\` stands for a read cut off before the end, as restic would save it.
    const processed = repository.includes('short') ? read.length - 1 : read.length;
    process.stdout.write(JSON.stringify({ message_type: 'summary', snapshot_id: 'a1b2c3d4e5f6', data_added: read.length, total_bytes_processed: processed }) + '\\n');
  });
} else if (command === 'snapshots') {
  process.stdout.write(JSON.stringify(fs.existsSync(path.join(repository, 'acme.konzilo')) ? [{ id: 'a1b2c3d4e5f6', short_id: 'a1b2c3d4', time: '2026-12-17T03:00:01Z' }] : []));
} else if (command === 'dump') {
  process.stdout.write(fs.readFileSync(path.join(repository, args.at(-1).slice(1))));
}
`);
chmodSync(RESTIC, 0o755);
// Each call, its arguments without the wait for another's lock on the repository, which every
// call is given (below).
const RETRY_LOCK = ['--retry-lock', '30m'];
const asked = () => readFileSync(join(folder, 'calls.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const calls = () => asked().map(({ args, ...call }) => ({ ...call, args: args.filter((one, at) => !(one === RETRY_LOCK[0] && args[at + 1] === RETRY_LOCK[1]) && !(one === RETRY_LOCK[1] && args[at - 1] === RETRY_LOCK[0])) }));
const KEY = join(folder, 'key');
writeFileSync(KEY, 'the-backups-key\n');

test('takes from an access file what restic and rclone read for a destination, and nothing else', () => {
  assert.deepEqual(accessOf('# Backblaze\nAWS_ACCESS_KEY_ID=key-id\nAWS_SECRET_ACCESS_KEY="secret value"\nexport RCLONE_CONFIG_DRIVE_TYPE=drive\n\nPATH=/evil\nRESTIC_PASSWORD=x\nnonsense\n'), {
    variables: { AWS_ACCESS_KEY_ID: 'key-id', AWS_SECRET_ACCESS_KEY: 'secret value', RCLONE_CONFIG_DRIVE_TYPE: 'drive' },
    unknown: ['PATH', 'RESTIC_PASSWORD', 'nonsense'],
  });
});


test('makes the repository at the first backup, hands it the archive by its standard input, and lets go by the level\'s counts', async () => {
  const repository = join(folder, 'repository');
  const archive = join(folder, 'acme-20261217T030000Z.konzilo');
  writeFileSync(archive, 'the archive');
  const restic = resticOf({ repository, key: KEY, variables: { AWS_ACCESS_KEY_ID: 'key-id', RCLONE_CONFIG: '/site/rclone.conf' }, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', command: RESTIC });
  assert.equal(await restic.ready(), 'made');
  assert.equal(await restic.ready(), 'opened');
  assert.deepEqual(await restic.send(archive, { time: '2026-12-17T03:00:01.250Z' }), { snapshot: 'a1b2c3d4e5f6', added: 11 });
  await restic.forget({ daily: 14, weekly: 4 });
  assert.deepEqual(await restic.snapshots(), [{ id: 'a1b2c3d4e5f6', short: 'a1b2c3d4', time: '2026-12-17T03:00:01Z' }]);
  const out = new PassThrough();
  const read = text(out);
  await restic.dump('a1b2c3d4e5f6', out);
  out.end();
  assert.equal(await read, 'the archive');
  const made = calls();
  assert.deepEqual(made.find(({ args }) => args[0] === 'backup').args, ['backup', '--json', '--quiet', '--tag', 'konzilo-archive', '--host', 'acme', '--time', '2026-12-17 03:00:01', '--stdin', '--stdin-filename', 'acme.konzilo'], 'the snapshot taken when the archive\'s parts were, in UTC');
  assert.equal(made.find(({ args }) => args[0] === 'backup').environment.TZ, 'UTC', 'restic reads --time in its own time zone');
  assert.deepEqual(made.find(({ args }) => args[0] === 'forget').args, ['forget', '--quiet', '--tag', 'konzilo-archive', '--host', 'acme', '--keep-daily', '14', '--keep-weekly', '4', '--prune']);
  const { environment } = made[0];
  assert.equal(environment.RESTIC_PASSWORD_FILE, KEY, 'the key by its file, never in the environment');
  assert.equal(environment.AWS_ACCESS_KEY_ID, 'key-id');
  assert.equal(environment.RCLONE_CONFIG, '/dev/null', 'whatever an access file says, no file of rclone\'s own');
  assert.equal(environment.KONZILO_BACKUP_1, undefined, 'nothing else of the backup\'s environment');
  assert.ok(!Object.keys(environment).some((name) => name.startsWith('KONZILO_')));
});

test('waits for another\'s lock on the repository, as the backup at its time and one asked for now may hold one at once', async () => {
  const restic = resticOf({ repository: join(folder, 'locked'), key: KEY, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', command: RESTIC });
  await restic.ready();
  for (const { args } of asked().slice(-2)) assert.deepEqual(args.slice(0, 2), RETRY_LOCK, args.join(' '));
});

test('tells a wrong key from a destination that cannot be reached', async () => {
  const wrong = join(folder, 'wrong-key');
  writeFileSync(wrong, 'another key\n');
  const options = { cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', command: RESTIC };
  await assert.rejects(resticOf({ repository: join(folder, 'repository'), key: wrong, ...options }).ready(), { reason: 'key', message: 'Fatal: wrong password or no key found' });
  await assert.rejects(resticOf({ repository: 'sftp:nowhere:/srv', key: KEY, ...options }).ready(), { reason: 'unreachable' });
});

test('tells an SFTP destination\'s ssh the settings readySsh() writes, which it would not find by HOME', async () => {
  const home = join(folder, 'sftp-home');
  const restic = resticOf({ repository: 'sftp:nowhere:/srv', key: KEY, cache: join(folder, 'cache'), home, site: 'acme', command: RESTIC });
  await assert.rejects(restic.ready());
  assert.deepEqual(calls().at(-1).args.slice(0, 2), ['-o', `sftp.args=-F${join(home, '.ssh/config')}`]);
});

test('readies ssh with the backup\'s key where only its user reads it, and the list of known hosts alone', async () => {
  const key = join(folder, 'ssh-key');
  writeFileSync(key, '-----BEGIN OPENSSH PRIVATE KEY-----\n', { mode: 0o644 });
  const home = join(folder, 'ssh-home');
  await readySsh({ home, sshKey: key, knownHosts: '/run/secrets/backup-known-hosts' });
  assert.equal(statSync(join(home, '.ssh/id')).mode & 0o777, 0o600);
  const config = readFileSync(join(home, '.ssh/config'), 'utf8');
  assert.match(config, /UserKnownHostsFile \/run\/secrets\/backup-known-hosts/);
  assert.match(config, /StrictHostKeyChecking yes/);
  assert.match(config, /BatchMode yes/);
  assert.ok(existsSync(join(home, '.ssh/id')));
});

test('fails a send restic read short of the archive, and lets go of the snapshot it saved', async () => {
  const repository = join(folder, 'short-repository');
  const archive = join(folder, 'acme-short.konzilo');
  writeFileSync(archive, 'the whole archive');
  const restic = resticOf({ repository, key: KEY, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', command: RESTIC });
  await restic.ready();
  await assert.rejects(restic.send(archive, { time: '2026-12-17T03:00:01Z' }), (error) => error.reason === 'cut' && /16 of the archive's 17 bytes/.test(error.message));
  assert.deepEqual(calls().at(-1).args, ['forget', '--quiet', '--prune', 'a1b2c3d4e5f6'], 'the cut-off snapshot let go');
});

test('reads and writes the record of purges of its own site alone, where several share a repository', async () => {
  const repository = join(folder, 'shared-repository');
  const restic = resticOf({ repository, key: KEY, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', command: RESTIC });
  await restic.ready();
  await restic.purges();
  assert.deepEqual(calls().at(-1).args, ['snapshots', '--json', '--tag', 'konzilo-purges', '--host', 'acme', '--latest', '1']);
  await restic.sendPurges('{"purges":[]}\n');
  assert.deepEqual(calls().at(-1).args, ['forget', '--quiet', '--tag', 'konzilo-purges', '--host', 'acme', '--keep-last', '1', '--prune']);
});
