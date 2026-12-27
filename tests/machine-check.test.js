// Whether the machine is ready for expensive work (scripts/machine-check.js): the Node a run takes,
// of the pin's major, read through scripts/versions, and whether an unattended updater may replace
// it; Docker
// answering; free disk; memory pressure; the network names the work needs; and what changed of
// the toolchain while a run went on. It reads the machine and changes nothing: it stops a run only
// where a verdict could not hold, reports the machine's resources as the gate's report does, and
// never restarts, cleans or reconfigures anything by itself.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { driftOf, NAMES, readinessOf } from '../scripts/machine-check.js';

const GiB = 1024 ** 3;

const facts = (change = {}) => ({
  node: { running: 'v26.15.1', onPath: { version: 'v26.15.1', path: '/usr/local/bin/node', real: '/usr/local/bin/node' } },
  pin: '26.15.0',
  docker: { server: '29.9.3', compose: '5.8.1', processors: 8, memoryBytes: 8 * GiB },
  disk: { homeFreeBytes: 400 * GiB, temporaryFreeBytes: 400 * GiB },
  memory: { pressure: 'normal', swapUsedMiB: 0, swapTotalMiB: 0 },
  names: Object.fromEntries(NAMES.gate.map((name) => [name, true])),
  ...change,
});

const whats = (list) => list.map(({ what }) => what);

test('finds a machine ready for a gate, and notes a Node apart from the pin that the gate record keeps with each pass', () => {
  const ready = readinessOf(facts(), { purpose: 'gate' });
  assert.equal(ready.ready, true);
  assert.deepEqual(ready.stops, []);
  assert.deepEqual(ready.warnings, []);
  assert.equal(ready.notes.length, 1);
  assert.match(ready.notes[0], /v26\.15\.1.*26\.15\.0/);
});

