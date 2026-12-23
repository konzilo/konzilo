#!/usr/bin/env node
// The acceptance suite, or the files of it given, one file at a time, each in a process of its
// own, in the machine's one turn (scripts/turn.js, ADR 0014), which it takes before any file
// starts, or rides on where the run that started it holds it, as the gate does. Run outside the
// gate, it is an author's short check, which says so: it earns no gate's green and keeps no pass
// in the gate record (ADR 0102).
//
//   npm run acceptance                                   every file
//   npm run acceptance -- acceptance/<file>.test.js…    the files given
//
// Where KONZILO_LIVE_COPY names a live copy (acceptance/lib/live-copy.js), the files run against it,
// with every wait three times as long (acceptance/lib/waits.js), and out of the turn, since the
// site is on another machine; a browser of this one takes the turn itself. Each test left out, and
// why, is said at the end (acceptance/lib/live-reporter.js).

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

import { onPinnedNode } from './pinned-node.js';
import { runInTurn } from './turn.js';

await onPinnedNode();

const given = process.argv.slice(2);
const files = given.length > 0 ? given : ['acceptance/*.test.js'];
const live = Boolean(process.env.KONZILO_LIVE_COPY);
let status;
if (live) {
  const [waits, reporter] = ['waits', 'live-reporter'].map((name) => new URL(`../acceptance/lib/${name}.js`, import.meta.url).href);
  const reporters = ['spec', reporter].flatMap((one) => [`--test-reporter=${one}`, '--test-reporter-destination=stdout']);
  // What tests the files have, which the reporter reads once they have run.
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-live-'));
  process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
  const env = { ...process.env, KONZILO_LIVE_NAMES: join(folder, 'names.jsonl') };
  const run = spawn(process.execPath, [`--import=${waits}`, '--test', '--test-concurrency=1', '--test-timeout=3600000', ...reporters, ...files], { stdio: 'inherit', env });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => run.kill(signal));
  status = await new Promise((resolve, reject) => {
    run.on('error', reject);
    run.on('close', (code, signal) => resolve(code ?? 128 + constants.signals[signal]));
  });
} else {
  status = await runInTurn([process.execPath, '--test', '--test-concurrency=1', '--test-timeout=1200000', ...files], {
    as: ['npm run acceptance', ...(given.length > 0 ? ['--', ...given] : [])].join(' '),
  });
}
if (!process.env.KONZILO_GATE_RUN) console.log(`\nacceptance: a short check${live ? ' of a live copy' : ''}, outside the gate, ${status === 0 ? 'passed' : 'red'}; it earns no gate's green and keeps no pass`);
process.exit(status);
