// `konzilo first-password <name>` (ADR 0006, ADR 0003, ADR 0007): how a person gets in after a
// scrubbed import where Forgejo sends no mail, and a reset done by command. It gives the person a
// new password, made here and printed once, through Forgejo's API, which Forgejo has them change at
// their first sign-in, so that the password is on no command line any process list shows; removes
// their second factor, which Forgejo then has them set up; and forgets the key `state` kept of it
// on a local copy, so that the `code` command gives no code that no longer works. It refuses the
// instance's account, Konzilo's own, an account Forgejo does not have, and a site whose Forgejo
// does not run, each before it changes anything.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FirstPasswordRefusal, firstPassword, givePassword } from '../src/archive/first-password.js';

const PASSWORD = 'A-first-password-4711-xy';

// Docker as the command uses it, recording what it is asked and what it is handed on standard
// input, with the person Forgejo has or none.
function docker({ running = true, found = { login: 'Anna', forgot: true } } = {}) {
  const asked = [];
  const fed = [];
  return {
    asked,
    fed,
    project: () => ({ name: 'acme', images: { core: 'konzilo-builder:acme' }, volumes: { state: 'acme_state' } }),
    compose(...args) {
      asked.push(args.join(' '));
      if (args[0] === 'ps') return running ? 'web\nforgejo\neditors\n' : 'web\n';
      return '';
    },
    composeWith({ input }, ...args) {
      asked.push(args.join(' '));
      fed.push(input);
      return `${JSON.stringify(found)}\n`;
    },
  };
}

test('gives the person a new password through Forgejo\'s API, handed on standard input, removes their second factor, and forgets its key', async () => {
  const site = docker();
  const given = await firstPassword({ folder: '/sites/acme', name: 'anna', docker: site, password: PASSWORD });
  assert.deepEqual(given, { login: 'Anna', password: PASSWORD });
  assert.deepEqual(site.asked, [
    'ps --status running --services',
    'run --rm --no-deps -T seed node /konzilo/src/archive/in-container.js first-password anna',
    'exec -T forgejo forgejo admin user reset-mfa --username=Anna',
  ]);
  assert.deepEqual(site.fed, [PASSWORD]);
  assert.ok(!site.asked.some((line) => line.includes(PASSWORD)), 'the password on no command line');
});

test('makes a password of its own where none is given, a new one each time', async () => {
  const first = docker();
  const second = docker();
  await firstPassword({ folder: '/sites/acme', name: 'Anna', docker: first });
  await firstPassword({ folder: '/sites/acme', name: 'Anna', docker: second });
  assert.match(first.fed[0], /^[A-Za-z0-9_-]{24}$/);
  assert.notEqual(first.fed[0], second.fed[0]);
});

test('refuses the instance\'s account, Konzilo\'s own, an account Forgejo does not have, and a Forgejo that does not run, changing nothing', async () => {
  const refused = async (name, site, pattern) => {
    await assert.rejects(firstPassword({ folder: '/sites/acme', name, docker: site }), (error) => error instanceof FirstPasswordRefusal && pattern.test(error.message) && !error.message.endsWith('.'));
    assert.ok(!site.asked.some((line) => /reset-mfa/.test(line)), name);
  };
  await refused('konzilo', docker(), /instance's account.*instance-password/);
  await refused('builder', docker(), /Konzilo's own/);
  await refused('source-register', docker(), /Konzilo's own/);
  await refused('ines', docker({ found: { missing: true } }), /^Forgejo has no account ines/);
  const stopped = docker({ running: false });
  await refused('anna', stopped, /^Forgejo does not run, and it gives the password: start the site with konzilo up, and ask again$/);
  await assert.rejects(firstPassword({ folder: '/sites/acme', name: 'anna', docker: stopped, server: true }), /start the site with konzilo start, and ask again$/);
  assert.deepEqual(stopped.fed, [], 'no password handed on');
});

// Forgejo's API as the instance's token reaches it, recording what it is asked, with the people
// it lists, a page at a time.
function forgejoApi(users) {
  const asked = [];
  return {
    asked,
    async get(url, init = {}) {
      const { pathname, search } = new URL(url);
      asked.push({ method: init.method ?? 'GET', path: `${pathname}${search}`, authorization: init.headers?.authorization, body: init.body ? JSON.parse(init.body) : undefined });
      if (pathname === '/api/v1/admin/users' && (init.method ?? 'GET') === 'GET') return Response.json(new URLSearchParams(search).get('page') === '1' ? users : []);
      if (init.method === 'PATCH') return Response.json({});
      return new Response('', { status: 500 });
    },
  };
}

test('in the project, finds the account among Forgejo\'s people whatever its case, and sets the password it is handed, to be changed at the first sign-in', async () => {
  const api = forgejoApi([{ login: 'konzilo' }, { login: 'Anna' }]);
  assert.deepEqual(await givePassword({ forgejo: 'http://forgejo:3000', token: 'instance-token-4711', name: 'anna', password: PASSWORD, get: api.get }), { login: 'Anna' });
  const patch = api.asked.find(({ method }) => method === 'PATCH');
  assert.deepEqual(patch, { method: 'PATCH', path: '/api/v1/admin/users/Anna', authorization: 'token instance-token-4711', body: { password: PASSWORD, must_change_password: true } });
  assert.ok(api.asked.every(({ authorization }) => authorization === 'token instance-token-4711'));
});

test('in the project, changes nothing for an account Forgejo does not have', async () => {
  const api = forgejoApi([{ login: 'konzilo' }, { login: 'Anna' }]);
  assert.deepEqual(await givePassword({ forgejo: 'http://forgejo:3000', token: 't', name: 'ines', password: PASSWORD, get: api.get }), { missing: true });
  assert.ok(!api.asked.some(({ method }) => method === 'PATCH'));
});
