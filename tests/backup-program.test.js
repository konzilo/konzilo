// The backup's program (ADR 0099), with restic and the collection stood in for: it warns at its
// start where the site has no destination, wakes at each destination's time, sends the archive and
// lets go of what the level no longer keeps, says how each destination stands, a failure by its
// reason, tries again a backup a purge held back, and sends each purge made to each destination's
// record of purges.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CollectRefusal } from '../src/backup/collect.js';
import { backupDestinations } from '../src/backup/destinations.js';
import { diagnostic } from '../src/backup/diagnostics.js';
import { backupProgram, NO_DESTINATION } from '../src/backup/program.js';
import { ResticFailure } from '../src/backup/restic.js';
import { backupShown } from '../src/service/backup-shown.js';
import { failingChecks } from '../src/service/status-address.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-backup-program-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

// A destination as restic would hold it, in memory: its snapshots, its record of purges, a purge
// each, and what it was asked; `keys`: what it tells of its keys as it is first looked at.
function standIn({ fails = null, sending = () => {}, keys = [] } = {}) {
  const held = { snapshots: [], purges: [], forgot: [], asked: [], onKeys: () => {} };
  const look = async () => {
    if (fails) throw fails;
    for (const told of keys.splice(0)) held.onKeys(told);
  };
  return {
    held,
    async look() {
      held.asked.push('look');
      await look();
      return held.snapshots.length > 0;
    },
    async ready() {
      held.asked.push('ready');
      await look();
      return 'opened';
    },
    async send(file, { time }) {
      sending();
      held.snapshots.push({ id: `s${held.snapshots.length + 1}`, time: new Date(time).toISOString(), file });
      return { snapshot: held.snapshots.at(-1).id, added: 100 };
    },
    async forget(keep) {
      held.forgot.push(keep);
    },
    snapshots: async () => held.snapshots,
    async notePurge(purge) {
      if (!held.purges.some(({ id }) => id === purge.id)) held.purges.push(purge);
    },
    async forgetPurges(since) {
      if (held.snapshots.length === 0) return;
      const before = Math.min(Date.parse(held.snapshots[0].time), since()?.valueOf() ?? Infinity);
      held.purges = held.purges.filter(({ done }) => Math.floor(Date.parse(done) / 1000) >= Math.floor(before / 1000));
    },
  };
}

// The program over `environment`'s destinations, its time `clock.now`, `at` as it is made, which each
// sleep moves on.
function programOver(environment, { restic, archive, made = join(folder, `made-${Math.random()}`), rounds = 10, recall = () => null, updating = () => false, keepsEach = () => false, at = '2026-12-17T02:58:00Z' } = {}) {
  const { destinations, refusals } = backupDestinations({ KONZILO_BACKUP_KEY_FILE: '/run/secrets/backup-key', ...environment });
  const clock = { now: Date.parse(at) };
  const said = [];
  const states = [];
  let left = rounds;
  const program = backupProgram({
    destinations,
    refusals,
    timeZone: 'UTC',
    archive: archive ?? (async () => ({ file: '/backup-work/acme.konzilo', at: new Date(clock.now), done: async () => said.push('archive taken away') })),
    resticFor(destination, { onKeys, written }) {
      Object.assign(restic[destination.number].held, { onKeys, written });
      return restic[destination.number];
    },
    handedOver: made,
    writeState: (state) => states.push(state),
    recall,
    updating,
    keepsEach,
    now: () => new Date(clock.now),
    async sleep(ms) {
      clock.now += ms;
    },
    going: () => (left -= 1) >= 0,
    log: (line) => said.push(line),
    warn: (line) => said.push(line),
  });
  return { program, clock, said, states, made };
}

test('warns at its start where the site has no destination, and backs nothing up', async () => {
  const { program, said, states } = programOver({}, { restic: {}, rounds: 2, archive: async () => assert.fail('no archive') });
  await program.run();
  assert.equal(said[0], NO_DESTINATION);
  assert.deepEqual(states[0].destinations, []);
});

test('wakes at a destination\'s time, sends the archive, lets go of what its level no longer keeps, and says so', async () => {
  const restic = { 1: standIn(), 2: standIn() };
  const { program, said, states } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b', KONZILO_BACKUP_2_LEVEL: 'extended' }, { restic, rounds: 4 });
  await program.run();
  assert.deepEqual(restic[1].held.snapshots.map(({ id }) => id), ['s1'], 'the basic level, each night at three');
  assert.deepEqual(restic[2].held.snapshots.map(({ id }) => id), ['s1'], 'the extended level, each hour');
  assert.deepEqual(restic[1].held.forgot, [{ daily: 7 }]);
  assert.deepEqual(restic[2].held.forgot, [{ hourly: 48, daily: 30, weekly: 8, monthly: 6 }]);
  assert.equal(said.filter((line) => line === 'archive taken away').length, 1, 'one archive for both, as both were due at three');
  const last = states.at(-1).destinations;
  assert.equal(last[0].last.snapshot, 's1');
  assert.equal(last[0].failing, null);
  assert.equal(last[0].next, '2026-12-18T03:00:00.000Z');
  assert.equal(last[1].next, '2026-12-17T04:00:00.000Z');
});

// The one an update took is what the site is brought back from, and a backup at its time the same day
// would let it go.
test('lets go of no snapshot while an update that took one has not ended, and says so, and of those the level no longer keeps once it has', async () => {
  const restic = { 1: standIn() };
  let unended = true;
  const { program, said } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic, rounds: 4, keepsEach: () => unended });
  await program.run();
  assert.deepEqual(restic[1].held.snapshots.map(({ id }) => id), ['s1']);
  assert.deepEqual(restic[1].held.forgot, []);
  assert.equal(said.filter((line) => line.includes('every snapshot stays, since an update of the site has not ended')).length, 1, said.join('\n'));
  unended = false;
  await program.now();
  assert.deepEqual(restic[1].held.forgot, [{ daily: 7 }]);
});

// An update's, taken just before the restore of an earlier snapshot of the same day, would let that go.
test('lets go of no snapshot in a backup asked to keep each, and of those the level no longer keeps in the next at its time', async () => {
  const restic = { 1: standIn() };
  const { program } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic, rounds: 4 });
  await program.now(undefined, { keep: true });
  assert.deepEqual(restic[1].held.snapshots.map(({ id }) => id), ['s1']);
  assert.deepEqual(restic[1].held.forgot, []);
  await program.run();
  assert.deepEqual(restic[1].held.snapshots.map(({ id }) => id), ['s1', 's2']);
  assert.deepEqual(restic[1].held.forgot, [{ daily: 7 }]);
  await program.now();
  assert.deepEqual(restic[1].held.forgot, [{ daily: 7 }, { daily: 7 }], 'one asked for by hand');
});

