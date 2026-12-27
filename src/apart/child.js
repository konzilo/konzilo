// The process work is done in (index.js): given the module whose functions do it, and the limits, it calls
// one by its name for each set of values that comes, and hands over what the function gives, or how it
// failed, until no more come, as where whoever started it has ended.

import { createWriteStream, writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import sharp from 'sharp';

import { comingFrom, handOver } from './handed.js';

// Where the memory runs out for whatever runs beside it, Linux ends this process and no other: any
// process may put itself first. Another system has no such place.
try {
  writeFileSync('/proc/self/oom_score_adj', '1000');
} catch { /* The limit below holds there too. */ }

const [module, limits] = process.argv.slice(2);

// Looks how much the process holds in a thread of its own, since what reads a drawing keeps this one.
const watch = new Worker(new URL('./watch.js', import.meta.url), { workerData: JSON.parse(limits) });
watch.unref();

// One picture at a time, by one thread, and nothing kept of it once it is looked through.
sharp.cache(false);
sharp.concurrency(1);

const functions = await import(module);
const next = comingFrom(process.stdin);
const answers = createWriteStream('', { fd: 3 });

// Called from a function of its own, which keeps nothing of what it was given, so that a zip is let go of
// once it is unpacked: kept, a large one takes as much memory again.
const answered = async (name, given) => {
  try {
    const parts = Object.entries(await functions[name](...given.splice(0))).filter(([, part]) => part !== undefined);
    return [parts.map(([part]) => part), ...parts.map(([, part]) => part)];
  } catch (error) {
    return [null, String(error?.stack ?? error)];
  }
};

for (let values = await next(); values !== null; values = await next()) {
  const [name, ...given] = values.splice(0);
  watch.postMessage(true);
  const answer = await answered(name, given);
  watch.postMessage(false);
  await handOver(answers, answer, { ends: false });
}
