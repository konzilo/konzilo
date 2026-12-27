// What the gate reads of what its acceptance files run on (scripts/gate-identity.js): each file by
// its own text and the acceptance files it imports, the rest of the tree as one, the versions a
// lock names, and the browsers of a clone.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { browsersOf, digestOf, probeOf, resolvedFrom, treeOf } from '../scripts/gate-identity.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// A repository with `files`, each path and its text, committed.
const repository = (files) => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-gate-identity-${process.pid}-`));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(folder, path, '..'), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  const git = (...args) => execFileSync('git', args, { cwd: folder, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' } });
  git('init', '--quiet', '--initial-branch=main');
  const commit = () => {
    git('add', '--all');
    git('commit', '--quiet', '--message=change');
  };
  commit();
  return { folder, change(path, text) { writeFileSync(join(folder, path), text); commit(); } };
};

test('a change to the time budgets changes nothing a file runs on', () => {
  const repo = repository({
    'acceptance/a.test.js': 'export {};\n',
    'acceptance/budgets.json': '{ "seconds": { "acceptance/a.test.js": 40 } }\n',
    'src/index.js': 'export default 1;\n',
  });
  try {
    const first = treeOf(repo.folder);
    assert.deepEqual(first.files, ['acceptance/a.test.js']);
    repo.change('acceptance/budgets.json', '{ "seconds": { "acceptance/a.test.js": 30 } }\n');
    assert.deepEqual(treeOf(repo.folder), first);
  } finally {
    rmSync(repo.folder, { recursive: true, force: true });
  }
});

test('a change to one acceptance file changes its own part alone, and a shared helper the shared part', () => {
  const repo = repository({
    'acceptance/a.test.js': "import { site } from './lib/site.js';\n",
    'acceptance/b.test.js': "import { helper } from './b-helper.test.js';\n",
    'acceptance/b-helper.test.js': 'export const helper = 1;\n',
    'acceptance/lib/site.js': 'export const site = 1;\n',
    'src/index.js': 'export default 1;\n',
  });
  try {
    const first = treeOf(repo.folder);
    assert.deepEqual(first.files, ['acceptance/a.test.js', 'acceptance/b-helper.test.js', 'acceptance/b.test.js']);
    repo.change('acceptance/a.test.js', "import { site } from './lib/site.js';\n// changed\n");
    const second = treeOf(repo.folder);
    assert.notEqual(second.own['acceptance/a.test.js'], first.own['acceptance/a.test.js']);
    assert.equal(second.own['acceptance/b.test.js'], first.own['acceptance/b.test.js']);
    assert.equal(second.shared, first.shared);
    // The acceptance files whose texts are each one's own.
    assert.deepEqual(second.texts, { 'acceptance/a.test.js': ['acceptance/a.test.js'], 'acceptance/b-helper.test.js': ['acceptance/b-helper.test.js'], 'acceptance/b.test.js': ['acceptance/b-helper.test.js', 'acceptance/b.test.js'] });
    // A file another imports is part of that one's own.
    repo.change('acceptance/b-helper.test.js', 'export const helper = 2;\n');
    const third = treeOf(repo.folder);
    assert.notEqual(third.own['acceptance/b.test.js'], second.own['acceptance/b.test.js']);
    assert.equal(third.own['acceptance/a.test.js'], second.own['acceptance/a.test.js']);
    repo.change('acceptance/lib/site.js', 'export const site = 2;\n');
    const fourth = treeOf(repo.folder);
    assert.notEqual(fourth.shared, third.shared);
    assert.deepEqual(fourth.own, third.own);
  } finally {
    rmSync(repo.folder, { recursive: true, force: true });
  }
});

test('the versions a lock names change with any package, but not with where the core lies', () => {
  const lock = (core, vite) => ({ packages: { '': { name: 'site' }, 'node_modules/@konzilo/core': { version: '1.0.0', resolved: `file:${core}` }, 'node_modules/vite': { version: vite, integrity: `sha512-${vite}` } } });
  assert.equal(resolvedFrom(lock('../a', '8.4.4')), resolvedFrom(lock('../../b', '8.4.4')));
  assert.notEqual(resolvedFrom(lock('../a', '8.4.4')), resolvedFrom(lock('../a', '8.4.5')));
  assert.equal(resolvedFrom({ packages: { '': {} } }), null);
  assert.equal(resolvedFrom(null), null);
});

test("reads a clone's browsers", () => {
  const clone = mkdtempSync(join(tmpdir(), `konzilo-gate-identity-${process.pid}-`));
  try {
    assert.equal(browsersOf(clone), null);
    mkdirSync(join(clone, 'node_modules/playwright-core'), { recursive: true });
    writeFileSync(join(clone, 'node_modules/playwright-core/browsers.json'), JSON.stringify({ browsers: [{ name: 'webkit', revision: '2300' }, { name: 'chromium', revision: '1200', browserVersion: '143.0' }] }));
    assert.equal(browsersOf(clone), 'chromium 1200 (143.0); webkit 2300');
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
});

test("reads an image by its layers and configuration, not by the project Compose built it for", () => {
  const image = (project, layers = ['sha256:a', 'sha256:b'], labels = {}) => ({
    Id: `sha256:${project}`,
    Created: project === 'one' ? '2026-12-01T00:00:00Z' : '2026-12-02T00:00:00Z',
    RootFS: { Type: 'layers', Layers: layers },
    Config: { Env: ['PATH=/usr/bin'], Cmd: ['node'], Labels: { 'com.docker.compose.project': project, 'com.docker.compose.service': 'web', 'com.docker.compose.version': '5.7.1', ...labels } },
  });
  assert.equal(digestOf(image('one')), digestOf(image('two')));
  // Of the services that share an image, Compose names whichever it built it for last.
  assert.equal(digestOf(image('one', undefined, { 'com.docker.compose.service': 'editors' })), digestOf(image('one', undefined, { 'com.docker.compose.service': 'visitors' })));
  assert.notEqual(digestOf(image('one')), digestOf(image('one', ['sha256:a', 'sha256:c'])));
  assert.notEqual(digestOf(image('one')), digestOf(image('one', undefined, { 'org.opencontainers.image.version': '2' })));
});

// The probe site's images are built as a site's start builds them (src/site-compose.js): from the
// folder `konzilo new-site` made, with the site's own settings, which name its project and its
// images, and so is what the gate keeps of them read. A stand-in for Docker keeps each call.
test("builds the probe site's images with the settings of the site konzilo new-site made, and hands the same site to be kept", () => {
  const calls = [];
  const docker = (args, { cwd, env } = {}) => {
    const settings = cwd && existsSync(join(cwd, '.env')) ? readFileSync(join(cwd, '.env'), 'utf8') : null;
    calls.push({ args, cwd, env: env && { COMPOSE_FILE: env.COMPOSE_FILE, COMPOSE_ENV_FILES: env.COMPOSE_ENV_FILES, KONZILO_SITE_DIR: env.KONZILO_SITE_DIR }, settings });
    if (args[0] === 'compose') return { status: 0, stdout: '', stderr: '' };
    if (args[0] === 'image' && args[1] === 'inspect') return { status: 0, stdout: JSON.stringify({ RootFS: { Layers: [`sha256:${args[2]}`] }, Config: {} }), stderr: '' };
    if (args[0] === 'create') return { status: 1, stdout: '', stderr: 'no such image' };
    return { status: 0, stdout: '', stderr: '' };
  };
  let kept = null;
  const probed = probeOf(core, { say: () => {}, keep: (given) => { kept = given; return true; }, docker });
  const build = calls.find(({ args }) => args.includes('build'));
  assert.ok(build, calls.map(({ args }) => args.join(' ')).join('\n'));
  assert.deepEqual(build.args, ['compose', '--project-directory', build.cwd, 'build', '--quiet']);
  assert.equal(build.env.KONZILO_SITE_DIR, build.cwd);
  // The site's settings, which name its project and its images, then the release's pins.
  assert.deepEqual(build.env.COMPOSE_ENV_FILES.split(','), ['.env', join(core, 'versions.env')]);
  assert.match(build.settings, /^KONZILO_SITE=gate-probe-\d+$/m);
  assert.equal(build.env.COMPOSE_FILE, join(core, 'compose/compose.yaml'));
  assert.deepEqual(kept.directory, build.cwd);
  assert.deepEqual({ COMPOSE_FILE: kept.env.COMPOSE_FILE, COMPOSE_ENV_FILES: kept.env.COMPOSE_ENV_FILES, KONZILO_SITE_DIR: kept.env.KONZILO_SITE_DIR }, build.env);
  assert.notEqual(probed.images, null, 'the images read by their digests');
  assert.equal(existsSync(build.cwd), false, 'and the probe site removed');
});
