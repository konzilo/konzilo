// A backup destination as restic writes it (ADR 0099), with a stand-in for restic that keeps a
// repository as a folder: made at the first backup that finds none, the archive handed over by its
// standard input under the site's name, the level's counts given to `forget`, the backup's key and
// the destination's access in restic's environment and nothing else of the backup's, and a wrong
// key told from a destination that cannot be reached; a lock a killed restic left let go of, and one
// that runs as the program is stopped ended so that it leaves none.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';
import { after, test } from 'node:test';

import { accessOf } from '../src/backup/destinations.js';
import { readySsh, resticCalls, resticOf } from '../src/backup/restic.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-backup-restic-${process.pid}-`));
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
if (repository.includes('@nowhere')) { process.stderr.write('Fatal: unable to open repository at ' + repository + ': unexpected EOF\\n'); process.exit(1); }
if (repository.startsWith('sftp:nowhere')) { process.stderr.write('Fatal: unable to open repository: ssh: Could not resolve hostname nowhere\\n'); process.exit(1); }
const made = fs.existsSync(path.join(repository, 'config'));
const [command, ...rest] = args.filter((one, at) => !one.startsWith('-') && !['-o', '--retry-lock', '--tag', '--host', '--time', '--stdin-filename'].includes(args[at - 1]));
// The lock a restic that was killed left, a file that says whether it has stood for so long that it
// counts as left behind: \`unlock\` takes that away alone, and a call that waits for it in vain, as
// for half an hour, ends with 11, as one that waits for none does at once. One another run holds,
// \`held\`, goes while a call waits for it.
const lock = path.join(repository, 'lock');
if (command === 'unlock') {
  if (fs.existsSync(lock) && fs.readFileSync(lock, 'utf8') === 'old') fs.rmSync(lock);
  process.exit(made ? 0 : 10);
}
const waits = args.includes('--retry-lock');
if (waits && fs.existsSync(lock) && fs.readFileSync(lock, 'utf8') === 'held') fs.rmSync(lock);
if (fs.existsSync(lock)) { if (waits) fs.writeFileSync(lock, 'old'); process.stderr.write('repo already locked, waiting up to 30m0s for the lock\\nunable to create lock in backend: repository is already locked by PID 7 on b1ed\\n'); process.exit(11); }
// One whose send never ends, which a signal ends as it ends restic.
if (repository.endsWith('endless') && command === 'backup') {
  process.on('SIGTERM', () => { fs.writeFileSync(path.join(repository, 'ended'), ''); process.exit(130); });
  fs.writeFileSync(path.join(repository, 'began'), '');
  setInterval(() => {}, 1000);
  return;
}
// The purges' snapshots, a file of their own, each as \`restic snapshots --json\` lists one.
const purgesList = path.join(repository, 'purges.json');
const purges = () => (fs.existsSync(purgesList) ? JSON.parse(fs.readFileSync(purgesList, 'utf8')) : []);
const purgeTag = args.includes('konzilo-purge');
if (purgeTag && command === 'backup') {
  const name = args[args.indexOf('--stdin-filename') + 1];
  const time = args[args.indexOf('--time') + 1].replace(' ', 'T') + 'Z';
  const chunks = [];
  process.stdin.on('data', (chunk) => chunks.push(chunk));
  process.stdin.on('end', () => {
    const id = require('node:crypto').createHash('sha256').update(name + time + purges().length).digest('hex');
    fs.writeFileSync(path.join(repository, id), Buffer.concat(chunks));
    fs.writeFileSync(purgesList, JSON.stringify([...purges(), { id, short_id: id.slice(0, 8), time, paths: ['/' + name], tags: ['konzilo-purge'], hostname: args[args.indexOf('--host') + 1] }]));
  });
  return;
}
const archive = path.join(repository, 'acme.konzilo');
const archives = () => (fs.existsSync(archive) ? [{ id: 'a1b2c3d4e5f6', short_id: 'a1b2c3d4', time: fs.readFileSync(path.join(repository, 'taken'), 'utf8'), hostname: 'acme', tags: ['konzilo-archive'] }] : []);
if (purgeTag && command === 'snapshots') {
  const own = purges().filter(({ hostname }) => hostname === args[args.indexOf('--host') + 1]);
  process.stdout.write(JSON.stringify([...(args.includes('konzilo-archive') ? archives() : []), ...own]));
  process.exit(0);
}
if (command === 'list' && rest[0] === 'keys') {
  process.stdout.write(fs.readdirSync(path.join(repository, 'keys')).map((id) => id + '\\n').join(''));
  process.exit(0);
}
if (command === 'forget' && rest.length > 0 && !args.includes('konzilo-archive')) {
  // Another run that let one go between the list and this, as \`lost\` names it.
  const lost = path.join(repository, 'lost');
  if (fs.existsSync(lost)) {
    fs.writeFileSync(purgesList, JSON.stringify(purges().filter(({ id }) => id !== fs.readFileSync(lost, 'utf8'))));
    fs.rmSync(lost);
  }
  const missing = rest.filter((id) => !purges().some((one) => one.id === id) && id !== 'a1b2c3d4e5f6');
  if (missing.length > 0) { process.stderr.write('failed to load snapshot ' + missing[0].slice(0, 8) + ': no such file or directory\\n'); process.exit(1); }
  fs.writeFileSync(purgesList, JSON.stringify(purges().filter(({ id }) => !rest.includes(id))));
  process.exit(0);
}
if (command === 'dump' && purges().some(({ id }) => id === rest[0])) {
  process.stdout.write(fs.readFileSync(path.join(repository, rest[0])));
  process.exit(0);
}
// As restic does, one that found no repository as it began makes one, a key of its own first and then
// its configuration, whoever has made one meanwhile; it takes a while where the name says \`slowly\`.
if (command === 'init') {
  if (made) { process.stderr.write('Fatal: create repository failed: config file already exists\\n'); process.exit(1); }
  fs.mkdirSync(path.join(repository, 'keys'), { recursive: true });
  fs.writeFileSync(path.join(repository, 'keys', String(process.pid)), '');
  setTimeout(() => fs.writeFileSync(path.join(repository, 'config'), ''), repository.endsWith('slowly') ? 400 : 0);
  return;
}
if (command === 'backup') {
  const name = args[args.indexOf('--stdin-filename') + 1];
  const chunks = [];
  process.stdin.on('data', (chunk) => chunks.push(chunk));
  process.stdin.on('end', () => {
    const read = Buffer.concat(chunks);
    fs.writeFileSync(path.join(repository, name), read);
    fs.writeFileSync(path.join(repository, 'taken'), args[args.indexOf('--time') + 1].replace(' ', 'T') + 'Z');
    // A destination named \`short\` stands for a read cut off before the end, as restic would save it.
    const processed = repository.includes('short') ? read.length - 1 : read.length;
    process.stdout.write(JSON.stringify({ message_type: 'summary', snapshot_id: 'a1b2c3d4e5f6', data_added: read.length, total_bytes_processed: processed }) + '\\n');
  });
} else if (command === 'snapshots') {
  process.stdout.write(JSON.stringify(archives()));
} else if (command === 'dump') {
  process.stdout.write(fs.readFileSync(path.join(repository, args.at(-1).slice(1))));
}
`);
chmodSync(RESTIC, 0o755);
// Each call, its arguments without the wait for another's lock on the repository, which a call is
// given once it has met one (below).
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
  const restic = resticOf({ repository, key: KEY, variables: { AWS_ACCESS_KEY_ID: 'key-id', RCLONE_CONFIG: '/site/rclone.conf' }, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', settles: 0, command: RESTIC });
  assert.equal(await restic.ready(), 'made');
  assert.equal(await restic.ready(), 'opened');
  assert.deepEqual(await restic.send(archive, { time: '2026-12-17T03:00:01.250Z' }), { snapshot: 'a1b2c3d4e5f6', added: 11 });
  await restic.forget({ daily: 14, weekly: 4 });
  assert.deepEqual(await restic.snapshots(), [{ id: 'a1b2c3d4e5f6', short: 'a1b2c3d4', time: '2026-12-17T03:00:01Z' }]);
  assert.deepEqual(calls().at(-1).args, ['snapshots', '--json', '--tag', 'konzilo-archive', '--host', 'acme']);
  // A restore in a folder of another name, which finds the site's own by it.
  assert.deepEqual(await restic.snapshots({ everySite: true }), [{ id: 'a1b2c3d4e5f6', short: 'a1b2c3d4', time: '2026-12-17T03:00:01Z', site: 'acme' }]);
  assert.deepEqual(calls().at(-1).args, ['snapshots', '--json', '--tag', 'konzilo-archive']);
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

test('waits for another\'s lock on the repository, as the backup at its time and one asked for now may hold one at once, and says so before it does', async () => {
  const repository = join(folder, 'locked');
  const said = [];
  const restic = resticOf({ repository, key: KEY, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', settles: 0, command: RESTIC, onWait: (wait) => said.push({ ...wait, after: asked().length }) });
  await restic.ready();
  await restic.forget({ daily: 7 });
  assert.deepEqual(said, [], 'nothing where none holds one');
  writeFileSync(join(repository, 'lock'), 'held');
  const before = asked().length;
  await restic.forget({ daily: 7 });
  const [first, waiting, ...more] = asked().slice(before).map(({ args }) => args);
  assert.ok(!first.includes('--retry-lock'), 'met at once');
  assert.deepEqual([waiting.slice(0, 2), waiting.includes('forget'), more], [RETRY_LOCK, true, []]);
  assert.deepEqual(said, [{ atMost: 30 * 60_000, after: before + 1 }]);
});

test('makes a repository once, where several runs come to it as none is there, since two made at once may never open again', async () => {
  const repository = join(folder, 'slowly');
  const waited = [];
  const run = () => resticOf({ repository, key: KEY, cache: join(folder, 'cache-of-several'), home: join(folder, 'home'), site: 'acme', settles: 0, command: RESTIC, onWait: (wait) => waited.push(wait) });
  const came = await Promise.all([run().ready(), run().ready(), run().ready()]);
  assert.deepEqual(came.sort(), ['made', 'opened', 'opened']);
  assert.equal(readdirSync(join(repository, 'keys')).length, 1);
  // One that comes late, on a slow machine, has nothing to wait for.
  assert.ok(waited.length <= 2, 'each that waits says so once');
  for (const wait of waited) assert.deepEqual(wait, { atMost: 30 * 60_000 });
});

test('takes away the lock a restic that was killed left, at once where it is old, and else once a call has waited for it', async () => {
  const repository = join(folder, 'left');
  const archive = join(folder, 'acme-left.konzilo');
  writeFileSync(archive, 'the archive');
  const restic = resticOf({ repository, key: KEY, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', settles: 0, command: RESTIC });
  await restic.ready();
  const lock = (age) => writeFileSync(join(repository, 'lock'), age);
  const since = async (work) => {
    const before = calls().length;
    await work();
    return calls().slice(before).map(({ args }) => args[0]);
  };
  lock('old');
  assert.deepEqual(await since(async () => {
    assert.equal(await restic.ready(), 'opened');
    await restic.forget({ daily: 7 });
  }), ['unlock', 'list', 'forget']);
  lock('new');
  assert.deepEqual(await since(() => restic.forget({ daily: 7 })), ['forget', 'forget', 'unlock', 'forget']);
  lock('new');
  assert.deepEqual(await since(() => restic.send(archive, { time: '2026-12-17T03:00:01Z' })), ['backup', 'backup', 'unlock', 'backup']);
  assert.equal(readFileSync(join(repository, 'acme.konzilo'), 'utf8'), 'the archive', 'handed over whole again');
});

test('ends a restic that runs as the program is stopped by a signal, so that it leaves no lock, and says nothing of it nor begins another', async () => {
  const repository = join(folder, 'endless');
  const archive = join(folder, 'acme-endless.konzilo');
  writeFileSync(archive, 'the archive');
  const running = resticCalls();
  const restic = resticOf({ repository, key: KEY, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', settles: 0, command: RESTIC, running });
  await restic.ready();
  let said = false;
  const say = () => (said = true);
  restic.send(archive, { time: '2026-12-17T03:00:01Z' }).then(say, say);
  while (!existsSync(join(repository, 'began'))) await new Promise((go) => setTimeout(go, 20));
  await running.end();
  assert.ok(existsSync(join(repository, 'ended')), 'waited for');
  const before = calls().length;
  restic.forget({ daily: 7 }).then(say, say);
  await new Promise((go) => setTimeout(go, 200));
  assert.deepEqual([said, calls().length], [false, before]);
});

test('tells a wrong key from a destination that cannot be reached', async () => {
  const wrong = join(folder, 'wrong-key');
  writeFileSync(wrong, 'another key\n');
  const options = { cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', settles: 0, command: RESTIC };
  await assert.rejects(resticOf({ repository: join(folder, 'repository'), key: wrong, ...options }).ready(), { reason: 'key', message: 'Fatal: wrong password or no key found' });
  await assert.rejects(resticOf({ repository: 'sftp:nowhere:/srv', key: KEY, ...options }).ready(), { reason: 'unreachable' });
});

// What a destination failed for goes to the backup's log and to its state.
test('repeats no password written into a destination in what restic said of it', async () => {
  await assert.rejects(resticOf({ repository: 'sftp://anna:a-secret@nowhere//srv', key: KEY, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', settles: 0, command: RESTIC }).ready(), { message: 'Fatal: unable to open repository at sftp://…@nowhere//srv: unexpected EOF' });
});

test('tells an SFTP destination\'s ssh the settings readySsh() writes, which it would not find by HOME', async () => {
  const home = join(folder, 'sftp-home');
  const restic = resticOf({ repository: 'sftp:nowhere:/srv', key: KEY, cache: join(folder, 'cache'), home, site: 'acme', settles: 0, command: RESTIC });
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
  const restic = resticOf({ repository, key: KEY, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', settles: 0, command: RESTIC });
  await restic.ready();
  await assert.rejects(restic.send(archive, { time: '2026-12-17T03:00:01Z' }), (error) => error.reason === 'cut' && /16 of the archive's 17 bytes/.test(error.message));
  assert.deepEqual(calls().at(-1).args, ['forget', '--quiet', '--prune', 'a1b2c3d4e5f6'], 'the cut-off snapshot let go');
});

// A purge as its program hands it over.
const purgeDone = (id, done) => ({ id, at: done, done, by: { login: 'anna', name: 'Anna' }, request: { passage: `Passage ${id}` } });

test('notes each purge once, a snapshot of its own of its site\'s, dated when it was done, and reads the record from them all', async () => {
  const repository = join(folder, 'purges-repository');
  const restic = resticOf({ repository, key: KEY, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', settles: 0, command: RESTIC });
  await restic.ready();
  assert.deepEqual(await restic.purges(), { purges: [] });
  await restic.notePurge(purgeDone('p-1', '2026-12-17T10:00:00.700Z'));
  assert.deepEqual(calls().at(-1).args, ['backup', '--quiet', '--tag', 'konzilo-purge', '--host', 'acme', '--time', '2026-12-17 10:00:00', '--stdin', '--stdin-filename', 'purge-p-1.json']);
  const noted = calls().length;
  await restic.notePurge(purgeDone('p-1', '2026-12-17T10:00:00.700Z'));
  assert.deepEqual(calls().slice(noted).map(({ args }) => args), [['snapshots', '--json', '--tag', 'konzilo-purge', '--host', 'acme']], 'noted once, by what the destination holds');
  await restic.notePurge(purgeDone('p-2', '2026-12-17T11:00:00Z'));
  await resticOf({ repository, key: KEY, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'other', settles: 0, command: RESTIC }).notePurge(purgeDone('p-3', '2026-12-17T11:00:00Z'));
  assert.deepEqual((await restic.purges()).purges.map(({ id, request }) => ({ id, request })), [{ id: 'p-1', request: { passage: 'Passage p-1' } }, { id: 'p-2', request: { passage: 'Passage p-2' } }], 'its own site\'s alone, where several share a repository');
  assert.ok(!calls().some(({ args }) => args.includes('--keep-last')), 'no noting lets go of another');
});

test('lets go of each purge no archive there is older than, nor one that is yet to come, by its ID alone, one another run let go meanwhile no failure', async () => {
  const repository = join(folder, 'forgotten-repository');
  const restic = resticOf({ repository, key: KEY, cache: join(folder, 'cache'), home: join(folder, 'home'), site: 'acme', settles: 0, command: RESTIC });
  await restic.ready();
  for (const [id, done] of [['p-1', '2026-12-17T09:00:00Z'], ['p-2', '2026-12-17T10:00:00.900Z'], ['p-3', '2026-12-17T10:00:01Z'], ['p-4', '2026-12-17T12:00:00Z']]) await restic.notePurge(purgeDone(id, done));
  await restic.forgetPurges();
  assert.equal((await restic.purges()).purges.length, 4, 'none while it holds no archive');
  const archive = join(folder, 'acme-forgotten.konzilo');
  writeFileSync(archive, 'the archive');
  await restic.send(archive, { time: '2026-12-17T10:00:01.500Z' });
  await restic.forgetPurges(() => new Date('2026-12-17T08:00:00Z'));
  assert.equal((await restic.purges()).purges.length, 4, 'none an archive another run has yet to send is older than');
  const listed = JSON.parse(readFileSync(join(repository, 'purges.json'), 'utf8'));
  const idOf = (id) => listed.find(({ paths }) => paths[0] === `/purge-${id}.json`).id;
  // Another run lets p-1 go between this one's list and its forget.
  writeFileSync(join(repository, 'lost'), idOf('p-1'));
  const start = calls().length;
  await restic.forgetPurges(() => new Date('2026-12-17T10:05:00Z'));
  assert.deepEqual((await restic.purges()).purges.map(({ id }) => id), ['p-3', 'p-4'], 'one done in the moment\'s second kept');
  assert.deepEqual(calls().slice(start).filter(({ args }) => args[0] === 'forget').map(({ args }) => args), [['forget', '--quiet', '--prune', idOf('p-1'), idOf('p-2')], ['forget', '--quiet', '--prune', idOf('p-2')]]);
  const before = calls().length;
  await restic.forgetPurges();
  assert.ok(!calls().slice(before).some(({ args }) => args[0] === 'forget'), 'nothing to let go, nothing forgotten');
});
