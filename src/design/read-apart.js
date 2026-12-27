// A design from outside, read as read.js reads it, in a thread of its own. A design comes from whoever
// made it, with pictures of every kind, and how long one takes to look through no limit on its size
// tells: a drawing of a few hundred kilobytes with a style for each of its parts takes the optimiser
// minutes. So whoever asks goes on with other work meanwhile, and a design that takes too long, or too
// much memory, is refused.

import { Worker } from 'node:worker_threads';

import { refusal } from './refused.js';

// The longest a design is looked through, in ms, and the most memory for what JavaScript holds
// meanwhile, in MB. The largest design of ordinary pictures takes a few seconds, and a third of it.
const LONGEST = 60_000;
const MEMORY = 192;

const heavy = () => ({ refusals: [refusal('refusal.design-heavy')] });

// Bytes, alone or as a map of files has them, go from one thread to the other without being copied, so
// that a large design is in memory once: they are gone where they came from. Node keeps small ones
// several to a piece of memory, which are copied.
const memoryOf = ({ buffer, byteOffset, byteLength }) => (byteLength === buffer.byteLength ? buffer : buffer.slice(byteOffset, byteOffset + byteLength));

/** `values`, bytes and maps of them among them, as another thread is given them: { list, transferList }. */
export function handedOver(values) {
  const transferList = [];
  const given = (value) => {
    if (value instanceof Map) return new Map([...value].map(([name, one]) => [name, given(one)]));
    if (!Buffer.isBuffer(value)) return value;
    transferList.push(memoryOf(value));
    return transferList.at(-1);
  };
  return { list: values.map(given), transferList };
}
/** What handedOver() gave, in the thread it was given to. */
export function takenOver(list) {
  const taken = (value) => {
    if (value instanceof Map) return new Map([...value].map(([name, one]) => [name, taken(one)]));
    return value instanceof ArrayBuffer ? Buffer.from(value) : value;
  };
  return list.map(taken);
}

/**
 * The functions of read.js that read a design, each in a thread of its own. The bytes each is given are
 * gone once it is called.
 * @param {{ within?: number, memory?: number }} [limits] How long one may take, in ms, and how much
 *   memory, in MB, past which the design is refused.
 */
export function readerApart({ within = LONGEST, memory = MEMORY } = {}) {
  const apart = (work) => (...values) => new Promise((done, fail) => {
    const { list, transferList } = handedOver(values);
    const thread = new Worker(new URL('./read-worker.js', import.meta.url), { workerData: { work, given: list }, transferList, resourceLimits: { maxOldGenerationSizeMb: memory } });
    const timer = setTimeout(() => ended(done, heavy()), within);
    const ended = (say, what) => {
      clearTimeout(timer);
      say(what);
      thread.terminate();
    };
    thread.once('message', (message) => {
      const [refusals, design, files] = takenOver(message);
      ended(done, refusals === undefined ? { design, files } : { refusals });
    });
    thread.once('error', (error) => (error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? ended(done, heavy()) : ended(fail, error)));
    thread.once('exit', () => ended(fail, new Error('the thread that read the design ended without an answer')));
  });
  return { readDesign: apart('readDesign'), checkedDesign: apart('checkedDesign') };
}
