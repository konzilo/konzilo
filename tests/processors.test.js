// What a program does at once, from what its container has (ADR 0005): as many pieces of work as
// it has processors, and no more than its memory holds; libuv's thread pool, on which sharp works,
// as large as its processors; and the workers a build draws its pages in, beside its own thread,
// where it has processors and memory for more than one.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { atOnce, memory, processors, renderWorkers, threadPool } from '../src/processors.js';

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

test('does as many pieces of work at once as the container has processors, no more than its memory holds beside the program\'s own share, and one at least', () => {
  assert.equal(atOnce({ each: 128 * MIB }, { processors: 2, memory: 3 * GIB }), 2);
  assert.equal(atOnce({ each: 128 * MIB }, { processors: 48, memory: 3 * GIB }), 24);
  assert.equal(atOnce({ own: GIB, each: 128 * MIB }, { processors: 4, memory: 3 * GIB }), 4);
  assert.equal(atOnce({ own: GIB, each: 128 * MIB }, { processors: 48, memory: 3 * GIB }), 16);
  assert.equal(atOnce({ own: GIB, each: 128 * MIB }, { processors: 1, memory: 3 * GIB }), 1);
  assert.equal(atOnce({ own: GIB, each: 128 * MIB }, { processors: 8, memory: 512 * MIB }), 1);
});

test('reads the processors and the memory of the container it runs in', () => {
  assert.ok(Number.isInteger(processors()) && processors() >= 1);
  assert.ok(memory() > 0);
  assert.ok(atOnce({ each: 1 }) >= 1);
});

test('gives libuv\'s thread pool a thread for each processor, and four, its own size, at least', () => {
  assert.deepEqual(threadPool({ processors: 2 }), { UV_THREADPOOL_SIZE: '4' });
  assert.deepEqual(threadPool({ processors: 4 }), { UV_THREADPOOL_SIZE: '4' });
  assert.deepEqual(threadPool({ processors: 16 }), { UV_THREADPOOL_SIZE: '16' });
});

test('draws a build\'s pages in a worker for each processor but one, as Astro does, within its memory, and in its own thread where that gives fewer than two', () => {
  assert.equal(renderWorkers({ processors: 2, memory: 3 * GIB }), null);
  assert.equal(renderWorkers({ processors: 3, memory: 3 * GIB }), 2);
  assert.equal(renderWorkers({ processors: 4, memory: 3 * GIB }), 3);
  assert.equal(renderWorkers({ processors: 4, memory: 2 * GIB }), 2);
  assert.equal(renderWorkers({ processors: 4, memory: 1792 * MIB }), null);
  assert.equal(renderWorkers({ processors: 48, memory: 3 * GIB }), 6);
  assert.equal(renderWorkers({ processors: 48, memory: 6 * GIB }), 18);
});
