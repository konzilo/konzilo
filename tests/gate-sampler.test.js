// The gate's sampler (scripts/gate-sampler.js), outside the test worker: a sample at the start,
// at each phase, file and failure the run marks, and every interval; Docker read only while its
// machine runs, by the run's own projects; a heartbeat that says what runs, how long, and whether
// anything moves; and at the end a summary of the machine from its baseline to its end, beside
// the gate before.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { processesOf, swapOf, vmStatOf } from '../scripts/gate-host.js';
import { openRun, runAt } from '../scripts/gate-report.js';
import { createSampler } from '../scripts/gate-sampler.js';

const VM_STAT = (compressions) => `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                    10000.
Pages active:                                  20000.
Pages inactive:                                20000.
Pages speculative:                              1000.
Pages wired down:                              10000.
Pages stored in compressor:                    64000.
Pages occupied by compressor:                  32000.
Decompressions:                                 1000.
Compressions:                               ${String(compressions).padStart(8)}.
Pageins:                                        1000.
Pageouts:                                          0.
Swapins:                                           0.
Swapouts:                                          0.
`;

// The machine at `seconds` into the run: a test worker on `file`, whose processor time is
// `worker`, under Docker's machine where `vm` is true, with fseventsd's memory `events` KiB.
const machine = ({ file = 'acceptance/compose.test.js', worker = 10, vm = true, events = 102400, compressions = 1000 } = {}) => ({
  vmStat: vmStatOf(VM_STAT(compressions)),
  swap: swapOf('total = 1024.00M  used = 100.00M  free = 924.00M'),
  pressure: 1,
  processes: processesOf([
    `  347     1 ${events} 0:01.00 /System/Library/Frameworks/CoreServices.framework/Versions/A/Frameworks/FSEvents.framework/Versions/A/Support/fseventsd`,
    ...(vm ? ['  900   899 2097152 1:00.00 /System/Library/Frameworks/Virtualization.framework/Versions/A/XPCServices/com.apple.Virtualization.VirtualMachine.xpc/Contents/MacOS/com.apple.Virtualization.VirtualMachine'] : []),
    ...(file ? [` 5000  4999 204800 0:${String(worker).padStart(2, '0')}.00 /usr/bin/node --test-isolation=process /tmp/konzilo-gate-1/here/${file}`] : []),
  ].join('\n')),
  diskFreeBytes: 400 * 1024 ** 3,
});

