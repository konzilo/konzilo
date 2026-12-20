// What the gate reads of what its acceptance files run on (scripts/gate-identity.js): each file by
// its own text and the acceptance files it imports, the rest of the tree as one, the versions a
// lock names, and the browsers and profile of a clone.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { browsersOf, digestOf, profileOf, resolvedFrom, treeOf } from '../scripts/gate-identity.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// A repository with `files`, each path and its text, committed.
const repository = (files) => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-gate-identity-'));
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
  const lock = (core, vite) => ({ packages: { '': { name: 'site' }, 'node_modules/@kntnt/konzilo': { version: '1.0.0', resolved: `file:${core}` }, 'node_modules/vite': { version: vite, integrity: `sha512-${vite}` } } });
  assert.equal(resolvedFrom(lock('../a', '8.4.4')), resolvedFrom(lock('../../b', '8.4.4')));
  assert.notEqual(resolvedFrom(lock('../a', '8.4.4')), resolvedFrom(lock('../a', '8.4.5')));
  assert.equal(resolvedFrom({ packages: { '': {} } }), null);
  assert.equal(resolvedFrom(null), null);
});

test("reads a clone's browsers and the profile its harness makes sites in", () => {
  const clone = mkdtempSync(join(tmpdir(), 'konzilo-gate-identity-'));
  try {
    assert.equal(browsersOf(clone), null);
    mkdirSync(join(clone, 'node_modules/playwright-core'), { recursive: true });
    writeFileSync(join(clone, 'node_modules/playwright-core/browsers.json'), JSON.stringify({ browsers: [{ name: 'webkit', revision: '2300' }, { name: 'chromium', revision: '1200', browserVersion: '143.0' }] }));
    assert.equal(browsersOf(clone), 'chromium 1200 (143.0); webkit 2300');
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
  assert.equal(profileOf(core), 'ceilings');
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
