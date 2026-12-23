// The hold of the saves by an update that moves the site's data (ADR 0013), as the web server, the
// service and the editor each find it.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { backupMarks, collectionFor, savesHeldIn } from '../src/backup/marks.js';
import { updateHeldIn, updateHold } from '../src/backup/update-hold.js';

const at = (iso) => Date.parse(iso);

test('holds the saves for as long as it is renewed, ends by itself within seconds of its holder, and stands while a backup lets its own hold go', () => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-update-hold-'));
  try {
    let now = at('2026-12-23T03:00:00.400Z');
    const hold = updateHold(folder, { now: () => now });
    hold.renew();
    assert.ok(existsSync(join(folder, `update-held-${Math.floor(now / 1000)}`)), 'as the web server looks for it');
    // The backup taken under it.
    const marks = backupMarks(folder, { now: () => now });
    const collection = collectionFor('backup');
    marks.take(collection);
    marks.holdSaves(collection);
    now += 2000;
    hold.renew();
    marks.renewSaves(collection);
    marks.releaseSaves();
    marks.release(collection);
    assert.equal(updateHeldIn(folder, now), true);
    assert.equal(savesHeldIn(folder, now), true, 'the service saves nothing of its own either');
    // Its holder is gone, and nobody takes its files away.
    assert.equal(updateHeldIn(folder, now + 4000), true);
    assert.equal(updateHeldIn(folder, now + 6000), false);
    hold.release();
    assert.equal(updateHeldIn(folder, now), false);
    assert.deepEqual(readdirSync(folder), []);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
