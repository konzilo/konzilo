// When a gate owes the live run and the exit test, the runs on a throwaway server (scripts/live-run.js,
// ADR 0014): by the paths a merge changes, once for each change, and started only where the
// environment names a lab.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { owedBy, owedSince, ranOnServer, serverRunFor } from '../scripts/live-run.js';

const LAB = { KONZILO_TEST_SERVERS: 'hetzner', KONZILO_TEST_DNS: 'cloudns' };

test('a change to what runs on a server owes both, naming what changed', () => {
  for (const path of ['compose/server.yaml', 'compose/web/Caddyfile', 'compose/seed/seed.js', 'acceptance/lib/site.js', 'server/site.test.js', 'server/lib/lab.js', 'src/archive/export.js']) {
    const { live, exit } = owedBy([path, 'src/cms/index.js']);
    assert.deepEqual(live, { owed: true, why: `it changes ${path}` });
    assert.deepEqual(exit, live);
  }
});

test('a change to anything else owes neither', () => {
  for (const paths of [[], ['src/cms/index.js', 'acceptance/share.test.js', 'tests/compose.test.js', 'docs/adr/0014-x.md', 'versions.env', 'composer.json', 'site-template/files/site.css']]) {
    assert.deepEqual(owedBy(paths).live, { owed: false, why: 'nothing it changes is in compose/, acceptance/lib/, server/ or src/archive/' });
    assert.equal(owedBy(paths).exit.owed, false);
  }
});

test('prose and the accepted vulnerabilities owe neither, wherever they are, since no run on a server reads them', () => {
  assert.equal(owedBy(['compose/README.md', 'server/roots/README.md', 'compose/accepted-vulnerabilities.json']).live.owed, false);
});

test('many paths are said by the first three and how many more', () => {
  assert.equal(owedBy(['compose/a', 'compose/b', 'compose/c', 'server/d', 'server/e']).live.why, 'it changes compose/a, compose/b, compose/c and 2 more');
});

const OWED = { owed: true, why: 'it changes compose/server.yaml' };
const NOT = { owed: false, why: 'nothing it changes is in compose/' };
const both = { live: OWED, exit: OWED };
const neither = { live: NOT, exit: NOT };

test('a gate that owes both runs starts them on one server, where the environment names a lab', () => {
  const { focus, called, owed, said } = serverRunFor({ owed: both, environment: LAB });
  assert.deepEqual([focus, called, owed], ['live-exit', 'live run and exit test', null]);
  assert.match(said, /the live run and the exit test, since it changes compose\/server\.yaml/);
});

test('a gate that owes one of them starts that one alone, and says why it leaves the other', () => {
  const passed = { owed: false, why: 'the live run passed on 0123abcd' };
  const exit = serverRunFor({ owed: { live: passed, exit: OWED }, environment: LAB });
  assert.deepEqual([exit.focus, exit.called], ['exit', 'exit test']);
  assert.match(exit.said, /the exit test, since it changes compose\/server\.yaml; no live run is owed: the live run passed on 0123abcd/);
  const live = serverRunFor({ owed: { live: OWED, exit: NOT }, environment: LAB });
  assert.deepEqual([live.focus, live.called], ['live', 'live run']);
  assert.match(live.said, /no exit test is owed/);
});

test('with no lab a gate says what is owed and by which command, and starts none', () => {
  for (const environment of [{}, { KONZILO_TEST_SERVERS: 'hetzner' }, { KONZILO_TEST_DNS: 'cloudns' }]) {
    const { focus, owed, said } = serverRunFor({ owed: both, environment });
    assert.equal(focus, null);
    assert.equal(owed, 'the live run and the exit test are owed, and no gate\'s green stands in for them: `npm run server -- --focus live-exit`');
    assert.match(said, /owed/);
    assert.match(said, /npm run server -- --focus live-exit/);
    assert.match(said, /compose\/server\.yaml/);
  }
  assert.equal(serverRunFor({ owed: { live: NOT, exit: OWED }, environment: {} }).owed, 'the exit test is owed, and no gate\'s green stands in for it: `npm run server -- --focus exit`');
});

