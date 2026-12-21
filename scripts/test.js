#!/usr/bin/env node
// Run the test suite, or the test files given, three at a time, with the
// system's temporary folder pointed at one of the run's own, which goes when the
// run ends: a site repository a test makes stays behind nowhere, also when a test
// stops half way. A test takes away what it makes all the same, since its file may
// run alone, where nothing does it for it: what is left in the folder is named, and
// fails the run. Every Node the run starts, the tests' own and each build and
// command they start in turn, loads the core's src/node-exit.js first, without
// which one that exits may never end.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { onPinnedNode } from './pinned-node.js';

// The one folder of the temporary folder that every program shares, not a test's: Node's own cache
// of what it compiled, which a command that asks for one, such as Astro's, makes there.
const SHARED = 'node-compile-cache';

await onPinnedNode();

const folder = mkdtempSync(join(realpathSync(tmpdir()), 'konzilo-tests-'));
const given = process.argv.slice(2);
const first = `--import=${new URL('../src/node-exit.js', import.meta.url).href}`;
const run = spawnSync(process.execPath, ['--test', '--test-concurrency=3', ...(given.length > 0 ? given : ['tests/**/*.test.js'])], {
  stdio: 'inherit',
  env: { ...process.env, TMPDIR: folder, ASTRO_TELEMETRY_DISABLED: '1', NODE_OPTIONS: [process.env.NODE_OPTIONS, first].filter(Boolean).join(' ') },
});
const left = readdirSync(folder, { withFileTypes: true }).filter(({ name }) => name !== SHARED).map((one) => `${one.name}${one.isDirectory() ? '/' : ''}`).sort();
rmSync(folder, { recursive: true, force: true });
if (left.length > 0) console.error(`test: left behind in the temporary folder, where each test takes away what it makes: ${left.join(', ')}`);
process.exit(run.status === 0 && left.length > 0 ? 1 : run.status ?? 1);