test('says a destination failed, by its reason, while the others are backed up', async () => {
  const restic = { 1: standIn({ fails: new ResticFailure('key', 'Fatal: wrong password or no key found') }), 2: standIn() };
  const { program, said, states } = programOver({ KONZILO_BACKUP_1: 'sftp:b@example.org:/a', KONZILO_BACKUP_2: 's3:s3.example.com/b', KONZILO_BACKUP_SSH_KEY_FILE: '/k', KONZILO_BACKUP_KNOWN_HOSTS_FILE: '/h' }, { restic, rounds: 4 });
  await program.run();
  const [first, second] = states.at(-1).destinations;
  assert.equal(first.failing.reason, 'key');
  assert.equal(first.destination, 'sftp:b@example.org:/a');
  assert.equal(second.failing, null);
  assert.ok(said.some((line) => /^warning: the backup to KONZILO_BACKUP_1, sftp:b@example\.org:\/a, failed: Fatal: wrong password/.test(line)));
});

test('calls what broke in its own code an error, its stack beside it, and what restic said a warning alone', async () => {
  const broken = standIn();
  broken.forget = async () => {
    throw new TypeError('keep is not iterable');
  };
  const restic = { 1: broken, 2: standIn({ fails: new ResticFailure('unreachable', 'dial tcp: i/o timeout') }) };
  const { program, said } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b' }, { restic, rounds: 4 });
  await program.run();
  assert.ok(said.some((line) => /^error: TypeError: keep is not iterable\n {4}at /.test(line)), said.join('\n'));
  assert.ok(!said.some((line) => /^warning: TypeError/.test(line)));
  assert.equal(said.filter((line) => /^error: /.test(line)).length, 1, 'restic\'s failure no error');
});

test('writes every line of a diagnostic after the program\'s name, as GNU writes one, a message of several lines too', () => {
  assert.equal(diagnostic('warning: the backup to KONZILO_BACKUP_1 failed: Fatal: unable to open\nconfig file: no such file'), 'konzilo-backup: warning: the backup to KONZILO_BACKUP_1 failed: Fatal: unable to open\nkonzilo-backup: config file: no such file\n');
  assert.equal(diagnostic('held'), 'konzilo-backup: held\n');
});

// A wrong key, as restic.js tells of one, made at three in the morning of the first of December.
const WRONG = { key: '4f3a21bc'.repeat(8), created: Date.parse('2026-12-01T03:00:01Z') };

test('looks at the destinations side by side as it starts, so that one out of reach holds up no other', async () => {
  const { destinations } = backupDestinations({ KONZILO_BACKUP_KEY_FILE: '/run/secrets/backup-key', KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b' });
  const looked = [];
  let answer;
  const answered = new Promise((go) => (answer = go));
  let rounds = 0;
  await backupProgram({
    destinations,
    timeZone: 'UTC',
    // The first answers only once the second has been looked at.
    resticFor: ({ number }) => ({ async look() {
      looked.push(number);
      if (number === 1) await answered;
      else answer();
      return true;
    } }),
    handedOver: join(folder, 'none'),
    writeState: () => {},
    now: () => new Date('2026-12-17T02:00:00Z'),
    sleep: async () => {},
    going: () => (rounds += 1) <= 1,
    log: () => {},
    warn: () => {},
  }).run();
  assert.deepEqual(looked, [1, 2]);
});

test('looks at each destination as it starts, and says of a wrong key it takes away what was lost with it, in its log, in the state and to an Admin for a week', async () => {
  const restic = { 1: standIn({ keys: [{ ...WRONG, lost: 'a1b2c3d4' }, { ...WRONG, lost: 'b2c3d4e5' }, { ...WRONG, removed: true }] }), 2: standIn() };
  const { program, said, states } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b' }, { restic, rounds: 0 });
  await program.run();
  assert.deepEqual([restic[1].held.asked, restic[2].held.asked], [['look'], ['look']]);
  assert.deepEqual(said.slice(2), [
    'warning: at KONZILO_BACKUP_1, s3:s3.example.com/a, the snapshot a1b2c3d4 goes: it was written by the key 4f3a21bc, made at 2026-12-01T03:00:01Z as two made the destination at once, and nothing can read it. It is a backup, or the note of a purge, of about that time. If the site made a purge then, a restore of a backup from before it does not make that purge again, so make it by hand after such a restore',
    'warning: at KONZILO_BACKUP_1, s3:s3.example.com/a, the snapshot b2c3d4e5 goes: it was written by the key 4f3a21bc, made at 2026-12-01T03:00:01Z as two made the destination at once, and nothing can read it. It is a backup, or the note of a purge, of about that time. If the site made a purge then, a restore of a backup from before it does not make that purge again, so make it by hand after such a restore',
    'mended the destination KONZILO_BACKUP_1, s3:s3.example.com/a: it held the key 4f3a21bc, made at 2026-12-01T03:00:01Z as two made the destination at once, which opened nothing there and could keep any backup from being made or read. That key is gone, and another opens the destination',
  ]);
  const state = states.at(-1);
  assert.deepEqual(state.destinations.map(({ mended }) => mended), [{ at: '2026-12-17T02:58:00.000Z', key: WRONG.key, lost: 2, done: true }, null]);
  const shownAt = (at) => backupShown(state, new Date(at)).mended;
  assert.deepEqual(shownAt('2026-12-24T02:57:00Z'), [{ setting: 'KONZILO_BACKUP_1', destination: 's3:s3.example.com/a', at: '2026-12-17T02:58:00.000Z', lost: 2 }]);
  assert.deepEqual(shownAt('2026-12-24T02:59:00Z'), []);

  // Remembered across a restart, and none of the site's checks fails for it.
  const again = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b' }, { restic: { 1: standIn(), 2: standIn() }, rounds: 4, recall: () => state });
  await again.program.run();
  assert.deepEqual(again.states.at(-1).destinations[0].mended, state.destinations[0].mended);
  assert.deepEqual(saidOf([state]).flatMap(({ says }) => says), []);
});

test('tells an Admin that a destination was mended once the wrong key is gone, and not while only what it wrote is, with what was lost in both tries', async () => {
  const one = { KONZILO_BACKUP_1: 's3:s3.example.com/a' };
  const halfway = programOver(one, { restic: { 1: standIn({ keys: [{ ...WRONG, lost: 'a1b2c3d4' }, { ...WRONG, stays: 'another program works in the destination' }] }) }, rounds: 0 });
  await halfway.program.run();
  const state = halfway.states.at(-1);
  assert.deepEqual(state.destinations[0].mended, { at: '2026-12-17T02:58:00.000Z', key: WRONG.key, lost: 1, done: false });
  assert.deepEqual(backupShown(state, new Date('2026-12-17T03:00:00Z')).mended, []);
  const then = programOver(one, { restic: { 1: standIn({ keys: [{ ...WRONG, lost: 'b2c3d4e5' }, { ...WRONG, removed: true }] }) }, rounds: 0, recall: () => state });
  await then.program.run();
  assert.deepEqual(backupShown(then.states.at(-1), new Date('2026-12-17T03:00:00Z')).mended.map(({ lost }) => lost), [2]);
});

test('says why a wrong key stays for now, and that a destination that held keys alone is made anew', async () => {
  const restic = { 1: standIn({ keys: [{ ...WRONG, stays: 'another program works in the destination' }] }), 2: standIn({ keys: [{ ...WRONG, alone: true }] }) };
  const { program, said, states } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b' }, { restic, rounds: 0 });
  await program.run();
  assert.deepEqual(said.slice(2), [
    'warning: the destination KONZILO_BACKUP_1, s3:s3.example.com/a, holds the key 4f3a21bc, made at 2026-12-01T03:00:01Z, which opens nothing there. It stays for now: another program works in the destination. Backups go on by the key that opens the destination, and the next one tries again to take the other away',
    'mended the destination KONZILO_BACKUP_2, s3:s3.example.com/b: it held the key 4f3a21bc, made at 2026-12-01T03:00:01Z, and nothing else, as a backup leaves it that is stopped while it makes the destination, and is made anew',
  ]);
  assert.deepEqual(states.at(-1).destinations.map(({ mended }) => mended), [null, { at: '2026-12-17T02:58:00.000Z', key: WRONG.key, lost: 0, done: true }]);
  // One that may read backups from before stays for as long as nobody takes it away.
  const kept = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic: { 1: standIn({ keys: [{ ...WRONG, stays: 'more than 3 snapshots were written by it', forGood: true }] }) }, rounds: 0 });
  await kept.program.run();
  assert.equal(kept.said.at(-1), 'warning: the destination KONZILO_BACKUP_1, s3:s3.example.com/a, holds the key 4f3a21bc, made at 2026-12-01T03:00:01Z, which opens nothing there. It stays: more than 3 snapshots were written by it. Backups go on by the key that opens the destination');
});