test('on a release\'s commit a gate starts none, and says that the release\'s server test runs both', () => {
  const { focus, owed, said } = serverRunFor({ owed: both, environment: LAB, release: true });
  assert.deepEqual([focus, owed], [null, null]);
  assert.match(said, /release's server test.*the live run and the exit test/);
});

test('a gate that is red already starts none, and says that they are still owed', () => {
  const { focus, owed, said } = serverRunFor({ owed: both, environment: LAB, red: true });
  assert.equal(focus, null);
  assert.match(owed, /npm run server -- --focus live-exit/);
  assert.match(said, /red/);
});

test('a gate that owes neither starts none, with a lab or without, and says why', () => {
  for (const environment of [LAB, {}]) assert.deepEqual(serverRunFor({ owed: neither, environment }), { focus: null, called: null, owed: null, said: 'no live run and no exit test is owed: nothing it changes is in compose/' });
});

// Words neither command takes, so that one that did not refuse would still start nothing.
for (const script of ['gate', 'repeat', 'server']) {
  test(`scripts/${script}.js does not start where the environment names a live copy, since its files would run there`, () => {
    const program = fileURLToPath(new URL(`../scripts/${script}.js`, import.meta.url));
    const { status, stderr } = spawnSync(process.execPath, [program, '--no-such-option'], { encoding: 'utf8', env: { ...process.env, KONZILO_NODE: process.execPath, KONZILO_LIVE_COPY: '' } });
    assert.equal(status, 2);
    assert.doesNotMatch(stderr, /KONZILO_LIVE_COPY/);
    const file = join(folder, 'copy.json');
    writeFileSync(file, JSON.stringify({ name: 'acme', origins: { site: 'https://acme.example', admin: 'https://cms.acme.example', git: 'https://git.cms.acme.example', preview: 'https://preview.cms.acme.example' }, mailbox: 'http://127.0.0.1:40125', asOperator: ['ssh', 'root@192.0.2.7'], compose: 'konzilo compose', password: 'a-password' }));
    const refused = spawnSync(process.execPath, [program, '--no-such-option'], { encoding: 'utf8', env: { ...process.env, KONZILO_NODE: process.execPath, KONZILO_LIVE_COPY: file } });
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /KONZILO_LIVE_COPY.*unset/s);
    rmSync(file);
  });
}

