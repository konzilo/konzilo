// The check of the waiting posts (ADR 0031): after a public build, between public builds, each
// scheduled post that waits is checked as it would be at its moment, and what would refuse it is
// kept with the build's record, which the publish status reads. It gives way at once to a build
// that is asked for, and changes nothing a build says of itself.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { publishStatus } from '../src/build/status.js';
import { waitingCheck } from '../src/build/waiting.js';

const WAITING = 'articles/aaaaaaaaaaaa.md';
const LIVE = 'articles/bbbbbbbbbbbb.md';
const MOMENT = '2026-11-20T08:00:00Z';
const REFUSAL = { file: WAITING, field: { name: 'slug' }, name: 'refusal.address-held', values: { address: '/news/', holder: 'Another' }, reason: 'the address /news/ belongs to "Another"', foreseen: true, at: MOMENT };

const recordOf = (at, fields = {}) => ({
  source: 'c1',
  at,
  outcome: 'live',
  reason: null,
  release: { name: 'r1', held: { [LIVE]: 'v1' } },
  posts: {
    [WAITING]: { id: 'aaaaaaaaaaaa', type: 'story', title: 'News', state: 'waiting', at: MOMENT, address: null, shown: false, version: 'w1', refusals: [], warnings: [] },
    [LIVE]: { id: 'bbbbbbbbbbbb', type: 'story', title: 'Another', state: 'live', at: null, address: '/news/', shown: true, version: 'v1', refusals: [], warnings: [] },
  },
  refusals: [],
  warnings: [],
  ...fields,
});

