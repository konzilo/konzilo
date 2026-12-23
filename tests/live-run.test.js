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

import { liveRunFor, owedBy, owedSince, ranLive } from '../scripts/live-run.js';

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

test('a gate starts the live run where it is owed and the environment names a lab', () => {
  const { run, said } = liveRunFor({ owed: OWED, environment: LAB });
  assert.equal(run, true);
  assert.match(said, /compose\/server\.yaml/);
});

test('with no lab a gate says that the live run is owed and by which command, and starts none', () => {
  for (const environment of [{}, { KONZILO_TEST_SERVERS: 'hetzner' }, { KONZILO_TEST_DNS: 'cloudns' }]) {
    const { run, said } = liveRunFor({ owed: OWED, environment });
    assert.equal(run, false);
    assert.match(said, /owed/);
    assert.match(said, /npm run server -- --focus live/);
    assert.match(said, /compose\/server\.yaml/);
  }
});

test('on a release\'s commit a gate starts none, and says that the release\'s server test runs it', () => {
  const { run, said } = liveRunFor({ owed: OWED, environment: LAB, release: true });
  assert.equal(run, false);
  assert.match(said, /release's server test/);
});

test('a gate that is red already starts none, and says that it is still owed', () => {
  const { run, owed, said } = liveRunFor({ owed: OWED, environment: LAB, red: true });
  assert.deepEqual([run, owed], [false, true]);
  assert.match(said, /red/);
  assert.match(said, /npm run server -- --focus live/);
});

test('a gate says at its end that a live run is owed where it is and none was started, a release\'s apart', () => {
  assert.equal(liveRunFor({ owed: OWED, environment: {} }).owed, true);
  assert.equal(liveRunFor({ owed: OWED, environment: LAB }).owed, false, 'it runs it itself');
  assert.equal(liveRunFor({ owed: OWED, environment: {}, release: true }).owed, false, 'the release\'s server test runs it');
  assert.equal(liveRunFor({ owed: owedBy([]).live, environment: {} }).owed, false);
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

test('a gate that owes no live run starts none, with a lab or without', () => {
  const owed = owedBy([]).live;
  assert.equal(liveRunFor({ owed, environment: LAB }).run, false);
  assert.match(liveRunFor({ owed, environment: LAB }).said, /no live run/);
});

// A repository whose `main` a branch has left, with what each commit changes.
const folder = mkdtempSync(join(tmpdir(), 'konzilo-live-run-'));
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

test('a server test that ran the live run tells the gate record how it went, by its commit', () => {
  const input = { clean: true, commit: 'a'.repeat(40) };
  assert.deepEqual(ranLive({ focus: 'live', input, now: input, passed: true, live: true }), { kind: 'live', commit: input.commit, passed: true });
  assert.deepEqual(ranLive({ focus: 'live', input, now: input, passed: false, live: null }), { kind: 'live', commit: input.commit, passed: false }, 'one that failed before its first part');
  assert.deepEqual(ranLive({ focus: null, input, now: input, passed: false, live: false }), { kind: 'live', commit: input.commit, passed: false }, 'a whole run runs it too');
  assert.deepEqual(ranLive({ focus: null, input, now: input, passed: false, live: true }), { kind: 'live', commit: input.commit, passed: true }, 'whatever else in it failed');
});

test('a server test of another scenario, or of changes no commit holds, tells the gate record nothing', () => {
  const input = { clean: true, commit: 'a'.repeat(40), digest: 'b' };
  assert.equal(ranLive({ focus: 'budgets', input, now: input, passed: true, live: null }), null);
  assert.equal(ranLive({ focus: 'install', input, now: input, passed: true, live: null }), null);
  assert.equal(ranLive({ focus: null, input, now: input, passed: false, live: null }), null, 'a whole run that never came to it');
  const unclean = { ...input, clean: false };
  assert.equal(ranLive({ focus: 'live', input: unclean, now: unclean, passed: true, live: true }), null);
});

test('a server test whose checkout moved meanwhile tells the gate record nothing, since its parts ran other files than the commit it began on', () => {
  const input = { clean: true, commit: 'a'.repeat(40), digest: 'b' };
  assert.equal(ranLive({ focus: 'live', input, now: { ...input, commit: 'c'.repeat(40), digest: 'd' }, passed: true, live: true }), null);
  assert.equal(ranLive({ focus: 'live', input, now: { ...input, clean: false, digest: 'e' }, passed: true, live: true }), null);
});
