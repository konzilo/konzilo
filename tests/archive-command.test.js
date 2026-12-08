// What `konzilo export` and `konzilo import` are asked, and what they see of a site's Compose
// project: an archive of the site only with its kind and its lock named, the release alone with
// neither; the project's volumes, images, Forgejo's version and hosts as Compose resolves them; and
// an import refused, before it changes anything, for the release alone, another site, a folder
// without the archive's commit, and a whole archive of a local copy on a host that is not one.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { exportRequest, importRequest, UsageError } from '../src/archive/command.js';
import { projectOf } from '../src/archive/compose-project.js';
import { refusalOf } from '../src/archive/import.js';
import { instructionOf } from '../src/archive/instruction.js';

test('an archive of the site names its kind and its lock, and the release alone neither', () => {
  assert.deepEqual(exportRequest(['--whole', '--unlocked']), { holds: ['site', 'release'], kind: 'whole', lock: 'unlocked', file: undefined });
  assert.deepEqual(exportRequest(['--whole', '--unlocked', '--site-only', 'backups/']), { holds: ['site'], kind: 'whole', lock: 'unlocked', file: 'backups/' });
  assert.deepEqual(exportRequest(['--release-only', 'pages.konzilo']), { holds: ['release'], kind: 'release', lock: null, file: 'pages.konzilo' });
  assert.throws(() => exportRequest(['--unlocked']), (error) => error instanceof UsageError && /--whole/.test(error.message));
  assert.throws(() => exportRequest(['--whole']), /--unlocked leaves it open/);
  assert.throws(() => exportRequest(['--release-only', '--unlocked']), /neither whole nor locked/);
  assert.throws(() => exportRequest(['--release-only', '--site-only']), /not both/);
  assert.throws(() => exportRequest(['--whole', '--unlocked', '--encrypt']), /does not know --encrypt/);
  assert.deepEqual(importRequest(['acme.konzilo']), { file: 'acme.konzilo', replace: false });
  assert.deepEqual(importRequest(['--replace', 'acme.konzilo']), { file: 'acme.konzilo', replace: true });
  assert.throws(() => importRequest([]), /archive's file/);
});

const CONFIG = {
  name: 'acme-copy',
  services: {
    seed: { environment: { KONZILO_SITE: 'acme' } },
    forgejo: { image: 'data.forgejo.org/forgejo/forgejo:17.0.2-rootless@sha256:39362ab93a94c0c9b8b330d2a877ddbb3f02fa8c0cba1b8d686d437b39f36a04' },
    builder: {
      image: 'konzilo-builder:acme',
      environment: {
        KONZILO_SITE_ORIGIN: 'http://localhost:20011',
        KONZILO_ADMIN_ORIGIN: 'http://localhost:20012',
        KONZILO_FORGEJO_ORIGIN: 'http://localhost:20013',
        KONZILO_PREVIEW_ORIGIN: 'http://localhost:20014',
      },
    },
  },
  volumes: { 'forgejo-data': { name: 'acme-copy_forgejo-data' }, state: { name: 'acme-copy_state' } },
  secrets: { 'instance-password': { name: 'acme-copy_instance-password', file: '/sites/acme/local-secrets/instance-password' } },
};

test('reads the project as Compose resolves it, under a project name of its own', () => {
  assert.deepEqual(projectOf(CONFIG), {
    name: 'acme-copy',
    site: 'acme',
    volumes: { 'forgejo-data': 'acme-copy_forgejo-data', state: 'acme-copy_state' },
    images: { core: 'konzilo-builder:acme', forgejo: CONFIG.services.forgejo.image },
    forgejo: '17.0.2',
    hosts: ['localhost'],
    local: true,
    instancePassword: '/sites/acme/local-secrets/instance-password',
  });
  const server = structuredClone(CONFIG);
  for (const [name, host] of [['KONZILO_SITE_ORIGIN', 'acme.example'], ['KONZILO_ADMIN_ORIGIN', 'admin.acme.example'], ['KONZILO_FORGEJO_ORIGIN', 'git.acme.example'], ['KONZILO_PREVIEW_ORIGIN', 'preview.acme.example']]) server.services.builder.environment[name] = `https://${host}`;
  assert.deepEqual(projectOf(server).hosts, ['acme.example', 'admin.acme.example', 'git.acme.example', 'preview.acme.example']);
  assert.equal(projectOf(server).local, false);
  assert.throws(() => projectOf({ name: 'x', services: {} }), /not a Konzilo site/);
});

const manifest = (more = {}) => ({ format: 1, kind: 'whole', holds: ['site', 'release'], visitorsLeftOnServer: false, site: 'acme', made: '2026-12-08T09:38:05Z', core: '0.32.0', forgejo: '17.0.2', hosts: ['localhost'], parts: [], ...more });
const local = projectOf(CONFIG);
const server = { ...local, hosts: ['acme.example'], local: false };

test('refuses, before anything changes, what an import cannot take', () => {
  assert.equal(refusalOf(manifest(), local, { bundled: true }), null);
  assert.match(refusalOf(manifest({ kind: 'release', holds: ['release'] }), local, { bundled: false }), /release in use alone.* cannot be imported/);
  assert.match(refusalOf(manifest({ site: 'other' }), local, { bundled: true }), /of the site other, and this folder is the site acme's/);
  assert.match(refusalOf(manifest(), local, { bundled: false }), /lacks the commit/);
  assert.match(refusalOf(manifest(), server, { bundled: true }), /whole archive is of a local copy.* Export the local copy scrubbed/);
  assert.equal(refusalOf(manifest({ hosts: ['acme.example'] }), server, { bundled: true }), null, 'a live site\'s whole archive');
  assert.equal(refusalOf(manifest({ hosts: ['acme.example'] }), local, { bundled: true }), null, 'a live site brought to a local copy');
});

test('the instruction says what each part is, how to run and check the site, and what it leaves out', () => {
  const text = instructionOf(manifest());
  for (const said of ['site.bundle', 'forgejo/forgejo.db', 'forgejo/lfs/<ID>', 'forgejo/keys/', 'state/', 'service/service.sqlite', 'release/', 'git clone site.bundle acme', 'git clone --branch v0.32.0 https://github.com/konzilo/konzilo.git', 'npx konzilo import', 'docker compose up --wait', 'sign in', 'Send a form', 'static web host', 'a form says that it was not sent', 'What it leaves out', 'https://registry.npmjs.org/', 'belongs to whoever runs this machine']) {
    assert.ok(text.includes(said), said);
  }
  const alone = instructionOf(manifest({ kind: 'release', holds: ['release'] }));
  assert.match(alone, /cannot be imported/);
  assert.ok(!alone.includes('site.bundle'));
  assert.ok(alone.includes('release/pages/'));
});

test('a new site keeps an archive written in its folder out of its repository', () => {
  const ignored = readFileSync(new URL('../site-template/files/.gitignore', import.meta.url), 'utf8').split('\n');
  assert.ok(ignored.includes('*.konzilo'));
  assert.ok(ignored.includes('*.konzilo.age'));
});
