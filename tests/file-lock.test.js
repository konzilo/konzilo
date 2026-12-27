// A lock on a file that the kernel keeps for the process that took it (src/file-lock.js): whoever comes
// meanwhile waits, with the rest of its process going on, for as long as it says, and one whose
// process was killed is free at once. In a folder of the test's own.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { isLocked, lockFile, lockOnceFree } from '../src/file-lock.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-file-lock-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

test('is taken once whoever holds it has let go, and says once that it waits', async () => {
  const file = join(folder, 'held');
  const held = lockFile(file);
  let waits = 0;
  const next = lockOnceFree(file, { atMost: 10_000, onWait: () => (waits += 1) });
  await new Promise((go) => setTimeout(go, 350));
  assert.deepEqual([waits, isLocked(file)], [1, true], 'this process goes on meanwhile');
  held.release();
  (await next).release();
  assert.equal(isLocked(file), false);
  (await lockOnceFree(file, { atMost: 0, onWait: () => assert.fail('nobody holds it') })).release();
});

test('is given up where it is held for longer than whoever waits says', async () => {
  const file = join(folder, 'kept');
  const held = lockFile(file);
  assert.equal(await lockOnceFree(file, { atMost: 200 }), null);
  held.release();
});

test('is free as soon as the process that held it was killed', async () => {
  const file = join(folder, 'killed');
  const child = spawn(process.execPath, ['--input-type=module', '--eval', `
    import { lockFile } from ${JSON.stringify(new URL('../src/file-lock.js', import.meta.url).href)};
    globalThis.held = lockFile(${JSON.stringify(file)});
    process.stdout.write('held');
    setInterval(() => {}, 1000);
  `], { stdio: ['ignore', 'pipe', 'inherit'] });
  await once(child.stdout, 'data');
  assert.equal(isLocked(file), true);
  child.kill('SIGKILL');
  await once(child, 'exit');
  (await lockOnceFree(file, { atMost: 1000 })).release();
});
