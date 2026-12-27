// The room a trial build takes on a server, looked at before it starts (ADR 0005, ADR 0013).

import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { backupBeside, endedForRoom, memoryAvailable, memoryLimit, noRoom, sizeOf } from '../src/trial/room.js';

const GIB = 2 ** 30;

test('has room where the disk holds the copy, the pages in each place they are put and a margin, and the memory a build of as many posts', () => {
  const site = { copied: 2 * GIB, release: 0.25 * GIB, posts: 1000 };
  assert.equal(noRoom({ ...site, free: 5 * GIB, memory: 4 * GIB }), null);
  assert.equal(noRoom({ copied: 0.2 * GIB, release: 0, posts: 40, free: 2 * GIB, memory: 1.5 * GIB }), null, 'a small site on a small server');
});

test('says what lacks, how much there is and how much it takes, where there is none', () => {
  const site = { copied: 2 * GIB, release: 0.25 * GIB, posts: 1000 };
  assert.deepEqual(noRoom({ ...site, free: 3 * GIB, memory: 4 * GIB }), { refused: 'the trial build takes 4.0 GB of the server\'s disk, and 3.2 GB is free', what: 'room' });
  // Memory comes back by itself, as once a build has ended, and a disk does not.
  assert.deepEqual(noRoom({ ...site, free: 9 * GIB, memory: 1.5 * GIB }), { refused: 'the trial build takes 2.6 GB of the server\'s memory, and 1.6 GB is free', what: 'memory' });
  assert.equal(noRoom({ ...site, first: true, free: 5 * GIB, memory: 4 * GIB }).refused, 'the new version and its trial build take 6.2 GB of the server\'s disk, and 5.4 GB is free', 'the images too, before they are fetched');
  assert.equal(noRoom({ ...site, beside: 2 * GIB, free: 5 * GIB, memory: 4 * GIB }).refused, 'the trial build and the backup beside it take 6.2 GB of the server\'s disk, and 5.4 GB is free', 'and what the backup beside it writes on the same disk');
  const both = noRoom({ ...site, free: 0, memory: 0 });
  assert.match(both.refused, /disk, .*; and the trial build takes .* memory/);
  assert.equal(both.what, 'room');
});

// The parts as they are collected, and the archive made of them, are both there as it is written.
test('counts a backup as the disk meets it, what it holds twice', () => {
  assert.equal(backupBeside({ forgejo: 8 * GIB, release: 0.25 * GIB }), 16.5 * GIB);
  const site = { copied: 2 * GIB, release: 0.25 * GIB, posts: 1000, beside: backupBeside({ forgejo: 8 * GIB, release: 0.25 * GIB }), memory: 4 * GIB };
  assert.deepEqual([noRoom({ ...site, free: 20 * GIB })?.what, noRoom({ ...site, free: 21 * GIB })], ['room', null]);
});

// Forgejo's data and the builder's work are those of a site that runs, whose files come and go.
test('sizes a folder by all that can be read of it, though something of it is gone or shut by then', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-trial-size-${process.pid}-`));
  try {
    writeFileSync(join(folder, 'read'), Buffer.alloc(2 ** 20, 1));
    const whole = sizeOf(folder);
    assert.ok(whole >= 2 ** 20 && whole < 1.2 * 2 ** 20, String(whole));
    mkdirSync(join(folder, 'shut'), { mode: 0o000 });
    assert.ok(sizeOf(folder) >= whole);
    chmodSync(join(folder, 'shut'), 0o700);
    assert.equal(sizeOf(join(folder, 'none')), 0);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('counts on no more memory than its container may hold, the limit the site gives its builder', () => {
  const site = { copied: 0, release: 0, posts: 100_000, free: 9 * GIB };
  assert.equal(noRoom({ ...site, memory: 3 * GIB }), null, 'Compose\'s own limit, unless it is told another');
  assert.equal(noRoom({ ...site, memory: 3 * GIB, most: memoryLimit(`${6 * GIB}\n`) }).what, 'memory');
  assert.equal(noRoom({ ...site, memory: 3 * GIB, most: memoryLimit('max\n') }).what, 'memory', 'none is no limit');
});

test('tells a build that failed as the server ran out of room from one the new version failed', () => {
  const well = { said: ['Astro could not build the site: posts is not iterable'], free: 2 * GIB, events: 'low 0\noom 0\noom_kill 0\n' };
  assert.equal(endedForRoom(well), null);
  assert.deepEqual(endedForRoom({ ...well, said: ['npm error code ENOSPC'] }), { refused: 'the server\'s disk filled as the trial build ran', what: 'room' });
  assert.equal(endedForRoom({ ...well, said: ['Command failed: write error: No space left on device'] }).what, 'room');
  assert.equal(endedForRoom({ ...well, free: 0.05 * GIB }).what, 'room', 'though what failed did not say it');
  assert.deepEqual(endedForRoom({ ...well, events: 'low 0\noom 3\noom_kill 1\n' }), { refused: 'the trial build took more memory than it may', what: 'memory' });
});

test('reads the memory a new program can have from what Linux says, and nothing where it says nothing', () => {
  assert.equal(memoryAvailable('MemTotal:        7936520 kB\nMemFree:          212340 kB\nMemAvailable:    5120000 kB\n'), 5_120_000 * 1024);
  assert.equal(memoryAvailable('MemTotal: 1 kB\n'), Infinity);
});
