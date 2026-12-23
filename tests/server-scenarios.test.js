// The server test's focused checks (server/lib/scenarios.js): a scenario a developer chooses, run on
// fresh servers with the setup it needs and nothing after it, which certifies no release; and what
// each needs built on this machine.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { focusFrom, outside, wantedReleases, SCENARIOS, TIMER_VERSIONS } from '../server/lib/scenarios.js';

test('takes no focus where none is given, which runs every scenario of both files', () => {
  assert.equal(focusFrom({}), null);
  assert.equal(focusFrom({ KONZILO_SERVER_FOCUS: '' }), null);
});

test('refuses a scenario it does not know, naming those it does', () => {
  assert.throws(() => focusFrom({ KONZILO_SERVER_FOCUS: 'backup' }), /backup.*install, update, rollback, restore, majors, site, budgets, live, exit, live-exit, timer, raise, raise-within/);
});

test('refuses a focused check with the production CA, whose certificates only a release takes', () => {
  assert.throws(() => focusFrom({ KONZILO_SERVER_FOCUS: 'update', KONZILO_TEST_CA: 'production' }), /production/);
  assert.equal(focusFrom({ KONZILO_SERVER_FOCUS: 'update' }), 'update');
});

test('runs a site test\'s stage where the focus reaches it, and skips the rest saying why', () => {
  assert.equal(outside(null, 'site', 'rest'), false);
  assert.equal(outside(null, 'budgets', 'measures'), false);
  assert.equal(outside(null, 'budgets', 'live'), false);
  assert.equal(outside('install', 'site', 'install'), false);
  assert.equal(outside('install', 'site', 'update'), 'outside the focused check of install, which certifies no release');
  assert.equal(outside('update', 'site', 'install'), false, 'the stages before are the setup a later one needs');
  assert.equal(outside('update', 'site', 'update'), false);
  assert.equal(outside('update', 'site', 'rollback'), 'outside the focused check of update, which certifies no release');
  assert.equal(outside('rollback', 'site', 'update'), false, 'the rollback stands on the patch the update takes');
  assert.equal(outside('rollback', 'site', 'restore'), 'outside the focused check of rollback, which certifies no release');
  assert.equal(outside('restore', 'site', 'rollback'), false);
  assert.equal(outside('restore', 'site', 'restore'), false);
  assert.equal(outside('restore', 'site', 'majors'), 'outside the focused check of restore, which certifies no release');
  assert.equal(outside('majors', 'site', 'restore'), false, 'the majors run on the second server, which the restore brought the site to');
  assert.equal(outside('majors', 'site', 'rest'), 'outside the focused check of majors, which certifies no release');
  assert.equal(outside('site', 'site', 'rest'), false);
  assert.equal(outside('site', 'budgets'), 'outside the focused check of site, which certifies no release');
  assert.equal(outside('budgets', 'budgets'), false);
  assert.equal(outside('budgets', 'budgets', 'measures'), false);
  assert.equal(outside('budgets', 'budgets', 'live'), 'outside the focused check of budgets, which certifies no release');
  assert.equal(outside('live', 'budgets'), false, 'the live run is on the budgets\' site');
  assert.equal(outside('live', 'budgets', 'live'), false);
  assert.equal(outside('live', 'budgets', 'measures'), 'outside the focused check of live, which certifies no release');
  assert.equal(outside('live', 'site', 'install'), 'outside the focused check of live, which certifies no release');
  assert.equal(outside('budgets', 'site', 'install'), 'outside the focused check of budgets, which certifies no release');
  assert.equal(outside(null, 'budgets', 'exit'), false, 'a release proves leaving');
  assert.equal(outside('exit', 'budgets', 'exit'), false, 'the export is taken from the budgets\' site');
  assert.equal(outside('exit', 'budgets', 'live'), 'outside the focused check of exit, which certifies no release');
  assert.equal(outside('exit', 'budgets', 'measures'), 'outside the focused check of exit, which certifies no release');
  assert.equal(outside('live', 'budgets', 'exit'), 'outside the focused check of live, which certifies no release');
  for (const part of ['live', 'exit']) assert.equal(outside('live-exit', 'budgets', part), false, `${part}, on one server`);
  assert.equal(outside('live-exit', 'budgets', 'measures'), 'outside the focused check of live-exit, which certifies no release');
  assert.equal(outside('timer', 'timer'), false);
  assert.equal(outside('budgets', 'timer'), 'outside the focused check of budgets, which certifies no release');
  assert.equal(outside(null, 'timer'), 'run by its own focused check alone, --focus timer');
  assert.equal(outside(null, 'raise'), false, 'a whole run raises a site from the release before');
  assert.equal(outside('raise', 'raise'), false);
  assert.equal(outside('raise-within', 'raise'), false);
  assert.equal(outside('raise', 'site', 'install'), 'outside the focused check of raise, which certifies no release');
  assert.equal(outside('site', 'raise'), 'outside the focused check of site, which certifies no release');
});

