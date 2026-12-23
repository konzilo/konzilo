// The room a trial build takes on a server, looked at before it starts (ADR 0005, ADR 0013).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { memoryAvailable, noRoom } from '../src/trial/room.js';

const GIB = 2 ** 30;

test('has room where the disk holds the copy, the pages in each place they are put and a margin, and the memory a build of as many posts', () => {
  const site = { copied: 2 * GIB, release: 0.25 * GIB, posts: 1000 };
  assert.equal(noRoom({ ...site, free: 5 * GIB, memory: 4 * GIB }), null);
  assert.equal(noRoom({ copied: 0.2 * GIB, release: 0, posts: 40, free: 2 * GIB, memory: 1.5 * GIB }), null, 'a small site on a small server');
});

test('says what lacks, how much there is and how much it takes, where there is none', () => {
  const site = { copied: 2 * GIB, release: 0.25 * GIB, posts: 1000 };
  assert.equal(noRoom({ ...site, free: 3 * GIB, memory: 4 * GIB }), 'the trial build takes 4.0 GB of the server\'s disk, and 3.2 GB is free');
  assert.equal(noRoom({ ...site, free: 9 * GIB, memory: 1.5 * GIB }), 'the trial build takes 2.6 GB of the server\'s memory, and 1.6 GB is free');
  assert.equal(noRoom({ ...site, first: true, free: 5 * GIB, memory: 4 * GIB }), 'the new version and its trial build take 6.2 GB of the server\'s disk, and 5.4 GB is free', 'the images too, before they are fetched');
  assert.match(noRoom({ ...site, free: 0, memory: 0 }), /disk, .*; and the trial build takes .* memory/);
});

test('reads the memory a new program can have from what Linux says, and nothing where it says nothing', () => {
  assert.equal(memoryAvailable('MemTotal:        7936520 kB\nMemFree:          212340 kB\nMemAvailable:    5120000 kB\n'), 5_120_000 * 1024);
  assert.equal(memoryAvailable('MemTotal: 1 kB\n'), Infinity);
});
