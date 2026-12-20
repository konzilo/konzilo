// The server test's focused checks (server/lib/scenarios.js): a scenario a developer chooses, run on
// fresh servers with the setup it needs and nothing after it, which certifies no release; and what
// each needs built on this machine.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { focusFrom, outside, wantedReleases, SCENARIOS } from '../server/lib/scenarios.js';

test('takes no focus where none is given, which runs every scenario of both files', () => {
  assert.equal(focusFrom({}), null);
  assert.equal(focusFrom({ KONZILO_SERVER_FOCUS: '' }), null);
});

test('refuses a scenario it does not know, naming those it does', () => {
  assert.throws(() => focusFrom({ KONZILO_SERVER_FOCUS: 'restore' }), /restore.*install, update, majors, rollback, site, budgets/);
});

test('refuses a focused check with the production CA, whose certificates only a release takes', () => {
  assert.throws(() => focusFrom({ KONZILO_SERVER_FOCUS: 'update', KONZILO_TEST_CA: 'production' }), /production/);
  assert.equal(focusFrom({ KONZILO_SERVER_FOCUS: 'update' }), 'update');
});

test('runs a site test\'s stage where the focus reaches it, and skips the rest saying why', () => {
  assert.equal(outside(null, 'site', 'rest'), false);
  assert.equal(outside(null, 'budgets'), false);
  assert.equal(outside('install', 'site', 'install'), false);
  assert.equal(outside('install', 'site', 'update'), 'outside the focused check of install, which certifies no release');
  assert.equal(outside('update', 'site', 'install'), false, 'the stages before are the setup a later one needs');
  assert.equal(outside('update', 'site', 'update'), false);
  assert.equal(outside('update', 'site', 'majors'), 'outside the focused check of update, which certifies no release');
  assert.equal(outside('majors', 'site', 'update'), false);
  assert.equal(outside('majors', 'site', 'majors'), false);
  assert.equal(outside('majors', 'site', 'rollback'), 'outside the focused check of majors, which certifies no release');
  assert.equal(outside('rollback', 'site', 'majors'), false, 'the rollback stands on the repository the majors name');
  assert.equal(outside('site', 'site', 'rest'), false);
  assert.equal(outside('site', 'budgets'), 'outside the focused check of site, which certifies no release');
  assert.equal(outside('budgets', 'budgets'), false);
  assert.equal(outside('budgets', 'site', 'install'), 'outside the focused check of budgets, which certifies no release');
});

test('names the files each focus runs', () => {
  assert.deepEqual(SCENARIOS.install.files, ['site']);
  assert.deepEqual(SCENARIOS.majors.files, ['site']);
  assert.deepEqual(SCENARIOS.budgets.files, ['budgets']);
});

const versions = { this: '0.42.0', patch: '0.42.1', major: '0.43.0', after: '0.43.1' };

test('builds for the whole test the candidate, scanned, and the stand-ins after it, the patch, the newer major and the one that does not come up, each once', () => {
  assert.deepEqual(wantedReleases({ focus: null, versions }), [
    { version: '0.42.0', role: 'candidate', scan: true },
    { version: '0.42.1', role: 'patch', scan: false },
    { version: '0.43.0', role: 'major', scan: false },
    { version: '0.43.1', role: 'after', scan: false },
  ]);
});

test('builds for a focused check only what its scenario reaches, nothing of it scanned', () => {
  const roles = (focus) => wantedReleases({ focus, versions }).map(({ role, scan }) => `${role}${scan ? ' scanned' : ''}`);
  assert.deepEqual(roles('install'), ['candidate'], 'the site is installed from the candidate');
  assert.deepEqual(roles('update'), ['candidate', 'patch']);
  assert.deepEqual(roles('majors'), ['candidate', 'patch', 'major']);
  assert.deepEqual(roles('rollback'), ['candidate', 'patch', 'major', 'after']);
  assert.deepEqual(roles('site'), ['candidate', 'patch', 'major', 'after']);
  assert.deepEqual(roles('budgets'), ['candidate']);
});

test('builds for one file what that file needs of the run\'s', () => {
  assert.deepEqual(wantedReleases({ focus: null, versions, file: 'budgets' }), [{ version: '0.42.0', role: 'candidate', scan: true }]);
  assert.deepEqual(wantedReleases({ focus: null, versions, file: 'site' }).map(({ role }) => role), ['candidate', 'patch', 'major', 'after']);
  assert.deepEqual(wantedReleases({ focus: 'install', versions, file: 'budgets' }), []);
});
