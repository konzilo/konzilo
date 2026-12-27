// The gate's acceptance phase (scripts/gate-files.js): each file the gate runs, alone and timed,
// its result and its tests' counts in the gate record as it ends; a red, and the gate goes on; a
// file after which Docker no longer answers, and the rest are lost to the machine. The clone and
// its acceptance runner are stand-ins.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { countsOf, runFiles } from '../scripts/gate-files.js';

// A clone whose acceptance runner says what the spec reporter says at its end, and fails a file
// named red.
const stand = () => {
  const clone = mkdtempSync(join(tmpdir(), `konzilo-gate-files-${process.pid}-`));
  mkdirSync(join(clone, 'scripts'));
  writeFileSync(join(clone, 'scripts/acceptance.js'), [
    "const red = process.argv[2].includes('red');",
    "process.stdout.write(`ℹ tests 3\\nℹ suites 1\\nℹ pass ${red ? 2 : 3}\\nℹ fail ${red ? 1 : 0}\\nℹ cancelled 0\\nℹ skipped 0\\nℹ todo 0\\n`);",
    'process.exit(red ? 1 : 0);',
    '',
  ].join('\n'));
  return clone;
};

const memory = () => {
  const events = [];
  return { events, append: (event) => events.push(event) };
};

test("reads the counts node --test ends with, and none where it ended without", () => {
  assert.deepEqual(countsOf('✔ one\nℹ tests 12\nℹ suites 3\nℹ pass 11\nℹ fail 1\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 9\n'), { tests: 12, passed: 11, failed: 1, cancelled: 0, skipped: 0 });
  assert.equal(countsOf('✖ killed\n'), null);
});

test('runs each file it is to run, alone and timed, and goes on after a red', async () => {
  const clone = stand();
  const record = memory();
  try {
    const selection = [
      { file: 'acceptance/a.test.js', run: true, why: 'it has no pass' },
      { file: 'acceptance/b-red.test.js', run: true, why: 'changed: the file itself' },
      { file: 'acceptance/c.test.js', run: false, why: 'nothing it runs on has changed' },
      { file: 'acceptance/d.test.js', run: true, why: 'it has an open red' },
    ];
    const done = await runFiles({ selection, clone, env: process.env, record, gate: 'g1', report: clone, answers: () => true, say: () => {}, to: { write() {} } });
    assert.deepEqual(done, { interrupted: false, lost: false });
    assert.deepEqual(record.events.map(({ file, result }) => [file, result]), [['acceptance/a.test.js', 'passed'], ['acceptance/b-red.test.js', 'red'], ['acceptance/d.test.js', 'passed']]);
    assert.deepEqual(record.events[1].tests, { tests: 3, passed: 2, failed: 1, cancelled: 0, skipped: 0 });
    assert.ok(record.events.every(({ ms, gate }) => typeof ms === 'number' && gate === 'g1'));
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
});

test('loses the rest to the machine where Docker no longer answers after a red', async () => {
  const clone = stand();
  const record = memory();
  try {
    const selection = [{ file: 'acceptance/a-red.test.js', run: true, why: '' }, { file: 'acceptance/b.test.js', run: true, why: '' }];
    const done = await runFiles({ selection, clone, env: process.env, record, gate: 'g1', report: clone, answers: () => false, say: () => {}, to: { write() {} } });
    assert.deepEqual(done, { interrupted: false, lost: true });
    assert.deepEqual(record.events.map(({ result }) => result), ['lost']);
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
});

test("records the engines each file's run launched its browsers in, each once, from the run's marks", async () => {
  const clone = stand();
  const record = memory();
  try {
    // A runner that marks its file's start and each browser it launches, as scripts/gate-mark.js does.
    writeFileSync(join(clone, 'scripts/acceptance.js'), [
      "import { appendFileSync } from 'node:fs';",
      'const file = process.argv[2];',
      "const mark = (one) => appendFileSync('marks.jsonl', `${JSON.stringify(one)}\\n`);",
      "mark({ mark: 'file', step: 'start', file });",
      "for (const engine of file.includes('three') ? ['webkit', 'chromium', 'firefox', 'chromium'] : []) mark({ mark: 'browser', file, engine });",
      "process.stdout.write('ℹ tests 1\\nℹ suites 1\\nℹ pass 1\\nℹ fail 0\\nℹ cancelled 0\\nℹ skipped 0\\nℹ todo 0\\n');",
      '',
    ].join('\n'));
    const selection = [{ file: 'acceptance/three.test.js', run: true, why: '' }, { file: 'acceptance/none.test.js', run: true, why: '' }];
    await runFiles({ selection, clone, env: process.env, record, gate: 'g1', report: clone, answers: () => true, say: () => {}, to: { write() {} } });
    assert.deepEqual(record.events.map(({ file, engines }) => [file, engines]), [['acceptance/three.test.js', ['chromium', 'firefox', 'webkit']], ['acceptance/none.test.js', []]]);
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
});

test("keeps the gate's own options for each file's Node beside those its reach adds", async () => {
  const clone = stand();
  const record = memory();
  try {
    writeFileSync(join(clone, 'scripts/acceptance.js'), "import { writeFileSync } from 'node:fs';\nwriteFileSync('options', process.env.NODE_OPTIONS ?? '');\n");
    const reach = { env: () => ({ NODE_OPTIONS: '--no-warnings --no-deprecation' }), collect: () => ({ reach: null, unmeasured: [], ms: 0 }) };
    await runFiles({ selection: [{ file: 'acceptance/a.test.js', run: true, why: '' }], clone, env: { ...process.env, NODE_OPTIONS: '--no-warnings --trace-uncaught' }, record, gate: 'g1', report: clone, answers: () => true, say: () => {}, to: { write() {} }, reach });
    // The reach's first, so that its recorder sees what the gate's own load.
    assert.deepEqual(readFileSync(join(clone, 'options'), 'utf8').split(' '), ['--no-warnings', '--no-deprecation', '--trace-uncaught']);
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
});
