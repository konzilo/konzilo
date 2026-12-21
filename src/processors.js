// What a program does at once, from what its container has, found as it starts (ADR 0005): a site
// takes what the server it runs on has, so that a larger server makes the work faster with no
// setting changed. No container is held to a ceiling on the processor, so the processors are the
// machine's, as its affinity allows them, and no more than a ceiling where another arrangement sets
// one, which libuv reads from the container's cgroup; the memory is the container's limit, or the
// machine's where it has none.

import { availableParallelism, totalmem } from 'node:os';

const MIB = 1024 * 1024;

// What a build's own thread holds while workers draw its pages, and what each worker holds beside
// it: a build of a thousand articles held about 1.1 GiB drawing its pages in its own thread, and
// from 126 to 150 MiB more for each worker, from three to thirteen, so that each is given half as
// much again and more. In a builder's 3 GB, that makes six at most, in which a Mac of fourteen
// processors drew a thousand articles' pages in 4.8 s, against 3.4 s in ten and 25 s in none.
const RENDER_MAIN = 1536 * MIB;
const RENDER_EACH = 256 * MIB;

// The processors this process may use.
export const processors = () => availableParallelism();

// The bytes of memory this process may use: its container's limit, where it is below the machine's.
export function memory() {
  const limit = process.constrainedMemory();
  const machine = totalmem();
  return limit > 0 && limit < machine ? limit : machine;
}

// How many pieces of work, each of which may hold `each` bytes, a program that holds `own` bytes
// itself does at once: one for each processor, no more than its memory holds beside its own, and
// one at least.
export function atOnce({ own = 0, each }, { processors: count = processors(), memory: bytes = memory() } = {}) {
  return Math.max(1, Math.min(count, Math.floor((bytes - own) / each)));
}

// The environment that gives a program libuv's thread pool, on which sharp's work and Node's work on
// files and hashes run, a thread for each processor, and libuv's own four at least, so that work
// done at once is not held to four threads on a larger server.
export function threadPool({ processors: count = processors() } = {}) {
  return { UV_THREADPOOL_SIZE: String(Math.max(4, count)) };
}

// How many workers a build draws its pages in beside its own thread: one for each processor but one,
// as Astro's own parallel rendering does, no more than its memory holds beside its own thread's; or
// null where that gives fewer than two, and the build draws them in its own thread, which is as fast
// as a single worker.
export function renderWorkers({ processors: count = processors(), memory: bytes = memory() } = {}) {
  const workers = Math.min(count - 1, Math.floor((bytes - RENDER_MAIN) / RENDER_EACH));
  return workers >= 2 ? workers : null;
}

// The variable by which the builder gives a build the workers to draw its pages in, as many as
// renderWorkers() says for its container.
export const RENDER_WORKERS = 'KONZILO_RENDER_WORKERS';

// The workers `environment` gives a build to draw its pages in: a whole number from 2, or null.
export function renderWorkersFrom(environment) {
  const workers = Number(environment[RENDER_WORKERS]);
  return Number.isInteger(workers) && workers >= 2 ? workers : null;
}
