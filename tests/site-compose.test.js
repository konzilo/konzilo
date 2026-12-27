// How Compose runs a site's project (ADR 0011): a site's own files hold no Compose file of
// Konzilo's, so every Compose command of a site is given the release's, from the release in use
// (KONZILO_CORE, which Konzilo's command names), with the site's folder, its settings and then the
// release's pins, and the site's own override where it has one, as Compose takes one by itself.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { userOn } from '../src/developer/person.js';
import { siteCompose, siteComposeEnvironment as environmentFor, siteComposeFiles } from '../src/site-compose.js';

const checkout = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');

// As for a person who is the image's own user, whoever runs the tests, but where one is given.
const siteComposeEnvironment = (options) => environmentFor({ user: null, ...options });

describe('a site\'s Compose environment', () => {
  let site;
  let core;
  before(() => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-site-compose-${process.pid}-`)));
    site = join(root, 'lantern');
    core = join(root, 'release/core');
    mkdirSync(join(core, 'compose'), { recursive: true });
    mkdirSync(site);
    writeFileSync(join(core, 'compose/compose.yaml'), 'name: ${KONZILO_SITE}\nservices:\n  web:\n    image: web:${WEB}\n    volumes:\n      - ${KONZILO_SITE_DIR:-.}:/site:ro\n    secrets: [instance-password]\nsecrets:\n  instance-password:\n    file: ${KONZILO_SECRETS:-${KONZILO_SITE_DIR}/local-secrets}/instance-password\n');
    writeFileSync(join(core, 'versions.env'), 'WEB=1.2.3\n');
    writeFileSync(join(site, '.env'), 'KONZILO_SITE=lantern\nWEB=0.0.0\n');
  });
  after(() => rmSync(join(site, '..'), { recursive: true, force: true }));

  test('names the release\'s Compose file, the site\'s folder, its settings and then the release\'s pins', () => {
    const env = siteComposeEnvironment({ site, env: { PATH: '/bin', KONZILO_CORE: core } });
    assert.deepEqual(env, {
      PATH: '/bin',
      KONZILO_CORE: core,
      KONZILO_SITE_DIR: site,
      COMPOSE_FILE: join(core, 'compose/compose.yaml'),
      COMPOSE_ENV_FILES: `.env,${join(core, 'versions.env')}`,
    });
  });

  test('takes the site\'s own override, where it has one, after the release\'s file', () => {
    writeFileSync(join(site, 'compose.override.yaml'), 'services: {}\n');
    try {
      assert.deepEqual(siteComposeFiles({ site, core }), [join(core, 'compose/compose.yaml'), join(site, 'compose.override.yaml')]);
    } finally {
      rmSync(join(site, 'compose.override.yaml'));
    }
    assert.deepEqual(siteComposeFiles({ site, core }), [join(core, 'compose/compose.yaml')]);
  });

  // Compose takes every relative path from the project's folder, by default the first file's, the
  // release's, and its environment has no setting for it. Compose itself reads it, where it is
  // here: the gate's Linux part runs in a container that has none.
  const compose = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' }).status === 0;
  test('takes a relative path in the site\'s own override from the site\'s folder', { skip: !compose && 'Docker\'s Compose is not here' }, () => {
    writeFileSync(join(site, 'compose.override.yaml'), 'services:\n  web:\n    volumes:\n      - ./stand-in:/stand-in:ro\n');
    try {
      const done = spawnSync('docker', siteCompose(site, ['config', '--format', 'json']), { cwd: site, env: siteComposeEnvironment({ site, env: { ...process.env, KONZILO_CORE: core } }), encoding: 'utf8' });
      assert.equal(done.status, 0, done.stderr);
      const sources = JSON.parse(done.stdout).services.web.volumes.map((volume) => volume.source);
      assert.deepEqual(sources.sort(), [site, join(site, 'stand-in')]);
    } finally {
      rmSync(join(site, 'compose.override.yaml'));
    }
  });

  test('puts the files the environment names after the release\'s, and the release\'s own once', () => {
    const env = siteComposeEnvironment({ site, env: { KONZILO_CORE: core, COMPOSE_FILE: `${join(core, 'compose/compose.yaml')}:backup.yaml:/elsewhere/free.yaml` } });
    assert.equal(env.COMPOSE_FILE, `${join(core, 'compose/compose.yaml')}:backup.yaml:/elsewhere/free.yaml`);
  });

  test('reads a server\'s settings after the site\'s, and keeps the env files the environment names, the pins last', () => {
    writeFileSync(join(site, 'server.env'), 'KONZILO_PUBLIC_HOST=www.example.com\n');
    try {
      const env = siteComposeEnvironment({ site, env: { KONZILO_CORE: core } });
      assert.equal(env.COMPOSE_ENV_FILES, `.env,server.env,${join(core, 'versions.env')}`);
      // A site's folder with a server's settings is a server's, which runs the release's overlay.
      assert.equal(env.COMPOSE_FILE, `${join(core, 'compose/compose.yaml')}:${join(core, 'compose/server.yaml')}`);
    } finally {
      rmSync(join(site, 'server.env'));
    }
    assert.equal(siteComposeEnvironment({ site, env: { KONZILO_CORE: core, COMPOSE_ENV_FILES: '.env,other.env' } }).COMPOSE_ENV_FILES, `.env,other.env,${join(core, 'versions.env')}`);
    assert.equal(siteComposeEnvironment({ site, env: { KONZILO_CORE: core, COMPOSE_ENV_FILES: `.env,${join(core, 'versions.env')}` } }).COMPOSE_ENV_FILES, `.env,${join(core, 'versions.env')}`);
  });

  test('takes a server\'s own Compose files, which its server.env names, after the release\'s and the site\'s override, a relative one from the site\'s folder', () => {
    writeFileSync(join(site, 'server.env'), 'KONZILO_PUBLIC_HOST=www.example.com\nCOMPOSE_FILE=/opt/mail.yaml:own/backup.yaml\n');
    writeFileSync(join(site, 'compose.override.yaml'), 'services: {}\n');
    try {
      const release = [join(core, 'compose/compose.yaml'), join(core, 'compose/server.yaml'), join(site, 'compose.override.yaml')];
      assert.equal(siteComposeEnvironment({ site, env: { KONZILO_CORE: core } }).COMPOSE_FILE, [...release, '/opt/mail.yaml', join(site, 'own/backup.yaml')].join(':'));
      assert.equal(siteComposeEnvironment({ site, env: { KONZILO_CORE: core, COMPOSE_FILE: '/elsewhere/free.yaml' } }).COMPOSE_FILE, [...release, '/opt/mail.yaml', join(site, 'own/backup.yaml'), '/elsewhere/free.yaml'].join(':'), 'and the environment\'s after them');
      writeFileSync(join(site, 'server.env'), 'KONZILO_PUBLIC_HOST=www.example.com\n');
      assert.equal(siteComposeEnvironment({ site, env: { KONZILO_CORE: core } }).COMPOSE_FILE, release.join(':'));
    } finally {
      rmSync(join(site, 'server.env'));
      rmSync(join(site, 'compose.override.yaml'));
    }
  });

  test('runs from this checkout where Konzilo\'s command names no release, for the core\'s own development', () => {
    assert.equal(siteComposeEnvironment({ site, env: {} }).KONZILO_CORE, checkout);
  });

  // On a Linux computer the containers' user, 1000, is another than the person, who may keep their
  // files to themselves: the overlay has the services take the site and its passwords from a copy.
  describe('of a person of another user ID than the containers\' user\'s', () => {
    let bin;
    const says = (security) => writeFileSync(join(bin, 'security'), security);
    // The environment for `person`, whose Docker is the stand-in.
    const of = (person, more = {}) => {
      const env = { PATH: `${bin}:${process.env.PATH}`, KONZILO_CORE: core, ...more };
      return environmentFor({ site, env, user: userOn({ site, env, person }) });
    };
    const filesOf = ({ COMPOSE_FILE }) => COMPOSE_FILE.split(':');
    before(() => {
      bin = join(site, '../bin');
      mkdirSync(bin);
      writeFileSync(join(bin, 'docker'), '#!/bin/sh\necho asked >>"$(dirname "$0")/asked"\ncat "$(dirname "$0")/security"\n');
      chmodSync(join(bin, 'docker'), 0o755);
    });

    test('takes the overlay on Linux for any user but 1000, and where Docker runs rootless for 1000 too, and says whom', () => {
      for (const [person, security, user] of [
        [{ platform: 'linux', uid: 1001, gid: 1001 }, '[name=seccomp]', '1001:1001'],
        [{ platform: 'linux', uid: 1002, gid: 1500 }, '[name=seccomp]', '1002:1500'],
        [{ platform: 'linux', uid: 1001, gid: 1001 }, '[name=seccomp name=rootless]', '0:0'],
        [{ platform: 'linux', uid: 1000, gid: 1000 }, '[name=seccomp name=rootless]', '0:0'],
      ]) {
        says(security);
        const env = of(person);
        assert.deepEqual(filesOf(env), [join(core, 'compose/compose.yaml'), join(core, 'compose/person.yaml')], `${person.uid}, ${security}`);
        assert.equal(env.KONZILO_PERSON_USER, user);
      }
    });

    test('takes none on macOS, for user 1000 on Linux, under user namespaces, nor on a server, whose Docker is not even asked', () => {
      for (const [person, security] of [
        [{ platform: 'darwin', uid: 501, gid: 20 }, '[name=seccomp]'],
        [{ platform: 'linux', uid: 1000, gid: 1000 }, '[name=seccomp]'],
        [{ platform: 'linux', uid: 1001, gid: 1001 }, '[name=seccomp name=userns]'],
      ]) {
        says(security);
        const env = of(person);
        assert.deepEqual(filesOf(env), [join(core, 'compose/compose.yaml')], `${person.platform} ${person.uid}, ${security}`);
        assert.equal(env.KONZILO_PERSON_USER, undefined);
      }
      writeFileSync(join(site, 'server.env'), 'KONZILO_PUBLIC_HOST=www.example.com\n');
      rmSync(join(bin, 'asked'), { force: true });
      says('[name=seccomp]');
      try {
        const release = [join(core, 'compose/compose.yaml'), join(core, 'compose/server.yaml')];
        assert.deepEqual(filesOf(of({ platform: 'linux', uid: 1001, gid: 1001 })), release);
        assert.equal(existsSync(join(bin, 'asked')), false);
        const given = environmentFor({ site, env: { KONZILO_CORE: core }, user: { uid: 1001, gid: 1001 } });
        assert.deepEqual(filesOf(given), release, 'whatever user is given');
        assert.equal(given.KONZILO_PERSON_USER, undefined);
      } finally {
        rmSync(join(site, 'server.env'));
      }
    });

    // The archive's commands copy the site's folder first where a person is named, by a service that
    // only the overlay has (src/archive/compose-project.js).
    test('names no person where it takes no overlay, whatever the shell names', () => {
      const shell = { KONZILO_CORE: core, KONZILO_PERSON_USER: '5:5', KONZILO_SITE_STATE: 'x' };
      const env = environmentFor({ site, env: shell, user: null });
      assert.deepEqual([env.KONZILO_PERSON_USER, env.KONZILO_SITE_STATE], [undefined, undefined]);
      assert.equal(environmentFor({ site, env: shell, user: { uid: 1001, gid: 1001 } }).KONZILO_PERSON_USER, '1001:1001');
    });

    // As under `sudo`, where only Docker's own user may reach Docker: a container's root reads no more
    // of another's files than their owner lets it, and a file's owner reads them all.
    test('starts the copy for whoever the site\'s folder is, where root does', () => {
      const env = { PATH: `${bin}:${process.env.PATH}` };
      const root = { platform: 'linux', uid: 0, gid: 0 };
      says('[name=seccomp]');
      assert.equal(userOn({ site, env, person: root, owner: () => ({ uid: 1000, gid: 1000 }) }), null);
      assert.deepEqual(userOn({ site, env, person: root, owner: () => ({ uid: 1001, gid: 1500 }) }), { uid: 1001, gid: 1500 });
      assert.deepEqual(userOn({ site, env, person: root, owner: () => ({ uid: 0, gid: 0 }) }), { uid: 0, gid: 0 });
    });

    // To find it runs Docker, which a caller that only wants the settings has no need of.
    test('is told whom by every caller', () => {
      assert.throws(() => environmentFor({ site, env: { KONZILO_CORE: core } }), TypeError);
    });

    // Last, since a secret the site's own files give the seed is one more file of the person's.
    test('names it once, after the site\'s own override and the files the environment names', () => {
      says('[name=seccomp]');
      writeFileSync(join(site, 'compose.override.yaml'), 'services: {}\n');
      try {
        const person = { platform: 'linux', uid: 1001, gid: 1001 };
        const last = [join(core, 'compose/compose.yaml'), join(site, 'compose.override.yaml'), '/elsewhere/free.yaml', join(core, 'compose/person.yaml')];
        const first = of(person, { COMPOSE_FILE: '/elsewhere/free.yaml' });
        assert.deepEqual(filesOf(first), last);
        assert.deepEqual(filesOf(of(person, first)), last, 'and of an environment that names it');
      } finally {
        rmSync(join(site, 'compose.override.yaml'));
      }
    });

    // By which Compose makes the containers that read the site anew at a start, and no others.
    test('says how the site\'s files stand, another once one is changed, new or gone, but none that no container reads', () => {
      says('[name=seccomp]');
      const state = () => of({ platform: 'linux', uid: 1001, gid: 1001 }).KONZILO_SITE_STATE;
      const first = state();
      assert.match(first, /^[0-9a-f]{16,}$/);
      assert.equal(state(), first);
      mkdirSync(join(site, 'src'));
      writeFileSync(join(site, 'src/page.astro'), 'one');
      const second = state();
      assert.notEqual(second, first);
      writeFileSync(join(site, 'src/page.astro'), 'more');
      assert.notEqual(state(), second);
      rmSync(join(site, 'src'), { recursive: true });
      mkdirSync(join(site, 'dist'));
      writeFileSync(join(site, 'dist/index.html'), 'built');
      assert.equal(state(), first);
      rmSync(join(site, 'dist'), { recursive: true });
      assert.equal(siteComposeEnvironment({ site, env: { KONZILO_CORE: core } }).KONZILO_SITE_STATE, undefined, 'where the containers read the folder itself');
    });
  });
});
