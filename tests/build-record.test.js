// Since when a build is asked for, runs or is held back, and when the builder started, as the files
// the builder and the service share say it (src/build/record.js), by which the site's status address
// tells a build that takes too long (ADR 0031).

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { ARRANGEMENT, commandTimeLimit } from '../src/arrangement.js';
import { buildControl } from '../src/build/record.js';

const withControl = (work) => () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-build-record-${process.pid}-`));
  try {
    // A mark as it would stand had it been made at `at`, in ms.
    work(buildControl(folder), { folder, madeAt: (name, at) => utimesSync(join(folder, name), new Date(at), new Date(at)) });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};
const LONG_AGO = Date.parse('2026-12-23T09:00:00Z');

test('says since when a build is asked for, however often it is asked for meanwhile, until the builder takes it', withControl((control, { madeAt }) => {
  assert.equal(control.since().asked, null);
  control.request();
  madeAt('build-request', LONG_AGO);
  control.request();
  assert.equal(control.since().asked, LONG_AGO);
  control.takeRequest();
  assert.equal(control.since().asked, null);
  control.request();
  assert.ok(control.since().asked > LONG_AGO);
}));

test('says since when a build runs, whatever it says of the source it reads, and since when the builds are held back', withControl((control, { madeAt }) => {
  assert.deepEqual([control.since().building, control.since().held], [null, null]);
  control.building(true);
  madeAt('building', LONG_AGO);
  control.buildingFrom('commit-1');
  control.buildingFrom('commit-2');
  assert.equal(control.since().building, LONG_AGO);
  assert.deepEqual(control.coming(), ['commit-2']);
  control.building(false);
  control.buildingFrom('commit-3');
  assert.equal(control.since().building, null);
  control.building(true);
  assert.ok(control.since().building > LONG_AGO, 'another build');
  control.holdBuilds();
  madeAt('purging', LONG_AGO);
  assert.equal(control.since().held, LONG_AGO);
}));

test('says when the builder started and how long it waits for a command, the default where it has not said', withControl((control, { madeAt }) => {
  assert.deepEqual([control.since().started, control.since().limit], [null, commandTimeLimit({ KONZILO_COMMAND_TIME_LIMIT: ARRANGEMENT.KONZILO_COMMAND_TIME_LIMIT })]);
  control.noteStart(90_000);
  madeAt('builder-started', LONG_AGO);
  assert.deepEqual([control.since().started, control.since().limit], [LONG_AGO, 90_000]);
}));

test('says whether a version has built the site since its builder started, which one of an earlier version that notes none has not', withControl((control, { folder, madeAt }) => {
  assert.equal(control.builtBy('1.2.3'), false);
  control.writeRecord({ at: '2026-12-23T10:00:00.000Z', outcome: 'live' });
  assert.equal(control.builtBy('1.2.3'), false);
  control.noteStart(90_000, '1.2.3');
  madeAt('builder-started', Date.parse('2026-12-23T10:05:00Z'));
  assert.equal(control.builtBy('1.2.3'), false, 'its first build is not made');
  control.writeRecord({ at: '2026-12-23T10:06:00.000Z', outcome: 'failed' });
  assert.equal(control.builtBy('1.2.3'), true);
  assert.equal(control.builtBy('1.2.4'), false);
  writeFileSync(join(folder, 'builder-started'), '90000\nlocks its builds\n');
  madeAt('builder-started', Date.parse('2026-12-23T10:05:00Z'));
  assert.equal(control.builtBy('1.2.3'), false, 'the version before is back');
}));

// The record holds every post, so what a monitor may ask for each second reads it once a build.
test('gives when the last build was recorded, its outcome and the next scheduled moment, reading the record again only once it has changed', withControl((control, { folder }) => {
  assert.equal(control.last(), null);
  control.writeRecord({ at: '2026-12-23T10:00:00.000Z', outcome: 'failed', next: '2026-12-24T09:00:00.000Z', reason: null, posts: { 'articles/aaaaaaaaaaaa.md': { title: 'A post' } } });
  const first = control.last();
  assert.deepEqual(first, { at: '2026-12-23T10:00:00.000Z', outcome: 'failed', next: '2026-12-24T09:00:00.000Z' });
  assert.equal(control.last(), first, 'the same, not read again');
  assert.equal(control.recordAt(), '2026-12-23T10:00:00.000Z');
  assert.ok(statSync(join(folder, 'published.json')).size > 0);
  control.writeRecord({ at: '2026-12-23T11:00:00.000Z', outcome: 'live', next: null, posts: {} });
  assert.deepEqual(control.last(), { at: '2026-12-23T11:00:00.000Z', outcome: 'live', next: null });
}));
