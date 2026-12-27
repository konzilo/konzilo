// A design from outside, read as read.js reads it, in a process of its own. A design comes from whoever
// made it, with pictures of every kind, and how long one takes to look through, and how much memory, no
// limit on its size tells: a drawing of a few hundred kilobytes with a style for each of its parts takes
// the optimiser minutes, and a picture of a few hundred bytes can open to a gigabyte. So whoever asks
// goes on with other work meanwhile, and a design that takes too much of either is refused: the process
// that reads it is ended, and no other.

import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { handedOver, handOver } from './handed.js';
import { refusal } from './refused.js';

const FIRST = fileURLToPath(new URL('../node-exit.js', import.meta.url));
const CHILD = fileURLToPath(new URL('./read-child.js', import.meta.url));

// The longest a design is looked through, in ms, and the most memory the process may hold meanwhile, in
// MB, all that the system counts as its own. The service for editors holds a quarter as much, in a
// container of 384 MB. Six photographs of 24 megapixels take 220 MB, or 290 as progressive JPEGs of full
// colour, the kind that takes the most; a photograph of 50 takes 270, but as one of those 420.
const LONGEST = 60_000;
const MEMORY = 288;
// Of it, what JavaScript may hold, in MB, so that it clears up after itself in time.
const HEAP = 160;

const heavy = () => ({ refusals: [refusal('refusal.design-heavy')] });

// Bytes that have been handed over are let go of here, so that the program holds a large design once.
// Node keeps small ones several to a piece of memory, which stay.
const letGo = (values) => {
  for (const { buffer, byteLength } of values.flatMap((value) => (value instanceof Map ? [...value.values()] : Buffer.isBuffer(value) ? [value] : []))) {
    if (byteLength === buffer.byteLength) buffer.transfer(0);
  }
};

// One design at a time in this program, since each may take as much memory as there is room for.
let last = Promise.resolve();
const inTurn = (work) => {
  const done = last.then(work);
  last = done.catch(() => {});
  return done;
};

/**
 * The functions of read.js that read a design, each in a process of its own. The bytes each is given are
 * gone once it is called.
 * @param {{ within?: number, memory?: number }} [limits] How long one may take, in ms, and how much
 *   memory its process may hold, in MB, past which the design is refused.
 */
export function readerApart({ within = LONGEST, memory = MEMORY } = {}) {
  const apart = (work) => (...values) => inTurn(() => new Promise((done, fail) => {
    const child = spawn(process.execPath, [`--max-old-space-size=${HEAP}`, `--import=${pathToFileURL(FIRST).href}`, CHILD, String(memory)], {
      stdio: ['pipe', 'ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH ?? '' },
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), within);
    let said = '';
    child.stderr.on('data', (chunk) => {
      said = `${said}${chunk}`.slice(-4000);
    });
    // Neither end of a process that has ended is written to or read any further, which its end tells of.
    const answer = handedOver(child.stdio[3]).catch(() => null);
    handOver(child.stdin, [work, ...values]).then(() => letGo(values), () => {});
    child.on('error', (error) => {
      clearTimeout(timer);
      fail(error);
    });
    child.on('close', async (code, signal) => {
      clearTimeout(timer);
      const given = await answer;
      if (given !== null) {
        const [refusals, design, files] = given;
        done(refusals === null ? { design, files } : { refusals });
      } else if (signal !== null) done(heavy());
      else fail(new Error(`the process that read the design ended without an answer: ${said.trim()}`));
    });
  }));
  return { readDesign: apart('readDesign'), checkedDesign: apart('checkedDesign') };
}