test('stops at a versions.env that its one reader refuses, in that reader\'s words', () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-machine-check-${process.pid}-`)));
  try {
    cpSync(fileURLToPath(new URL('../scripts', import.meta.url)), join(folder, 'scripts'), { recursive: true });
    writeFileSync(join(folder, 'package.json'), '{ "type": "module" }\n');
    writeFileSync(join(folder, 'versions.env'), 'NODE RELEASE\n');
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(folder, 'scripts/machine-check.js'), 'gate'], { encoding: 'utf8' });
    assert.equal(status, 1, stderr);
    assert.match(stdout, /^machine: not ready for a gate: versions\.env/);
    assert.match(stdout, /^ {2}stop, versions\.env: versions: .*versions\.env:1: not KEY=value: NODE RELEASE; /m);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('stops where Docker does not answer, and leaves starting it to a person', () => {
  const ready = readinessOf(facts({ docker: null }), { purpose: 'gate' });
  assert.equal(ready.ready, false);
  assert.deepEqual(whats(ready.stops), ['Docker']);
  assert.match(ready.stops[0].next, /start Docker/);
  assert.match(ready.stops[0].next, /starts, restarts and cleans nothing/);
});

const BREWED = { version: 'v26.15.1', path: '/opt/homebrew/bin/node', real: '/opt/homebrew/Cellar/node/26.15.1_1/bin/node' };
const OWN = { version: 'v26.15.0', path: '/home/me/.konzilo/node/v26.15.0-linux-x64/bin/node', chosen: 'own' };

test('finds no fault in a computer whose own Node is an updater\'s or of another major, where a run takes the pin, and says which that is', () => {
  for (const onPath of [BREWED, { version: 'v27.0.0', path: '/usr/local/bin/node', real: '/usr/local/bin/node' }, null]) {
    const ready = readinessOf(facts({ node: { running: 'v26.15.1', onPath, run: OWN } }), { purpose: 'gate' });
    assert.deepEqual([ready.stops, ready.warnings], [[], []], onPath?.path);
    assert.equal(ready.notes.length, 1);
    assert.match(ready.notes[0], /a run takes Node v26\.15\.0 in Konzilo's own folder, \/home\/me\/\.konzilo\/node\/v26\.15\.0-linux-x64\/bin\/node/);
  }
  // Within the run, which has it first on its PATH, there is nothing to say.
  const within = readinessOf(facts({ node: { running: 'v26.15.0', onPath: { version: 'v26.15.0', path: OWN.path, real: OWN.path }, run: OWN } }), { purpose: 'gate' });
  assert.deepEqual([within.stops, within.warnings, within.notes], [[], [], []]);
});

test('says that a run fetches the pin where none is installed, and fetches nothing itself', () => {
  const ready = readinessOf(facts({ node: { running: 'v26.15.1', onPath: BREWED, run: null, fetched: '/home/me/.konzilo/node' }, names: { ...facts().names, 'nodejs.org': true } }), { purpose: 'gate' });
  assert.deepEqual([ready.stops, ready.warnings], [[], []]);
  assert.match(ready.notes[0], /a run fetches it first, once, from nodejs\.org into \/home\/me\/\.konzilo\/node/);
});

test('stops on a Node of another major than the pin, or none, where the pin is neither installed nor to be fetched', () => {
  const names = { ...facts().names, 'nodejs.org': false };
  const other = readinessOf(facts({ node: { running: 'v27.0.0', onPath: { version: 'v27.0.0', path: '/usr/local/bin/node', real: '/usr/local/bin/node' }, run: null, fetched: '/home/me/.konzilo/node' }, names }), { purpose: 'gate' });
  assert.equal(other.ready, false);
  assert.deepEqual(whats(other.stops), ['Node']);
  assert.match(other.stops[0].found, /v27\.0\.0/);
  assert.match(other.stops[0].next, /a run fetches the pin, 26\.15\.0, by itself where nodejs\.org answers/);
  const none = readinessOf(facts({ node: { running: 'v26.15.0', onPath: null, run: null }, names }), { purpose: 'gate' });
  assert.deepEqual(whats(none.stops), ['Node']);
});

test('stops a gate on a Node of another major that KONZILO_NODE names, or one that does not run, and runs one of the pin\'s major', () => {
  const named = (version) => readinessOf(facts({ node: { running: version, onPath: BREWED, run: { version, path: '/home/me/other/bin/node', chosen: 'setting' } } }), { purpose: 'gate' });
  assert.deepEqual(whats(named('v27.0.0').stops), ['Node']);
  assert.match(named('v27.0.0').stops[0].found, /^v27\.0\.0 named by KONZILO_NODE, of another major than the pin/);
  assert.match(named('v27.0.0').stops[0].next, /npm test and npm run acceptance/);
  assert.deepEqual([named('v26.16.0').stops, named('v26.16.0').warnings], [[], []]);
  const refused = readinessOf(facts({ node: { running: 'v26.15.1', onPath: BREWED, run: null, refused: 'KONZILO_NODE names nothing, which is no Node that runs' } }), { purpose: 'gate' });
  assert.match(refused.stops[0].found, /KONZILO_NODE names nothing/);
});

test('warns of a Node an unattended updater may replace, where the run goes on with it, and of a run whose own Node is not the one on the PATH', () => {
  const names = { ...facts().names, 'nodejs.org': false };
  for (const node of [
    { running: 'v26.15.1', onPath: BREWED, run: null, fetched: '/home/me/.konzilo/node' },
    { running: 'v26.15.1', onPath: BREWED, run: { version: 'v26.15.1', path: BREWED.real, chosen: 'started', why: 'one could not be fetched (ENOTFOUND)' } },
  ]) {
    const brew = readinessOf(facts({ node, names }), { purpose: 'gate' });
    assert.equal(brew.ready, true);
    assert.deepEqual(whats(brew.warnings), ['Node']);
    assert.match(brew.warnings[0].found, /Homebrew/);
    assert.match(brew.warnings[0].next, /no Node of the pin is installed apart from it, and none could be fetched/);
  }
  const two = readinessOf(facts({ node: { running: 'v26.14.0', onPath: { version: 'v26.15.1', path: '/usr/local/bin/node', real: '/usr/local/bin/node' } } }), { purpose: 'gate' });
  assert.deepEqual(whats(two.warnings), ['Node']);
  assert.match(two.warnings[0].found, /v26\.14\.0.*v26\.15\.1/);
});

test('warns of free disk below 30 GiB, in the home folder or the temporary one, more strongly below 10, and stops no run for it', () => {
  const low = readinessOf(facts({ disk: { homeFreeBytes: 9 * GiB, temporaryFreeBytes: 400 * GiB } }), { purpose: 'gate' });
  assert.equal(low.ready, true);
  assert.deepEqual(whats(low.warnings), ['disk']);
  assert.match(low.warnings[0].next, /will likely fail in the machine/);
  assert.deepEqual(whats(readinessOf(facts({ disk: { homeFreeBytes: 400 * GiB, temporaryFreeBytes: 20 * GiB } }), { purpose: 'gate' }).warnings), ['disk']);
  assert.deepEqual(whats(readinessOf(facts({ disk: { homeFreeBytes: null, temporaryFreeBytes: null } }), { purpose: 'gate' }).warnings), ['disk']);
});

test('warns of memory pressure, critical or at a warning, and of a swap nearly full, stops no run for it and asks for no restart', () => {
  const critical = readinessOf(facts({ memory: { pressure: 'critical', swapUsedMiB: 0, swapTotalMiB: 0 } }), { purpose: 'gate' });
  assert.equal(critical.ready, true);
  assert.deepEqual(whats(critical.warnings), ['memory']);
  assert.match(critical.warnings[0].next, /starts, restarts and cleans nothing/);
  assert.deepEqual(whats(readinessOf(facts({ memory: { pressure: 'warning', swapUsedMiB: 0, swapTotalMiB: 0 } }), { purpose: 'gate' }).warnings), ['memory']);
  assert.deepEqual(whats(readinessOf(facts({ memory: { pressure: 'normal', swapUsedMiB: 7000, swapTotalMiB: 8192 } }), { purpose: 'gate' }).warnings), ['memory']);
});

test('warns of a name a gate needs that does not resolve, since a cache may serve it, and stops a release or a server test on one', () => {
  const names = { ...Object.fromEntries(NAMES.release.map((name) => [name, true])), 'grype.anchore.io': false };
  const gate = readinessOf(facts({ names: { ...facts().names, 'registry.npmjs.org': false } }), { purpose: 'gate' });
  assert.equal(gate.ready, true);
  assert.deepEqual(whats(gate.warnings), ['network']);
  assert.match(gate.warnings[0].found, /registry\.npmjs\.org/);
  const release = readinessOf(facts({ names }), { purpose: 'release' });
  assert.equal(release.ready, false);
  assert.deepEqual(whats(release.stops), ['network']);
  assert.match(release.stops[0].found, /grype\.anchore\.io/);
  // Docker Hub gives the token its registry asks for at a name of its own.
  for (const name of ['registry-1.docker.io', 'auth.docker.io', 'mcr.microsoft.com', 'ghcr.io', 'data.forgejo.org']) assert.ok(NAMES.release.includes(name), name);
  assert.ok(NAMES.server.includes('acme-v02.api.letsencrypt.org') && NAMES.server.includes('api.hetzner.cloud'));
  for (const name of NAMES.gate) assert.ok(NAMES.release.includes(name) && NAMES.server.includes(name), name);
});

test('warns of a Docker machine smaller than a gate needs', () => {
  const small = readinessOf(facts({ docker: { server: '29.9.3', compose: '5.8.1', processors: 2, memoryBytes: 4 * GiB } }), { purpose: 'gate' });
  assert.equal(small.ready, true);
  assert.deepEqual(whats(small.warnings), ['Docker']);
});

test('says what of the toolchain changed while a run went on, and what that means for its proof', () => {
  const before = { node: { version: 'v26.15.1', real: '/opt/homebrew/Cellar/node/26.15.1/bin/node' }, docker: { server: '29.9.3', compose: '5.8.1' } };
  assert.deepEqual(driftOf(before, before), []);
  const after = { node: { version: 'v26.15.2', real: '/opt/homebrew/Cellar/node/26.15.2/bin/node' }, docker: { server: '29.10.0', compose: '5.8.1' } };
  const drift = driftOf(before, after);
  assert.deepEqual(drift.map(({ part, from, to }) => [part, from, to]), [
    ['Node', 'v26.15.1 at /opt/homebrew/Cellar/node/26.15.1/bin/node', 'v26.15.2 at /opt/homebrew/Cellar/node/26.15.2/bin/node'],
    ['Docker', 'Docker 29.9.3, Compose 5.8.1', 'Docker 29.10.0, Compose 5.8.1'],
  ]);
  for (const { means } of drift) assert.match(means, /a red after it lies first in the machine/);
  assert.deepEqual(driftOf(before, { ...before, node: null }).map(({ part, to }) => [part, to]), [['Node', 'none on the PATH']]);
  const rebuilt = driftOf(before, { ...before, node: { version: 'v26.15.1', real: '/opt/homebrew/Cellar/node/26.15.1_1/bin/node' } });
  assert.deepEqual(rebuilt.map(({ part }) => part), ['Node'], 'the same version from another build is a change too');
});