test('names the files each focus runs', () => {
  assert.deepEqual(SCENARIOS.install.files, ['site']);
  assert.deepEqual(SCENARIOS.restore.files, ['site']);
  assert.deepEqual(SCENARIOS.majors.files, ['site']);
  assert.deepEqual(SCENARIOS.budgets.files, ['budgets']);
  assert.deepEqual(SCENARIOS.live.files, ['budgets']);
  assert.deepEqual(SCENARIOS.exit.files, ['budgets']);
  assert.deepEqual(SCENARIOS['live-exit'].files, ['budgets']);
  assert.deepEqual(SCENARIOS.timer.files, ['timer']);
  assert.deepEqual(SCENARIOS.raise.files, ['raise']);
  assert.deepEqual(SCENARIOS['raise-within'].files, ['raise']);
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
  assert.deepEqual(roles('rollback'), ['candidate', 'patch', 'after'], 'the developer\'s newer major, which does not come up');
  assert.deepEqual(roles('restore'), ['candidate', 'patch', 'major', 'after'], 'the newer major, out as the line makes the site on the second server');
  assert.deepEqual(roles('majors'), ['candidate', 'patch', 'major', 'after']);
  assert.deepEqual(roles('site'), ['candidate', 'patch', 'major', 'after']);
  assert.deepEqual(roles('budgets'), ['candidate', 'major'], 'the update that is timed there, which moves the site\'s data');
  assert.deepEqual(roles('live'), ['candidate']);
  assert.deepEqual(roles('exit'), ['candidate'], 'the release the site is taken away to');
  assert.deepEqual(roles('live-exit'), ['candidate']);
});

test('builds for one file what that file needs of the run\'s', () => {
  assert.deepEqual(wantedReleases({ focus: null, versions, file: 'budgets' }), [{ version: '0.42.0', role: 'candidate', scan: true }, { version: '0.43.0', role: 'major', scan: false }]);
  assert.deepEqual(wantedReleases({ focus: null, versions, file: 'site' }).map(({ role }) => role), ['candidate', 'patch', 'major', 'after']);
  assert.deepEqual(wantedReleases({ focus: 'install', versions, file: 'budgets' }), []);
  assert.deepEqual(wantedReleases({ focus: null, versions, file: 'timer' }), []);
});

test('builds for the timer\'s check stand-ins from 1.0.0 on, whatever the candidate is, since below it no minor waits for the night', () => {
  assert.deepEqual(wantedReleases({ focus: 'timer', versions }), [
    { version: '1.0.0', role: 'candidate', scan: false },
    { version: '1.0.1', role: 'patch', scan: false },
    { version: '1.1.0', role: 'minor', scan: false },
    { version: '1.1.1', role: 'worse', scan: false },
  ]);
  assert.deepEqual(wantedReleases({ focus: 'timer', versions, file: 'timer' }).map(({ version }) => version), Object.values(TIMER_VERSIONS));
});

test('builds for a raise what it may be raised to, the candidate, or, where that is out already, the newer major, and the release that does not come up; and within the major the patch', () => {
  const roles = (focus) => wantedReleases({ focus, versions }).map(({ role }) => role);
  assert.deepEqual(roles('raise'), ['candidate', 'major', 'after']);
  assert.deepEqual(roles('raise-within'), ['candidate', 'patch', 'after']);
});
