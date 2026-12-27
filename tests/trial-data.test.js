// The steps of an update that move the site's data, proved on a copy (ADR 0013), with real
// databases: the copy brought forward, and the live ones left as they were.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { openStore, STEPS, STORE_FILE } from '../src/service/store.js';
import { copyData, copyVersions, liveVersions, stepService } from '../src/trial/data.js';

function site({ service }) {
  const at = mkdtempSync(join(tmpdir(), `konzilo-trial-data-${process.pid}-`));
  const folders = { forgejo: join(at, 'forgejo'), service: join(at, 'service'), to: join(at, 'to') };
  for (const path of ['forgejo/data', 'forgejo/custom/conf', 'service', 'to']) mkdirSync(join(at, path), { recursive: true });
  const forgejo = new DatabaseSync(join(folders.forgejo, 'data/gitea.db'));
  forgejo.exec('CREATE TABLE version (id INTEGER PRIMARY KEY, version INTEGER); INSERT INTO version VALUES (1, 305);');
  forgejo.close();
  writeFileSync(join(folders.forgejo, 'custom/conf/app.ini'), '[security]\nSECRET_KEY = a key\n');
  const database = new DatabaseSync(join(folders.service, STORE_FILE));
  for (const step of STEPS.slice(0, service)) database.exec(step);
  database.exec(`PRAGMA user_version = ${service}`);
  database.close();
  return { at, folders, end: () => rmSync(at, { recursive: true, force: true }) };
}

test('takes the service\'s steps on a copy alone, and copies nothing where the code has none to take', async () => {
  const older = site({ service: STEPS.length - 1 });
  try {
    assert.deepEqual(await copyData(older.folders, { withForgejo: false }), { service: true });
    stepService(older.folders);
    assert.equal(copyVersions(older.folders).service, STEPS.length);
    assert.equal(liveVersions(older.folders).service, STEPS.length - 1, 'the live data as it was');
    assert.equal(copyVersions(older.folders).forgejo, null, 'Forgejo\'s not copied where it is not asked for');
  } finally {
    older.end();
  }
  const same = site({ service: 0 });
  try {
    openStore(join(same.folders.service, STORE_FILE)).close();
    assert.deepEqual(await copyData(same.folders, { withForgejo: false }), { service: false });
    assert.equal(existsSync(join(same.folders.to, 'konzilo-service')), false);
  } finally {
    same.end();
  }
});

test('copies Forgejo\'s database with the settings its steps read, laid out as its data folder is, and none of its repositories', async () => {
  const it = site({ service: STEPS.length });
  try {
    mkdirSync(join(it.folders.forgejo, 'git/repositories/site/source.git'), { recursive: true });
    await copyData(it.folders, { withForgejo: true });
    assert.deepEqual(copyVersions(it.folders).forgejo, { version: 305 });
    assert.match(readFileSync(join(it.folders.to, 'custom/conf/app.ini'), 'utf8'), /SECRET_KEY = a key/);
    assert.equal(existsSync(join(it.folders.to, 'git')), false);
  } finally {
    it.end();
  }
});

test('says what a step that fails says, the live data as it was', async () => {
  const it = site({ service: STEPS.length - 1 });
  try {
    // Data the last step does not take: the table it makes is there already.
    const database = new DatabaseSync(join(it.folders.service, STORE_FILE));
    database.exec(STEPS.at(-1));
    database.close();
    await copyData(it.folders, { withForgejo: false });
    assert.throws(() => stepService(it.folders), /already exists|duplicate column/);
    assert.equal(liveVersions(it.folders).service, STEPS.length - 1);
  } finally {
    it.end();
  }
});
