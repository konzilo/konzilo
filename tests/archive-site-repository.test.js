// The site repository in an archive (ADR 0006): its tracked changes named, since a bundle holds
// only what is committed; a bundle of every ref, which a clone checks out; a folder told to be
// the archive's site by its commit, at or after the bundle's, and another site's told apart; two
// folders told to be copies of one site; and on a server, a site's folder that holds nothing but
// what `konzilo new-site` made given the archive's files, their major read before they are taken.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { archiveFiles, bundleHead, bundleSite, holdsCommit, holdsNewSiteAlone, isCopyOf, takeArchiveFiles, trackedChanges, UPDATE_REMOTE } from '../src/archive/site-repository.js';
import { newSite } from '../src/developer/new-site.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-site-${process.pid}-`));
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

// `konzilo update --major` of an earlier release made its commit at another moment each time, so an
// archive of an update that was brought back and made again is at a commit the folder has let go of.
test('takes a commit made anew, of the same files on the same commit, for the archive\'s own, and no other', async () => {
  const acme = site('acme-again');
  const name = (major, message = `Name ${major}`) => {
    writeFileSync(join(acme, 'package.json'), `{"engines":{"konzilo":"${major}"}}\n`);
    git(acme, 'add', '.');
    git(acme, 'commit', '-q', '-m', message);
    return git(acme, 'rev-parse', 'HEAD');
  };
  const first = git(acme, 'rev-parse', 'HEAD');
  const archived = name('0.44');
  git(acme, 'reset', '-q', '--hard', first);
  assert.equal(await holdsCommit(acme, archived), false, 'the version before, whose files are others');
  const again = name('0.44', 'Name 0.44, later');
  assert.notEqual(again, archived);
  assert.equal(await holdsCommit(acme, archived), true);
  writeFileSync(join(acme, 'later.txt'), 'a later change of the site');
  git(acme, 'add', '.');
  git(acme, 'commit', '-q', '-m', 'Later');
  assert.equal(await holdsCommit(acme, archived), true, 'a folder after it');
  // The same files on another commit are another history.
  git(acme, 'reset', '-q', '--hard', first);
  git(acme, 'commit', '-q', '--allow-empty', '-m', 'Another');
  name('0.44');
  assert.equal(await holdsCommit(acme, archived), false);
  // Nor is a first commit, which stands on none, another site's first of the same files.
  git(acme, 'checkout', '-q', '--orphan', 'other', first);
  git(acme, 'commit', '-q', '-m', 'Another first');
  assert.equal(await holdsCommit(acme, first), false);
});

