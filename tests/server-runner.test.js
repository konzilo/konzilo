// The server test's invocation, `npm run server` (scripts/server.js): what it refuses before it
// makes anything, a release or a record: a focus it does not know, a focused check with the
// production CA, and words it does not take.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const runner = fileURLToPath(new URL('../scripts/server.js', import.meta.url));
// On the Node the tests run on, so that none is looked for or fetched.
const invoked = (args, env = {}) => {
  const { KONZILO_TEST_CA, KONZILO_SERVER_FOCUS, ...rest } = process.env;
  const done = spawnSync(process.execPath, [runner, ...args], { encoding: 'utf8', env: { ...rest, KONZILO_GATE_REPORTS: '/nonexistent/no-report-is-made', KONZILO_NODE: process.execPath, ...env } });
  return { status: done.status, said: `${done.stdout}${done.stderr}` };
};

test('refuses a scenario it does not know, naming those it does, before it makes anything', () => {
  const { status, said } = invoked(['--focus', 'backup']);
  assert.equal(status, 2);
  assert.match(said, /no scenario backup for a focused check: one of install, update, rollback, restore, majors, site, budgets, live, exit, live-exit, timer, raise, raise-within/);
});

test('refuses a focused check with the production CA, whose certificates only a release takes', () => {
  const { status, said } = invoked(['--focus', 'update'], { KONZILO_TEST_CA: 'production' });
  assert.equal(status, 2);
  assert.match(said, /certifies no release, so it takes no certificate from Let's Encrypt's production CA/);
});

test('says how it is run where given words it does not take', () => {
  const { status, said } = invoked(['--whole']);
  assert.equal(status, 2);
  assert.match(said, /usage: npm run server \[-- --focus <scenario>\]/);
});
