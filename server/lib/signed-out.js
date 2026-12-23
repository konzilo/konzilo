// The person the exit test takes a site away from its server as (server/exit.test.js, ADR 0014):
// someone with no login of any kind on this computer, to a registry, to npm, to GitHub or to the lab,
// so that whatever they fetch is fetched as anyone fetches it. Their environment is built from nothing,
// name by name, never this run's own with some names taken out, since a login nobody thought of would
// stay; and their home is a new folder, since that is where a program looks for one.
//
// loginsIn() then holds both to it, by what each program reads. Docker needs the most care: with no
// login in its config it takes the computer's own store of them by itself, where the helper that opens
// it is on the PATH, which it is beside Docker's own command. So their PATH has a folder with a link to
// each program they need, and the system's own folders, and no folder a program happens to be in.
//
// SSH finds the account's own keys and settings wherever HOME is, so no home keeps them from it. Nothing
// of leaving uses it, and a program of its name, first on their PATH, says so and fails.

import { chmodSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SYSTEM = ['/usr/bin', '/bin', '/usr/sbin', '/sbin'];

const SSH = ['ssh', 'scp', 'sftp'];
const NO_SSH = '#!/bin/sh\necho "${0##*/}: the exit test keeps SSH out of reach, since it would use this account\'s own keys" >&2\nexit 255\n';

// The names they are given, and no other.
const NAMES = new Set(['HOME', 'PATH', 'TMPDIR', 'LANG', 'DOCKER_HOST', 'GIT_CONFIG_NOSYSTEM', 'npm_config_globalconfig', 'KONZILO_RELEASE_ADDRESS', 'KONZILO_SIGNING_PUBLIC_KEY']);

// Makes the folder `home` theirs, and gives their environment. `programs`: the path of each program
// they need, by its name, and `plugins` of each of Docker's, `compose`; `dockerHost`: where Docker
// answers, which a home with no Docker context does not say; `releaseAddress`: the address they ask
// for releases; and `publicKey`, where given, the file of the key a release is checked against, where
// that is not the core's maintainers'.
export function homeWithNoLogin(home, { programs, plugins, dockerHost, releaseAddress, publicKey }) {
  const at = (...path) => join(home, ...path);
  for (const folder of ['.local/bin', '.docker/cli-plugins', 'programs', 'tmp']) mkdirSync(at(folder), { recursive: true });
  for (const [name, path] of Object.entries(programs)) symlinkSync(path, at('programs', name));
  for (const [name, path] of Object.entries(plugins)) symlinkSync(path, at('.docker/cli-plugins', `docker-${name}`));
  for (const name of SSH) {
    writeFileSync(at('programs', name), NO_SSH);
    chmodSync(at('programs', name), 0o755);
  }
  writeFileSync(at('.npmrc-of-all'), '');
  return {
    HOME: home,
    PATH: [at('.local/bin'), at('programs'), ...SYSTEM].join(':'),
    TMPDIR: at('tmp'),
    LANG: 'en_GB.UTF-8',
    DOCKER_HOST: dockerHost,
    GIT_CONFIG_NOSYSTEM: '1',
    npm_config_globalconfig: at('.npmrc-of-all'),
    KONZILO_RELEASE_ADDRESS: releaseAddress,
    ...(publicKey ? { KONZILO_SIGNING_PUBLIC_KEY: publicKey } : {}),
  };
}

const read = (file) => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};
const namesIn = (folder) => {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
};

// Whether the text of Docker's config holds a login, or names a store of them.
function dockerLogin(text) {
  if (text === '') return false;
  const { auths = {}, credsStore, credHelpers = {}, HttpHeaders = {} } = JSON.parse(text);
  return Boolean(credsStore) || Object.keys({ ...credHelpers, ...HttpHeaders }).length > 0 || Object.values(auths).some((auth) => Object.values(auth).some(Boolean));
}
const npmLogin = (text) => /^\s*[^#;\n]*(?:_authToken|_auth|_password|username|certfile|keyfile)\s*=/m.test(text);
const gitLogin = (text) => /^\s*\[\s*credential\b|extraheader\s*=/im.test(text);

// The files a program reads a login from, in their home, each with what tells one in its text; a file
// that is for logins alone holds one as soon as it holds anything.
const anything = (text) => text.trim() !== '';
const FILES = {
  '.docker/config.json': dockerLogin,
  '.npmrc': npmLogin,
  '.gitconfig': gitLogin,
  '.config/git/config': gitLogin,
  '.config/git/credentials': anything,
  '.git-credentials': anything,
  '.config/gh/hosts.yml': anything,
  '.netrc': anything,
};

// The secrets of this run's own environment `own`, by their names, but a public key's file.
const secretsOf = (own) => Object.entries(own).filter(([name, value]) => /TOKEN|SECRET|PASS|CREDENTIAL|AUTH|KEY/i.test(name) && !/PUBLIC/i.test(name) && (value ?? '').length >= 6);

// Each login within reach of a program run in `environment`, a line each, none where there is none:
// a name beside those homeWithNoLogin() gives; a secret of `own`, this run's own environment, in any
// value; a file of their home, or npm's for every person, that holds one; a helper by which Docker or
// Git opens the computer's own store; and SSH, where their PATH finds the computer's own. No line says
// what a login is.
export function loginsIn(environment, own = {}) {
  const { HOME: home, PATH: path = '' } = environment;
  const global = environment.npm_config_globalconfig;
  return [
    ...Object.keys(environment).filter((name) => !NAMES.has(name)).map((name) => `the name ${name}, which is none of those they are given`),
    ...Object.entries(environment).flatMap(([name, value]) => secretsOf(own).filter(([, secret]) => value.includes(secret)).map(([secret]) => `${name}, which holds the value of this run's own ${secret}`)),
    ...Object.entries(FILES).filter(([file, holds]) => holds(read(join(home, file)))).map(([file]) => `${join(home, file)}, which holds a login or names a store of them`),
    ...(global && npmLogin(read(global)) ? [`${global}, which holds npm's login`] : []),
    ...namesIn(join(home, '.ssh')).filter((name) => /PRIVATE KEY/.test(read(join(home, '.ssh', name)))).map((name) => `${join(home, '.ssh', name)}, a private key`),
    ...path.split(':').flatMap((folder) => namesIn(folder).filter((name) => name.startsWith('docker-credential-')).map((name) => `${join(folder, name)}, by which Docker opens a store of logins`)),
    ...SSH.flatMap((name) => {
      const first = path.split(':').find((folder) => namesIn(folder).includes(name));
      return first && read(join(first, name)) !== NO_SSH ? [`${join(first, name)}, by which SSH uses this account's own keys, its settings and its agent`] : [];
    }),
    ...(environment.GIT_CONFIG_NOSYSTEM === '1' ? [] : ['Git reads the computer\'s own settings, which may name a store of logins: GIT_CONFIG_NOSYSTEM is not 1']),
  ];
}
