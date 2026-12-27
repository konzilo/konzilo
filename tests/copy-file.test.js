// A file copied while it is written: src/developer/copy-file.js.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import * as copies from '../src/developer/copy-file.js';

const MODULE = new URL('../src/developer/copy-file.js', import.meta.url).href;

for (const name of ['copyTo', 'copyToSync']) {
  describe(name, () => {
    let folder;
    let from;
    let to;
    beforeEach(() => {
      folder = mkdtempSync(join(tmpdir(), `konzilo-copy-file-${process.pid}-`));
      [from, to] = ['from', 'to'].map((one) => join(folder, one));
    });
    afterEach(() => rmSync(folder, { recursive: true, force: true }));

    test('copies a file of any size over what is there, with who may run it', async () => {
      for (const size of [0, 5, (1 << 18) + 7]) {
        writeFileSync(from, Buffer.alloc(size, 'ab'));
        chmodSync(from, 0o755);
        writeFileSync(to, 'something longer than five', { mode: 0o600 });
        await copies[name](from, to);
        assert.ok(readFileSync(to).equals(readFileSync(from)), String(size));
        assert.equal(statSync(to).mode & 0o777, 0o755);
      }
      await assert.rejects(async () => copies[name](join(folder, 'none'), to), { code: 'ENOENT' });
      assert.equal(statSync(to).size, (1 << 18) + 7, 'what is there stays where there is nothing to copy');
    });

    // In a process of its own, since one that never ends holds up whatever runs it.
    test('ends where the file is made shorter while it is copied', async () => {
      writeFileSync(from, Buffer.alloc(1 << 28, 'a'));
      const child = spawn(process.execPath, ['--input-type=module', '--eval', `import { ${name} } from ${JSON.stringify(MODULE)};\nawait ${name}(${JSON.stringify(from)}, ${JSON.stringify(to)});`], { stdio: ['ignore', 'inherit', 'inherit'] });
      const ended = new Promise((done) => child.once('close', (status, signal) => done(signal ?? status)));
      const late = setTimeout(() => child.kill('SIGKILL'), 20_000);
      while (child.exitCode === null && !((statSync(to, { throwIfNoEntry: false })?.size ?? 0) > 0)) await new Promise((go) => setTimeout(go, 1));
      truncateSync(from, 9);
      assert.equal(await ended, 0);
      clearTimeout(late);
    });
  });
}
