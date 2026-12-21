// What the purge suites ask of a repository cloned anew (acceptance/lib/cloned.js): every path
// any commit of any branch holds, each file of each commit that holds a marker, and how many
// lines of the saves' messages hold it, read in a mirror clone, which has no work tree; and a
// search that fails says so, where one that finds nothing is an answer.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { readOfClone, searchOfClone } from '../acceptance/lib/cloned.js';

const environment = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };

// A folder of the test `t`'s own, which goes with it.
const folderOf = (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-cloned-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
};

// A mirror clone of a repository with three saves: a file that holds the marker, the same file
// without it, and another file, saved with a message that names the marker in capitals.
const mirror = (t) => {
  const folder = folderOf(t);
  const work = join(folder, 'work');
  mkdirSync(work);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Someone', '-c', 'user.email=someone@localhost.invalid', ...args], { cwd: work, env: environment, encoding: 'utf8' }).trim();
  git('init', '--quiet', '--initial-branch=main');
  mkdirSync(join(work, 'articles'));
  writeFileSync(join(work, 'articles/one.md'), 'A paragraph that says the-marker, with a quote\'s mark.\n');
  git('add', '.');
  git('commit', '--quiet', '--message', 'First');
  const first = git('rev-parse', 'HEAD');
  writeFileSync(join(work, 'articles/one.md'), 'A paragraph that says nothing.\n');
  git('commit', '--quiet', '--all', '--message', 'Second');
  writeFileSync(join(work, 'other.md'), 'Another file.\n');
  git('add', '.');
  git('commit', '--quiet', '--message', 'Third, which names THE-MARKER');
  const clone = join(folder, 'clone');
  execFileSync('git', ['clone', '--quiet', '--mirror', work, clone], { env: environment });
  return { clone, first };
};
const searched = (folder, marker, options) => spawnSync('sh', ['-c', ['set -e', ...searchOfClone(marker, options)].join('\n')], { cwd: folder, env: environment, encoding: 'utf8' });

test('finds a marker in a file of an old commit of a mirror clone, with every path any commit holds', (t) => {
  const { clone, first } = mirror(t);
  const run = searched(clone, 'the-marker');
  assert.equal(run.status, 0, run.stderr);
  const read = readOfClone(run.stdout);
  assert.deepEqual(read.marked, [`${first}:articles/one.md`]);
  assert.deepEqual([...read.paths], ['articles/one.md', 'other.md']);
  assert.equal(read.messages, 0, 'a message in another case is not counted');
});

test('finds nothing where no commit holds the marker, which is an answer and no failure', (t) => {
  const { clone } = mirror(t);
  const run = searched(clone, 'no-such-word');
  assert.equal(run.status, 0, run.stderr);
  const read = readOfClone(run.stdout);
  assert.deepEqual([read.marked, read.messages], [[], 0]);
});

test('searches in any case where asked, the messages of the saves too', (t) => {
  const { clone, first } = mirror(t);
  const read = readOfClone(searched(clone, 'The-Marker', { anyCase: true }).stdout);
  assert.deepEqual([read.marked, read.messages], [[`${first}:articles/one.md`], 1]);
});

test('takes a marker with a quotation mark of the shell\'s as it stands', (t) => {
  const { clone, first } = mirror(t);
  assert.deepEqual(readOfClone(searched(clone, 'quote\'s mark').stdout).marked, [`${first}:articles/one.md`]);
});

test('fails where the search fails', (t) => {
  const folder = folderOf(t);
  assert.notEqual(searched(folder, 'the-marker').status, 0, 'where there is no repository');
  // A file of the first commit that the clone has lost, which only the search of that commit meets.
  const { clone, first } = mirror(t);
  const blob = execFileSync('git', ['rev-parse', `${first}:articles/one.md`], { cwd: clone, env: environment, encoding: 'utf8' }).trim();
  rmSync(join(clone, 'objects', blob.slice(0, 2), blob.slice(2)));
  assert.notEqual(searched(clone, 'the-marker').status, 0, 'where a commit\'s file cannot be read');
});