describe('the check of the waiting posts', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-waiting-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const newControl = (record) => {
    const control = buildControl(join(folder, `control-${(count += 1)}`));
    if (record) control.writeRecord(record);
    return control;
  };

  test('keeps a foreseen hold of a member a publishing set holds back, which its publishing status shows (ADR 0084)', async () => {
    const heldBy = { file: LIVE, id: 'bbbbbbbbbbbb', type: 'story', title: 'Another', why: 'moment', at: MOMENT };
    const hold = { hold: true, foreseen: true, at: MOMENT, holder: { file: 'articles/cccccccccccc.md', title: 'Third' }, refusals: [] };
    const control = newControl(recordOf('2026-11-03T12:00:01.000Z', { release: { name: 'r1', held: {} }, posts: { [WAITING]: { id: 'aaaaaaaaaaaa', type: 'story', title: 'News', state: 'held-back', at: MOMENT, heldBy, address: null, shown: false, version: 'w1', refusals: [], warnings: [] } } }));
    const check = waitingCheck({ control, foresee: async () => ({ [WAITING]: [hold] }) });
    assert.equal(check.due(), true);
    await check.run();
    const status = publishStatus(control.record(), WAITING, 'w1');
    assert.equal(status.status, 'held-back');
    assert.deepEqual(status.foreseen, [hold]);
  });

  test('keeps what would refuse a waiting post with the build\'s record, which its publish status shows, until the next check finds it no more', async () => {
    const control = newControl(recordOf('2026-11-03T12:00:01.000Z'));
    const asked = [];
    const check = waitingCheck({ control, foresee: async ({ moment }) => { asked.push(moment); return { [WAITING]: [REFUSAL] }; } });
    assert.equal(check.due(), true);
    await check.run();
    assert.deepEqual(asked, ['2026-11-03T12:00:01.000Z'], 'reckoned from the build\'s moment, not the moment the check runs at');
    assert.equal(check.due(), false, 'once for each build');
    const status = publishStatus(control.record(), WAITING, 'w1');
    assert.equal(status.status, 'scheduled');
    assert.equal(status.at, MOMENT);
    assert.deepEqual(status.foreseen, [REFUSAL]);
    assert.equal(publishStatus(control.record(), WAITING, 'w2').status, 'being-published', 'a version saved since is not foreseen');
    assert.equal(publishStatus(control.record(), LIVE, 'v1').foreseen, undefined);

    const carried = control.record().posts[WAITING];
    control.writeRecord(recordOf('2026-11-03T12:05:00.000Z', { posts: { ...control.record().posts, [WAITING]: carried } }));
    assert.deepEqual(publishStatus(control.record(), WAITING, 'w1').foreseen, [REFUSAL], 'a build that leaves the post as it was carries it to the next check');
    assert.equal(check.due(), true);
    const fixed = waitingCheck({ control, foresee: async () => ({}) });
    await fixed.run();
    assert.deepEqual(publishStatus(control.record(), WAITING, 'w1'), { ...publishStatus(recordOf('x'), WAITING, 'w1') }, 'once its cause is put right, scheduled alone');
  });

  test('keeps what would refuse a waiting coming version under the version\'s own path, and nothing on its post (ADR 0098)', async () => {
    const version = 'articles-coming/cccccccccccc.md';
    const refusal = { ...REFUSAL, file: version };
    const waiting = { id: 'cccccccccccc', type: 'story', title: 'Another', state: 'waiting', at: MOMENT, versionOf: 'bbbbbbbbbbbb', address: null, shown: false, version: 'c1', refusals: [], warnings: [] };
    const control = newControl(recordOf('2026-11-03T12:00:01.000Z', { posts: { [LIVE]: recordOf('x').posts[LIVE], [version]: waiting } }));
    const check = waitingCheck({ control, foresee: async () => ({ [version]: [refusal] }) });
    assert.equal(check.due(), true);
    await check.run();
    const status = publishStatus(control.record(), version, 'c1');
    assert.deepEqual({ status: status.status, at: status.at, foreseen: status.foreseen }, { status: 'scheduled', at: MOMENT, foreseen: [refusal] });
    assert.equal(control.record().posts[LIVE].foreseen, undefined);
    assert.equal(publishStatus(control.record(), LIVE, 'v1').foreseen, undefined);

    const held = { ...waiting, state: 'held-back', heldBy: { file: LIVE, id: 'bbbbbbbbbbbb', type: 'story', title: 'Another', why: 'moment', at: MOMENT } };
    const hold = { hold: true, foreseen: true, at: MOMENT, holder: { file: 'articles/dddddddddddd.md', title: 'Third' }, refusals: [] };
    const other = newControl(recordOf('2026-11-03T12:00:01.000Z', { posts: { [version]: held } }));
    await waitingCheck({ control: other, foresee: async () => ({ [version]: [hold] }) }).run();
    assert.deepEqual({ status: publishStatus(other.record(), version, 'c1').status, foreseen: publishStatus(other.record(), version, 'c1').foreseen }, { status: 'held-back', foreseen: [hold] });
  });

  test('tells whether it is due without reading the whole record again while the record stays as it was', () => {
    const control = newControl(recordOf('2026-11-03T12:00:01.000Z'));
    const file = join(folder, `control-${count}`, 'published.json');
    const unchanged = new Date('2026-11-03T12:00:02Z');
    utimesSync(file, unchanged, unchanged);
    let read = 0;
    const counted = { ...control, record: () => { read += 1; return control.record(); } };
    const check = waitingCheck({ control: counted, foresee: async () => ({}) });
    for (let second = 0; second < 100; second += 1) assert.equal(check.due(), true);
    assert.equal(read, 0, 'an idle builder asks once a second, and reads nothing of the posts for it');
    const size = readFileSync(file).length;
    writeFileSync(file, ' '.repeat(size));
    utimesSync(file, unchanged, unchanged);
    assert.equal(control.recordAt(), '2026-11-03T12:00:01.000Z', 'a file whose place, size and time are as they were is not read again');
    control.writeRecord(recordOf('2026-11-03T12:05:00.000Z'));
    assert.equal(control.recordAt(), '2026-11-03T12:05:00.000Z', 'a record written since is');
  });

  test('changes neither the build\'s outcome nor its line in the build log', async () => {
    const control = newControl(recordOf('2026-11-03T12:00:01.000Z'));
    await waitingCheck({ control, foresee: async () => ({ [WAITING]: [REFUSAL] }) }).run();
    assert.equal(control.record().outcome, 'live');
    assert.deepEqual(control.record().refusals, []);
    assert.equal(existsSync(join(folder, `control-${count}`, 'build-log.jsonl')), false, 'it writes no line');
  });

  test('checks nothing after a build that made no release, nor where no post waits', async () => {
    let asked = 0;
    const foresee = async () => {
      asked += 1;
      return {};
    };
    for (const record of [recordOf('a', { reason: { name: 'failure.not-built', reason: 'no' } }), recordOf('b', { posts: {} }), null]) {
      const control = newControl(record);
      const check = waitingCheck({ control, foresee });
      if (record === null) {
        assert.equal(check.due(), false, 'nothing to check before a first build');
        continue;
      }
      await check.run();
      assert.equal(check.due(), false);
    }
    assert.equal(asked, 0);
  });

  test('stops at once when a build is asked for, keeps nothing, and is made again after it', async () => {
    const control = newControl(recordOf('2026-11-03T12:00:01.000Z'));
    let stopped = false;
    const foresee = ({ signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => {
        stopped = true;
        reject(signal.reason);
      });
      setTimeout(() => control.request(), 10);
    });
    const check = waitingCheck({ control, foresee, every: 5 });
    const at = Date.now();
    await check.run();
    assert.equal(stopped, true);
    assert.ok(Date.now() - at < 1_000);
    assert.equal(control.record().posts[WAITING].foreseen, undefined);
    assert.equal(check.due(), true, 'cut short, so still due');
  });

  test('gives way to a purge that holds the builds back, too', async () => {
    const control = newControl(recordOf('2026-11-03T12:00:01.000Z'));
    const foresee = ({ signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
      setTimeout(() => control.holdBuilds(), 10);
    });
    const check = waitingCheck({ control, foresee, every: 5 });
    await check.run();
    assert.equal(check.due(), true);
  });

  test('that breaks is said, and not made again until the next build', async () => {
    const control = newControl(recordOf('2026-11-03T12:00:01.000Z'));
    const warned = [];
    const check = waitingCheck({ control, foresee: async () => { throw new Error('the intake ended with 1'); }, warn: (line) => warned.push(line) });
    await check.run();
    assert.equal(check.due(), false);
    assert.match(warned[0], /the intake ended with 1/);
    assert.equal(control.record().posts[WAITING].foreseen, undefined);
  });

  test('keeps nothing in a record a later build wrote meanwhile', async () => {
    const control = newControl(recordOf('2026-11-03T12:00:01.000Z'));
    const check = waitingCheck({ control, foresee: async () => {
      control.writeRecord(recordOf('2026-11-03T12:01:00.000Z'));
      return { [WAITING]: [REFUSAL] };
    } });
    await check.run();
    assert.equal(control.record().posts[WAITING].foreseen, undefined);
    assert.equal(JSON.parse(readFileSync(join(folder, `control-${count}`, 'published.json'), 'utf8')).at, '2026-11-03T12:01:00.000Z');
  });
});
