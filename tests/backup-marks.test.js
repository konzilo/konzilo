// The marks a backup holds a site by while it collects its parts (ADR 0099): one collection at a
// time, the saves held for the seconds a consistent point is taken, a hold whose holder is gone
// ending by itself within seconds, and what a collection stopped by SIGKILL left taken away once it
// has not been renewed for two minutes.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { backupMarks, collectionMark, HELD_AHEAD, savesHeldIn, STALE, staleCollection } from '../src/backup/marks.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-backup-marks-'));
after(() => rmSync(folder, { recursive: true, force: true }));

test('lets one collection run at a time, and holds the saves for it alone', () => {
  let time = Date.parse('2026-12-17T03:00:00Z');
  const marks = backupMarks(join(folder, 'one'), { now: () => time });
  assert.deepEqual(marks.take('backup'), { taken: true, left: null });
  assert.deepEqual(marks.take('export'), { taken: false, left: null }, 'an export waits for the backup');
  marks.holdSaves('backup');
  assert.ok(marks.savesHeld());
  assert.ok(existsSync(join(folder, 'one', `saves-held-${time / 1000}`)), 'where the web server looks for it, by the second it is in');
  time += STALE - 1000;
  marks.renew('backup');
  time += STALE - 1000;
  marks.renewSaves('backup');
  assert.deepEqual(marks.take('export'), { taken: false, left: null }, 'renewed, it still runs');
  assert.equal(marks.sweep(), null);
  marks.release('export');
  assert.ok(marks.savesHeld(), 'another\'s mark is not taken away');
  marks.release('backup');
  assert.equal(marks.savesHeld(), false);
  assert.equal(marks.collecting(), null);
  assert.deepEqual(marks.take('export'), { taken: true, left: null });
});

test('takes away the marks of a collection that was stopped, once it has not renewed them for two minutes', () => {
  let time = Date.parse('2026-12-17T03:00:00Z');
  const marks = backupMarks(join(folder, 'two'), { now: () => time });
  marks.take('backup');
  marks.holdSaves('backup');
  time += STALE + 1000;
  assert.equal(marks.sweep().by, 'backup');
  assert.equal(marks.savesHeld(), false, 'the saves go through again');
  marks.take('backup');
  marks.holdSaves('backup');
  time += STALE + 1000;
  const taken = marks.take('export');
  assert.equal(taken.taken, true);
  assert.equal(taken.left.by, 'backup');
});

test('tells a collection\'s mark on the builds that has not been renewed from one that has, and from a purge\'s', () => {
  const now = Date.parse('2026-12-17T03:00:00Z');
  assert.equal(staleCollection(collectionMark('backup', now - 1000), now), false);
  assert.equal(staleCollection(collectionMark('backup', now - STALE - 1000), now), true);
  assert.equal(staleCollection('', now), null, 'a purge\'s');
  assert.equal(staleCollection(JSON.stringify({ export: { pid: 4, host: 'h', started: 'x' } }), now), null);
});

test('holds the saves a few seconds ahead, renewed, so that a hold whose holder is gone ends by itself', () => {
  let time = Date.parse('2026-12-17T03:00:00.400Z');
  const place = join(folder, 'three');
  const marks = backupMarks(place, { now: () => time });
  marks.take('export');
  marks.holdSaves('export');
  time += 500;
  assert.equal(marks.renewSaves('export'), true, 'unbroken');
  time += HELD_AHEAD * 1000;
  assert.equal(savesHeldIn(place, time), true, 'held still, renewed ahead');
  assert.deepEqual(readdirSync(place).filter((name) => name.startsWith('saves-held-')).length, HELD_AHEAD + 1, 'the seconds past taken away');
  // Its holder is killed: nobody renews it, and nobody takes it away.
  time += (HELD_AHEAD + 1) * 1000;
  assert.equal(savesHeldIn(place, time), false, 'the saves go through again within seconds');
  assert.equal(marks.renewSaves('export'), false, 'a holder kept from its hold that long is told it broke');
  marks.release('export');
  assert.deepEqual(readdirSync(place).filter((name) => name.startsWith('saves-held-')), [], 'every second of it taken away');
});