const setUp = (t, { readings, containers = async () => ({ list: [], stats: {} }), interval = 30_000, heartbeat = 300_000 } = {}) => {
  const reports = mkdtempSync(join(tmpdir(), 'konzilo-sampler-'));
  t.after(() => rmSync(reports, { recursive: true, force: true }));
  const run = openRun({ label: 'gate', env: { KONZILO_GATE_REPORTS: reports }, facts: { commit: 'c4a1f3b6' } });
  let now = Date.parse('2026-12-20T10:00:00Z');
  const printed = [];
  let reading = machine();
  const asked = [];
  const sampler = createSampler({
    run,
    commit: 'c4a1f3b6',
    readHost: () => reading,
    readContainers: async () => {
      asked.push(new Date(now).toISOString());
      return containers();
    },
    now: () => new Date(now),
    print: (line) => printed.push(line),
    interval,
    heartbeat,
  });
  return {
    run,
    sampler,
    printed,
    asked,
    at: (seconds) => {
      now = Date.parse('2026-12-20T10:00:00Z') + seconds * 1000;
    },
    reads: (next) => {
      reading = { ...reading, ...next };
    },
    samples: () => readFileSync(join(run.path, 'samples.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)),
  };
};

test('samples at the start, at each phase, file and failure marked, and every interval, each sample saying what ran', async (t) => {
  const { run, sampler, at, samples } = setUp(t);
  await sampler.step();
  at(5);
  run.mark({ mark: 'phase', name: 'acceptance' });
  await sampler.step();
  at(10);
  await sampler.step();
  at(12);
  run.mark({ mark: 'site', step: 'made', project: 'accept-1', profile: 'ceilings' });
  run.mark({ mark: 'failure', file: 'acceptance/compose.test.js', verdict: 'test failed' });
  await sampler.step();
  at(42);
  await sampler.step();
  const taken = samples();
  assert.deepEqual(taken.map(({ why }) => why), ['start', 'phase', 'failure', 'interval']);
  assert.deepEqual(taken.map(({ phase }) => phase), [null, 'acceptance', 'acceptance', 'acceptance']);
  assert.equal(taken[2].profile, 'ceilings');
  assert.equal(taken[3].commit, 'c4a1f3b6');
  assert.equal(taken[3].file, 'acceptance/compose.test.js');
  assert.equal(typeof taken[3].took.ms, 'number');
});

test('reads Docker only while its machine runs, and names the containers of the run\'s own projects alone', async (t) => {
  const list = [
    { Id: 'a', Labels: { 'com.docker.compose.project': 'accept-1', 'com.docker.compose.service': 'web' } },
    { Id: 'b', Labels: { 'com.docker.compose.project': 'not-the-runs', 'com.docker.compose.service': 'db' } },
  ];
  const stat = { memory_stats: { usage: 64 * 1048576, limit: 256 * 1048576, stats: { inactive_file: 0 } }, cpu_stats: { cpu_usage: { total_usage: 1e9 } } };
  const { run, sampler, at, reads, asked, samples } = setUp(t, { containers: async () => ({ list, stats: { a: stat, b: stat } }) });
  reads(machine({ vm: false }));
  await sampler.step();
  run.mark({ mark: 'site', step: 'made', project: 'accept-1', profile: 'ceilings' });
  reads(machine({ vm: true }));
  at(30);
  await sampler.step();
  const [asleep, awake] = samples();
  assert.equal(asleep.missing.containers, 'the Docker VM is not running');
  assert.equal(asked.length, 1);
  assert.deepEqual(awake.gauges.containers, { projects: { 'accept-1': { web: { memoryMiB: 64, limitMiB: 256 } } }, others: { count: 1, memoryMiB: 64 } });
});

test('beats every five minutes, saying what runs, for how long and how much it uses, and that nothing moves where nothing does', async (t) => {
  const { run, sampler, at, reads, printed } = setUp(t);
  run.mark({ mark: 'phase', name: 'acceptance' });
  run.mark({ mark: 'file', step: 'start', file: 'acceptance/compose.test.js' });
  await sampler.step();
  // Thirty seconds of processor in five minutes: a tenth of one.
  for (let seconds = 30; seconds <= 300; seconds += 30) {
    at(seconds);
    reads(machine({ worker: 10 + seconds / 10 }));
    await sampler.step();
  }
  assert.equal(printed.length, 1, printed.join('\n'));
  assert.match(printed[0], new RegExp(`^gate: 2026-12-20 10:05 UTC still running acceptance/compose\\.test\\.js, for 5 min; its processes at 10 % of a processor over the last 5 min`));
  assert.doesNotMatch(printed[0], /nothing has moved/);
  for (let seconds = 330; seconds <= 600; seconds += 30) {
    at(seconds);
    await sampler.step();
  }
  assert.equal(printed.length, 2);
  assert.match(printed[1], /its processes at 0 % of a processor.*; nothing has moved for 5 min$/);
  assert.equal(JSON.parse(readFileSync(join(run.path, 'heartbeat.json'), 'utf8')).file, 'acceptance/compose.test.js');
});

test('sums the machine up at the end, from its baseline to its end, beside the gate before', async (t) => {
  const { run, sampler, at, reads, printed } = setUp(t);
  const earlier = runAt(join(dirname(run.path), '20261219T100000Z-gate-1'));
  earlier.write('summary.json', { outcome: 'failed', machine: { to: { fseventsdMiB: 7168, swapUsedMiB: 7400 } } });
  run.write('baseline.json', { memory: { swapUsedMiB: 100, compressorMiB: 500, freeMiB: 172, diskFreeGiB: 400, pressure: 'normal', processes: { fseventsd: { count: 1, rssMiB: 100 }, 'docker-vm': { count: 1, rssMiB: 2048 } } } });
  await sampler.step();
  at(60);
  reads(machine({ events: 2097152, compressions: 7400 }));
  await sampler.step();
  run.mark({ mark: 'phase', name: 'end', outcome: 'passed' });
  at(61);
  await sampler.step();
  assert.equal(sampler.ended, true);
  const summary = JSON.parse(readFileSync(join(run.path, 'summary.json'), 'utf8'));
  assert.equal(summary.outcome, 'passed');
  assert.equal(summary.samples.count, 3);
  assert.deepEqual(summary.machine.from.fseventsdMiB, 100);
  assert.deepEqual(summary.machine.to.fseventsdMiB, 2048);
  assert.equal(summary.peaks.compressedMiBps, 1.67);
  assert.equal(JSON.parse(readFileSync(join(run.path, 'run.json'), 'utf8')).outcome, 'passed');
  assert.match(printed.join('\n'), /fseventsd 100 → 2048 MiB resident/);
  assert.deepEqual(summary.before, { run: '20261219T100000Z-gate-1', outcome: 'failed', to: { fseventsdMiB: 7168, swapUsedMiB: 7400 } });
});

test('says the run was interrupted where it ends unmarked', async (t) => {
  const { run, sampler } = setUp(t);
  await sampler.step();
  await sampler.end();
  assert.equal(JSON.parse(readFileSync(join(run.path, 'summary.json'), 'utf8')).outcome, 'interrupted');
});

test('waits longer between samples where one takes long, to keep its cost bounded', async (t) => {
  let slow = false;
  const { sampler, at, samples } = setUp(t, {
    containers: async () => {
      if (slow) await new Promise((go) => setTimeout(go, 1000));
      return { list: [], stats: {} };
    },
  });
  slow = true;
  await sampler.step();
  at(30);
  await sampler.step();
  at(45);
  await sampler.step();
  assert.equal(samples().length, 1, 'a sample of a second waits fifty seconds for the next');
  at(51);
  await sampler.step();
  assert.equal(samples().length, 2);
});

test('has each test worker the gate starts mark its file\'s start and end, and no other Node', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-mark-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const run = openRun({ label: 'gate', env: { KONZILO_GATE_REPORTS: folder } });
  mkdirSync(join(folder, 'acceptance'));
  writeFileSync(join(folder, 'acceptance/small.test.js'), "import { test } from 'node:test';\ntest('passes', () => {});\n");
  const env = { ...process.env, ...run.env, NODE_OPTIONS: `--import=${new URL('../scripts/gate-mark.js', import.meta.url).href}` };
  delete env.NODE_TEST_CONTEXT;
  const ran = spawnSync(process.execPath, ['--test', 'acceptance/small.test.js'], { cwd: folder, env, encoding: 'utf8' });
  assert.equal(ran.status, 0, ran.stderr);
  spawnSync(process.execPath, ['-e', '0'], { cwd: folder, env, encoding: 'utf8' });
  const marks = readFileSync(join(run.path, 'marks.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(marks.map(({ mark, step, file, code }) => [mark, step, file, code]), [['file', 'start', 'acceptance/small.test.js', undefined], ['file', 'end', 'acceptance/small.test.js', 0]]);
});

test('has each test worker the gate starts mark every browser it launches, by its engine', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-mark-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const run = openRun({ label: 'gate', env: { KONZILO_GATE_REPORTS: folder } });
  mkdirSync(join(folder, 'acceptance'));
  // The core's own playwright-core, whose launch fails at once for a browser that is not there.
  const playwright = new URL('../node_modules/playwright-core/index.mjs', import.meta.url).href;
  writeFileSync(join(folder, 'acceptance/browsers.test.js'), [
    "import { test } from 'node:test';",
    `import { chromium, webkit } from ${JSON.stringify(playwright)};`,
    "test('launches two engines', async () => {",
    "  for (const engine of [webkit, chromium, webkit]) await engine.launch({ executablePath: '/nonexistent/browser' }).catch(() => {});",
    '});',
    '',
  ].join('\n'));
  // Playwright leaves the folders of a browser that never started in the temporary folder.
  mkdirSync(join(folder, 'temporary'));
  const env = { ...process.env, ...run.env, TMPDIR: join(folder, 'temporary'), NODE_OPTIONS: `--import=${new URL('../scripts/gate-mark.js', import.meta.url).href}` };
  delete env.NODE_TEST_CONTEXT;
  const ran = spawnSync(process.execPath, ['--test', 'acceptance/browsers.test.js'], { cwd: folder, env, encoding: 'utf8' });
  assert.equal(ran.status, 0, ran.stderr);
  const marks = readFileSync(join(run.path, 'marks.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(marks.filter(({ mark }) => mark === 'browser').map(({ file, engine }) => [file, engine]), [['acceptance/browsers.test.js', 'webkit'], ['acceptance/browsers.test.js', 'chromium'], ['acceptance/browsers.test.js', 'webkit']]);
});

// Each file runs in the gate's clone, whose own playwright-core its tests import, apart from the
// one beside the gate's marker: a copy of its own here, which answers as Playwright's does, by the
// same object through `import` and `require`.
test('marks the browsers a test file launches through the playwright-core it resolves itself, not the marker\'s', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-mark-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const run = openRun({ label: 'gate', env: { KONZILO_GATE_REPORTS: folder } });
  const own = join(folder, 'clone/node_modules/playwright-core');
  mkdirSync(own, { recursive: true });
  writeFileSync(join(own, 'package.json'), JSON.stringify({ name: 'playwright-core', version: '1.0.0', exports: { '.': { import: './index.mjs', require: './index.js', default: './index.js' } } }));
  writeFileSync(join(own, 'index.js'), "const engine = (name) => ({ name: () => name, launch: async () => ({ close: async () => {} }) });\nmodule.exports = { chromium: engine('chromium'), firefox: engine('firefox'), webkit: engine('webkit') };\n");
  writeFileSync(join(own, 'index.mjs'), "import playwright from './index.js';\nexport const chromium = playwright.chromium;\nexport const firefox = playwright.firefox;\nexport const webkit = playwright.webkit;\nexport default playwright;\n");
  mkdirSync(join(folder, 'clone/acceptance'));
  writeFileSync(join(folder, 'clone/acceptance/own.test.js'), [
    "import { test } from 'node:test';",
    "import { firefox, webkit } from 'playwright-core';",
    "test('launches two engines', async () => {",
    '  for (const engine of [firefox, webkit]) await (await engine.launch()).close();',
    '});',
    '',
  ].join('\n'));
  const env = { ...process.env, ...run.env, NODE_OPTIONS: `--import=${new URL('../scripts/gate-mark.js', import.meta.url).href}` };
  delete env.NODE_TEST_CONTEXT;
  const ran = spawnSync(process.execPath, ['--test', 'acceptance/own.test.js'], { cwd: join(folder, 'clone'), env, encoding: 'utf8' });
  assert.equal(ran.status, 0, ran.stderr + ran.stdout);
  const marks = readFileSync(join(run.path, 'marks.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(marks.filter(({ mark }) => mark === 'browser').map(({ file, engine }) => [file, engine]), [['acceptance/own.test.js', 'firefox'], ['acceptance/own.test.js', 'webkit']]);
});
