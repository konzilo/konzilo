// The keys of a backup destination (ADR 0099): a wrong one, which the backup's key opens and which
// does not open the configuration, found wherever restic lists it, and taken away by the key that
// opens it, last of all that goes with it; an owner's own never touched; and what is so where it
// must stay, where nothing opens the destination, or where keys are all it holds. restic is stood in
// for by a program that keeps each key, the configuration and every file by the master key it is
// written by, and opens them as restic does, as acceptance/backup-destination.test.js shows of
// restic itself.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { opensKey } from '../src/backup/keys.js';
import { placeOf, rcloneOf } from '../src/backup/place.js';
import { resticOf } from '../src/backup/restic.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-backup-keys-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));
const HOUR = 3_600_000;

// A repository is a folder: `keys/<ID>`, each { password, master, created }; `config`, the master key
// that opens it; and `locks`, `index` and `snapshots`, each file the master key it is written by.
// restic takes the keys in the order of `order`, where that is there. A file `locked` stands for
// another's lock, and `append-only` for a storage nothing is taken from.
const RESTIC = join(folder, 'restic');
writeFileSync(RESTIC, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.RESTIC_REPOSITORY.replace(/^(?:rclone:(?::[^:]*|[^:]*)|azure:[^:]*):/, '');
fs.appendFileSync(${JSON.stringify(join(folder, 'reached'))}, JSON.stringify({ program: 'restic', words: [...process.argv.slice(2), process.env.RESTIC_REPOSITORY], pass: process.env.RCLONE_CONFIG_KONZILODESTINATION_PASS, agent: process.env['RCLONE_CONFIG_KONZILODESTINATION_OVERRIDE.USER_AGENT'] }) + '\\n');
const at = (...names) => path.join(root, ...names);
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(join(folder, 'calls'))}, JSON.stringify(args) + '\\n');
const valued = ['--key-hint', '--retry-lock', '--tag', '--host', '--stdin-filename', '--forget'];
const words = args.filter((one, index) => !one.startsWith('-') && !valued.includes(args[index - 1]));
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const fail = (status, said) => { process.stderr.write(said + '\\n'); process.exit(status); };
const say = (lines) => { process.stdout.write(lines.map((line) => line + '\\n').join('')); process.exit(0); };
const listed = (type) => (fs.existsSync(at(type)) ? fs.readdirSync(at(type)).sort() : []);
const ids = fs.existsSync(at('order')) ? JSON.parse(fs.readFileSync(at('order'), 'utf8')).filter((id) => listed('keys').includes(id)) : listed('keys');
const keyOf = (id) => JSON.parse(fs.readFileSync(at('keys', id), 'utf8'));
if (!fs.existsSync(at('config'))) {
  if (words[0] !== 'init') fail(10, 'Fatal: repository does not exist');
  if (listed('keys').length > 0 || fs.existsSync(at('phantom'))) fail(1, 'Fatal: create key in repository failed: repository already contains keys');
  fs.writeFileSync(at('keys', 'f'.repeat(64)), JSON.stringify({ password: fs.readFileSync(process.env.RESTIC_PASSWORD_FILE, 'utf8').trim(), master: 'N', created: '2026-12-01 03:00:00' }));
  fs.writeFileSync(at('config'), 'N');
  fs.rmSync(at('order'));
  process.exit(0);
}
const password = fs.readFileSync(process.env.RESTIC_PASSWORD_FILE, 'utf8').trim();
const hinted = value('--key-hint') === null ? [] : ids.filter((id) => id.startsWith(value('--key-hint')));
const opener = [...(hinted.length === 1 ? hinted : []), ...ids].find((id) => keyOf(id).password === password);
if (!opener) fail(12, 'Fatal: wrong password or no key found');
const { master } = keyOf(opener);
if (fs.readFileSync(at('config'), 'utf8') !== master) fail(1, 'Fatal: config or key ' + opener + ' is damaged: ciphertext verification failed');
const unread = (type) => listed(type).filter((id) => fs.readFileSync(at(type, id), 'utf8') !== master);
const [command, what, name] = words;
if (command === 'list') say(what === 'keys' ? ids : listed(what));
if (command === 'cat') { if (unread(what + 's').includes(name)) fail(1, 'ciphertext verification failed'); say(['{}']); }
if (command === 'unlock') { if (args.includes('--remove-all')) for (const id of listed('locks')) fs.rmSync(at('locks', id)); say([]); }
if (command === 'key' && what === 'list') say([JSON.stringify(ids.map((id) => ({ current: id === opener, id, created: keyOf(id).created })))]);
if (!args.includes('--dry-run') && !args.includes('--no-lock')) {
  if (unread('locks').length > 0) fail(1, 'unable to create lock in backend: ciphertext verification failed');
  if (fs.existsSync(at('locked'))) fail(11, 'repository is already locked by PID 7');
}
if (command === 'key') {
  if (!listed('keys').includes(name)) fail(1, 'no matching ID found for prefix "' + name + '"');
  if (name === opener) fail(1, 'Fatal: refusing to remove key currently used to access repository');
  if (fs.existsSync(at('append-only'))) fail(1, 'Fatal: access denied');
  fs.rmSync(at('keys', name));
  say([]);
}
if (command === 'backup' && unread('index').length > 0) fail(1, 'ciphertext verification failed');
if (command === 'snapshots') { const [first] = unread('snapshots'); if (first) fail(1, 'failed to load snapshot ' + first + ': ciphertext verification failed'); say(['[]']); }
if (command === 'repair' && what === 'index') { for (const id of unread('index')) fs.rmSync(at('index', id)); if (fs.existsSync(at('goes-on'))) fs.writeFileSync(at('snapshots', 'e5'), 'A'); say([]); }
if (command === 'repair') { if (unread('index').length > 0) fail(1, 'ciphertext verification failed'); fs.rmSync(at('snapshots', value('--forget'))); say([]); }
process.exit(0);
`);
chmodSync(RESTIC, 0o755);
// rclone, which lists the folder a remote stands for, its configuration twice where a file `twice`
// is there, reads a file, takes one away and says when each was written. A file `out-of-reach` stands
// for a storage that does not answer it, `taken` for another run that takes the same file away first,
// and `no-times` for a storage that says of no file when it was written, for which rclone says now.
const RCLONE = join(folder, 'rclone');
writeFileSync(RCLONE, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const [command] = process.argv.slice(2);
const named = process.argv.at(-1).replace(/^(?::[^:]*|[^:]*):/, '');
fs.appendFileSync(${JSON.stringify(join(folder, 'reached'))}, JSON.stringify({ program: 'rclone', words: process.argv.slice(2), pass: process.env.RCLONE_CONFIG_KONZILODESTINATION_PASS, agent: process.env['RCLONE_CONFIG_KONZILODESTINATION_OVERRIDE.USER_AGENT'] }) + '\\n');
const fail = (said) => { process.stderr.write(said + '\\n'); process.exit(1); };
const root = command === 'lsf' ? named : command === 'lsjson' ? path.dirname(named) : path.dirname(path.dirname(named));
if (fs.existsSync(path.join(root, 'out-of-reach'))) fail('Failed to lsf: the storage does not answer');
if (command === 'cat') process.stdout.write(fs.readFileSync(named));
if (command === 'deletefile') { fs.rmSync(named); if (fs.existsSync(path.join(root, 'taken'))) fail('Failed to deletefile: object not found'); }
if (command === 'lsjson') process.stdout.write(JSON.stringify(fs.readdirSync(named).map((name) => ({ Path: name, Name: name, ModTime: (fs.existsSync(path.join(root, 'no-times')) ? new Date() : fs.statSync(path.join(named, name)).mtime).toISOString() }))));
if (command === 'lsf') {
  const standsFor = ['order', 'twice', 'phantom', 'taken'];
  const files = fs.readdirSync(root, { recursive: process.argv.includes('--recursive') }).filter((name) => !standsFor.includes(name) && fs.statSync(path.join(root, name)).isFile());
  process.stdout.write(files.flatMap((name) => (name === 'config' && fs.existsSync(path.join(root, 'twice')) ? [name, name] : [name])).map((name) => name + '\\n').join(''));
}
`);
chmodSync(RCLONE, 0o755);
const KEY = join(folder, 'key');
writeFileSync(KEY, 'the-backups-key\n');

