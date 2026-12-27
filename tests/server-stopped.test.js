// The server test's invocation (scripts/server.js) that is stopped while it makes the releases, before
// any file of it runs: it takes away the folders it made in the temporary folder, and so does the next
// for one that was killed outright. With a stand-in for Docker, whose registry never answers, and
// with no lab named, so that nothing of it leaves this machine.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { until } from '../acceptance/lib/waits.js';

const COMMAND = fileURLToPath(new URL('../scripts/server.js', import.meta.url));

// Starts the invocation with a temporary folder of its own, `place`, and returns once it has made
// the folder the releases go in: the process, and its end.
async function making(folder, place) {
  // Of Konzilo's settings only those of the Node the tests run on, so that no lab and no other run's
  // folder is named.
  const given = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'NODE_TEST_CONTEXT' && (!name.startsWith('KONZILO_') || ['KONZILO_NODE', 'KONZILO_NODE_FOLDER', 'KONZILO_RUN_NODE'].includes(name))));
  const run = spawn(process.execPath, [COMMAND, '--focus', 'live'], {
    env: {
      ...given,
      PATH: [join(folder, 'bin'), process.env.PATH].join(delimiter),
      TMPDIR: place,
      KONZILO_TURN_FOLDER: join(folder, 'turn'),
      KONZILO_GATE_REPORTS: join(folder, 'reports'),
      KONZILO_GATE_RECORD: join(folder, 'record.jsonl'),
      KONZILO_SIGNING_KEY: join(folder, 'no-key'),
      COSIGN_PASSWORD: 'none',
    },
    stdio: 'ignore',
  });
  const ended = once(run, 'exit');
  await until('the folder of the releases', () => readdirSync(place).some((name) => name.startsWith(`konzilo-server-release-${run.pid}-`)), { within: 15_000, every: 50 }).catch(async (error) => {
    run.kill('SIGKILL');
    await ended;
    throw error;
  });
  return { run, ended };
}

test('leaves no folder in the temporary folder where a signal stops it as it makes the releases, nor what one killed outright left', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-server-stopped-${process.pid}-`));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const place = join(folder, 'tmp');
  for (const one of ['bin', 'tmp']) mkdirSync(join(folder, one));
  writeFileSync(join(folder, 'bin/docker'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });

  const killed = await making(folder, place);
  killed.run.kill('SIGKILL');
  await killed.ended;
  assert.notDeepEqual(readdirSync(place).filter((name) => name.startsWith('konzilo-server-')), [], 'nothing takes them away where it is killed');

  const stopped = await making(folder, place);
  stopped.run.kill('SIGTERM');
  assert.deepEqual(await stopped.ended, [128 + constants.signals.SIGTERM, null]);
  assert.deepEqual(readdirSync(place).filter((name) => name.startsWith('konzilo-server-')), []);
});
