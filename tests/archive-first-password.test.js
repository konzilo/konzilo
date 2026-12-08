// `konzilo first-password <name>` (ADR 0006, ADR 0003, ADR 0007): how a person gets in after a
// scrubbed import where Forgejo sends no mail, and a reset done by command. It gives the person a
// new password, made here and printed once, which Forgejo has them change at their first sign-in,
// removes their second factor, which Forgejo then has them set up, and forgets the key `state`
// kept of it on a local copy, so that the `code` command gives no code that no longer works. It
// refuses the instance's account, Konzilo's own, an account Forgejo does not have, and a site
// whose Forgejo does not run, each before it changes anything.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { FirstPasswordRefusal, firstPassword, forgetKey } from '../src/archive/first-password.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-first-password-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const LISTED = `ID   Username          Email                              IsActive IsAdmin 2FA
1    konzilo           konzilo@localhost.invalid          true     true    true
2    builder           builder@localhost.invalid          true     false   true
3    Anna              anna@example.com                   true     false   false
`;

// Docker as the command uses it, recording what it is asked.
function docker({ running = true } = {}) {
  const asked = [];
  return {
    asked,
    project: () => ({ name: 'acme', images: { core: 'konzilo-builder:acme' }, volumes: { state: 'acme_state' } }),
    compose(...args) {
      asked.push(args.join(' '));
      if (args[0] === 'ps') return running ? 'web\nforgejo\neditors\n' : 'web\n';
      if (args.includes('list')) return LISTED;
      return '';
    },
    run(options) {
      asked.push(`run ${Object.entries(options.volumes).map(([from, to]) => `${from}:${to}`).join(' ')} ${options.command.join(' ')}`);
      return '{"forgot":true}\n';
    },
  };
}

test('gives the person a new password they change at their first sign-in, removes their second factor, and forgets its key', async () => {
  const site = docker();
  const given = await firstPassword({ folder, name: 'anna', docker: site, password: 'A-first-password-4711' });
  assert.deepEqual(given, { login: 'Anna', password: 'A-first-password-4711' });
  assert.deepEqual(site.asked, [
    'ps --status running --services',
    'exec -T forgejo forgejo admin user list',
    'exec -T forgejo forgejo admin user change-password --username=Anna --password=A-first-password-4711 --must-change-password',
    'exec -T forgejo forgejo admin user reset-mfa --username=Anna',
    'run acme_state:/state node /konzilo/src/archive/in-container.js forget-key Anna',
  ]);
});

test('makes a password of its own where none is given, a new one each time', async () => {
  const first = await firstPassword({ folder, name: 'Anna', docker: docker() });
  const second = await firstPassword({ folder, name: 'Anna', docker: docker() });
  assert.match(first.password, /^[A-Za-z0-9_-]{24}$/);
  assert.notEqual(first.password, second.password);
});

test('refuses the instance\'s account, Konzilo\'s own, an account Forgejo does not have, and a Forgejo that does not run, changing nothing', async () => {
  const refused = async (name, site, pattern) => {
    await assert.rejects(firstPassword({ folder, name, docker: site }), (error) => error instanceof FirstPasswordRefusal && pattern.test(error.message));
    assert.ok(!site.asked.some((line) => /change-password|reset-mfa|forget-key/.test(line)), name);
  };
  await refused('konzilo', docker(), /instance's account.*instance-password/);
  await refused('builder', docker(), /Konzilo's own/);
  await refused('source-register', docker(), /Konzilo's own/);
  await refused('ines', docker(), /Forgejo has no account ines/);
  await refused('anna', docker({ running: false }), /Forgejo does not run.*docker compose up --wait/);
});

test('forgets a person\'s key in state, the account-totp of the account it names or theirs in people/, and nothing else', () => {
  const state = join(folder, 'state');
  mkdirSync(join(state, 'people'), { recursive: true });
  for (const file of ['account-name', 'account-totp', 'people/anna-totp', 'people/ebba-totp', 'instance-totp']) writeFileSync(join(state, file), 'x\n');
  writeFileSync(join(state, 'account-name'), 'Ebba\n');
  assert.deepEqual(forgetKey(state, 'Anna'), { forgot: true });
  assert.ok(!existsSync(join(state, 'people/anna-totp')));
  assert.deepEqual(forgetKey(state, 'ebba'), { forgot: true });
  assert.ok(!existsSync(join(state, 'account-totp')));
  assert.deepEqual(forgetKey(state, 'ines'), { forgot: false });
  assert.ok(existsSync(join(state, 'people/ebba-totp')) && existsSync(join(state, 'instance-totp')));
});