test('names a destination by its remote and path alone, in its log, in its state and to an Admin, also one an earlier release named whole', async () => {
  const one = { KONZILO_BACKUP_1: 'rclone::sftp,host=sftp.example.org,user=acme,pass=a-secret:site' };
  const failed = { at: '2026-12-16T03:00:04.000Z', reason: 'restic' };
  const last = { at: '2026-12-15T03:00:04.000Z', snapshot: 'a1b2c3d4', added: 100 };
  const told = { number: 1, times: ['03:00'], since: '2026-12-01T00:00:00.000Z', last, failing: { ...failed, message: 'Failed to create file system for ":sftp,host=sftp.example.org,user=acme,pass=a-secret:site"' } };
  const { program, said, states } = programOver(one, { restic: { 1: standIn({ fails: new ResticFailure('unreachable', 'dial tcp: i/o timeout'), keys: [] }) }, rounds: 4, recall: () => ({ destinations: [{ ...told, destination: one.KONZILO_BACKUP_1 }] }) });
  await program.run();
  assert.ok(said.some((line) => line.startsWith('warning: the backup to KONZILO_BACKUP_1, rclone::sftp:site, failed: ')));
  assert.deepEqual([states[0].destinations[0].destination, states[0].destinations[0].last, states[0].destinations[0].failing.at], ['rclone::sftp:site', last, failed.at], 'what the earlier release knew of it');
  for (const shown of [said, states, states.map((state) => backupShown(state))]) assert.doesNotMatch(JSON.stringify(shown), /a-secret|user=acme/);
});

test('tells restic whether the site has been backed up at a destination before', async () => {
  const restic = { 1: standIn() };
  const { program } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic, rounds: 0 });
  await program.run();
  assert.equal(restic[1].held.written, false);
  await program.now();
  await program.now();
  assert.equal(restic[1].held.written, true);
});

test('says as it starts that nothing opens a destination, and goes by its times all the same, while one it cannot reach then has not failed', async () => {
  const shut = new ResticFailure('damaged', 'none of its keys was found to open its configuration');
  const restic = { 1: standIn({ fails: shut }), 2: standIn({ fails: new ResticFailure('unreachable', 'dial tcp: i/o timeout') }) };
  const { program, said, states } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b' }, { restic, rounds: 0 });
  await program.run();
  assert.deepEqual(said.slice(2), [
    'warning: the destination KONZILO_BACKUP_1, s3:s3.example.com/a, could not be looked at as the backup started: none of its keys was found to open its configuration',
    'warning: the destination KONZILO_BACKUP_2, s3:s3.example.com/b, could not be looked at as the backup started: dial tcp: i/o timeout',
  ]);
  const [first, second] = states.at(-1).destinations;
  assert.deepEqual(first.failing, { at: '2026-12-17T02:58:00.000Z', reason: 'damaged', message: shut.message, untried: true });
  assert.deepEqual([first.due, first.next], ['2026-12-17T03:00:00.000Z', '2026-12-17T03:00:00.000Z']);
  assert.equal(second.failing, null);

  // One that failed before says why it does now, since when it did.
  const failing = { at: '2026-12-16T03:00:04.000Z', reason: 'restic', message: 'Fatal: config or key is damaged' };
  const recall = () => ({ destinations: [{ ...first, failing }] });
  const later = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic: { 1: standIn({ fails: shut }) }, rounds: 0, recall });
  await later.program.run();
  assert.deepEqual(later.states.at(-1).destinations[0].failing, { ...failing, reason: 'damaged', message: shut.message });

  // And so of one whose configuration was replaced.
  const replaced = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic: { 1: standIn({ fails: new ResticFailure('foreign', 'it holds the key 4f3a21bc') }) }, rounds: 0 });
  await replaced.program.run();
  assert.deepEqual(replaced.states.at(-1).destinations[0].failing.reason, 'foreign');
});

