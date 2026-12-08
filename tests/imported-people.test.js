// People after a scrubbed import (ADR 0006, ADR 0007): no one has a password or a second factor,
// and the seed's first start lets them in. On a local copy, every person gets its known password,
// their own where they have one, and a second factor whose key `state` keeps, so that the `code`
// command gives their code, and no link; elsewhere, where Forgejo sends mail, every person gets the
// link of its account recovery; and otherwise the log names who has no password and the command
// that gives one. The instance's account, the machine accounts and removed people are left alone.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { letImportedPeopleIn } from '../src/imported-people.js';

const USERS = [
  { login: 'konzilo', email: 'konzilo@localhost.invalid', is_admin: true },
  { login: 'builder', email: 'builder@localhost.invalid', is_admin: false },
  { login: 'source-register', email: 'source-register@localhost.invalid', is_admin: false },
  { login: 'Anna', email: 'anna@example.com', is_admin: false },
  { login: 'ebba', email: 'ebba@example.com', is_admin: false },
  { login: 'gone', email: 'gone@example.com', is_admin: false, prohibit_login: true },
];

// Forgejo as the seed meets it after the import, recording what it is asked.
function forgejo() {
  const asked = [];
  return {
    asked,
    async call(method, path, body) {
      asked.push(`${method} ${path}${body ? ` ${JSON.stringify(body)}` : ''}`);
      if (method === 'GET' && path.startsWith('/admin/users?')) return { status: 200, body: path.includes('page=1') ? USERS : [] };
      if (method === 'PATCH') return { status: 200, body: {} };
      return { status: 500, body: {} };
    },
  };
}

const options = (site, changes = {}) => {
  const lines = [];
  const kept = new Map();
  const sent = [];
  return {
    lines,
    kept,
    sent,
    given: {
      call: site.call,
      local: false,
      sendsMail: async () => false,
      passwordOf: (name) => (name.toLowerCase() === 'anna' ? 'annas-own-local-password' : 'local-only-account-password'),
      enrol: async (name, password) => ({ key: `KEY-OF-${name.toUpperCase()}-${password.length}` }),
      remember: (file, key) => kept.set(file, key),
      account: 'ebba',
      recoveryMail: async (email) => {
        sent.push(email);
        return true;
      },
      log: (line) => lines.push(line),
      ...changes,
    },
  };
};

test('on a local copy gives every person its known password and a second factor that state keeps, and sends no link', async () => {
  const site = forgejo();
  const run = options(site, { local: true, sendsMail: async () => assert.fail('no mail asked about') });
  await letImportedPeopleIn(run.given);
  assert.deepEqual(site.asked.filter((line) => line.startsWith('PATCH')), [
    'PATCH /admin/users/Anna {"password":"annas-own-local-password","must_change_password":false}',
    'PATCH /admin/users/ebba {"password":"local-only-account-password","must_change_password":false}',
  ]);
  assert.deepEqual([...run.kept], [['people/anna-totp', 'KEY-OF-ANNA-24'], ['account-totp', 'KEY-OF-EBBA-27']]);
  assert.deepEqual(run.sent, []);
  assert.match(run.lines.join('\n'), /Anna, ebba/);
});

test('names a person on a local copy the seed could not enrol, and goes on', async () => {
  const site = forgejo();
  const run = options(site, { local: true, enrol: async (name) => (name === 'Anna' ? { refused: 'second factor' } : { key: 'K' }) });
  await letImportedPeopleIn(run.given);
  assert.deepEqual([...run.kept], [['account-totp', 'K']]);
  assert.match(run.lines.join('\n'), /Anna.*second factor/);
});

test('where Forgejo sends mail, sends every person the link of its account recovery, and names whom none reached', async () => {
  const site = forgejo();
  const run = options(site, { sendsMail: async () => true, recoveryMail: async (email) => email !== 'ebba@example.com' });
  await letImportedPeopleIn(run.given);
  assert.deepEqual(site.asked.filter((line) => !line.startsWith('GET')), [], 'no password given');
  assert.deepEqual(run.kept, new Map());
  assert.match(run.lines.join('\n'), /link .* Anna/);
  assert.match(run.lines.join('\n'), /ebba.*konzilo first-password ebba/s);
});

test('where Forgejo sends no mail, names everyone without a password and the command that gives one', async () => {
  const site = forgejo();
  const run = options(site);
  await letImportedPeopleIn(run.given);
  assert.deepEqual(site.asked.filter((line) => !line.startsWith('GET')), []);
  assert.deepEqual(run.sent, []);
  assert.match(run.lines.join('\n'), /Anna, ebba have no password.*konzilo first-password <name>/s);
});
