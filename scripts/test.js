#!/usr/bin/env node
// Run the test suite, every test file straight below tests/, or the test files given, three at a
// time, with no browser and no container: the drawn tests, tests/design/, are the acceptance suite's
// (acceptance/drawn.test.js). The system's temporary folder is pointed at one of the run's own, which
// goes when the run ends: a site repository a test makes stays behind nowhere, also when a test
// stops half way. A test takes away what it makes all the same, since its file may
// run alone, where nothing does it for it: what is left in the folder is named, and
// fails the run. A run that is stopped stops its tests, and its folder goes once
// they have ended; one killed outright leaves its folder to the next, which takes
// it away, as it does each folder a test run alone left by its process's number
// (run-folders.js). Every Node the run starts, the tests' own and each build and
// command they start in turn, loads the core's src/node-exit.js first, without
// which one that exits may never end.

import { spawn } from 'node:child_process';
import { readdirSync, realpathSync, rmSync } from 'node:fs';
import { constants } from 'node:os';
import { isatty } from 'node:tty';

import { runFolder, sweepFolders } from './run-folders.js';
import { onPinnedNode } from './pinned-node.js';

// The one folder of the temporary folder that every program shares, not a test's: Node's own cache
// of what it compiled, which a command that asks for one, such as Astro's, makes there.
const SHARED = 'node-compile-cache';

await onPinnedNode();

sweepFolders();
const folder = realpathSync(runFolder('tests'));
const given = process.argv.slice(2);
const first = `--import=${new URL('../src/node-exit.js', import.meta.url).href}`;
const run = spawn(process.execPath, ['--test', '--test-concurrency=3', ...(given.length > 0 ? given : ['tests/*.test.js'])], {
  stdio: 'inherit',
  env: { ...process.env, TMPDIR: folder, ASTRO_TELEMETRY_DISABLED: '1', NODE_OPTIONS: [process.env.NODE_OPTIONS, first].filter(Boolean).join(' ') },
});
// At a terminal, Ctrl-C reaches the tests by itself. A terminal closed ends them as a SIGTERM does,
// which Node's runner answers by ending each test's process first, as it does not a SIGHUP.
const atTerminal = [0, 1, 2].some((stream) => isatty(stream));
let stoppedBy = null;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    stoppedBy ??= signal;
    if (signal !== 'SIGINT' || !atTerminal) run.kill(signal === 'SIGHUP' ? 'SIGTERM' : signal);
  });
}
const status = await new Promise((ended) => {
  run.on('error', () => ended(1));
  run.on('exit', (code) => ended(code ?? 1));
});
if (stoppedBy) process.exit(128 + constants.signals[stoppedBy]);
const left = readdirSync(folder, { withFileTypes: true }).filter(({ name }) => name !== SHARED).map((one) => `${one.name}${one.isDirectory() ? '/' : ''}`).sort();
rmSync(folder, { recursive: true, force: true });
if (left.length > 0) console.error(`test: left behind in the temporary folder, where each test takes away what it makes: ${left.join(', ')}`);
process.exit(status === 0 && left.length > 0 ? 1 : status);