test('tries again in a few minutes a backup a purge held back, saying meanwhile that it waits, and telling an Admin', async () => {
  let refused = true;
  const restic = { 1: standIn() };
  const archive = async () => {
    if (refused) {
      refused = false;
      throw new CollectRefusal('purge', 'the purge of a passage runs');
    }
    return { file: '/backup-work/acme.konzilo', at: new Date(), done: async () => {} };
  };
  const { program, states } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic, archive, rounds: 12 });
  await program.run();
  const waits = states.find((state) => state.destinations[0].waiting);
  assert.deepEqual(waits.destinations[0].waiting, { at: '2026-12-17T03:00:00.000Z', reason: 'purge', message: 'the purge of a passage runs' });
  assert.equal(waits.destinations[0].failing, null);
  assert.deepEqual(backupShown(waits).failing.map(({ setting, reason }) => [setting, reason]), [['KONZILO_BACKUP_1', 'purge']]);
  assert.equal(waits.destinations[0].next, '2026-12-17T03:05:00.000Z');
  assert.equal(restic[1].held.snapshots.length, 1, 'made at the next try');
  assert.deepEqual([states.at(-1).destinations[0].failing, states.at(-1).destinations[0].waiting], [null, null]);
});

test('sends each purge made to every destination\'s record of purges, and takes it away once each has it', async () => {
  const made = join(folder, 'made');
  mkdirSync(made);
  const purge = { id: 'p-1', at: '2026-12-17T01:00:00Z', done: '2026-12-17T01:02:00Z', by: { login: 'anna', name: 'Anna' }, request: { passage: 'Ebba Svensson' } };
  writeFileSync(join(made, 'p-1.json'), JSON.stringify(purge));
  const restic = { 1: standIn(), 2: standIn({ fails: new ResticFailure('unreachable', 'dial tcp: i/o timeout') }) };
  const { program } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b' }, { restic, made, rounds: 1 });
  await program.run();
  assert.deepEqual(restic[1].held.purges.map(({ id, request }) => ({ id, request })), [{ id: 'p-1', request: { passage: 'Ebba Svensson' } }]);
  assert.ok(existsSync(join(made, 'p-1.json')), 'kept until the other destination has it too');

  const none = join(folder, 'made-none');
  mkdirSync(none);
  writeFileSync(join(none, 'p-1.json'), JSON.stringify(purge));
  await programOver({}, { restic: {}, made: none, rounds: 1 }).program.run();
  assert.equal(existsSync(join(none, 'p-1.json')), false, 'with no destination, nothing keeps it');
});

test('dates each destination\'s snapshot by when the parts were collected, so that a purge made before a later send stays in its record', async () => {
  // The first send takes ten minutes, and a purge is made meanwhile, which the second destination's
  // record holds by the time its own send ends.
  let clock;
  const purge = { id: 'p-9', at: '2026-12-17T03:04:00Z', done: '2026-12-17T03:05:00Z', by: { login: 'anna', name: 'Anna' }, request: { passage: 'Ebba Svensson' } };
  const restic = {
    1: standIn({ sending: () => (clock.now += 10 * 60_000) }),
    2: standIn(),
  };
  restic[2].held.purges = [purge];
  const over = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b' }, { restic, rounds: 4 });
  clock = over.clock;
  await over.program.run();
  assert.deepEqual(restic[2].held.snapshots.map(({ time }) => time), ['2026-12-17T03:00:00.000Z'], 'when the parts were collected, not when restic began');
  assert.deepEqual(restic[2].held.purges.map(({ id }) => id), ['p-9'], 'the snapshot holds what the purge took');
});

test('remembers a failed backup across a restart, warning at its start and telling the editor until a backup there succeeds', async () => {
  const failing = { at: '2026-12-16T03:00:04.000Z', reason: 'unreachable', message: 'dial tcp: i/o timeout' };
  const remembered = {
    at: '2026-12-16T03:00:05.000Z',
    destinations: [
      { number: 1, destination: 's3:s3.example.com/a', level: 'basic', next: '2026-12-17T03:00:00.000Z', last: { at: '2026-12-15T03:00:00.000Z', snapshot: 's0', added: 9 }, failing },
      { number: 2, destination: 's3:s3.example.com/old', level: 'basic', next: null, last: null, failing },
    ],
  };
  const restic = { 1: standIn(), 2: standIn() };
  const { program, said, states } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b' }, { restic, rounds: 4, recall: () => remembered });
  await program.run();
  assert.ok(said.includes('warning: the last backup to KONZILO_BACKUP_1, s3:s3.example.com/a, failed at 2026-12-16T03:00:04Z, and the next is at 2026-12-17T03:00:00Z: dial tcp: i/o timeout'), said.join('\n'));
  assert.ok(!said.some((line) => /KONZILO_BACKUP_2, s3:s3\.example\.com\/b, failed/.test(line)), 'a destination changed since is another');
  assert.deepEqual(states[0].destinations[0].failing, failing, 'told in the editor from the start');
  assert.deepEqual(states[0].destinations[0].last, remembered.destinations[0].last);
  assert.equal(states[0].destinations[1].failing, null);
  assert.equal(states.at(-1).destinations[0].failing, null, 'until a backup there succeeds');
});

// By `due`, the site's status address tells a backup overdue, though the program that was to make it
// is gone or has started again since (service/status-address.js).
test('says when the backup after the last one is due, a time that passed while the program did not run among them, and that one runs while it does', async () => {
  const due = (states, at) => states.at(at).destinations.map((one) => one.due);
  const restic = { 1: standIn() };
  const first = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic, rounds: 4 });
  await first.program.run();
  assert.deepEqual(due(first.states, 0), ['2026-12-17T03:00:00.000Z'], 'the first time after it was first told of the destination');
  const [running] = first.states.find(({ destinations }) => destinations[0].trying).destinations;
  assert.deepEqual([running.trying, running.due], ['2026-12-17T03:00:00.000Z', '2026-12-17T03:00:00.000Z']);
  assert.deepEqual([first.states.at(-1).destinations[0].trying, ...due(first.states, -1)], [null, '2026-12-18T03:00:00.000Z']);

  // Started again two nights on, having missed one, and never having made one at the second.
  const missed = structuredClone(first.states.at(-1));
  missed.destinations.push({ ...structuredClone(first.states[0].destinations[0]), number: 2, destination: 's3:s3.example.com/b' });
  const later = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b' }, { restic: { 1: standIn(), 2: standIn() }, rounds: 0, recall: () => missed, at: '2026-12-19T09:00:00Z' });
  await later.program.run();
  assert.deepEqual(due(later.states, -1), ['2026-12-18T03:00:00.000Z', '2026-12-17T03:00:00.000Z']);
});

