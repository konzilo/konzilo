// People after a scrubbed import (ADR 0006, ADR 0007): no one has a password or a second factor,
// and the seed's first start lets them in. On a local copy, every person gets its known password,
// their own where they have one, and a second factor whose key `state` keeps, so that the `code`
// command gives their code, and no link; elsewhere, where Forgejo sends mail, every person gets the
// link of its account recovery, asked for on Forgejo's page of a forgotten password; and otherwise
// the log names who has no password and the command that gives one. A start that tries again after
// one that failed half way neither enrols nor mails anyone twice, and logs only what is so. A site
// administrator of Forgejo's other than the instance's account is a person, let in as the others
// are; the instance's account, the machine accounts and removed people are left alone.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FORGOT_PASSWORD } from '../src/forgejo.js';
import { letImportedPeopleIn, SCRUBBED_IMPORT_MAILED } from '../src/imported-people.js';

const USERS = [
  { login: 'konzilo', email: 'konzilo@localhost.invalid', is_admin: true },
  { login: 'builder', email: 'builder@localhost.invalid', is_admin: false },
  { login: 'source-register', email: 'source-register@localhost.invalid', is_admin: false },
  { login: 'Anna', email: 'anna@example.com', is_admin: false },
  { login: 'ebba', email: 'ebba@example.com', is_admin: false },
  { login: 'gone', email: 'gone@example.com', is_admin: false, prohibit_login: true },
];

// Forgejo as the seed meets it after the import, recording what it is asked, with `users` its
// accounts.
function forgejo(users = USERS) {
  const asked = [];
  return {
    asked,
    async call(method, path, body) {
      asked.push(`${method} ${path}${body ? ` ${JSON.stringify(body)}` : ''}`);
      if (method === 'GET' && path.startsWith('/admin/users?')) return { status: 200, body: path.includes('page=1') ? users : [] };
      if (method === 'PATCH') return { status: 200, body: {} };
      return { status: 500, body: {} };
    },
  };
}

const options = (site, changes = {}) => {
  const lines = [];
  const kept = new Map();
  const sent = [];
  const enrolled = [];
  return {
    lines,
    kept,
    sent,
    enrolled,
    given: {
      call: site.call,
      local: false,
      sendsMail: async () => false,
      passwordOf: (name) => (name.toLowerCase() === 'anna' ? 'annas-own-local-password' : 'local-only-account-password'),
      enrol: async (name, password) => {
        enrolled.push(name);
        return { key: `KEY-OF-${name.toUpperCase()}-${password.length}` };
      },
      remember: (file, key) => kept.set(file, key),
      known: (file) => kept.get(file) ?? null,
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
  assert.deepEqual([...run.kept], [[SCRUBBED_IMPORT_MAILED, '["Anna"]']], 'no key kept, and whom a link went to');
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

test('on a local copy, a start that tries again enrols no one twice, and says no one lacks a code who has one', async () => {
  const site = forgejo();
  const run = options(site, { local: true });
  run.kept.set('people/anna-totp', 'KEY-OF-ANNA-FROM-BEFORE');
  await letImportedPeopleIn(run.given);
  assert.deepEqual(run.enrolled, ['ebba']);
  assert.equal(run.kept.get('people/anna-totp'), 'KEY-OF-ANNA-FROM-BEFORE');
  assert.doesNotMatch(run.lines.join('\n'), /no second factor/);
  assert.match(run.lines.join('\n'), /Anna, ebba sign in/);
});

test('where Forgejo sends mail, keeps whom a link went to, and a start that tries again mails none of them twice, and names them as sent', async () => {
  const site = forgejo();
  const first = options(site, { sendsMail: async () => true, recoveryMail: async (email) => {
    if (email === 'ebba@example.com') throw new Error('asking for the mail of account recovery: 500');
    return true;
  } });
  await assert.rejects(letImportedPeopleIn(first.given), /500/);
  assert.deepEqual(JSON.parse(first.kept.get(SCRUBBED_IMPORT_MAILED)), ['Anna']);

  // Within Forgejo's three minutes, a mail asked for again to Anna would not go, and the form shows.
  const again = options(site, { sendsMail: async () => true, recoveryMail: async (email) => {
    again.sent.push(email);
    return email !== 'anna@example.com';
  } });
  again.kept.set(SCRUBBED_IMPORT_MAILED, first.kept.get(SCRUBBED_IMPORT_MAILED));
  await letImportedPeopleIn(again.given);
  assert.deepEqual(again.sent, ['ebba@example.com']);
  assert.match(again.lines.join('\n'), /sent a link to choose a password to Anna, ebba/);
  assert.doesNotMatch(again.lines.join('\n'), /no link reached/);
});

test('lets in a site administrator of Forgejo\'s other than the instance\'s account, as a person, and says so', async () => {
  const site = forgejo([...USERS, { login: 'Ines', email: 'ines@example.com', is_admin: true }]);
  const run = options(site, { local: true });
  await letImportedPeopleIn(run.given);
  assert.ok(site.asked.some((line) => line.startsWith('PATCH /admin/users/Ines ')));
  assert.ok(!site.asked.some((line) => line.startsWith('PATCH /admin/users/konzilo')));
  assert.match(run.lines.join('\n'), /Ines is a site administrator of Forgejo's/);
});

// Forgejo's pages as a browser reaches them, recording each request: the page of a forgotten
// password with its form where `mail` is on, and after a request for the mail, the page that says
// it was sent.
function forgejoPages({ mail = true } = {}) {
  const asked = [];
  return {
    asked,
    async get(url, init = {}) {
      const { pathname } = new URL(url);
      asked.push({ method: init.method ?? 'GET', pathname, body: init.body ? String(init.body) : null });
      if (pathname !== FORGOT_PASSWORD) return new Response('', { status: 404 });
      if ((init.method ?? 'GET') === 'GET') return new Response(mail ? '<form><input type="email" name="email"></form>' : '<p>disabled</p>');
      return new Response('<p>A mail has been sent.</p>');
    },
  };
}

test('the seed\'s mail branch asks Forgejo for each person\'s mail of account recovery on its page of a forgotten password', async () => {
  const site = forgejo();
  const pages = forgejoPages();
  const run = options(site, { sendsMail: undefined, recoveryMail: undefined, forgejo: 'http://forgejo:3000', protocol: 'smtp', get: pages.get });
  await letImportedPeopleIn(run.given);
  assert.deepEqual(pages.asked.filter(({ method }) => method === 'POST').map(({ pathname, body }) => [pathname, body]), [
    [FORGOT_PASSWORD, 'email=anna%40example.com'],
    [FORGOT_PASSWORD, 'email=ebba%40example.com'],
  ]);
  assert.match(run.lines.join('\n'), /sent a link to choose a password to Anna, ebba/);
});

test('the seed\'s mail branch mails no one where Forgejo writes its mail to its log, on a server', async () => {
  const site = forgejo();
  const pages = forgejoPages();
  const run = options(site, { sendsMail: undefined, recoveryMail: undefined, forgejo: 'http://forgejo:3000', protocol: 'dummy', get: pages.get });
  await letImportedPeopleIn(run.given);
  assert.deepEqual(pages.asked, []);
  assert.match(run.lines.join('\n'), /konzilo first-password <name>/);
});
