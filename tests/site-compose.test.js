// How Compose runs a site's project (ADR 0011): a site's own files hold no Compose file of
// Konzilo's, so every Compose command of a site is given the release's, from the release in use
// (KONZILO_CORE, which Konzilo's command names), with the site's folder, its settings and then the
// release's pins, and the site's own override where it has one, as Compose takes one by itself.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { siteCompose, siteComposeEnvironment, siteComposeFiles } from '../src/site-compose.js';

const checkout = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');

describe('a site\'s Compose environment', () => {
  let site;
  let core;
  before(() => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-site-compose-')));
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
});