test('counts a destination\'s times anew where its level\'s times have changed, and keeps a backup that only waits due when it was', async () => {
  const before = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic: { 1: standIn() }, rounds: 4 });
  await before.program.run();
  const hourly = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_1_LEVEL: 'extended' }, { restic: { 1: standIn() }, rounds: 0, recall: () => before.states.at(-1), at: '2026-12-17T14:30:00Z' });
  await hourly.program.run();
  assert.equal(hourly.states.at(-1).destinations[0].due, '2026-12-17T15:00:00.000Z');

  const states = async (reason, field) => {
    const archive = async () => {
      throw new CollectRefusal(reason, 'not now');
    };
    const { program, states: said } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic: { 1: standIn() }, archive, rounds: 8 });
    await program.run();
    assert.equal(said.at(-1).destinations[0][field].reason, reason);
    return said.at(-1).destinations[0].due;
  };
  assert.equal(await states('building', 'waiting'), '2026-12-17T03:00:00.000Z');
  assert.equal(await states('held', 'failing'), '2026-12-18T03:00:00.000Z', 'one that was tried and failed');
});

// What the status address says of the backup in each state the program writes (ADR 0003), each at
// the moment it was written, from the first in which it says anything.
const saidOf = (states) => {
  const builds = { released: true, last: null, asked: null, building: null, held: null, started: null, limit: 600_000 };
  const each = states.map((state) => ({ at: state.at, says: failingChecks({ now: Date.parse(state.at), builds, programs: {}, backup: state }) }));
  return each.slice(each.findIndex(({ says }) => says.length > 0));
};
// A collection that a build that runs keeps waiting until `clock.now` is past `until`.
const waitsUntil = (until, clock) => async () => {
  if (clock().now < Date.parse(until)) throw new CollectRefusal('building', 'a build runs');
  return { file: '/backup-work/acme.konzilo', at: new Date(clock().now), done: async () => {} };
};

test('keeps a failure until a backup there succeeds, though the next night\'s has to wait for a build first', async () => {
  let clock = null;
  const destination = standIn();
  const ready = destination.ready;
  // It cannot be reached for two nights, and each try takes ten minutes to find so.
  destination.ready = async () => {
    clock.now += 10 * 60_000;
    if (clock.now < Date.parse('2026-12-18T12:00:00Z')) throw new ResticFailure('unreachable', 'dial tcp: i/o timeout');
    return ready();
  };
  const waits = waitsUntil('2026-12-18T04:10:00Z', () => clock);
  const archive = async () => (clock.now < Date.parse('2026-12-18T00:00:00Z') ? { file: '/backup-work/acme.konzilo', at: new Date(clock.now), done: async () => {} } : waits());
  const over = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic: { 1: destination }, archive, rounds: 3200 });
  clock = over.clock;
  await over.program.run();

  const said = saidOf(over.states);
  assert.ok(over.states.some((state) => state.destinations[0].waiting && state.destinations[0].failing), 'the wait beside the failure');
  const success = over.states.findIndex((state) => state.destinations[0].last !== null);
  assert.equal(over.states[success].at, '2026-12-19T03:10:00.000Z');
  const before = said.filter(({ at }) => at < over.states[success].at);
  assert.equal(before[0].at, '2026-12-17T03:10:00.000Z');
  assert.deepEqual(before.filter(({ says }) => !says.includes('backup-failed')), [], 'never in between');
  assert.deepEqual(said.find(({ at }) => at === over.states[success].at).says, []);
});

test('says without a break that a backup is late from an hour after its time, however often it is tried, until it is made', async () => {
  let clock = null;
  const over = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic: { 1: standIn() }, archive: async () => waitsUntil('2026-12-17T05:00:00Z', () => clock)(), rounds: 200 });
  clock = over.clock;
  await over.program.run();
  const said = saidOf(over.states);
  const late = said.filter(({ at }) => at < '2026-12-17T05:00:00.000Z');
  assert.ok(late.length > 10);
  assert.ok(late[0].at <= '2026-12-17T04:06:00.000Z', late[0].at);
  assert.deepEqual(late.filter(({ says }) => String(says) !== 'backup-late'), []);
  assert.deepEqual(said.at(-1).says, []);
});

test('tells whoever asked for a backup now that it only waited, as one that did not go through', async () => {
  const archive = async () => {
    throw new CollectRefusal('busy', 'an export runs');
  };
  const { program, states } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic: { 1: standIn() }, archive });
  const { destinations: [asked] } = await program.now();
  assert.equal(asked.failing.message, 'an export runs');
  assert.deepEqual([states.at(-1).destinations[0].failing, states.at(-1).destinations[0].waiting.reason], [null, 'busy'], 'and no failure in the state');
});

test('takes a wait an earlier release wrote down as a failure for the wait it was', async () => {
  const waiting = { at: '2026-12-17T03:00:00.000Z', reason: 'purge', message: 'a purge runs' };
  const { program, states } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic: { 1: standIn() }, rounds: 0, at: '2026-12-17T03:02:00Z', recall: () => ({ destinations: [{ number: 1, destination: 's3:s3.example.com/a', level: 'basic', next: null, last: null, failing: waiting }] }) });
  await program.run();
  assert.deepEqual([states[0].destinations[0].failing, states[0].destinations[0].waiting], [null, waiting]);
});

test('says a program that cannot start as a failure at each destination, its last backup kept', async () => {
  const last = { at: '2026-12-16T03:00:00.000Z', snapshot: 's0', added: 9 };
  const { program, states } = programOver({ KONZILO_BACKUP_1: 'sftp:b@example.org:/a', KONZILO_BACKUP_2: 's3:s3.example.com/b', KONZILO_BACKUP_SSH_KEY_FILE: '/run/secrets/backup-ssh-key', KONZILO_BACKUP_KNOWN_HOSTS_FILE: '/run/secrets/backup-known-hosts' }, { restic: {}, recall: () => ({ destinations: [{ number: 1, destination: 'sftp:b@example.org:/a', level: 'basic', last, failing: null }] }) });
  program.cannotStart(new Error('/run/secrets/backup-ssh-key: Permission denied'));
  assert.equal(states.length, 1);
  const failing = { at: '2026-12-17T02:58:00.000Z', reason: 'broke', message: '/run/secrets/backup-ssh-key: Permission denied', untried: true };
  assert.deepEqual(states[0].destinations.map((one) => [one.last, one.failing]), [[last, failing], [null, failing]]);
  assert.deepEqual(saidOf(states)[0].says, ['backup-failed']);
});

