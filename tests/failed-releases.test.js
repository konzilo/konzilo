// The core releases that failed on a site, as the release store records them for its folder (ADR
// 0013): each with the site's files it was tried with, whether its trial or its start failed, why
// and when, which the update timer reads; and the releases alone, which an import, a restore and a
// start that failed pass over.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { failedReleases, failuresOf, recordFailed, recordFile, recordUp, recordUse, siteRecord } from '../src/launcher/store.js';

const FILES = 'a'.repeat(40);
const LATER = 'b'.repeat(40);
const AT = '2027-01-04T03:12:09.000Z';
const TRIAL = { files: FILES, by: 'trial', why: 'articles/one.md is refused: the headline is too long', at: AT };

function inStore(work) {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-failed-releases-${process.pid}-`));
  const site = join(folder, 'site');
  mkdirSync(site);
  try {
    return work({ store: join(folder, 'store'), site });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test('keeps of each core release that failed on a site the files it was tried with, what failed, why and when', () => inStore(({ store, site }) => {
  recordUse(store, site, '1.2.0');
  assert.deepEqual(failuresOf(store, site), []);
  recordFailed(store, site, '1.2.1', TRIAL);
  recordFailed(store, site, '1.2.2', { files: FILES, by: 'start', why: 'editors stopped with status 1', at: AT });
  assert.deepEqual(failuresOf(store, site), [
    { version: '1.2.1', ...TRIAL },
    { version: '1.2.2', files: FILES, by: 'start', why: 'editors stopped with status 1', at: AT },
  ]);
  assert.deepEqual(failedReleases(store, site), ['1.2.1', '1.2.2']);
  // Where nothing more is known, that it did not come up, now.
  recordFailed(store, site, '1.2.3');
  const { at, ...known } = failuresOf(store, site).at(-1);
  assert.deepEqual(known, { version: '1.2.3', files: null, by: 'start', why: null });
  assert.ok(Math.abs(Date.now() - Date.parse(at)) < 60_000, at);
}));

test('keeps one record of a release for each way it failed, the last', () => inStore(({ store, site }) => {
  recordUse(store, site, '1.2.0');
  recordFailed(store, site, '1.2.1', TRIAL);
  recordFailed(store, site, '1.2.1', { ...TRIAL, files: LATER, why: 'the build made no pages' });
  recordFailed(store, site, '1.2.1', { files: LATER, by: 'start', why: 'web is unhealthy', at: AT });
  assert.deepEqual(failuresOf(store, site).map(({ files, by }) => [files, by]), [[LATER, 'trial'], [LATER, 'start']]);
  assert.deepEqual(failedReleases(store, site), ['1.2.1']);
  // Until the site runs it.
  recordUse(store, site, '1.2.1');
  assert.deepEqual(failuresOf(store, site), []);
}));

// A developer's change that failed its trial at the release in use says nothing of that release,
// which runs the site, so that no import or restore passes it over, and it stands until the files
// have changed, whatever the site is started again.
test('counts files that failed at the release in use as no failure of that release', () => inStore(({ store, site }) => {
  recordUse(store, site, '1.2.0');
  recordFailed(store, site, '1.2.0', TRIAL);
  assert.deepEqual(failedReleases(store, site), []);
  recordUp(store, site);
  assert.deepEqual(failuresOf(store, site), [{ version: '1.2.0', ...TRIAL }]);
  recordFailed(store, site, '1.2.0', { files: FILES, by: 'start', why: null, at: AT });
  assert.deepEqual(failedReleases(store, site), ['1.2.0'], 'one that did not come up has failed, though it is in use');
  assert.deepEqual(failedReleases(store, site, { files: FILES }), ['1.2.0'], 'as on the files it runs');
  recordUp(store, site, { files: FILES });
  assert.deepEqual(failuresOf(store, site), [{ version: '1.2.0', ...TRIAL }]);
  // Nor files that passed their trial, but failed as they were switched to, once the site is back on
  // the ones before.
  const switched = { files: LATER, by: 'start', why: 'web is unhealthy', at: AT };
  recordFailed(store, site, '1.2.0', switched);
  assert.deepEqual(failedReleases(store, site, { files: FILES }), []);
  recordUp(store, site, { files: FILES });
  assert.deepEqual(failuresOf(store, site).at(-1), { version: '1.2.0', ...switched });
}));

test('reads a record that names the releases alone, as an earlier release wrote it, and one both have written', () => inStore(({ store, site }) => {
  const file = recordFile(store, site);
  mkdirSync(dirname(file), { recursive: true });
  const write = (failed) => writeFileSync(file, `${JSON.stringify({ folder: site, release: '1.2.0', before: null, failed })}\n`);
  write(['1.2.1', '1.2.2']);
  assert.deepEqual(failedReleases(store, site), ['1.2.1', '1.2.2']);
  assert.deepEqual(failuresOf(store, site)[0], { version: '1.2.1', files: null, by: 'start', why: null, at: null });
  recordFailed(store, site, '1.2.3', TRIAL);
  assert.deepEqual(failedReleases(store, site), ['1.2.1', '1.2.2', '1.2.3']);
  // An earlier release, brought back, adds what it knows to what is there.
  write([...siteRecord(store, site).failed, '1.2.4']);
  assert.deepEqual(failedReleases(store, site), ['1.2.1', '1.2.2', '1.2.3', '1.2.4']);
}));
