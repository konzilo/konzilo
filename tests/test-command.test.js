// The command for the unit tests, `npm test` (scripts/test.js): what the tests leave in the run's own
// temporary folder is named and fails the run, though the folder goes with it, so that a test that
// takes nothing away after itself is found before anyone runs its file alone, where it stays; the
// folder goes where the run is stopped too; and what a run killed outright left goes by the next.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { until } from '../acceptance/lib/waits.js';
import { alive } from '../scripts/alive.js';

const COMMAND = fileURLToPath(new URL('../scripts/test.js', import.meta.url));

// Runs the command on one test file whose test runs `body`, with a temporary folder of its own:
// how it ended, what it said, and what it left there itself.
const testing = (body) => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-test-command-${process.pid}-`)));
  const place = mkdtempSync(join(folder, 'tmp-'));
  const file = join(folder, 'one.test.js');
  writeFileSync(file, `import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
const at = (name) => join(tmpdir(), name);
test('one', () => { ${body} });
`);
  try {
    // A run within a run of the tests: node --test runs nothing where it finds itself in another.
    const { NODE_TEST_CONTEXT, ...env } = process.env;
    const { status, stdout, stderr } = spawnSync(process.execPath, [COMMAND, file], { env: { ...env, TMPDIR: place }, encoding: 'utf8' });
    return { status, stdout, stderr, left: readdirSync(place) };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

test('names each folder and file its tests leave in its temporary folder, fails for it, and takes them away', () => {
  const { status, stdout, stderr, left } = testing("mkdirSync(at('a-site/posts'), { recursive: true }); writeFileSync(at('note.txt'), '');");
  assert.match(stdout, /^ℹ pass 1$/m);
  assert.equal(status, 1);
  assert.match(stderr, /left behind .*: a-site\/, note\.txt$/m);
  assert.deepEqual(left, []);
});

test("passes where its tests leave nothing but Node's own shared cache", () => {
  const { status, stderr, left } = testing("mkdirSync(at('node-compile-cache/v1'), { recursive: true });");
  assert.deepEqual([status, stderr, left], [0, '', []]);
});

test('names what a red test leaves too', () => {
  const { status, stderr } = testing("mkdirSync(at('a-site')); throw new Error('red');");
  assert.equal(status, 1);
  assert.match(stderr, /left behind .*: a-site\/$/m);
});

test('runs, where it is given no file, every file straight below tests/, and none of a folder there, whose drawn tests start browsers', () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-test-command-${process.pid}-`)));
  try {
    mkdirSync(join(folder, 'tests/design'), { recursive: true });
    mkdirSync(join(folder, 'tmp'));
    writeFileSync(join(folder, 'package.json'), '{ "type": "module" }');
    for (const [file, name] of [['tests/one.test.js', 'a unit'], ['tests/two.test.js', 'another unit'], ['tests/design/three.test.js', 'a drawn one']]) {
      writeFileSync(join(folder, file), `import { test } from 'node:test'; test('${name}', () => {});`);
    }
    const { NODE_TEST_CONTEXT, ...env } = process.env;
    const { status, stdout } = spawnSync(process.execPath, [COMMAND], { cwd: folder, env: { ...env, TMPDIR: join(folder, 'tmp') }, encoding: 'utf8' });
    assert.equal(status, 0, stdout);
    assert.deepEqual(stdout.match(/a unit|another unit|a drawn one/g).sort(), ['a unit', 'another unit']);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

for (const signal of ['SIGTERM', 'SIGHUP']) {
  test(`takes its folder away, and ends its tests, where a ${signal} stops it`, async (t) => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-test-command-${process.pid}-`)));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const place = join(folder, 'tmp');
    mkdirSync(place);
    const begun = join(folder, 'begun');
    const file = join(folder, 'long.test.js');
    writeFileSync(file, `import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
test('long', async () => {
  mkdirSync(join(tmpdir(), 'a-site'));
  writeFileSync('${begun}.part', String(process.pid));
  renameSync('${begun}.part', '${begun}');
  await new Promise((go) => setTimeout(go, 20_000));
});
`);
    const { NODE_TEST_CONTEXT, ...env } = process.env;
    const run = spawn(process.execPath, [COMMAND, file], { env: { ...env, TMPDIR: place }, stdio: 'ignore' });
    const ended = once(run, 'exit');
    await until('the test to begin', () => existsSync(begun), { within: 15_000, every: 50 }).finally(() => run.kill(signal));
    assert.deepEqual(await ended, [128 + constants.signals[signal], null]);
    assert.deepEqual(readdirSync(place), []);
    assert.equal(alive(Number(readFileSync(begun, 'utf8'))), false, 'the test has ended');
  });
}

test('takes away what a run that was killed outright left, by its number, and nothing of one under way or with no number', () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-test-command-${process.pid}-`)));
  try {
    const place = join(folder, 'tmp');
    const killed = spawnSync(process.execPath, ['-e', '']).pid;
    const [gone, running, unnumbered] = [`konzilo-update-timer-${killed}-aB3dE6`, `konzilo-hand-over-${process.pid}-aB3dE6`, 'konzilo-cloned-aB3dE6'];
    for (const name of [gone, running, unnumbered]) {
      mkdirSync(join(place, name, 'run'), { recursive: true });
      writeFileSync(join(place, name, 'run/mark'), '');
    }
    // As a test of what may not be written leaves it.
    chmodSync(join(place, gone, 'run'), 0o500);
    const file = join(folder, 'one.test.js');
    writeFileSync(file, "import { test } from 'node:test';\ntest('one', () => {});\n");
    const { NODE_TEST_CONTEXT, ...env } = process.env;
    const { status } = spawnSync(process.execPath, [COMMAND, file], { env: { ...env, TMPDIR: place }, stdio: 'ignore' });
    assert.deepEqual([status, readdirSync(place).sort()], [0, [running, unnumbered].sort()]);
  } finally {
    spawnSync('chmod', ['-R', 'u+rwX', folder]);
    rmSync(folder, { recursive: true, force: true });
  }
});
