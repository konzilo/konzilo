// The marks a backup holds a site by while it collects its parts (ADR 0099): one collection at a
// time, each by an identity of its own, so that two for the same never take or let go of each
// other's marks; the saves held for the seconds a consistent point is taken, a hold whose holder is
// gone ending by itself within seconds, and one taken away under its holder told as broken; and
// what a collection stopped by SIGKILL left taken away once it has not been renewed for two minutes.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { backupMarks, collectionFor, collectionMark, HELD_AHEAD, HOLDER, holderOf, savesHeldIn, STALE } from '../src/backup/marks.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-backup-marks-'));
after(() => rmSync(folder, { recursive: true, force: true }));

test('lets one collection run at a time, and holds the saves for it alone', () => {
  let time = Date.parse('2026-12-17T03:00:00Z');
  const marks = backupMarks(join(folder, 'one'), { now: () => time });
  const backup = collectionFor('backup');
  const exporting = collectionFor('export');
  assert.deepEqual(marks.take(backup), { taken: true, left: null });
  assert.deepEqual(marks.take(exporting), { taken: false, left: null }, 'an export waits for the backup');
  marks.holdSaves(backup);
  assert.ok(marks.savesHeld());
  assert.ok(existsSync(join(folder, 'one', `saves-held-${time / 1000}`)), 'where the web server looks for it, by the second it is in');
  time += STALE - 1000;
  marks.renew(backup);
  time += STALE - 1000;
  marks.renewSaves(backup);
  assert.deepEqual(marks.take(exporting), { taken: false, left: null }, 'renewed, it still runs');
  assert.equal(marks.sweep(), null);
  marks.release(exporting);
  assert.ok(marks.savesHeld(), 'another\'s mark is not taken away');
  marks.release(backup);
  assert.equal(marks.savesHeld(), false);
  assert.equal(marks.collecting(), null);
  assert.deepEqual(marks.take(exporting), { taken: true, left: null });
});

test('tells two collections for the same apart, so that the second waits and neither lets go of the other\'s marks', () => {
  const time = Date.parse('2026-12-17T03:00:00.200Z');
  const place = join(folder, 'same');
  const marks = backupMarks(place, { now: () => time });
  // The backup at its time, and one asked for by `konzilo-backup now`, in the same container.
  const atItsTime = collectionFor('backup');
  const now = collectionFor('backup');
  assert.notEqual(atItsTime.id, now.id);
  assert.equal(marks.take(atItsTime).taken, true);
  assert.equal(marks.take(now).taken, false, 'the second waits');
  marks.holdSaves(atItsTime);
  const other = backupMarks(place, { now: () => time });
  other.release(now);
  assert.equal(marks.savesHeld(), true, 'the second, stopped, lets go of nothing of the first\'s');
  assert.equal(marks.collecting().id, atItsTime.id);
  assert.equal(marks.heldUnbroken(atItsTime), true);
  assert.equal(other.heldUnbroken(now), false, 'the hold is not the second\'s');
});

test('tells a holder whose hold another took away that it broke', () => {
  const time = Date.parse('2026-12-17T03:00:00.200Z');
  const place = join(folder, 'taken-away');
  const marks = backupMarks(place, { now: () => time });
  const backup = collectionFor('backup');
  marks.take(backup);
  marks.holdSaves(backup);
  for (const name of readdirSync(place).filter((one) => one.startsWith('saves-held-'))) rmSync(join(place, name));
  assert.equal(marks.heldUnbroken(backup), false);
  assert.equal(marks.renewSaves(backup), false, 'a save may have gone through meanwhile');
});

test('takes away the marks of a collection that was stopped, once it has not renewed them for two minutes', () => {
  let time = Date.parse('2026-12-17T03:00:00Z');
  const marks = backupMarks(join(folder, 'two'), { now: () => time });
  const backup = collectionFor('backup');
  marks.take(backup);
  marks.holdSaves(backup);
  time += STALE + 1000;
  assert.equal(marks.sweep().by, 'backup');
  assert.equal(marks.savesHeld(), false, 'the saves go through again');
  marks.take(backup);
  marks.holdSaves(backup);
  time += STALE + 1000;
  const taken = marks.take(collectionFor('export'));
  assert.equal(taken.taken, true);
  assert.equal(taken.left.by, 'backup');
});

test('tells whose the mark that holds the builds is: nobody\'s, a purge\'s, a collection\'s that runs, or one a collection left', () => {
  const now = Date.parse('2026-12-17T03:00:00Z');
  const backup = collectionFor('backup');
  assert.equal(holderOf(null, now), HOLDER.none);
  assert.equal(holderOf('', now), HOLDER.purge);
  assert.equal(holderOf(JSON.stringify({ export: { pid: 4, host: 'h', started: 'x' } }), now), HOLDER.purge, 'what says no collection\'s');
  assert.equal(holderOf(collectionMark(backup, now - 1000), now), HOLDER.collection);
  assert.equal(holderOf(collectionMark(backup, now - STALE - 1000), now), HOLDER.left);
});

test('holds the saves a few seconds ahead, renewed, so that a hold whose holder is gone ends by itself', () => {
  let time = Date.parse('2026-12-17T03:00:00.400Z');
  const place = join(folder, 'three');
  const marks = backupMarks(place, { now: () => time });
  const exporting = collectionFor('export');
  marks.take(exporting);
  marks.holdSaves(exporting);
  time += 500;
  assert.equal(marks.renewSaves(exporting), true, 'unbroken');
  time += HELD_AHEAD * 1000;
  assert.equal(savesHeldIn(place, time), true, 'held still, renewed ahead');
  assert.deepEqual(readdirSync(place).filter((name) => name.startsWith('saves-held-')).length, HELD_AHEAD + 1, 'the seconds past taken away');
  // Its holder is killed: nobody renews it, and nobody takes it away.
  time += (HELD_AHEAD + 1) * 1000;
  assert.equal(savesHeldIn(place, time), false, 'the saves go through again within seconds');
  assert.equal(marks.renewSaves(exporting), false, 'a holder kept from its hold that long is told it broke');
  marks.release(exporting);
  assert.deepEqual(readdirSync(place).filter((name) => name.startsWith('saves-held-')), [], 'every second of it taken away');
});
