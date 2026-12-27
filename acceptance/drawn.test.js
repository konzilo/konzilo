// What the browsers make of the design's components, its page and its stylesheets, with no site and no container: every
// file of tests/design/, each of which sets a page of its own and reads it, several side by side, in the engines this
// starts once and hands them. A file there runs alone too, `node --test tests/design/<file>.test.js`, in browsers it
// starts itself, once it has the machine's turn.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { startBrowsers } from '../tests/design/lib/engines.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FOLDER = 'tests/design';
// How many files draw at once.
const SIDE_BY_SIDE = 6;

const files = readdirSync(new URL(`../${FOLDER}/`, import.meta.url)).filter((name) => name.endsWith('.test.js')).map((name) => `${FOLDER}/${name}`);

let browsers;
before(async () => {
  browsers = await startBrowsers();
}, { timeout: 120_000 });
after(() => browsers?.close());

test('the browsers draw every component, page and stylesheet of the design as its tests say', { timeout: 1_100_000 }, async (t) => {
  // The runner tells the files it starts by this variable that they are its own, and they would then write in its form.
  const { NODE_TEST_CONTEXT, NODE_OPTIONS, ...env } = process.env;
  const run = spawn(process.execPath, ['--test', '--test-reporter=spec', `--test-concurrency=${SIDE_BY_SIDE}`, ...files], {
    cwd: ROOT,
    stdio: 'inherit',
    // Every Node of the run, one for each file, loads this first, without which one that exits may never end.
    env: { ...env, NODE_OPTIONS: [NODE_OPTIONS, `--import=${new URL('../src/node-exit.js', import.meta.url).href}`].filter(Boolean).join(' '), ...browsers.env },
  });
  t.signal.addEventListener('abort', () => run.kill('SIGTERM'));
  const status = await new Promise((ended, failed) => {
    run.on('error', failed);
    run.on('exit', (code, signal) => ended(code ?? signal));
  });
  assert.equal(status, 0, 'a file of tests/design is red, by its name above');
});
