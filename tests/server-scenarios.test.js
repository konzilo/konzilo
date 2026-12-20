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
  assert.throws(() => focusFrom({ KONZILO_SERVER_FOCUS: 'restore' }), /restore.*install, update, rollback, site, budgets/);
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
  assert.equal(outside('update', 'site', 'rollback'), 'outside the focused check of update, which certifies no release');
  assert.equal(outside('site', 'site', 'rest'), false);
  assert.equal(outside('site', 'budgets'), 'outside the focused check of site, which certifies no release');
  assert.equal(outside('budgets', 'budgets'), false);
  assert.equal(outside('budgets', 'site', 'install'), 'outside the focused check of budgets, which certifies no release');
});

test('names the files each focus runs', () => {
  assert.deepEqual(SCENARIOS.install.files, ['site']);
  assert.deepEqual(SCENARIOS.budgets.files, ['budgets']);
});

test('builds for the whole test the release before, this one scanned, and the one after that does not come up, each once', () => {
  const versions = { before: '0.42.0-rc.1', this: '0.42.0', after: '0.42.1-rc.1' };
  assert.deepEqual(wantedReleases({ focus: null, versions, releaseBefore: null }), [
    { version: '0.42.0-rc.1', role: 'before', scan: false },
    { version: '0.42.0', role: 'candidate', scan: true },
    { version: '0.42.1-rc.1', role: 'after', scan: false },
  ]);
  assert.deepEqual(wantedReleases({ focus: null, versions, releaseBefore: 'v0.41.0' }).map(({ role }) => role), ['candidate', 'after'], 'a release before that is published is taken from where it is published');
});

test('builds for a focused check only what its scenario reaches, nothing of it scanned', () => {
  const versions = { before: '0.42.0-rc.1', this: '0.42.0', after: '0.42.1-rc.1' };
  const roles = (focus, releaseBefore = null) => wantedReleases({ focus, versions, releaseBefore }).map(({ role, scan }) => `${role}${scan ? ' scanned' : ''}`);
  assert.deepEqual(roles('install'), ['before']);
  assert.deepEqual(roles('install', 'v0.41.0'), []);
  assert.deepEqual(roles('update'), ['before', 'candidate']);
  assert.deepEqual(roles('rollback'), ['before', 'candidate', 'after']);
  assert.deepEqual(roles('site'), ['before', 'candidate', 'after']);
  assert.deepEqual(roles('budgets'), ['candidate']);
});

test('builds for one file what that file needs of the run\'s', () => {
  const versions = { before: '0.42.0-rc.1', this: '0.42.0', after: '0.42.1-rc.1' };
  assert.deepEqual(wantedReleases({ focus: null, versions, releaseBefore: null, file: 'budgets' }), [{ version: '0.42.0', role: 'candidate', scan: true }]);
  assert.deepEqual(wantedReleases({ focus: null, versions, releaseBefore: null, file: 'site' }).map(({ role }) => role), ['before', 'candidate', 'after']);
  assert.deepEqual(wantedReleases({ focus: 'install', versions, releaseBefore: null, file: 'budgets' }), []);
});
