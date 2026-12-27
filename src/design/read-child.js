// The process a design is read in (read-apart.js), given a function of read.js by its name, and what it
// is called with, and the most memory it may hold, in MB.

import { createWriteStream, writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import sharp from 'sharp';

import { handedOver, handOver } from './handed.js';
import * as reading from './read.js';

// Where the memory runs out for whatever runs beside it, Linux ends this process and no other: any
// process may put itself first. Another system has no such place.
try {
  writeFileSync('/proc/self/oom_score_adj', '1000');
} catch { /* The limit below holds there too. */ }

// Looks how much the process holds in a thread of its own, since what reads a drawing keeps this one.
new Worker(new URL('./read-watch.js', import.meta.url), { workerData: { memory: Number(process.argv[2]) } }).unref();

// One picture at a time, by one thread, and nothing kept of it once it is looked through.
sharp.cache(false);
sharp.concurrency(1);

const [work, ...given] = await handedOver(process.stdin);
// Called from a function of its own, which keeps nothing of what it was given, so that a zip is let go of
// once it is unpacked: kept, a large one takes as much memory again.
const read = () => reading[work](...given.splice(0));
const { refusals = null, design = null, files = new Map() } = await read();
await handOver(createWriteStream('', { fd: 3 }), [refusals, design, files]);
