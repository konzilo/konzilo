// What an export and an import do inside a throwaway container, against folders as the volumes
// hold them: a purge that waits, runs or is unfinished named; the builds held as a purge holds them,
// waiting for a build that runs, by a mark that says whose it is, let go only where the export held
// them, and a mark an export left when it was stopped told apart; the service's data copied whole
// while it is written in WAL mode; and a release made the one in use.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { purgeControl } from '../src/purge/control.js';
import { exportMark, processStart, stoppedExport } from '../src/archive/export.js';
import { buildsHeldBy, copyServiceData, holdBuilds, purgeStanding, releaseBuilds, releaseInUse, useRelease } from '../src/archive/volumes.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-archive-volumes-'));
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
  assert.deepEqual({ ...purgeStanding(shared), snapshot: undefined }, { standing: 'waits', what: 'articles/gone.md', snapshot: undefined });
  assert.notEqual(purgeStanding(shared).snapshot, before, 'a purge since is told by the snapshot');
  control.writePurgeState({ id: 'p1', state: 'running', at: '2026-12-08T09:01:00Z' });
  assert.equal(purgeStanding(shared).standing, 'runs');
  control.writeProgress({ id: 'p1', request: { id: 'p1', path: 'articles/gone.md' }, steps: ['planned', 'source'] });
  control.takePurgeRequest('p1');
  control.writePurgeState({ id: 'p1', state: 'unfinished', at: '2026-12-08T09:02:00Z' });
  assert.deepEqual({ ...purgeStanding(shared), snapshot: undefined }, { standing: 'unfinished', what: 'articles/gone.md', snapshot: undefined });
  const passage = fresh();
  purgeControl(passage).askPurge({ id: 'p2', passage: 'a secret', course: 'wait' });
  assert.equal(purgeStanding(passage).what, 'a passage');
});

test('holds the builds, waits for the one that runs, and lets go only of its own mark', async () => {
  const shared = fresh();
  const control = buildControl(shared);
  control.building(true);
  let waited = 0;
  const mark = exportMark({ pid: 4711, host: 'laptop', started: new Date('2026-12-08T09:00:00Z') });
  const { wroteMark } = await holdBuilds(shared, { mark, every: 1, sleep: async () => {
    waited += 1;
    if (waited === 3) control.building(false);
  } });
  assert.equal(wroteMark, true);
  assert.equal(waited, 3);
  assert.equal(control.buildsHeld(), true);
  assert.equal(buildsHeldBy(shared), mark, 'the mark says whose it is');
  assert.equal(releaseBuilds(shared, exportMark({ pid: 4712, host: 'laptop', started: new Date('2026-12-08T09:00:00Z') })), false, 'another export\'s mark is left');
  assert.equal(control.buildsHeld(), true);
  assert.equal(releaseBuilds(shared, mark), true);
  assert.equal(control.buildsHeld(), false);
  assert.equal(buildsHeldBy(shared), null);

  control.holdBuilds();
  assert.deepEqual(await holdBuilds(shared, { mark }), { wroteMark: false, building: false }, 'a purge\'s mark is the purge\'s');
  assert.equal(control.buildsHeld(), true);
  assert.equal(releaseBuilds(shared, mark), false);
  assert.equal(control.buildsHeld(), true);
});

test('gives up on a build that runs too long, and takes its mark away', async () => {
  const shared = fresh();
  const control = buildControl(shared);
  control.building(true);
  let clock = 0;
  assert.deepEqual(await holdBuilds(shared, { within: 10, sleep: async () => {
    clock += 6;
  }, now: () => clock }), { wroteMark: false, building: true });
  assert.equal(control.buildsHeld(), false);
});

test('tells the mark of an export that was stopped, by SIGKILL among others, from one that still runs', () => {
  const started = new Date('2026-12-08T09:00:00Z');
  const mark = exportMark({ pid: 4711, host: 'laptop', started });
  const by = { pid: 4711, host: 'laptop', started: '2026-12-08T09:00:00.000Z' };
  assert.deepEqual(stoppedExport(mark, { host: 'laptop', startOf: () => null }), by, 'its process is gone');
  assert.deepEqual(stoppedExport(mark, { host: 'laptop', startOf: () => Date.parse('2026-12-08T10:00:00Z') }), by, 'its ID taken by a later process');
  assert.equal(stoppedExport(mark, { host: 'laptop', startOf: () => Date.parse('2026-12-08T09:00:01Z') }), false, 'it still runs, as ps tells its start to the second');
  assert.equal(stoppedExport(mark, { host: 'laptop', startOf: () => undefined }), false, 'nothing tells');
  assert.equal(stoppedExport(mark, { host: 'server', startOf: () => null }), false, 'another machine\'s');
  assert.equal(stoppedExport('', { host: 'laptop', startOf: () => null }), null, 'a purge\'s mark');
  assert.equal(stoppedExport('{"export":{"pid":"x"}}', { host: 'laptop', startOf: () => null }), null);

  assert.equal(processStart(process.pid, { ps: () => ({ stdout: '  01-02:03:04\n' }), now: () => 100_000_000 }), 100_000_000 - (((24 + 2) * 60 + 3) * 60 + 4) * 1000);
  assert.equal(processStart(process.pid, { ps: () => ({ stdout: '00:05\n' }), now: () => 100_000 }), 95_000);
  assert.equal(processStart(process.pid, { ps: () => ({ stdout: '' }) }), undefined);
  const gone = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout;
  assert.equal(processStart(Number(gone)), null, 'a process that has ended');
  // A slim container has no `ps`, and a process it cannot tell the start of is never taken for gone.
  const own = processStart(process.pid);
  if (spawnSync('ps', ['-o', 'etime=', '-p', String(process.pid)]).status === 0) assert.ok(Math.abs(own - (Date.now() - process.uptime() * 1000)) < 3000, 'this process, by the real ps');
  else assert.equal(own, undefined, 'no ps to tell it by');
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