// A program of the backup's to one destination, `level` its level, that begins at `at` with what the
// one before it wrote last, `left`, a state, and what it backed up, when, by its state. `begun(over)`
// is given it before it runs.
async function begunAgain(left, { at, level = 'basic', rounds = 20, archive, updating, restic = standIn(), recall = () => left, begun = () => {} }) {
  const over = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_1_LEVEL: level }, { restic: { 1: restic }, rounds, archive, updating, recall, at });
  begun(over);
  await over.program.run();
  return { ...over, taken: restic.held.snapshots.map(({ time }) => time), left: over.states.at(-1), one: over.states.at(-1).destinations[0] };
}
// What a program says of its destination once it has backed up on the night of the 17th.
const afterANight = async (options = {}) => (await begunAgain(null, { at: '2026-12-17T02:58:00Z', rounds: 5, ...options })).left;

test('makes up once, minutes after it starts, for each time that passed while it did not run, and then keeps to its times', async () => {
  const left = await afterANight();
  const week = await begunAgain(left, { at: '2026-12-24T09:00:20Z' });
  assert.deepEqual(week.states[0].destinations[0].next, '2026-12-24T09:05:20.000Z');
  assert.deepEqual(week.taken, ['2026-12-24T09:05:20.000Z']);
  assert.equal(week.one.next, '2026-12-25T03:00:00.000Z');
  assert.ok(week.said.some((line) => /^the backup to KONZILO_BACKUP_1, s3:s3\.example\.com\/a, due at 2026-12-18T03:00:00Z, was not made, and is made at 2026-12-24T09:05:20Z/.test(line)), week.said.join('\n'));
  // Within the minute of its time too, which the next time is not reckoned from.
  assert.deepEqual((await begunAgain(left, { at: '2026-12-18T03:00:20Z' })).taken, ['2026-12-18T03:05:20.000Z']);
});

test('makes up for nothing on a site just installed, nor where nothing passed, nor for a time the destination did not have', async () => {
  assert.deepEqual((await begunAgain(null, { at: '2026-12-17T09:00:00Z' })).taken, []);
  const left = await afterANight();
  const same = await begunAgain(left, { at: '2026-12-17T09:00:00Z' });
  assert.deepEqual([same.taken, same.one.next], [[], '2026-12-18T03:00:00.000Z']);
  // From each night to each hour, and back.
  const hourly = await begunAgain(left, { at: '2026-12-19T09:10:00Z', level: 'extended' });
  assert.deepEqual([hourly.taken, hourly.one.next], [[], '2026-12-19T10:00:00.000Z']);
  const nightly = await begunAgain(hourly.left, { at: '2026-12-19T14:10:00Z' });
  assert.deepEqual([nightly.taken, nightly.one.next], [[], '2026-12-20T03:00:00.000Z']);
});

test('leaves a backup that was tried and failed to its own next time, and tries one that was to be tried again in minutes', async () => {
  const failed = await afterANight({ restic: standIn({ fails: new ResticFailure('unreachable', 'dial tcp: i/o timeout') }) });
  const next = await begunAgain(failed, { at: '2026-12-17T09:00:00Z' });
  assert.deepEqual([next.taken, next.one.next], [[], '2026-12-18T03:00:00.000Z']);
  // It could not be collected, and the program was started again before the next try.
  const broke = await afterANight({ archive: async () => {
    throw new Error('no space left on device');
  } });
  assert.equal(broke.destinations[0].next, '2026-12-17T03:05:00.000Z');
  assert.deepEqual((await begunAgain(broke, { at: '2026-12-17T03:02:00Z' })).taken, ['2026-12-17T03:07:00.000Z']);
});

test('makes up for a time that passed while the program could not start, which tried nothing', async () => {
  const states = [await afterANight()];
  const { program, states: said } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a' }, { restic: {}, recall: () => states[0], at: '2026-12-18T08:00:00Z' });
  program.cannotStart(new Error('/run/secrets/backup-ssh-key: Permission denied'));
  assert.deepEqual(saidOf(said)[0].says, ['backup-late', 'backup-failed']);
  const again = await begunAgain(said.at(-1), { at: '2026-12-18T09:00:00Z' });
  assert.deepEqual([again.taken, again.one.failing], [['2026-12-18T09:05:00.000Z'], null]);
});

test('makes nothing up that another run of it has made meanwhile, as an update does', async () => {
  const left = await afterANight();
  const sent = structuredClone(left);
  sent.destinations[0].last = { at: '2026-12-18T09:03:00.000Z', snapshot: 's9', added: 1 };
  let clock = null;
  const by = await begunAgain(left, { at: '2026-12-18T09:00:00Z', recall: () => (clock.now < Date.parse('2026-12-18T09:04:00Z') ? left : sent), begun: (over) => {
    clock = over.clock;
  } });
  assert.equal(by.states[0].destinations[0].next, '2026-12-18T09:05:00.000Z');
  assert.deepEqual([by.taken, by.one.next], [[], '2026-12-19T03:00:00.000Z']);
});

test('begins no backup at its time while an update holds the site, and makes it as soon as the update lets go', async () => {
  let clock = null;
  const held = await begunAgain(null, { at: '2026-12-17T02:58:00Z', rounds: 1000, updating: () => clock.now < Date.parse('2026-12-17T03:09:30Z'), begun: (over) => {
    clock = over.clock;
  } });
  assert.deepEqual(held.taken, ['2026-12-17T03:09:30.000Z']);
});

// The state the program last wrote where it was killed as it collected its next backup, or, `stopped`,
// where a signal stopped it then, as Docker stops it.
async function endedInATry(left, at, { stopped = false } = {}) {
  let over = null;
  let ended = null;
  await begunAgain(left, { at, begun: (made) => {
    over = made;
  }, archive: async () => {
    if (stopped) over.program.stopped();
    ended ??= structuredClone(over.states.at(-1));
    throw new Error('which nothing is left to say');
  } });
  return ended;
}