let made = 0;
const ago = (ms) => new Date(Date.now() - ms).toISOString().slice(0, 19).replace('T', ' ');
const WRONG = `4f${'a'.repeat(62)}`;
const RIGHT = `9b${'c'.repeat(62)}`;
const OWNERS = `d1${'e'.repeat(62)}`;
// A destination of its own that holds `keys`, tried in the order given, each { id, master, password,
// ago }, and `files`, each path with what it holds.
function destination({ keys = [{ id: WRONG, master: 'A' }, { id: RIGHT, master: 'B' }], files = {} } = {}) {
  const root = join(folder, `destination-${made += 1}`);
  for (const type of ['keys', 'locks', 'index', 'snapshots']) mkdirSync(join(root, type), { recursive: true });
  for (const { id, master, password = 'the-backups-key', ago: age = HOUR } of keys) writeFileSync(join(root, 'keys', id), JSON.stringify({ password, master, created: ago(age) }));
  writeFileSync(join(root, 'order'), JSON.stringify(keys.map(({ id }) => id)));
  for (const [path, held] of Object.entries({ config: 'B', ...files })) writeFileSync(join(root, path), held);
  // The lock of a restic that was killed, which nobody renews.
  for (const id of readdirSync(join(root, 'locks'))) written(root, `locks/${id}`, HOUR - 60_000);
  return root;
}
// Has the file `path` there be written `age` ms ago.
const written = (root, path, age) => utimesSync(join(root, path), new Date(Date.now() - age), new Date(Date.now() - age));
const own = (repository, { told = [], ...rest } = {}) => resticOf({ repository, key: KEY, cache: join(folder, 'cache'), home: folder, site: 'acme', settles: 0, command: RESTIC, rclone: RCLONE, onKeys: (one) => told.push(one), ...rest });
// What restic is asked by `work`, each call without its options.
async function askedBy(work) {
  const calls = () => (existsSync(join(folder, 'calls')) ? readFileSync(join(folder, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  const before = calls().length;
  await work();
  return calls().slice(before);
}
const plain = (args) => args.filter((one, at) => !one.startsWith('--') && args[at - 1] !== '--key-hint' && args[at - 1] !== '--stdin-filename').join(' ');
const keysAt = (root) => readdirSync(join(root, 'keys')).sort();
const contentsOf = (root) => Object.fromEntries(readdirSync(root, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name)).sort().map((path) => [path.slice(root.length + 1), readFileSync(path, 'utf8')]));

test('asks a destination with one key for one listing more, and one with an owner\'s key beside it whose that is once', async () => {
  const one = destination({ keys: [{ id: RIGHT, master: 'B' }] });
  assert.deepEqual((await askedBy(() => own(one).ready())).map(plain), ['unlock', 'list keys']);
  const two = destination({ keys: [{ id: RIGHT, master: 'B' }, { id: OWNERS, master: 'B', password: 'an owner\'s' }] });
  const known = {};
  const told = [];
  await own(two, { known, told }).ready();
  assert.deepEqual((await askedBy(() => own(two, { known, told }).ready())).map(plain), ['unlock', 'list keys']);
  assert.deepEqual([keysAt(two), told], [[RIGHT, OWNERS], []]);
});

test('takes away what a wrong key wrote that nothing reads, and the key last, telling of each snapshot before it goes', async () => {
  const root = destination({ files: { 'locks/1': 'A', 'index/1': 'A', 'index/2': 'B', 'snapshots/a1': 'A', 'snapshots/b2': 'B', 'snapshots/c3': 'A' } });
  const told = [];
  const asked = await askedBy(async () => {
    await own(root, { onKeys: (one) => told.push({ ...one, there: one.lost ? existsSync(join(root, 'snapshots', one.lost)) : null }) }).ready();
  });
  assert.deepEqual(told.map(({ key, lost, removed, there }) => ({ key, lost, removed, there })), [
    { key: WRONG, lost: 'a1', removed: undefined, there: true },
    { key: WRONG, lost: 'c3', removed: undefined, there: true },
    { key: WRONG, lost: undefined, removed: true, there: null },
  ]);
  assert.ok(Math.abs(Date.now() - HOUR - told[0].created) < 60_000, 'made an hour ago');
  const changing = asked.filter((args) => args.includes('--remove-all') || ['repair', 'remove'].some((word) => args.includes(word)));
  assert.deepEqual(changing.map(plain), ['repair index', 'repair snapshots a1', 'repair snapshots c3', `key remove ${WRONG}`]);
  for (const args of changing) assert.equal(args[args.indexOf('--key-hint') + 1], RIGHT, 'each by the key that opens the configuration');
  assert.deepEqual(['keys', 'locks', 'index', 'snapshots'].map((type) => readdirSync(join(root, type))), [[RIGHT], [], ['2'], ['b2']]);
});

test('takes away nothing but the wrong key where it wrote nothing', async () => {
  const root = destination({ files: { 'locks/1': 'B', 'index/1': 'B', 'snapshots/b2': 'B' } });
  const asked = await askedBy(() => own(root).ready());
  assert.ok(!asked.some((args) => args.includes('--remove-all') || args.includes('repair')));
  assert.deepEqual(keysAt(root), [RIGHT]);
});

// The lock another run of a site's has just got is none of the wrong key's.
test('takes the locks a wrong key wrote away by their names, and all at once only where the files are not reached', async () => {
  const reached = destination({ files: { 'locks/1': 'A', 'locks/2': 'A' } });
  assert.ok(!(await askedBy(() => own(reached).ready())).some((args) => args.includes('--remove-all')));
  assert.deepEqual([keysAt(reached), readdirSync(join(reached, 'locks'))], [[RIGHT], []]);
  const other = destination({ files: { 'locks/1': 'A' } });
  const known = {};
  await assert.rejects(own(`azure:acme:${other}`, { known }).ready(), { reason: 'restic' }, 'whether it is renewed is not known yet');
  known.locks.set('1', Date.now() - HOUR);
  assert.ok((await askedBy(() => own(`azure:acme:${other}`, { known }).ready())).some((args) => args.includes('--remove-all')));
  assert.deepEqual([keysAt(other), readdirSync(join(other, 'locks'))], [[RIGHT], []]);
});

test('leaves the wrong key while somebody still writes by it, whose lock is renewed, and says that the next backup tries again', async () => {
  for (const without of [false, true]) {
    const root = destination({ files: { 'locks/1': 'A', ...(without ? { 'no-times': '' } : { 'snapshots/a1': 'A' }) } });
    written(root, 'locks/1', 60_000);
    const known = {};
    const refused = { reason: 'restic', message: /the key 4faaaaaa, .*which opens nothing there now.*a lock written by it is still renewed.*Nothing there was changed, and the next backup tries again$/ };
    await assert.rejects(own(root, { known }).ready(), refused);
    // It renews its lock by another in its place.
    rmSync(join(root, 'locks/1'));
    writeFileSync(join(root, 'locks/2'), 'A');
    known.locks.set('1', Date.now() - HOUR);
    await assert.rejects(own(root, { known }).ready(), refused);
    assert.deepEqual([keysAt(root), readdirSync(join(root, 'locks')), readdirSync(join(root, 'snapshots'))], [[WRONG, RIGHT], ['2'], without ? [] : ['a1']]);
  }
});

// A key and what it wrote may be all that is left of a year of backups, whose configuration another
// restic replaced: put back, it reads them.
test('takes nothing away where what goes may be backups from before the keys were made, and says what it is and where to read what to do', async () => {
  const DAY = 24 * HOUR;
  const wrote = { 'locks/1': 'A', 'index/1': 'A', 'snapshots/a1': 'A' };
  const ways = {
    'the wrong key made a year before': [{ keys: [{ id: WRONG, master: 'A', ago: 360 * DAY }, { id: RIGHT, master: 'B' }], files: wrote }, /the key that opens the destination was made at another time, /],
    'the wrong key made after': [{ keys: [{ id: WRONG, master: 'A' }, { id: RIGHT, master: 'B', ago: 360 * DAY }], files: wrote }, /made at another time/],
    'a lock alone': [{ keys: [{ id: WRONG, master: 'A', ago: 360 * DAY }, { id: RIGHT, master: 'B' }], files: { 'locks/1': 'A' } }, /made at another time/],
    'many snapshots': [{ files: Object.fromEntries(['a1', 'a2', 'a3', 'a4'].map((id) => [`snapshots/${id}`, 'A'])) }, /more than 3 snapshots were written by it/],
    'a snapshot older than the keys': [{ files: { ...wrote, 'snapshots/a2': 'A' }, old: 'snapshots/a2' }, /older than the keys/],
    'a snapshot older than the later key alone': [{ keys: [{ id: WRONG, master: 'A', ago: HOUR + 1_200_000 }, { id: RIGHT, master: 'B' }], files: wrote, old: 'snapshots/a1', by: HOUR + 600_000 }, /older than the keys/],
    'a snapshot from days after': [{ keys: [{ id: WRONG, master: 'A', ago: 3 * DAY }, { id: RIGHT, master: 'B', ago: 3 * DAY }], files: { 'snapshots/a1': 'A' } }, /more than a day after the keys were made/],
    'an index older than the keys': [{ files: { 'index/1': 'A' }, old: 'index/1' }, /older than the keys/],
    'a storage that says no times': [{ files: { ...wrote, 'no-times': '' } }, /cannot be told/],
    'files that are not reached': [{ files: { 'snapshots/a1': 'A' }, at: 'azure:acme:' }, /cannot be told/],
  };
  for (const [which, [{ old, by = DAY, at = '', ...state }, why]] of Object.entries(ways)) {
    const root = destination(state);
    if (old) written(root, old, by);
    const before = contentsOf(root);
    const told = [];
    const known = { locks: new Map([['1', Date.now() - HOUR]]) };
    await assert.rejects(own(`${at}${root}`, { told, known }).ready(), ({ reason, message }) => {
      assert.equal(reason, 'foreign', `${which}: ${message}`);
      assert.match(message, why, which);
      assert.match(message, /the key 4faaaaaa, .*Nothing there was changed: compose\/README\.md says under Backing a site up /, which);
      return true;
    }, which);
    assert.deepEqual(contentsOf(root), before, which);
    assert.deepEqual(told, [], `${which}: said once, as the failure it is`);
  }
});

// The keys' time is their maker's, and a file's is the storage's, which may be a few minutes behind or
// tell whole seconds alone.
test('mends a destination on a storage whose clock is a few minutes behind', async () => {
  const root = destination({ files: { 'index/1': 'A', 'snapshots/a1': 'A' } });
  for (const path of ['index/1', 'snapshots/a1']) written(root, path, HOUR + 4 * 60_000);
  const told = [];
  assert.equal(await own(root, { told }).ready(), 'opened');
  assert.deepEqual([keysAt(root), told.map(({ lost, removed }) => lost ?? removed)], [[RIGHT], ['a1', true]]);
});

test('goes on by the right key beside one made at another time that keeps nothing from being read, and lets it stay', async () => {
  const root = destination({ keys: [{ id: WRONG, master: 'A', ago: 360 * 24 * HOUR }, { id: RIGHT, master: 'B' }], files: { 'snapshots/b2': 'B' } });
  const told = [];
  const restic = own(root, { told });
  assert.equal(await restic.ready(), 'opened');
  assert.deepEqual(await restic.snapshots(), []);
  assert.deepEqual(keysAt(root), [WRONG, RIGHT]);
  assert.match(told[0].stays, /made at another time/);
  assert.deepEqual([told.length, told[0].forGood], [1, true]);
});

test('leaves the wrong key where more was written by it while the rest was taken away', async () => {
  const root = destination({ files: { 'index/1': 'A', 'snapshots/a1': 'A', 'goes-on': '' } });
  const told = [];
  await own(root, { told }).ready();
  assert.deepEqual([keysAt(root), readdirSync(join(root, 'snapshots'))], [[WRONG, RIGHT], ['e5']]);
  assert.match(told.at(-1).stays, /more was written by it meanwhile/);
});

test('says of what the key that opens a destination cannot read, with no other key there, what it is', async () => {
  const root = destination({ keys: [{ id: RIGHT, master: 'B' }], files: { 'snapshots/a1': 'A' } });
  await assert.rejects(own(root).snapshots(), { reason: 'foreign', message: /ciphertext verification failed.*damaged, or was written by another key than the one that opens the destination/ });
});

// restic takes a hint two keys begin with for none, and says nothing of it.
test('finds the key that opens a destination whichever other key begins as it does, and reads by it with nothing changed', async () => {
  const alike = (id) => `${id.slice(0, 1)}${id[1] === '0' ? '1' : '0'}${id.slice(2)}`;
  const ways = {
    'the wrong one': [{ id: WRONG, master: 'A' }, { id: alike(WRONG), master: 'B' }],
    'the wrong one, further on': [{ id: WRONG, master: 'A' }, { id: `4fa${'b'.repeat(61)}`, master: 'B' }],
    'an owner\'s': [{ id: WRONG, master: 'A' }, { id: RIGHT, master: 'B' }, { id: alike(RIGHT), master: 'B', password: 'an owner\'s' }],
  };
  for (const [which, keys] of Object.entries(ways)) {
    const root = destination({ keys });
    // Where its keys can be listed, each is tried by its whole ID, and none is guessed at.
    const asked = await askedBy(async () => assert.deepEqual(await own(root).snapshots(), [], which));
    assert.ok(asked.length <= keys.length + 1, `${which}: ${asked.length} calls`);
    // Where they cannot be.
    assert.deepEqual(await own(`azure:acme:${root}`).snapshots(), [], `${which}, by guessing`);
    assert.deepEqual(keysAt(root), keys.map(({ id }) => id).sort());
  }
});

test('leaves a wrong key whose maker may not be done, one another works beside, one that cannot be taken away and one of two configurations, and goes on by the right one', async () => {
  const stays = async (root, repository = root) => {
    const told = [];
    const restic = own(repository, { told });
    assert.equal(await restic.ready(), 'opened');
    assert.deepEqual(keysAt(root), [WRONG, RIGHT]);
    rmSync(join(root, 'locked'), { force: true });
    assert.deepEqual(await restic.snapshots(), [], 'by the right key');
    return told.map(({ key, stays: why }) => [key, why]);
  };
  assert.deepEqual(await stays(destination({ keys: [{ id: WRONG, master: 'A', ago: 60_000 }, { id: RIGHT, master: 'B' }] })), [[WRONG, 'it is less than 30 minutes old, so that whoever made it may not be done']]);
  assert.deepEqual(await stays(destination({ files: { locked: '' } })), [[WRONG, 'another program works in the destination']]);
  assert.deepEqual(await stays(destination({ files: { 'append-only': '' } })), [[WRONG, 'Fatal: access denied']]);
  const twice = destination({ files: { twice: '' } });
  assert.deepEqual(await stays(twice, `rclone:place:${twice}`), [[WRONG, 'the destination holds two configurations, as a storage does that keeps two files of one name, so that either key may be the one that opens it']]);
  // One rclone reaches that holds one configuration is mended as any other.
  const once = destination();
  await own(`rclone:place:${once}`).ready();
  assert.deepEqual(keysAt(once), [RIGHT]);
});

test('goes on by the right key where what else the destination holds cannot be told', async () => {
  const root = destination({ files: { 'out-of-reach': '' } });
  const told = [];
  const restic = own(`rclone:place:${root}`, { told });
  assert.equal(await restic.ready(), 'opened');
  assert.deepEqual(told.map(({ key, stays }) => [key, stays]), [[WRONG, 'Failed to lsf: the storage does not answer']]);
  assert.deepEqual([keysAt(root), await restic.snapshots()], [[WRONG, RIGHT], []]);
});

test('takes away a key that opened the destination until another was made over it, in the same run', async () => {
  const NEWER = `e7${'d'.repeat(62)}`;
  const root = destination({ keys: [{ id: RIGHT, master: 'B' }, { id: OWNERS, master: 'B', password: 'an owner\'s' }] });
  const [known, told] = [{}, []];
  await own(root, { known, told }).ready();
  assert.deepEqual(told, []);
  writeFileSync(join(root, 'keys', NEWER), JSON.stringify({ password: 'the-backups-key', master: 'C', created: ago(HOUR) }));
  writeFileSync(join(root, 'order'), JSON.stringify([RIGHT, OWNERS, NEWER]));
  writeFileSync(join(root, 'config'), 'C');
  await own(root, { known, told }).ready();
  assert.deepEqual(told.map(({ key, removed }) => [key, removed]), [[RIGHT, true]]);
  assert.deepEqual(keysAt(root), [OWNERS, NEWER]);
});

test('says that nothing opens a destination, changes nothing there, and looks for a key no more often than each hour', async () => {
  const root = destination({ keys: [{ id: WRONG, master: 'A' }, { id: RIGHT, master: 'B' }, { id: OWNERS, master: 'C', password: 'an owner\'s' }], files: { config: 'C' } });
  const known = {};
  const shut = { reason: 'damaged', message: `none of its keys was found to open its configuration, not 4faaaaaa, which the backup's key opens, so nothing there can be read, and nothing there was changed: give the destination a new, empty place` };
  await assert.rejects(own(root, { known }).ready(), shut);
  const asked = await askedBy(() => assert.rejects(own(root, { known }).ready(), shut));
  assert.deepEqual(asked.map(plain), ['unlock']);
  assert.deepEqual(keysAt(root), [WRONG, RIGHT, OWNERS]);
});

// A key restic 0.20.0 wrote, for the passphrase below.
const MADE = '{"created":"2026-12-27T19:15:25.377077042Z","username":"node","hostname":"7a14f609dd8c","kdf":"scrypt","N":32768,"r":8,"p":8,"salt":"fAlCoBxvTFINLSch29q3GfnEU6gVw9cFHMHM+dMCRTVXvK8ncUcvwFLxsbnCfw99jxPv7rODDPmynJp4QpgsWw==","data":"B3TX8nJ7kBhHzun9/iDrCPyNnrlBJ8n7gFSTjGD57p2YE5qluxw6SVDKfEMeht5gThtM9/vqhXuzwqgOULTUHfsbA2qM99upur0QG6LifHYVi0xzZn9oC18k2kBmaavkwIi4FG8NmHNx87QGvzZUGGnf0oUh6DCGYxuF6NQVbbpUnX+aMkZATkIg9+kKmm880OnWXZpcsESa4G1VUrvuOw=="}';

test('tells whether a password opens a key as restic wrote it', async () => {
  assert.equal(await opensKey(MADE, 'correct horse battery staple'), true);
  assert.equal(await opensKey(MADE, 'correct horse battery stapler'), false);
  assert.equal(await opensKey('no key', 'correct horse battery staple'), false);
});

test('reaches a folder, an SFTP server, an S3 storage and a remote by rclone, by the access restic has, and says of the others that it does not', () => {
  const at = (repository, variables) => rcloneOf(repository, { variables, sshConfig: '/tmp/home/.ssh/config' });
  assert.deepEqual(at('/srv/backups/acme'), { root: '/srv/backups/acme', environment: {} });
  assert.deepEqual(at('rclone:drive:konzilo/acme'), { root: 'drive:konzilo/acme', environment: {} });
  const sftp = (ssh) => ({ RCLONE_CONFIG_PLACE_TYPE: 'sftp', RCLONE_CONFIG_PLACE_SSH: `ssh -F /tmp/home/.ssh/config ${ssh}`, RCLONE_CONFIG_PLACE_SHELL_TYPE: 'none' });
  assert.deepEqual(at('sftp:backup@example.org:/srv/acme'), { root: 'place:/srv/acme', environment: sftp('backup@example.org') });
  assert.deepEqual(at('sftp://backup@example.org:2222//srv/acme'), { root: 'place:/srv/acme', environment: sftp('-p 2222 backup@example.org') });
  const s3 = (endpoint, region) => ({ RCLONE_CONFIG_PLACE_TYPE: 's3', RCLONE_CONFIG_PLACE_PROVIDER: 'Other', RCLONE_CONFIG_PLACE_ENV_AUTH: 'true', RCLONE_CONFIG_PLACE_ENDPOINT: endpoint, RCLONE_CONFIG_PLACE_REGION: region });
  assert.deepEqual(at('s3:https://s3.eu-central-1.amazonaws.com/acme-backups/site/'), { root: 'place:acme-backups/site', environment: s3('https://s3.eu-central-1.amazonaws.com', 'eu-central-1') });
  assert.deepEqual(at('s3:s3.example.com/bucket', { AWS_DEFAULT_REGION: 'nbg1' }), { root: 'place:bucket', environment: s3('https://s3.example.com', 'nbg1') });
  for (const repository of ['azure:acme:/site', 'gs:acme-backups:/site', 'swift:acme:/site']) assert.equal(placeOf(repository, {}), null, repository);
});

test('reads and removes a REST server\'s files as restic\'s own protocol has them, by the user its access names', async () => {
  const asked = [];
  const held = { '/acme/keys/': JSON.stringify([{ name: 'k1', size: 4 }]), '/acme/keys/k1': 'a key', '/acme/snapshots/': '[]' };
  const server = createServer((question, answer) => {
    asked.push([question.method, question.url, question.headers.authorization]);
    answer.writeHead(question.url in held ? 200 : 404).end(held[question.url]);
  }).listen(0, '127.0.0.1');
  try {
    await new Promise((go) => server.on('listening', go));
    const place = placeOf(`rest:http://127.0.0.1:${server.address().port}/acme`, { variables: { RESTIC_REST_USERNAME: 'anna', RESTIC_REST_PASSWORD: 'secret' } });
    assert.deepEqual(await place.files(), ['keys/k1']);
    assert.deepEqual(await place.keys(), ['k1']);
    assert.equal((await place.times('snapshots')).size, 0, 'the protocol says of no file when it was written');
    assert.equal(await place.read('keys/k1'), 'a key');
    await place.remove('keys/k1');
    assert.deepEqual(asked.at(-1), ['DELETE', '/acme/keys/k1', `Basic ${Buffer.from('anna:secret').toString('base64')}`]);
  } finally {
    server.close();
  }
});

// A destination that holds the key above and nothing else, made `age` ms ago.
function keysAlone(age = HOUR) {
  const root = destination({ keys: [] });
  rmSync(join(root, 'config'));
  writeFileSync(join(root, 'keys', WRONG), JSON.stringify({ ...JSON.parse(MADE), created: new Date(Date.now() - age).toISOString() }));
  return root;
}
const PHRASE = join(folder, 'phrase');
writeFileSync(PHRASE, 'correct horse battery staple\n');

test('makes a destination anew that holds a key and nothing else, also where another run takes the same key away first', async () => {
  for (const taken of [false, true]) {
    const root = keysAlone();
    if (taken) writeFileSync(join(root, 'taken'), '');
    const told = [];
    assert.equal(await own(root, { key: PHRASE, onKeys: (one) => told.push({ ...one, made: existsSync(join(root, 'config')) }) }).ready(), 'made');
    assert.deepEqual(told.map(({ key, alone, made: there }) => [key, alone, there]), [[WRONG, true, true]], 'told once it is made');
    assert.deepEqual(keysAt(root), ['f'.repeat(64)]);
  }
});

// The keys may be there while the disk or the server that holds the rest is not.
test('leaves a key that is all a destination holds where the site has been backed up by it, or it was made more than a day ago', async () => {
  for (const [root, more, holds] of [[keysAlone(25 * HOUR), {}, /a key that was made more than a day ago/], [keysAlone(), { written: true }, /a key, and the site has been backed up there/]]) {
    const before = contentsOf(root);
    await assert.rejects(own(root, { key: PHRASE, ...more }).ready(), ({ reason, message }) => {
      assert.equal(reason, 'damaged');
      assert.match(message, holds);
      assert.match(message, /nothing there was changed: .*new, empty place/);
      return true;
    });
    assert.deepEqual(contentsOf(root), before);
  }
});

// Every list of processes shows a program's arguments, and restic starts rclone with the repository
// it is given.
test('hands neither restic nor rclone what a destination sets of its remote in what it calls them with, a password among it, but in the environment', async () => {
  const [alone, two] = [keysAlone(), destination()];
  rmSync(join(folder, 'reached'), { force: true });
  const at = (root) => `rclone::sftp,host=sftp.example.org,user=acme,pass=a-secret,override.user_agent=acme-agent:${root}`;
  assert.equal(await own(at(alone), { key: PHRASE }).ready(), 'made');
  assert.equal(await own(at(two)).ready(), 'opened');
  assert.deepEqual(keysAt(two), [RIGHT]);
  const reached = readFileSync(join(folder, 'reached'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual([...new Set(reached.filter(({ program }) => program === 'rclone').map(({ words }) => words[0]))].sort(), ['cat', 'deletefile', 'lsf']);
  for (const { program, words, pass, agent } of reached) {
    assert.ok(!words.some((word) => /a-secret|sftp\.example\.org|acme-agent/.test(word)), `${program} ${words.join(' ')}`);
    assert.equal(pass, 'a-secret');
    assert.equal(agent, 'acme-agent');
  }
});

test('gives up a destination restic finds keys in and nothing lists any of, in place of trying for ever', { timeout: 60_000 }, async () => {
  const root = destination({ keys: [] });
  rmSync(join(root, 'config'));
  writeFileSync(join(root, 'phantom'), '');
  await assert.rejects(own(root, { key: PHRASE }).ready(), { reason: 'restic', message: /repository already contains keys/ });
});