// A site's folder on a server as the install line makes one with no repository, by new-site, whose
// files a backup's or an archive's are taken in place of, and one that holds anyone's work.
test('tells a folder that holds nothing but what new-site made from one that holds any work, or follows a repository', async () => {
  const made = (name) => newSite({ name, within: folder, release: '0.42.0', author: { name: 'A', email: 'a@example.com' } }).folder;
  const own = made('own');
  writeFileSync(join(own, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
  assert.equal(await holdsNewSiteAlone(own), true, 'with a server\'s settings, which Git does not track');
  git(own, 'remote', 'add', UPDATE_REMOTE, 'https://example.org/later.git');
  assert.equal(await holdsNewSiteAlone(own), true, 'a repository an update named and did not pass with');
  git(own, 'remote', 'add', 'origin', 'https://example.org/own.git');
  assert.equal(await holdsNewSiteAlone(own), false, 'a repository of its own');
  const changed = made('changed');
  writeFileSync(join(changed, 'package.json'), '{}\n');
  assert.equal(await holdsNewSiteAlone(changed), false, 'a change no commit holds');
  git(changed, 'commit', '-q', '-a', '--allow-empty-message', '-m', '');
  assert.equal(await holdsNewSiteAlone(changed), false, 'a commit of its own, its message empty');
  const stashed = made('stashed');
  git(stashed, 'branch', 'work');
  assert.equal(await holdsNewSiteAlone(stashed), true, 'another branch at the same commit');
  git(stashed, 'switch', '-q', 'work');
  writeFileSync(join(stashed, 'README.md'), 'Ours\n');
  git(stashed, 'commit', '-q', '-a', '-m', 'Ours');
  git(stashed, 'switch', '-q', 'main');
  assert.equal(await holdsNewSiteAlone(stashed), false, 'a commit on another branch');
  assert.equal(await holdsNewSiteAlone(site('another-way')), false, 'a commit new-site did not make');
  assert.equal(await holdsNewSiteAlone(folder), false, 'no repository');
});

test('reads the major the archive\'s files name before it takes them, and then moves the folder\'s branch to them, leaving what Git does not track', async () => {
  const archived = site('archived');
  writeFileSync(join(archived, 'package.json'), `${JSON.stringify({ name: 'archived', engines: { konzilo: '0.42' } })}\n`);
  git(archived, 'add', '.');
  git(archived, 'commit', '-q', '-m', 'Name the major');
  const bundle = join(folder, 'archived.bundle');
  await bundleSite(archived, bundle);
  const commit = git(archived, 'rev-parse', 'HEAD');

  const fresh = site('fresh');
  writeFileSync(join(fresh, 'package.json'), `${JSON.stringify({ name: 'fresh', engines: { konzilo: '0.43' } })}\n`);
  git(fresh, 'add', '.');
  git(fresh, 'commit', '-q', '-m', 'Name the newest major');
  writeFileSync(join(fresh, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
  const before = git(fresh, 'rev-parse', 'HEAD');

  const files = await archiveFiles(fresh, bundle);
  assert.deepEqual(files, { commit, major: '0.42' });
  assert.equal(git(fresh, 'rev-parse', 'HEAD'), before, 'nothing is taken yet');
  await takeArchiveFiles(fresh, commit);
  assert.equal(git(fresh, 'rev-parse', 'HEAD'), commit);
  assert.equal(git(fresh, 'symbolic-ref', '--short', 'HEAD'), 'main', 'on its own branch');
  assert.equal(JSON.parse(readFileSync(join(fresh, 'package.json'), 'utf8')).engines.konzilo, '0.42');
  assert.equal(readFileSync(join(fresh, '.env'), 'utf8'), 'KONZILO_SITE=archived\n');
  assert.equal(readFileSync(join(fresh, 'server.env'), 'utf8'), 'KONZILO_PUBLIC_HOST=example.org\n', 'the server\'s settings, which Git does not track');
  assert.equal(await holdsCommit(fresh, commit), true);
});

test('gives no major where the archive\'s files name none', async () => {
  const bare = site('nameless');
  const bundle = join(folder, 'nameless.bundle');
  await bundleSite(bare, bundle);
  assert.equal((await archiveFiles(site('another'), bundle)).major, null);
});

test('tells the copies of one site from sites that began as one, by the repository each comes from', async () => {
  const base = site('copies-base');
  const cloned = (name, origin = null, ...options) => {
    const at = join(folder, `copies-${name}`);
    git(folder, 'clone', '-q', ...options, `file://${base}`, at);
    if (origin) git(at, 'remote', 'set-url', 'origin', origin);
    return at;
  };
  const are = async (one, two) => [await isCopyOf(one, two), await isCopyOf(two, one)];
  let count = 0;
  const byAddress = (...origins) => are(...origins.map((origin, index) => cloned(`by-address-${(count += 1)}-${index}`, origin)));
  const [YES, NO] = [[true, true], [false, false]];

  // One repository, however it is reached.
  const ssh = 'git@git.example:agency/quay.git';
  for (const other of [ssh, 'https://git.example/agency/quay', 'https://anna@git.example/agency/quay.git/', 'ssh://git@git.example:2222/agency/quay.git', 'git@GIT.example:agency/quay']) assert.deepEqual(await byAddress(ssh, other), YES, other);
  for (const other of ['git@git.example:agency/harbour.git', 'https://git.example/other/quay.git', 'https://other.example/agency/quay.git', 'https://git.example/agency/Quay.git']) assert.deepEqual(await byAddress(ssh, other), NO, other);
  assert.deepEqual(await byAddress('http://localhost:3000/agency/quay.git', 'http://localhost:4000/agency/quay.git'), NO, 'two servers on one host');

  // A clone of the other's folder, whatever repository that one comes from, and a worktree of it.
  const own = cloned('own', ssh);
  const ofOwn = join(folder, 'copies-of-own');
  git(folder, 'clone', '-q', own, ofOwn);
  assert.deepEqual(await are(own, ofOwn), YES);
  const worktree = join(folder, 'copies-worktree');
  git(own, 'worktree', 'add', '-q', '--detach', worktree);
  assert.deepEqual([await are(own, worktree), await are(ofOwn, worktree)], [YES, YES]);
  assert.deepEqual(await are(own, cloned('shallow', ssh, '--depth=1')), YES);

  // One that names no repository, such as a site begun from the base before it has one of its own.
  const none = cloned('none');
  git(none, 'remote', 'remove', 'origin');
  assert.deepEqual([await are(own, none), await are(base, none)], [NO, NO]);

  // Two sites in one repository, and one with nothing in common, though it names the same.
  for (const name of ['north', 'south']) mkdirSync(join(own, name));
  assert.deepEqual([await are(join(own, 'north'), join(own, 'south')), await are(join(own, 'north'), own)], [NO, NO]);
  const unrelated = site('copies-unrelated');
  git(unrelated, 'remote', 'add', 'origin', ssh);
  assert.deepEqual(await are(own, unrelated), NO);
});