test('makes up for a backup it was stopped in the middle of, however often it is stopped, as an update may twice', async () => {
  let left = await afterANight();
  for (const at of ['2026-12-18T02:58:00Z', '2026-12-18T03:02:00Z', '2026-12-18T03:12:00Z']) left = await endedInATry(left, at, { stopped: true });
  assert.equal(left.destinations[0].trying, null);
  assert.deepEqual((await begunAgain(left, { at: '2026-12-18T03:30:00Z' })).taken, ['2026-12-18T03:35:00.000Z']);
});

test('makes up once for a backup it was killed in the middle of, and tells a failure where it is killed again', async () => {
  const first = await endedInATry(await afterANight(), '2026-12-18T02:58:00Z');
  assert.equal(first.destinations[0].trying, '2026-12-18T03:00:00.000Z');
  assert.deepEqual((await begunAgain(first, { at: '2026-12-18T03:01:00Z' })).taken, ['2026-12-18T03:06:00.000Z']);
  const second = await endedInATry(first, '2026-12-18T03:01:00Z');
  const third = await begunAgain(second, { at: '2026-12-18T03:07:00Z' });
  assert.deepEqual(third.taken, []);
  assert.match(third.one.failing.message, /killed twice/);
  assert.equal(third.one.next, '2026-12-19T03:00:00.000Z');
  assert.deepEqual((await begunAgain(third.left, { at: '2026-12-19T02:58:00Z' })).taken, ['2026-12-19T03:00:00.000Z'], 'and goes on the next night');
});

// Runs of the backup's program beside one another, the backup at its time and one asked for by
// `now`, over destinations restic holds in memory, shared by both, each of restic's calls one act,
// as its lock makes it, and every act taken in the order a draw from `seed` gives; the purge's
// program hands a purge over between any two. After every act, the invariant of ADR 0099: a purge
// is in a destination's record, or handed over and not yet taken away, from the moment it is done
// until no snapshot older than it remains there.
async function runsBeside(seed, seen) {
  let drawn = seed;
  const draw = (n) => {
    drawn = (drawn * 1103515245 + 12345) % 2147483648;
    return Math.floor((drawn / 2147483648) * n);
  };
  const clock = { now: Date.parse('2026-12-17T02:59:30Z') };
  const waiting = [];
  const turn = () => new Promise((go) => waiting.push(go));
  const second = (ms) => Math.floor(ms / 1000) * 1000;
  // Each destination's repository: its archives, each dated to the second as restic dates it, and
  // when its parts were in fact collected, and its purges, a snapshot each.
  const repositories = { 1: { archives: [], purges: [], made: 0 }, 2: { archives: [], purges: [], made: 0 } };
  const restic = (repository) => ({
    async ready() {
      await turn();
      return 'opened';
    },
    // A send takes a drawn while, as an upload does, now and then a long one.
    async send(file, { time }) {
      for (let part = draw(3) === 0 ? 100 + draw(200) : draw(10); part >= 0; part -= 1) await turn();
      repository.made += 1;
      repository.archives.push({ id: `a${repository.made}`, time: second(time.valueOf()), at: time.valueOf() });
      return { snapshot: `a${repository.made}`, added: 1 };
    },
    // The level keeps the two newest.
    async forget() {
      await turn();
      repository.archives = repository.archives.sort((a, b) => a.time - b.time).slice(-2);
    },
    async look() {
      await turn();
      return true;
    },
    async notePurge(purge) {
      await turn();
      if (repository.purges.some((one) => one.purge.id === purge.id)) return;
      await turn();
      repository.made += 1;
      repository.purges.push({ id: `p${repository.made}`, time: second(Date.parse(purge.done)), purge });
    },
    // One listing says the archives and the purges, and then it is asked what is yet to come.
    async forgetPurges(since) {
      await turn();
      const [archives, purges] = [[...repository.archives], [...repository.purges]];
      await turn();
      if (archives.length === 0) return;
      const before = Math.min(...archives.map(({ time }) => time), since()?.valueOf() ?? Infinity);
      const ids = purges.filter(({ time }) => time < second(before)).map(({ id }) => id);
      await turn();
      repository.purges = repository.purges.filter(({ id }) => !ids.includes(id));
      seen.forgotten += ids.length;
    },
  });
  const made = join(folder, `beside-${seed}`);
  mkdirSync(made);
  // A backup each minute, of which the level keeps the two newest.
  const { destinations } = backupDestinations({ KONZILO_BACKUP_KEY_FILE: '/run/secrets/backup-key', KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_1_LEVEL: 'custom', KONZILO_BACKUP_2: 's3:s3.example.com/b', KONZILO_BACKUP_2_LEVEL: 'custom', KONZILO_BACKUP_TIMES: Array.from({ length: 10 }, (_, minute) => `*:0${minute}`).join(' '), KONZILO_BACKUP_KEEP: 'last=2' });
  // When each run's archive in hand began to be collected.
  const inHand = new Map();
  const run = (name, rounds) => {
    let left = rounds;
    return backupProgram({
      destinations,
      timeZone: 'UTC',
      async archive() {
        await turn();
        const at = new Date(clock.now);
        inHand.set(name, at);
        return { file: `/backup-work/runs/${name}/acme.konzilo`, at, done: async () => inHand.delete(name) };
      },
      collectingSince: () => (inHand.size === 0 ? null : new Date(Math.min(...[...inHand.values()].map((at) => at.valueOf())))),
      resticFor: ({ number }) => restic(repositories[number]),
      handedOver: made,
      writeState: () => {},
      now: () => new Date(clock.now),
      async sleep(ms) {
        await turn();
        clock.now += Math.min(ms, 5000);
      },
      going: () => (left -= 1) >= 0,
      log: () => {},
      warn: () => {},
    });
  };
  // The purges handed over so far.
  const purges = [];
  const handOver = async () => {
    for (let one = 1; one <= 3; one += 1) {
      for (let wait = draw(60); wait > 0; wait -= 1) await turn();
      const purge = { id: `purge-${one}`, at: new Date(clock.now - 500).toISOString(), done: new Date(clock.now).toISOString(), by: { login: 'anna', name: 'Anna' }, request: { passage: `Passage ${one}` } };
      purges.push(purge);
      writeFileSync(join(made, `${purge.id}.json`), JSON.stringify(purge));
    }
  };
  const asked = async () => {
    for (let time = 1; time <= 3; time += 1) {
      for (let wait = draw(60); wait > 0; wait -= 1) await turn();
      await run(`now-${time}`, 0).now();
    }
  };
  const broken = [];
  const check = () => {
    for (const repository of Object.values(repositories)) for (const { purge } of repository.purges) seen.noted.add(purge.id);
    for (const purge of purges) {
      for (const [number, repository] of Object.entries(repositories)) {
        const older = repository.archives.some(({ at }) => at < Date.parse(purge.done));
        const kept = repository.purges.some((one) => one.purge.id === purge.id) || existsSync(join(made, `${purge.id}.json`));
        if (older && !kept) broken.push(`${purge.id} is neither in destination ${number}'s record nor handed over, while it holds a snapshot older than it`);
      }
    }
  };
  let settled = false;
  const all = Promise.all([run('daemon', 60).run(), asked(), handOver()]).finally(() => {
    settled = true;
  });
  while (!settled) {
    await new Promise((go) => setImmediate(go));
    if (waiting.length === 0) continue;
    const [go] = waiting.splice(draw(waiting.length), 1);
    clock.now += 700;
    go();
    await new Promise((go) => setImmediate(go));
    check();
  }
  await all;
  seen.taken += purges.filter(({ id }) => !existsSync(join(made, `${id}.json`))).length;
  rmSync(made, { recursive: true, force: true });
  return [...new Set(broken)];
}

