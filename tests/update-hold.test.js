// The hold of the saves by an update that moves the site's data (ADR 0013), as the web server, the
// service and the editor each find it.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';

import { backupMarks, collectionFor, savesHeldIn } from '../src/backup/marks.js';
import { updateHeldIn, updateHold } from '../src/backup/update-hold.js';
import { holdWhileAsked } from '../src/backup/update-holder.js';
import { buildControl } from '../src/build/record.js';

const at = (iso) => Date.parse(iso);

test('holds the saves for as long as it is renewed, ends by itself within seconds of its holder, and stands while a backup lets its own hold go', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-hold-${process.pid}-`));
  try {
    let now = at('2026-12-23T03:00:00.400Z');
    const hold = updateHold(folder, { now: () => now });
    hold.begin();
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

test('goes on holding where a file cannot be written for a moment, and says so from then on where a second passed unheld', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-hold-${process.pid}-`));
  try {
    let now = at('2026-12-23T03:00:00.400Z');
    const hold = updateHold(folder, { now: () => now });
    hold.begin();
    // A folder that takes no file, as on a full disk.
    chmodSync(folder, 0o500);
    now += 3000;
    assert.equal(hold.renew(), true, 'the seconds written ahead stand');
    chmodSync(folder, 0o700);
    now += 1000;
    assert.equal(hold.renew(), true);
    assert.equal(updateHeldIn(folder, now + 5000), true, 'written ahead again');
    chmodSync(folder, 0o500);
    now += 7000;
    assert.equal(hold.renew(), false);
    chmodSync(folder, 0o700);
    now += 500;
    assert.equal(hold.renew(), false, 'whatever it holds from now on');
    assert.equal(updateHeldIn(folder, now), true);
  } finally {
    chmodSync(folder, 0o700);
    rmSync(folder, { recursive: true, force: true });
  }
});

// `go` told that the saves are held, and not what is waited for first.
const heldAlone = (go) => (line) => line === 'held' && go(line);

// The program that holds them, asked by a line on its standard input, over a clock of its own.
test('holds the saves once the site\'s builds and backups are at rest, answers whether it has held unbroken, and lets go once nobody asks any more', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-hold-${process.pid}-`));
  try {
    const [backups, builds] = ['backup-control', 'build-control'].map((name) => join(folder, name));
    const control = buildControl(builds);
    const marks = backupMarks(backups);
    const collection = collectionFor('backup');
    marks.take(collection);
    control.building(true);
    let ahead = 0;
    const input = new PassThrough();
    const said = [];
    const hearing = [];
    const say = (words) => (hearing.length > 0 ? hearing.shift()(words) : said.push(words));
    const heard = () => (said.length > 0 ? Promise.resolve(said.shift()) : new Promise((go) => hearing.push(go)));
    const asked = async () => {
      input.write('held?\n');
      return heard();
    };
    const done = holdWhileAsked({ folder: backups, builds, input, say, every: 5, now: () => Date.now() + ahead });
    assert.equal(await heard(), 'waiting for the build that runs to end, for 15 minutes at the most');
    await new Promise((go) => setTimeout(go, 40));
    assert.equal(updateHeldIn(backups), false, 'while a build and a backup run');
    control.building(false);
    assert.equal(await heard(), 'waiting for the backup that runs to end, for 15 minutes at the most');
    control.building(true);
    marks.release(collection);
    await new Promise((go) => setTimeout(go, 40));
    assert.equal(updateHeldIn(backups), false, 'while a build runs');
    control.building(false);
    assert.equal(await heard(), 'held');
    assert.equal(updateHeldIn(backups), true);
    assert.equal(await asked(), 'whole');
    // Kept from it for longer than it writes ahead, as where the server stood still.
    ahead = 20_000;
    assert.equal(await asked(), 'broken');
    assert.equal(await asked(), 'broken', 'for good');
    input.end();
    await done;
    assert.deepEqual(readdirSync(backups), []);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

// The backup taken under the hold would wait for restic's lock while another is sent or prunes, for half
// an hour at the most, with every save held.
test('waits for a backup that has collected and is still sent to a destination, before it holds the saves', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-hold-${process.pid}-`));
  const input = new PassThrough();
  try {
    const [builds, backups] = ['build-control', 'backup-control'].map((name) => join(folder, name));
    mkdirSync(backups);
    const state = (trying) => writeFileSync(join(backups, 'state.json'), JSON.stringify({ destinations: [{ number: 1, trying: null }, { number: 2, trying }] }));
    state(new Date().toISOString());
    let done;
    const held = new Promise((go) => {
      done = holdWhileAsked({ folder: backups, builds, input, say: heldAlone(go), every: 5 });
    });
    await new Promise((go) => setTimeout(go, 40));
    assert.equal(updateHeldIn(backups), false, 'while it is sent');
    state(null);
    assert.equal(await held, 'held');
    input.end();
    await done;
  } finally {
    input.end();
    rmSync(folder, { recursive: true, force: true });
  }
});

test('holds the saves all the same where builds follow on each other for longer than it waits, and refuses where it cannot begin', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-update-hold-${process.pid}-`));
  try {
    const builds = join(folder, 'build-control');
    buildControl(builds).building(true);
    const input = new PassThrough();
    let done;
    assert.equal(await new Promise((go) => {
      done = holdWhileAsked({ folder: join(folder, 'backup-control'), builds, input, say: heldAlone(go), every: 5, within: 30 });
    }), 'held');
    input.end();
    await done;
    chmodSync(folder, 0o500);
    await assert.rejects(holdWhileAsked({ folder: join(folder, 'another'), builds, input: new PassThrough(), say: assert.fail, every: 5, within: 0 }), { code: 'EACCES' });
  } finally {
    chmodSync(folder, 0o700);
    rmSync(folder, { recursive: true, force: true });
  }
});
