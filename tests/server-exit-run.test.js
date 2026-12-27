// How the server test's invocation runs the exit test's import once its other files are done
// (server/lib/exit-run.js, ADR 0014): from the archive the budgets' file left, in the machine's turn,
// whose wait is none of the test's own time; red where it fails, and where there is no archive; and
// stopped, while it waits too. By stand-in files that Node's runner runs, in a process of its own.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { exitLine, exitStands } from '../server/lib/exit-run.js';

const module = new URL('../server/lib/exit-run.js', import.meta.url).href;
const BEFORE = { counts: { passed: 3, failed: 0, skipped: 1 }, success: true, first: null, held: null };

// What thenExit gives after files that came to `before`, for an import of the text `file`, with an
// archive left, none, or `begun`, one whose export stopped half way, and what happened in order: the turn asked for, taken after `wait` ms and
// given back, and what the file wrote. With `stopped` the invocation is stopped that many ms after
// it began; with `refused` the turn cannot be taken, for that reason.
async function ran(file, { before = BEFORE, archive = true, wait = 0, stopped = null, refused = null } = {}) {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-server-exit-${process.pid}-`));
  try {
    const log = join(folder, 'log');
    writeFileSync(log, '');
    const left = join(folder, 'left');
    if (archive) {
      mkdirSync(left);
      if (archive !== 'begun') writeFileSync(join(left, 'left.json'), '{}');
    }
    writeFileSync(join(folder, 'exit.test.mjs'), `import { appendFileSync } from 'node:fs';\nimport { test } from 'node:test';\nconst wrote = (line) => appendFileSync(${JSON.stringify(log)}, line + '\\n');\nwrote('began with ' + process.env.KONZILO_EXIT_ARCHIVE);\n${file}\n`);
    writeFileSync(join(folder, 'invocation.mjs'), `import { appendFileSync } from 'node:fs';
import { thenExit } from ${JSON.stringify(module)};
const wrote = (line) => appendFileSync(${JSON.stringify(log)}, line + '\\n');
const stop = new AbortController();
if (${stopped} !== null) setTimeout(() => stop.abort(), ${stopped});
const turn = async () => {
  wrote('asked for the turn');
  if (${JSON.stringify(refused)}) throw new Error(${JSON.stringify(refused)});
  await new Promise((go) => setTimeout(go, ${wait}));
  wrote('took it');
  return { release: () => wrote('gave it back') };
};
const marks = [];
const given = await thenExit(${JSON.stringify(before)}, { file: ${JSON.stringify(join(folder, 'exit.test.mjs'))}, folder: ${JSON.stringify(left)}, signal: stop.signal, turn, run: { mark: (one) => marks.push(one) }, say: () => {}, out: process.stderr });
process.stdout.write(JSON.stringify({ given, marks }));
process.exit(0);
`);
    const { NODE_TEST_CONTEXT, ...env } = process.env;
    const child = spawn(process.execPath, [join(folder, 'invocation.mjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const said = { stdout: '', stderr: '' };
    for (const name of ['stdout', 'stderr']) child[name].setEncoding('utf8').on('data', (chunk) => { said[name] += chunk; });
    const status = await new Promise((done) => child.on('close', done));
    assert.equal(status, 0, said.stderr);
    return { ...JSON.parse(said.stdout), happened: readFileSync(log, 'utf8').trim().split('\n').map((line) => line.replace(left, 'the folder')), printed: said.stderr };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test('imports in the turn, given the archive\'s folder, and counts it with what the files before it came to', async () => {
  const { given, happened, printed } = await ran("test('imports the site', () => wrote('imported'));");
  assert.deepEqual(happened, ['asked for the turn', 'took it', 'began with the folder', 'imported', 'gave it back']);
  assert.deepEqual(given, { ...BEFORE, counts: { passed: 4, failed: 0, skipped: 1 }, exit: true });
  assert.match(printed, /imports the site/);
});

test('says how long it waited for the turn apart from the test\'s own time', async () => {
  const { marks } = await ran("test('imports the site', () => {});", { wait: 300 });
  const [{ file, part, step, ms }] = marks;
  assert.deepEqual([file, part, step], ['exit', 'wait', 'the turn']);
  assert.ok(ms >= 290, String(ms));
});

test('is a red of the run where the import fails, the first that failed named, and the turn given back', async () => {
  const { given, happened } = await ran("test('imports the site', () => { throw new Error('it fell'); });");
  assert.deepEqual(given, { counts: { passed: 3, failed: 1, skipped: 1 }, success: false, first: 'imports the site', held: null, exit: false });
  assert.equal(happened.at(-1), 'gave it back');
  const after = await ran("test('imports the site', () => { throw new Error('it fell'); });", { before: { ...BEFORE, success: false, first: 'holds the start to its budget' } });
  assert.equal(after.given.first, 'holds the start to its budget');
});

test('runs after a red file too, which costs no server and no certificate, and leaves the run red', async () => {
  const { given } = await ran("test('imports the site', () => {});", { before: { ...BEFORE, success: false, first: 'holds the start to its budget' } });
  assert.deepEqual([given.success, given.first, given.exit], [false, 'holds the start to its budget', true]);
});

test('is no pass where a test of it was skipped', async () => {
  const { given } = await ran("test('imports the site', (t) => t.skip('it stands on one that failed'));");
  assert.equal(given.exit, false);
  assert.equal(given.success, false);
});

test('is red, and asks for no turn, where no archive was left', async () => {
  const { given, happened } = await ran("test('imports the site', () => {});", { archive: false });
  assert.deepEqual(happened, ['']);
  assert.deepEqual(given, { ...BEFORE, success: false, first: 'the export for leaving, which left no archive', exit: null });
});

test('is a red of its own where the export began and did not end, and imports nothing', async () => {
  const { given, happened } = await ran("test('imports the site', () => {});", { archive: 'begun', before: { ...BEFORE, success: false, first: 'gives the site' } });
  assert.deepEqual(happened, ['']);
  assert.deepEqual([given.success, given.first, given.exit], [false, 'gives the site', false]);
});

test('stops waiting for the turn when the run is stopped, and starts nothing', async () => {
  const began = Date.now();
  const { given, happened } = await ran("test('imports the site', () => {});", { wait: 20_000, stopped: 200 });
  assert.ok(Date.now() - began < 10_000);
  assert.deepEqual(happened, ['asked for the turn']);
  assert.deepEqual([given.success, given.exit], [false, null]);
});

test('is a red of the run, which says why, where the turn cannot be taken', async () => {
  const { given, happened, printed } = await ran("test('imports the site', () => {});", { refused: 'ENOSPC: no space left on device, write' });
  assert.deepEqual(happened, ['asked for the turn']);
  assert.deepEqual(given, { ...BEFORE, success: false, first: 'the exit test, which could not be run: ENOSPC: no space left on device, write', exit: null });
  assert.equal(printed, '');
});

test('a run that owes the exit test stands only where that says it passed, and any other without it', () => {
  for (const focus of [null, 'exit', 'live-exit']) {
    assert.equal(exitStands(focus, { success: true, exit: true }), true, String(focus));
    for (const run of [null, { success: true }, { success: true, exit: null }, { success: true, exit: false }]) assert.equal(exitStands(focus, run), false, `${focus} ${JSON.stringify(run)}`);
  }
  for (const focus of ['live', 'timer', 'majors']) assert.equal(exitStands(focus, { success: true }), true, focus);
});

test('says at the end of the run what the exit test came to, the wait for the turn apart from its own time', () => {
  const marks = [
    { mark: 'step', file: 'budgets', part: 'export', step: 'for leaving', begun: 0, ms: 60_000, ok: true },
    { mark: 'step', file: 'exit', part: 'wait', step: 'the turn', begun: 0, ms: 3_600_000, ok: true },
    { mark: 'step', file: 'exit', part: 'import', step: 'the import', begun: 0, ms: 90_000, ok: true },
    { mark: 'step', file: 'exit', part: 'import', step: 'the start', begun: 90_000, ms: 90_000, ok: true },
    { mark: 'step', file: 'exit', part: 'cleanup', step: 'removal', begun: 180_000, ms: 6000, ok: true },
  ];
  assert.equal(exitLine(true, marks), 'the exit test: passed, the export 1.0 min and the import on this machine 3.0 min, after a wait of 60.0 min for the machine\'s turn');
  assert.equal(exitLine(false, marks.slice(0, 1)), 'the exit test: failed, the export 1.0 min');
  assert.equal(exitLine(null, []), 'the exit test: never come to, so nothing says that a site can leave its server');
});
