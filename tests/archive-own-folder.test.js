// The folder `konzilo restore`, `import` and `export` pass an unlocked archive and its parts
// through (ADR 0006, ADR 0099): only its owner reads it, and it is removed as the command ends, by
// a signal too, so that no secret of the site is left in the machine's temporary folder.

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { onStop, ownFolder } from '../src/archive/own-folder.js';

test('is read by its owner alone, and removed once done', async () => {
  const signals = new EventEmitter();
  const own = await ownFolder('konzilo-own-', { signals });
  assert.equal(statSync(own.folder).mode & 0o777, 0o700);
  assert.equal(signals.listenerCount('SIGTERM'), 1);
  await own.remove();
  assert.equal(existsSync(own.folder), false);
  assert.equal(signals.listenerCount('SIGTERM'), 0, 'no signal of a later command\'s taken');
});

test('is removed when a signal stops the command, which ends as a shell has a signal end one', async () => {
  for (const [signal, status] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    const signals = new EventEmitter();
    const ended = [];
    const own = await ownFolder('konzilo-own-', { signals, exit: (code) => ended.push(code) });
    writeFileSync(join(own.folder, 'acme.konzilo'), 'every secret of the site');
    signals.emit(signal, signal);
    assert.equal(existsSync(own.folder), false, signal);
    assert.deepEqual(ended, [status], signal);
  }
});

test('removes every own folder a signal finds, the restore\'s and the import\'s within it alike, before the command ends', async () => {
  const signals = new EventEmitter();
  const ended = [];
  const restore = await ownFolder('konzilo-restore-', { signals, exit: (code) => ended.push(code) });
  const imported = await ownFolder('konzilo-import-', { signals, exit: (code) => ended.push(code) });
  writeFileSync(join(imported.folder, 'state'), 'every secret of the site');
  assert.equal(signals.listenerCount('SIGINT'), 1, 'one handler for them all');
  signals.emit('SIGINT', 'SIGINT');
  assert.equal(existsSync(restore.folder), false);
  assert.equal(existsSync(imported.folder), false);
  assert.deepEqual(ended, [130], 'ended once');
  await imported.remove();
  await restore.remove();
  assert.equal(signals.listenerCount('SIGINT'), 0);
});

test('runs every cleanup the command holds before a signal ends it, one that fails among them, and none it has let go', async () => {
  const signals = new EventEmitter();
  const ended = [];
  const ran = [];
  const own = await ownFolder('konzilo-restore-', { signals, exit: (code) => ended.push(code) });
  onStop(() => {
    throw new Error('Docker is gone');
  }, { signals });
  onStop(() => ran.push('the purge\'s program started again'), { signals });
  const letGo = onStop(() => ran.push('what was let go'), { signals });
  letGo();
  signals.emit('SIGHUP', 'SIGHUP');
  assert.deepEqual(ran, ['the purge\'s program started again']);
  assert.equal(existsSync(own.folder), false);
  assert.deepEqual(ended, [129]);
});

test('removes every own folder before any other cleanup, and lets no second signal cut the cleanup short', async () => {
  const signals = new EventEmitter();
  const ended = [];
  const ran = [];
  const own = await ownFolder('konzilo-restore-', { signals, exit: (code) => ended.push(code) });
  writeFileSync(join(own.folder, 'acme.konzilo'), 'every secret of the site');
  onStop(() => {
    // The purge's program started again, which takes seconds, as Ctrl-C is pressed once more.
    ran.push({ folder: existsSync(own.folder), heard: signals.listenerCount('SIGINT') > 0 });
    signals.emit('SIGINT', 'SIGINT');
    ran.push('started again');
  }, { signals });
  signals.emit('SIGINT', 'SIGINT');
  assert.deepEqual(ran, [{ folder: false, heard: true }, 'started again'], 'the folder already gone, and the second signal heard, which a process would otherwise die of');
  assert.deepEqual(ended, [130], 'ended once');
});
