// What a collection of the site's parts and an import do inside a container, against folders as
// the volumes hold them: a purge that waits, runs or is unfinished named; the builds held as a purge
// holds them, waiting for a build that runs, by a mark that says whose it is, left to the collection
// that took it; the service's data copied whole while it is written in WAL mode; and a
// release made the one in use.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { purgeControl } from '../src/purge/control.js';
import { collectionFor, collectionMark } from '../src/backup/marks.js';
import { copyServiceData, holdBuilds, purgeStanding, releaseInUse, useRelease } from '../src/archive/volumes.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-volumes-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));
let made = 0;
const fresh = () => {
  const path = join(folder, String((made += 1)));
  mkdirSync(path);
  return path;
};

test('names a purge that waits, runs or is unfinished, and none where none does', () => {
  const shared = fresh();
  const control = purgeControl(shared);
  assert.equal(purgeStanding(shared).standing, null);
  control.writePurgeState({ id: 'p0', state: 'done', at: '2026-12-08T09:00:00Z' });
  assert.equal(purgeStanding(shared).standing, null, 'one done is none');
  const before = purgeStanding(shared).snapshot;
  control.askPurge({ id: 'p1', path: 'articles/gone.md', course: 'anyway' });
  assert.deepEqual({ ...purgeStanding(shared), snapshot: undefined, ran: undefined }, { standing: 'waits', what: 'articles/gone.md', snapshot: undefined, ran: undefined });
  assert.notEqual(purgeStanding(shared).snapshot, before, 'a purge since is told by the snapshot');
  control.writePurgeState({ id: 'p1', state: 'running', at: '2026-12-08T09:01:00Z' });
  assert.equal(purgeStanding(shared).standing, 'runs');
  control.writeProgress({ id: 'p1', request: { id: 'p1', path: 'articles/gone.md' }, steps: ['planned', 'source'] });
  control.takePurgeRequest('p1');
  control.writePurgeState({ id: 'p1', state: 'unfinished', at: '2026-12-08T09:02:00Z' });
  assert.deepEqual({ ...purgeStanding(shared), snapshot: undefined, ran: undefined }, { standing: 'unfinished', what: 'articles/gone.md', snapshot: undefined, ran: undefined });
  control.writeProgress({ id: 'p1', request: { id: 'p1', path: 'articles/gone.md' }, steps: ['planned'], lifting: { rule: null } });
  assert.equal(purgeStanding(shared).standing, 'unfinished', 'also where it is not known whether it pushed the source');
  const passage = fresh();
  purgeControl(passage).askPurge({ id: 'p2', passage: 'a secret', course: 'wait' });
  assert.equal(purgeStanding(passage).what, 'a passage');
});

test('holds the builds, waits for the one that runs, by a mark that says whose it is, and leaves a purge\'s mark the purge\'s', async () => {
  const shared = fresh();
  const control = buildControl(shared);
  control.building(true);
  let waited = 0;
  const mark = collectionMark(collectionFor('export'), Date.parse('2026-12-08T09:00:00Z'));
  const { wroteMark } = await holdBuilds(shared, { mark, every: 1, sleep: async () => {
    waited += 1;
    if (waited === 3) control.building(false);
  } });
  assert.equal(wroteMark, true);
  assert.equal(waited, 3);
  assert.equal(control.buildsHeld(), true);
  assert.equal(control.buildsHeldBy(), mark, 'the mark says whose it is');
  control.releaseBuilds();

  control.holdBuilds();
  assert.deepEqual(await holdBuilds(shared, { mark }), { wroteMark: false, building: false, purging: true, collecting: false }, 'a purge\'s mark is the purge\'s, and the purge goes first');
  assert.equal(control.buildsHeld(), true);
  assert.equal(control.buildsHeldBy(), '');
  control.releaseBuilds();

  control.holdBuilds(collectionMark(collectionFor('backup'), Date.parse('2026-12-08T08:00:00Z')));
  assert.deepEqual(await holdBuilds(shared, { mark, now: () => Date.parse('2026-12-08T09:00:00Z') }), { wroteMark: true, building: false, purging: false, collecting: false }, 'a stopped collection\'s mark taken over');
  assert.equal(control.buildsHeldBy(), mark);
  control.releaseBuilds();

  const another = collectionMark(collectionFor('backup'), Date.parse('2026-12-08T08:59:55Z'));
  control.holdBuilds(another);
  assert.deepEqual(await holdBuilds(shared, { mark, now: () => Date.parse('2026-12-08T09:00:00Z') }), { wroteMark: false, building: false, purging: false, collecting: true }, 'another collection\'s that runs, which it never copies under');
  assert.equal(control.buildsHeldBy(), another, 'and leaves as it was');
});

test('gives up on a build that runs too long, and leaves its mark to the collection that took it', async () => {
  const shared = fresh();
  const control = buildControl(shared);
  control.building(true);
  let clock = 0;
  const mark = collectionMark(collectionFor('backup'), clock);
  assert.deepEqual(await holdBuilds(shared, { mark, within: 10, sleep: async () => {
    clock += 6;
  }, now: () => clock }), { wroteMark: true, building: true, purging: false, collecting: false });
  assert.equal(control.buildsHeldBy(), mark);
});

test('copies the service\'s data whole while it is written in WAL mode', async () => {
  const data = fresh();
  const database = new DatabaseSync(join(data, 'service.sqlite'));
  database.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE submission (id INTEGER PRIMARY KEY, fields TEXT) STRICT;');
  database.exec("INSERT INTO submission (fields) VALUES ('[{\"name\":\"message\",\"value\":\"Hello\"}]')");
  database.exec('PRAGMA user_version = 12');
  await copyServiceData(join(data, 'service.sqlite'), join(data, 'copy.sqlite'));
  database.close();
  const copy = new DatabaseSync(join(data, 'copy.sqlite'), { readOnly: true });
  assert.equal(copy.prepare('SELECT count(*) AS n FROM submission').get().n, 1);
  assert.equal(copy.prepare('PRAGMA user_version').get().user_version, 12);
  copy.close();
});

test('makes a release the one in use, with the link its rules name its pages by', () => {
  const public_ = fresh();
  assert.equal(releaseInUse(public_), null);
  const release = join(public_, 'releases/20261208T093805Z-imported');
  mkdirSync(join(release, 'pages'), { recursive: true });
  writeFileSync(join(release, 'pages/index.html'), '<!doctype html>');
  writeFileSync(join(release, 'web-rules.caddy'), 'root * {args[0]}/by-rules/394aaed9f70ea6c3/pages\nheader {\n}\n');
  assert.equal(useRelease(public_, '20261208T093805Z-imported'), '394aaed9f70ea6c3');
  assert.equal(releaseInUse(public_), '20261208T093805Z-imported');
  assert.equal(readlinkSync(join(public_, 'by-rules/394aaed9f70ea6c3')), '../releases/20261208T093805Z-imported');
  assert.equal(readFileSync(join(public_, 'current/pages/index.html'), 'utf8'), '<!doctype html>');
  assert.equal(existsSync(join(public_, 'current.new')), false);
});
