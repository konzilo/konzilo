// A machine account's credential (ADR 0007), as the seed keeps one: made once with its account and
// second factor, nothing done where its token is there, and, for an account Forgejo has already,
// as after an import that brings Forgejo's data without the volumes of credentials, a new password
// through the instance's credential, a sign-in with the second factor the archive's `state` kept
// or one enrolled anew, and a new token, where the seed stopped before.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { keepMachineAccount } from '../src/machine-account.js';

// Forgejo as the seed meets it, recording what it is asked.
function forgejo({ accounts = [] } = {}) {
  const asked = [];
  const users = new Map(accounts.map((name) => [name, { password: 'the old one' }]));
  return {
    asked,
    users,
    async call(method, path, body) {
      asked.push(`${method} ${path}`);
      const name = /^\/(?:admin\/)?users\/([^/]+)$/.exec(path)?.[1];
      if (method === 'GET' && name) return users.has(name) ? { status: 200, body: { login: name } } : { status: 404, body: {} };
      if (method === 'POST' && path === '/admin/users') {
        if (users.has(body.username)) return { status: 422, body: { message: 'user already exists' } };
        users.set(body.username, { password: body.password });
        return { status: 201, body: {} };
      }
      if (method === 'PATCH' && name) {
        users.get(name).password = body.password;
        assert.equal(body.must_change_password, false);
        return { status: 200, body: {} };
      }
      return { status: 500, body: {} };
    },
    async token(name, password) {
      asked.push(`token ${name}`);
      assert.equal(password, users.get(name).password, 'signed in with the password it has now');
      return 'a-new-token';
    },
  };
}

const files = () => {
  const held = new Map();
  return { held, exists: (file) => held.has(file), write: (file, text) => held.set(file, text) };
};

const options = { name: 'builder', tokenFile: '/builder-secret/token', scopes: ['write:repository'], keyFile: 'builder-totp' };

test('makes a new account with its second factor, what it may do and its token', async () => {
  const site = forgejo();
  const kept = files();
  const enrolled = [];
  await keepMachineAccount({
    call: site.call, token: site.token, ...kept,
    enrol: async (name, password, keyFile) => {
      enrolled.push([name, keyFile, password === site.users.get(name).password]);
      return 'KEY';
    },
  }, { ...options, grant: async () => site.asked.push('grant') });
  assert.deepEqual(enrolled, [['builder', 'builder-totp', true]]);
  assert.deepEqual(site.asked, ['GET /users/builder', 'POST /admin/users', 'grant', 'token builder']);
  assert.equal(kept.held.get('/builder-secret/token'), 'a-new-token\n');
});

test('gives an account Forgejo has already a new password, signs it in and makes its token', async () => {
  const site = forgejo({ accounts: ['builder'] });
  const kept = files();
  await keepMachineAccount({ call: site.call, token: site.token, ...kept, enrol: async () => 'KEY FROM STATE' }, { ...options, grant: async () => site.asked.push('grant') });
  assert.deepEqual(site.asked, ['GET /users/builder', 'PATCH /admin/users/builder', 'grant', 'token builder']);
  assert.notEqual(site.users.get('builder').password, 'the old one');
  assert.equal(kept.held.get('/builder-secret/token'), 'a-new-token\n');
});

test('does nothing where the token is there', async () => {
  const site = forgejo({ accounts: ['builder'] });
  const kept = files();
  kept.write('/builder-secret/token', 'kept\n');
  await keepMachineAccount({ call: site.call, token: site.token, ...kept, enrol: async () => assert.fail('no sign-in') }, { ...options, grant: async () => assert.fail('nothing granted') });
  assert.deepEqual(site.asked, []);
});