test('keeps each purge in every destination\'s record, or handed over, from when it is done until no snapshot older than it remains there, the backup at its time and one asked for now side by side', async () => {
  const seen = { noted: new Set(), taken: 0, forgotten: 0 };
  for (let seed = 1; seed <= 300; seed += 1) assert.deepEqual(await runsBeside(seed, seen), [], `drawn from ${seed}`);
  assert.equal(seen.noted.size, 3, 'every purge noted at a destination in some draw');
  assert.ok(seen.taken > 100, `taken off the disk once noted everywhere, ${seen.taken} times`);
  assert.ok(seen.forgotten > 100, `and let go once no snapshot needs it, ${seen.forgotten} times`);
});

test('keeps a purge made after another run collected the archive it has yet to send, where the first snapshot a destination holds is newer than the purge', async () => {
  // The backup at its time collects, and the purge is done; one asked for now collects after it,
  // sends first, and lets go of what the destination's snapshots no longer need, before the first
  // run's older archive reaches the destination.
  const clock = { now: Date.parse('2026-12-17T03:00:00Z') };
  const destination = standIn();
  const { destinations } = backupDestinations({ KONZILO_BACKUP_KEY_FILE: '/run/secrets/backup-key', KONZILO_BACKUP_1: 's3:s3.example.com/a' });
  const inHand = new Map([['daemon', new Date('2026-12-17T03:00:00Z')]]);
  destination.held.purges = [{ id: 'p-1', at: '2026-12-17T03:00:30Z', done: '2026-12-17T03:01:00Z', by: { login: 'anna', name: 'Anna' }, request: { passage: 'Ebba Svensson' } }];
  clock.now = Date.parse('2026-12-17T03:02:00Z');
  const asked = backupProgram({
    destinations,
    timeZone: 'UTC',
    archive: async () => {
      inHand.set('now', new Date(clock.now));
      return { file: '/backup-work/acme.konzilo', at: new Date(clock.now), done: async () => inHand.delete('now') };
    },
    collectingSince: () => new Date(Math.min(...[...inHand.values()].map((at) => at.valueOf()))),
    resticFor: () => destination,
    handedOver: join(folder, 'none'),
    writeState: () => {},
    now: () => new Date(clock.now),
    log: () => {},
    warn: () => {},
  });
  await asked.now();
  assert.deepEqual(destination.held.snapshots.map(({ time }) => time), ['2026-12-17T03:02:00.000Z']);
  assert.deepEqual(destination.held.purges.map(({ id }) => id), ['p-1'], 'the first run\'s archive, collected before it, is yet to come');
});

// A command of a person's that waits half an hour is not taken for one that hangs.
test('says that it waits for the lock another program holds on a destination, which one, and for how long at the most, before it waits', () => {
  const key = join(folder, 'locked-backup-key');
  writeFileSync(key, 'the backup\'s key\n');
  const bin = join(folder, 'locked-bin');
  mkdirSync(bin);
  // restic, which answers a call that waits for no lock that there is one, and lists nothing to one that does.
  writeFileSync(join(bin, 'restic'), '#!/bin/sh\ncase " $* " in *" --retry-lock "*) echo "restic waited" >&2; echo "[]" ;; *) exit 11 ;; esac\n', { mode: 0o755 });
  const repository = join(folder, 'locked-repository');
  const done = spawnSync(process.execPath, [fileURLToPath(new URL('../bin/konzilo-backup.js', import.meta.url)), 'snapshots', '1'], {
    encoding: 'utf8',
    env: { PATH: `${bin}:${process.env.PATH}`, TMPDIR: folder, KONZILO_SITE: 'acme', KONZILO_BACKUP_1: repository, KONZILO_BACKUP_KEY_FILE: key },
  });
  assert.deepEqual([done.status, done.stderr], [0, `konzilo-backup: waiting for the lock another program holds on KONZILO_BACKUP_1, ${repository}, to go, for 30 minutes at the most\n`]);
  assert.deepEqual(JSON.parse(done.stdout), { destination: repository, snapshots: [] });
});

test('says an SSH key file that is not there as a Unix program says a file it cannot read, after its name, and ends with 1', () => {
  const key = join(folder, 'bin-backup-key');
  writeFileSync(key, 'the backup\'s key\n');
  const run = (...command) => spawnSync(process.execPath, [fileURLToPath(new URL('../bin/konzilo-backup.js', import.meta.url)), ...command], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, KONZILO_SITE: 'acme', KONZILO_BACKUP_1: 'sftp:backup@example.org:/acme', KONZILO_BACKUP_KEY_FILE: key, KONZILO_BACKUP_SSH_KEY_FILE: join(folder, 'no-ssh-key'), KONZILO_BACKUP_KNOWN_HOSTS_FILE: join(folder, 'no-known-hosts') },
  });
  const done = run('snapshots', '1');
  assert.equal(done.status, 1, done.stderr);
  assert.equal(done.stderr, `konzilo-backup: ${join(folder, 'no-ssh-key')}: No such file or directory\n`, 'no stack, as no fault of its own code');
  // What an update says as it ends reaches no destination.
  const letGo = run('let-go');
  assert.deepEqual([letGo.status, letGo.stderr], [0, '']);
});