// A repository whose `main` a branch has left, with what each commit changes.
const folder = mkdtempSync(join(tmpdir(), `konzilo-live-run-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));
const git = (...args) => execFileSync('git', ['-c', 'user.name=A test', '-c', 'user.email=test@konzilo.invalid', ...args], { cwd: folder, encoding: 'utf8' }).trim();
const commit = (files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  git('add', '--all');
  git('commit', '--quiet', '--message', 'A change');
  return git('rev-parse', 'HEAD');
};
git('init', '--quiet', '--initial-branch=main');
commit({ 'compose/seed/seed.js': 'export const a = 1;\n', 'src/cms/index.js': 'export const b = 1;\n' });
git('checkout', '--quiet', '-b', 'work');

test('what is owed is owed by what the branch changes since main, a change to comments alone left out', () => {
  const comment = commit({ 'compose/seed/seed.js': '// Said better.\nexport const a = 1;\n', 'src/cms/index.js': 'export const b = 2;\n' });
  assert.equal(owedSince({ cwd: folder, head: comment }).live.owed, false);
  const change = commit({ 'compose/seed/seed.js': '// Said better.\nexport const a = 2;\n' });
  assert.deepEqual(owedSince({ cwd: folder, head: change }).live, { owed: true, why: 'it changes compose/seed/seed.js' });

  // A live run that passed on the branch settles what came before it, and nothing after it.
  const runs = [{ kind: 'live', commit: change, passed: true }];
  const elsewhere = commit({ 'src/cms/index.js': 'export const b = 3;\n' });
  assert.deepEqual(owedSince({ cwd: folder, head: elsewhere, runs }).live, { owed: false, why: `the live run passed on ${change.slice(0, 8)}, and nothing it is owed for changed since` });
  assert.equal(owedSince({ cwd: folder, head: elsewhere, runs: [{ ...runs[0], passed: false }] }).live.owed, true, 'one that failed settles nothing');
  const again = commit({ 'compose/seed/seed.js': '// Said better.\nexport const a = 3;\n' });
  assert.equal(owedSince({ cwd: folder, head: again, runs }).live.owed, true);
  // The exit test has a pass of its own.
  assert.equal(owedSince({ cwd: folder, head: elsewhere, runs }).exit.owed, true);
});

test('a live run on another line of commits settles nothing here', () => {
  const head = git('rev-parse', 'HEAD');
  git('checkout', '--quiet', '-b', 'aside', 'main');
  const aside = commit({ 'compose/other.js': 'export const c = 1;\n' });
  assert.equal(owedSince({ cwd: folder, head, runs: [{ kind: 'live', commit: aside, passed: true }] }).live.owed, true);
});

test('the latest live run on the line decides: one that failed after a pass owes the run, saying where', () => {
  git('checkout', '--quiet', '-b', 'later', 'main');
  const passed = commit({ 'compose/seed/seed.js': 'export const a = 9;\n' });
  const failed = commit({ 'src/cms/index.js': 'export const b = 9;\n' });
  const live = (...runs) => owedSince({ cwd: folder, head: failed, runs: runs.map(([at, ok]) => ({ kind: 'live', commit: at, passed: ok })) }).live;
  assert.equal(live([passed, true]).owed, false);
  assert.deepEqual(live([passed, true], [failed, false]), { owed: true, why: `the latest live run failed, on ${failed.slice(0, 8)}` });
  assert.equal(live([passed, true], [passed, false]).owed, true, 'on the same commit too');
  assert.equal(live([passed, true], [passed, false], [passed, true]).owed, false, 'until one passes again');

  // A failure owes it whatever the branch changes, but not what failed before the branch left main.
  git('checkout', '--quiet', '-b', 'elsewhere', 'main');
  const before = git('rev-parse', 'HEAD');
  const head = commit({ 'src/cms/index.js': 'export const b = 10;\n' });
  const here = (at) => owedSince({ cwd: folder, head, runs: [{ kind: 'live', commit: at, passed: false }] }).live.owed;
  assert.equal(here(head), true);
  assert.equal(here(before), false);
});

test('where git cannot tell what changed, both are owed', () => {
  const { live, exit } = owedSince({ cwd: folder, head: 'no-such-commit' });
  assert.deepEqual([live.owed, exit.owed], [true, true]);
  assert.match(live.why, /cannot be told/);
});

const input = { clean: true, commit: 'a'.repeat(40), digest: 'b' };
// What a server test of `focus` tells the record, each run by whether it passed, `live` and `exit` how
// each went in it, null where it never came to it, and `passed` whether the whole of it did.
const told = (focus, { live = null, exit = null, passed = live !== false && exit !== false, now = input, from = input }) => ranOnServer({ focus, input: from, now, passed, came: { live, exit } }).map(({ kind, commit, passed: well }) => {
  assert.equal(commit, input.commit);
  return [kind, well];
});

test('a server test tells the gate record how each run in it went, by its commit', () => {
  assert.deepEqual(told('live', { live: true }), [['live', true]]);
  assert.deepEqual(told('exit', { exit: true }), [['exit', true]]);
  assert.deepEqual(told('live-exit', { live: true, exit: false }), [['live', true], ['exit', false]]);
  assert.deepEqual(told('live-exit', { live: false, exit: true }), [['live', false], ['exit', true]]);
  assert.deepEqual(told(null, { live: true, exit: false }), [['live', true], ['exit', false]], 'a whole run runs both');
  assert.deepEqual(told(null, { live: true, exit: true, passed: false }), [['live', true], ['exit', true]], 'whatever else in it failed');
});

test('a focused check that failed before it came to a run counts as a red of that run, and a red of neither, such as its cleanup\'s, as one of each', () => {
  assert.deepEqual(told('live', { passed: false }), [['live', false]]);
  assert.deepEqual(told('live-exit', { passed: false }), [['live', false], ['exit', false]]);
  assert.deepEqual(told('live-exit', { live: true, passed: false }), [['live', true], ['exit', false]]);
  assert.deepEqual(told('live-exit', { live: true, exit: true, passed: false }), [['live', false], ['exit', false]]);
  assert.deepEqual(told('exit', { exit: true, passed: false }), [['exit', false]]);
});

test('a server test of another scenario, or of changes no commit holds, tells the gate record nothing', () => {
  assert.deepEqual(told('budgets', {}), []);
  assert.deepEqual(told('install', {}), []);
  assert.deepEqual(told(null, { passed: false }), [], 'a whole run that never came to either');
  const unclean = { ...input, clean: false };
  assert.deepEqual(told('live-exit', { live: true, exit: true, from: unclean, now: unclean }), []);
});

test('a server test whose checkout moved meanwhile tells the gate record nothing, since its parts ran other files than the commit it began on', () => {
  assert.deepEqual(told('live', { live: true, now: { ...input, commit: 'c'.repeat(40), digest: 'd' } }), []);
  assert.deepEqual(told('live', { live: true, now: { ...input, clean: false, digest: 'e' } }), []);
});
