// The person who takes a site away from its server, as the exit test makes them (server/lib/signed-out.js,
// ADR 0014): a home of their own and an environment built name by name, in which no name, no file a
// program reads a login from and no helper that opens a store of logins holds one, and by which the
// programs they need are found; and each such login told where one is there.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';

import { homeWithNoLogin, loginsIn } from '../server/lib/signed-out.js';

const work = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-signed-out-test-${process.pid}-`)));
after(() => rmSync(work, { recursive: true, force: true }));

const written = (file, text, mode = 0o644) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  chmodSync(file, mode);
  return file;
};
const program = (name, folder = 'programs') => written(join(work, folder, name), `#!/bin/sh\necho "${name} ran"\n`, 0o755);
let made = 0;
const given = {
  programs: { docker: program('docker'), node: program('node'), npm: program('npm'), git: program('git') },
  plugins: { compose: program('docker-compose', 'plugins') },
  dockerHost: 'unix:///var/run/docker.sock',
  releaseAddress: 'http://127.0.0.1:40125/releases',
};
const person = (more = {}) => homeWithNoLogin(join(work, `home-${made += 1}`), { ...given, ...more });

test('a new person has a home of their own and only the names given them, none of them from the run\'s own environment', () => {
  process.env.KONZILO_OF_THE_RUN = 'something';
  const environment = person();
  delete process.env.KONZILO_OF_THE_RUN;
  assert.deepEqual(Object.keys(environment).sort(), ['DOCKER_HOST', 'GIT_CONFIG_NOSYSTEM', 'HOME', 'KONZILO_RELEASE_ADDRESS', 'LANG', 'PATH', 'TMPDIR', 'npm_config_globalconfig']);
  assert.equal(environment.KONZILO_RELEASE_ADDRESS, given.releaseAddress);
  assert.equal(environment.HOME, join(work, `home-${made}`));
  assert.deepEqual(loginsIn(environment), []);
});

test('a key that is not the maintainers\' is named to them, as a public key, and is no login', () => {
  const environment = person({ publicKey: '/somewhere/cosign.pub' });
  assert.equal(environment.KONZILO_SIGNING_PUBLIC_KEY, '/somewhere/cosign.pub');
  assert.deepEqual(loginsIn(environment, { KONZILO_SIGNING_PUBLIC_KEY: '/somewhere/cosign.pub' }), []);
});

test('they find each program they need, Compose as Docker finds it, and the folder their own commands go in', () => {
  const environment = person();
  for (const name of ['docker', 'node', 'npm', 'git']) assert.equal(execFileSync('/bin/sh', ['-c', name], { env: environment, encoding: 'utf8' }), `${name} ran\n`);
  assert.equal(execFileSync(join(environment.HOME, '.docker/cli-plugins/docker-compose'), { env: environment, encoding: 'utf8' }), 'docker-compose ran\n');
  assert.ok(environment.PATH.split(':').includes(join(environment.HOME, '.local/bin')));
  assert.ok(!environment.PATH.split(':').includes(join(work, 'programs')), 'not the folder a program is in, which may hold a helper beside it');
});

test('a name beside those given them is told', () => {
  assert.deepEqual(loginsIn({ ...person(), GH_TOKEN: 'x' }), ['the name GH_TOKEN, which is none of those they are given']);
});

test('a secret of the run\'s own environment is told wherever a name holds it, by both names and never by its value', () => {
  const own = { HCLOUD_TOKEN: 'a-token-of-the-lab', COSIGN_PASSWORD: '', PATH: '/usr/bin' };
  const [told, ...more] = loginsIn({ ...person(), LANG: 'x-a-token-of-the-lab' }, own);
  assert.deepEqual(more, []);
  assert.match(told, /LANG.*HCLOUD_TOKEN/);
  assert.doesNotMatch(told, /a-token-of-the-lab/);
});

for (const [what, file, text] of [
  ['a registry\'s login in Docker\'s config', '.docker/config.json', '{"auths":{"ghcr.io":{"auth":"eDp5"}}}'],
  ['a store of logins in Docker\'s config', '.docker/config.json', '{"auths":{},"credsStore":"desktop"}'],
  ['a helper for one registry in Docker\'s config', '.docker/config.json', '{"credHelpers":{"ghcr.io":"gcloud"}}'],
  ['npm\'s token', '.npmrc', '//registry.npmjs.org/:_authToken=abc\n'],
  ['npm\'s token, for every person here', '.npmrc-of-all', '//registry.npmjs.org/:_auth=abc\n'],
  ['gh\'s login', '.config/gh/hosts.yml', 'github.com:\n    oauth_token: abc\n'],
  ['Git\'s stored logins', '.git-credentials', 'https://a:b@github.com\n'],
  ['Git\'s helper', '.gitconfig', '[credential]\n\thelper = osxkeychain\n'],
  ['a login by host', '.netrc', 'machine github.com login a password b\n'],
  ['a key of SSH\'s', '.ssh/id_ed25519', '-----BEGIN OPENSSH PRIVATE KEY-----\n'],
]) {
  test(`${what} is told, by its file and not by what it holds`, () => {
    const environment = person();
    written(join(environment.HOME, file), text);
    const told = loginsIn(environment);
    assert.equal(told.length, 1, told.join('; '));
    assert.ok(told[0].includes(file), told[0]);
    assert.doesNotMatch(told[0], /eDp5|abc/);
  });
}

test('files of the same programs that hold no login are none', () => {
  const environment = person();
  written(join(environment.HOME, '.docker/config.json'), '{"auths":{"ghcr.io":{}},"currentContext":"default"}');
  written(join(environment.HOME, '.npmrc'), 'update-notifier=false\n');
  written(join(environment.HOME, '.gitconfig'), '[user]\n\tname = A person\n');
  assert.deepEqual(loginsIn(environment), []);
});

test('a helper that opens the computer\'s own store of logins is told where a program would find it, since Docker takes one by itself', () => {
  const environment = person();
  program('docker-credential-osxkeychain', 'helpers');
  const told = loginsIn({ ...environment, PATH: `${environment.PATH}:${join(work, 'helpers')}` });
  assert.deepEqual(told, [`${join(work, 'helpers/docker-credential-osxkeychain')}, by which Docker opens a store of logins`]);
});

test('SSH, which finds this account\'s own keys and settings wherever their home is, is out of their reach, and told where it is not', () => {
  const environment = person();
  for (const name of ['ssh', 'scp', 'sftp']) {
    const { status, stderr } = spawnSync('/bin/sh', ['-c', `${name} -V`], { env: environment, encoding: 'utf8' });
    assert.equal(status, 255, name);
    assert.match(stderr, new RegExp(`^${name}: the exit test keeps SSH out of reach`));
  }
  const own = program('ssh', 'openssh');
  assert.deepEqual(loginsIn({ ...environment, PATH: `${dirname(own)}:${environment.PATH}` }), [`${own}, by which SSH uses this account's own keys, its settings and its agent`]);
});

test('Git\'s settings for every person of the computer, which may name a helper, are not read, or told', () => {
  const { GIT_CONFIG_NOSYSTEM, ...environment } = person();
  assert.deepEqual(loginsIn(environment), ['Git reads the computer\'s own settings, which may name a store of logins: GIT_CONFIG_NOSYSTEM is not 1']);
});
