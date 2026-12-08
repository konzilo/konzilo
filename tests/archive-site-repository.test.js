// The site repository in an archive (ADR 0006): its tracked changes named, since a bundle holds
// only what is committed; a bundle of every ref, which a clone checks out; and a folder told to be
// the archive's site by its commit, at or after the bundle's, and another site's told apart.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { bundleHead, bundleSite, holdsCommit, trackedChanges } from '../src/archive/site-repository.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-archive-site-'));
after(() => rmSync(folder, { recursive: true, force: true }));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' } }).trim();

const site = (name) => {
  const path = join(folder, name);
  execFileSync('git', ['init', '-q', '-b', 'main', path]);
  writeFileSync(join(path, '.env'), `KONZILO_SITE=${name}\n`);
  writeFileSync(join(path, 'site-description.json'), '{}\n');
  git(path, 'add', '.');
  git(path, 'commit', '-q', '-m', `Create the site ${name} with new-site`);
  return path;
};

test('names the tracked changes, staged or not, and not a file Git does not track', async () => {
  const acme = site('acme');
  assert.deepEqual(await trackedChanges(acme), []);
  writeFileSync(join(acme, 'archive.konzilo'), 'not tracked');
  assert.deepEqual(await trackedChanges(acme), []);
  writeFileSync(join(acme, '.env'), 'KONZILO_SITE=acme\nKONZILO_PEOPLE=anna:admin\n');
  writeFileSync(join(acme, 'site-description.json'), '{"name":"Acme"}\n');
  git(acme, 'add', 'site-description.json');
  assert.deepEqual((await trackedChanges(acme)).sort(), ['.env', 'site-description.json']);
});

test('names a file renamed by both its paths, whole, the new one first', async () => {
  const acme = site('acme-renamed');
  git(acme, 'mv', 'site-description.json', 'description.json');
  assert.deepEqual(await trackedChanges(acme), ['description.json', 'site-description.json']);
  writeFileSync(join(acme, '.env'), 'KONZILO_SITE=acme-renamed\nKONZILO_PEOPLE=anna:admin\n');
  assert.deepEqual((await trackedChanges(acme)).sort(), ['.env', 'description.json', 'site-description.json']);
});

test('bundles every ref, which a clone checks out, and tells the archive\'s site from another', async () => {
  const acme = site('acme-bundled');
  git(acme, 'branch', 'design');
  const bundle = join(folder, 'site.bundle');
  await bundleSite(acme, bundle);
  const commit = git(acme, 'rev-parse', 'HEAD');
  assert.equal(await bundleHead(bundle, folder), commit);
  const clone = join(folder, 'clone');
  git(folder, 'clone', '-q', bundle, clone);
  assert.equal(readFileSync(join(clone, '.env'), 'utf8'), 'KONZILO_SITE=acme-bundled\n');
  assert.equal(await holdsCommit(clone, commit), true);
  writeFileSync(join(clone, 'later.txt'), 'a later change of the code');
  git(clone, 'add', '.');
  git(clone, 'commit', '-q', '-m', 'Later');
  assert.equal(await holdsCommit(clone, commit), true, 'a folder after the archive\'s commit');
  assert.equal(await holdsCommit(site('other'), commit), false, 'another site, which never had the commit');
});
