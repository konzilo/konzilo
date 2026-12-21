// The command for the unit tests, `npm test` (scripts/test.js): what the tests leave in the run's own
// temporary folder is named and fails the run, though the folder goes with it, so that a test that
// takes nothing away after itself is found before anyone runs its file alone, where it stays.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const COMMAND = fileURLToPath(new URL('../scripts/test.js', import.meta.url));

// Runs the command on one test file whose test runs `body`, with a temporary folder of its own:
// how it ended, what it said, and what it left there itself.
const testing = (body) => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-test-command-')));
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
