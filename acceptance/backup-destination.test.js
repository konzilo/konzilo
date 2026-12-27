// What the backup makes of a destination left in each state it may be left in (ADR 0099), by restic
// itself, in the backup's own image: each state is made by restic (lib/destination-states.mjs), and
// the backup's own module then readies the destination and backs up there, with restic's check of
// what it holds. A wrong key goes, once another is proved to open the destination, with what it wrote
// that nothing reads; an owner's stays; one whose maker may not be done stays for now; where nothing
// opens the destination, or it holds more than keys and no configuration, nothing there is changed;
// one that holds keys alone is made anew, however restic reaches it; two that make one at once both
// use it; and a mending killed at any point leaves a destination that opens, and is done by the next.

import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { imagesOf, pins } from '../scripts/images.js';
import { takeTurn } from '../scripts/turn.js';
import { candidateOf } from './lib/candidate-images.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// The machine's one turn, before anything starts, where the run has none (scripts/turn.js).
await takeTurn();

// The backup's image, by a name of its own, which says what of the core it holds (ADR 0103).
const IMAGE = `konzilo-backup:destination-${process.pid}`;

// Each state is a container of its own, a few at a time.
describe('a backup destination, in each state it may be left in', { concurrency: 3 }, () => {
  // What the state `name` came to, as destination-states.mjs says it.
  const state = async (name) => {
    const { stdout } = await promisify(execFile)('docker', ['run', '--rm', '--network', 'none', '--volume', `${core}acceptance/lib:/states:ro`, IMAGE, 'node', '/states/destination-states.mjs', name]);
    return JSON.parse(stdout);
  };

  before(() => {
    // The run's candidate, where it has one, or else one built as Compose builds it.
    const candidate = candidateOf()?.images?.backup;
    if (candidate && spawnSync('docker', ['tag', candidate, IMAGE], { stdio: 'ignore' }).status === 0) return;
    const { dockerfile, args } = imagesOf(readFileSync(`${core}compose/compose.yaml`, 'utf8'), pins()).find(({ name }) => name === 'konzilo-backup');
    const built = spawnSync('docker', ['build', '--quiet', '--file', dockerfile, ...Object.entries(args).flatMap(([key, value]) => ['--build-arg', `${key}=${value}`]), '--tag', IMAGE, '.'], { cwd: core, encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
  }, { timeout: 1_200_000 });

  after(() => {
    spawnSync('docker', ['image', 'rm', IMAGE], { stdio: 'ignore' });
  });

  const BACKED_UP = { read: true, check: 'whole' };
  const TIMEOUT = { timeout: 300_000 };

  test('opens one restic tries a wrong key of first, taking that key away and what it wrote, and says which snapshots are lost', async () => {
    const { keys, lost, before: said, told, after: done } = await state('wrong first');
    assert.match(said, new RegExp(`config or key ${keys.wrong} is damaged: ciphertext verification failed`), 'as it was');
    assert.deepEqual(told.filter((one) => one.lost).map((one) => one.lost).sort(), lost.map((id) => id.slice(0, 8)));
    assert.equal(lost.length, 2);
    assert.deepEqual([told.at(-1).key, told.at(-1).removed, told.length], [keys.wrong, true, 3]);
    assert.deepEqual(done, { ...BACKED_UP, keys: [keys.right] });
  }, TIMEOUT);

  test('takes a wrong key away where backups went through, and touches no owner\'s, and a copy that lists its keys otherwise is read as it is', async () => {
    const { keys, copied, told, opened, snapshots, later, after: done, ownersOpens } = await state('right first');
    assert.deepEqual([copied.restored, copied.guessed, copied.keys], [1, 1, 3], 'read by the right key, nothing changed');
    assert.deepEqual([opened, snapshots], ['opened', 1]);
    assert.deepEqual(told.map(({ key, removed }) => [key, removed]), [[keys.wrong, true]]);
    assert.deepEqual(later, []);
    assert.deepEqual({ ...done, keys: done.keys.sort() }, { ...BACKED_UP, keys: [keys.right, keys.owners].sort() });
    assert.equal(ownersOpens, 0, 'the owner\'s own passphrase still opens it');
  }, TIMEOUT);

  test('leaves a wrong key that was made a moment ago, and backs up by the right one', async () => {
    const { wrong, right, told, after: done } = await state('just made');
    assert.deepEqual(told.map(({ key, stays }) => [key, stays]), [[wrong, 'it is less than 30 minutes old, so that whoever made it may not be done']]);
    assert.deepEqual({ ...done, keys: done.keys.sort() }, { ...BACKED_UP, keys: [wrong, right].sort() });
  }, TIMEOUT);

  test('says that nothing opens one whose configuration is damaged, and changes nothing there', async () => {
    const { first, again, same } = await state('none opens');
    assert.equal(first.reason, 'damaged');
    assert.match(first.message, /^none of its keys was found to open its configuration, .*nothing there was changed/);
    assert.deepEqual(again, first);
    assert.equal(same, true);
  }, TIMEOUT);

  test('makes one anew that holds keys alone, waits for one that is being made, and leaves one that holds anything else, or somebody else\'s key', async () => {
    const { left, told, after: done, refused, same, slow } = await state('keys alone');
    assert.deepEqual(told.map(({ key, alone }) => [key, alone]), [[left, true]]);
    assert.deepEqual({ ...done, keys: done.keys.length }, { ...BACKED_UP, keys: 1 });
    assert.ok(!done.keys.includes(left));
    assert.deepEqual(refused.map(({ reason }) => reason), ['damaged', 'damaged']);
    assert.match(refused[0].message, /a file beside its keys, so nothing there was changed/);
    assert.match(refused[1].message, /a key, [0-9a-f]{8}, that the backup's key does not open, so nothing there was changed/);
    assert.equal(same, true);
    assert.deepEqual([slow.ready, slow.waited.length, slow.waited[0].making, slow.keys], ['made', 1, true, 1]);
  }, TIMEOUT);

  test('makes one anew over REST, S3, SFTP and rclone alike, and asks one with one key for one listing of its keys more than its calls open it', async () => {
    const { made, calls, keysListed } = await state('each kind');
    const anew = { ...BACKED_UP, keys: 1, anew: true };
    assert.deepEqual(made, { rest: anew, s3: anew, sftp: anew, rclone: anew, ownRemote: anew });
    assert.deepEqual(calls, ['unlock', 'list', 'backup', 'forget', 'snapshots']);
    assert.equal(keysListed, calls.length + 1);
  }, TIMEOUT);

  test('keeps a purge\'s note until no archive is older than it, by one listing of both', async () => {
    assert.deepEqual(await state('purges'), { none: 1, kept: ['p-2'], archives: 1 });
  }, TIMEOUT);

  test('uses one that two sites made at once, or that a killed run\'s restic went on to make, from both', async () => {
    const { came, read, keys, killed } = await state('made at once');
    assert.deepEqual([came, read, keys], [['made', 'made'], [1, 1], 2]);
    assert.deepEqual(killed, { ...BACKED_UP, ready: 'made', keys: 2 });
  }, TIMEOUT);

  test('leaves one that opens wherever the mending is killed, which the next backup finishes', async () => {
    const stops = await state('stopped');
    assert.ok(stops.length > 8, `${stops.length} stops`);
    for (const [at, { killed, ...stop }] of stops.entries()) {
      assert.equal(killed, at < stops.length - 1);
      assert.deepEqual(stop, { ...BACKED_UP, opens: true, keys: true }, `killed after ${at + 1} calls`);
    }
  }, TIMEOUT);
});
