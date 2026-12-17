// The backup's program (ADR 0099), with restic and the collection stood in for: it warns at its
// start where the site has no destination, wakes at each destination's time, sends the archive and
// lets go of what the level no longer keeps, says how each destination stands, a failure by its
// reason, tries again a backup a purge held back, and sends each purge made to each destination's
// record of purges.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { CollectRefusal } from '../src/backup/collect.js';
import { backupDestinations } from '../src/backup/destinations.js';
import { diagnostic } from '../src/backup/diagnostics.js';
import { backupProgram, NO_DESTINATION } from '../src/backup/program.js';
import { purgesRecord } from '../src/backup/purges.js';
import { ResticFailure } from '../src/backup/restic.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-backup-program-'));
after(() => rmSync(folder, { recursive: true, force: true }));

// A destination as restic would hold it, in memory: its snapshots, its record of purges, and what
// it was asked.
function standIn({ fails = null, sending = () => {} } = {}) {
  const held = { snapshots: [], purges: null, forgot: [], asked: [] };
  return {
    held,
    async ready() {
      held.asked.push('ready');
      if (fails) throw fails;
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
    purges: async () => held.purges,
    async sendPurges(text) {
      held.purges = text;
    },
  };
}

// The program over `environment`'s destinations, its time `clock.now`, which each sleep moves on.
function programOver(environment, { restic, archive, made = join(folder, `made-${Math.random()}`), rounds = 10, recall = () => null } = {}) {
  const { destinations, refusals } = backupDestinations({ KONZILO_BACKUP_KEY_FILE: '/run/secrets/backup-key', ...environment });
  const clock = { now: Date.parse('2026-12-17T02:58:00Z') };
  const said = [];
  const states = [];
  let left = rounds;
  const program = backupProgram({
    destinations,
    refusals,
    timeZone: 'UTC',
    archive: archive ?? (async () => ({ file: '/backup-work/acme.konzilo', at: new Date(clock.now), done: async () => said.push('archive taken away') })),
    resticFor: (destination) => restic[destination.number],
    handedOver: made,
    writeState: (state) => states.push(state),
    recall,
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

test('tries again in a few minutes a backup a purge held back, saying meanwhile that it failed', async () => {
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
  const failed = states.find((state) => state.destinations[0].failing);
  assert.equal(failed.destinations[0].failing.reason, 'purge');
  assert.equal(failed.destinations[0].next, '2026-12-17T03:05:00.000Z');
  assert.equal(restic[1].held.snapshots.length, 1, 'made at the next try');
  assert.equal(states.at(-1).destinations[0].failing, null);
});

test('sends each purge made to every destination\'s record of purges, and takes it away once each has it', async () => {
  const made = join(folder, 'made');
  mkdirSync(made);
  const purge = { id: 'p-1', at: '2026-12-17T01:00:00Z', done: '2026-12-17T01:02:00Z', by: { login: 'anna', name: 'Anna' }, request: { passage: 'Ebba Svensson' } };
  writeFileSync(join(made, 'p-1.json'), JSON.stringify(purge));
  const restic = { 1: standIn(), 2: standIn({ fails: new ResticFailure('unreachable', 'dial tcp: i/o timeout') }) };
  const { program } = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b' }, { restic, made, rounds: 1 });
  await program.run();
  assert.deepEqual(purgesRecord(restic[1].held.purges).purges.map(({ id, request }) => ({ id, request })), [{ id: 'p-1', request: { passage: 'Ebba Svensson' } }]);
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
  restic[2].held.purges = JSON.stringify({ purges: [purge] });
  const over = programOver({ KONZILO_BACKUP_1: 's3:s3.example.com/a', KONZILO_BACKUP_2: 's3:s3.example.com/b' }, { restic, rounds: 4 });
  clock = over.clock;
  await over.program.run();
  assert.deepEqual(restic[2].held.snapshots.map(({ time }) => time), ['2026-12-17T03:00:00.000Z'], 'when the parts were collected, not when restic began');
  assert.deepEqual(purgesRecord(restic[2].held.purges).purges.map(({ id }) => id), ['p-9'], 'the snapshot holds what the purge took');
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
