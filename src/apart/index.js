// Work on a file from outside, a picture, a drawing or a design, in a process of its own (ADR 0114). Such a
// file comes from whoever made it, and how long it takes to open, and how much memory, no limit on its size
// tells: a drawing of a few hundred kilobytes with a style for each of its parts takes the optimiser
// minutes, and a picture of a few hundred bytes can open to a gigabyte. So whoever asks goes on with other
// work meanwhile, and work that takes too much of either is ended with the process that does it, and no
// other.

import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { comingFrom, handOver } from './handed.js';
import { OVER } from './over.js';

const FIRST = fileURLToPath(new URL('../node-exit.js', import.meta.url));
const CHILD = fileURLToPath(new URL('./child.js', import.meta.url));

/**
 * That work took more than it may, and the process that did it was ended. `by` says of what: `memory`, which
 * stands too for a process that broke down over the work, or `work`, the processors' time, either of which
 * the same work would take again; `clock`, the time that has gone, which a busy machine may be the cause of;
 * or `system`, that the system ended it, as Linux does where the memory runs out for all that runs beside it.
 */
export class TookTooMuch extends Error {
  constructor(by) {
    super(`the work took too much, by its limit of ${by}, and was ended`);
    this.name = 'TookTooMuch';
    this.by = by;
  }
}

/** That the function called threw, in the words of its own error. The process goes on. */
export class WorkFailed extends Error {
  constructor(words) {
    super(`the work failed: ${words}`);
    this.name = 'WorkFailed';
  }
}

// Bytes that have been handed over are let go of here, so that the program holds a large file once.
// Node keeps small ones several to a piece of memory, which stay.
const letGo = (values) => {
  for (const { buffer, byteLength } of values.flatMap((value) => (value instanceof Map ? [...value.values()] : Buffer.isBuffer(value) ? [value] : []))) {
    if (byteLength === buffer.byteLength && !buffer.detached) buffer.transfer(0);
  }
};

// One piece of work after another: what each is given is called once the one before it is done.
const oneByOne = () => {
  let last = Promise.resolve();
  return (work) => {
    const done = last.then(work);
    last = done.catch(() => {});
    return done;
  };
};

// The program's one turn, for work that may each take as much memory as there is room for, and what ends
// the process that rests after the last of it, or null, which is called before other such work begins.
const inTurn = oneByOne();
let endResting = null;

// The C library of the images keeps what a thread has let go of, for its next need, in as many heaps as eight
// times the processors: a process that opens one picture after another held twice what the largest takes. In
// two heaps, and with what is large given back to the system at once, it holds what the picture at hand does.
const FREED = { MALLOC_ARENA_MAX: '2', MALLOC_MMAP_THRESHOLD_: '131072' };

function started(module, { memory, heap, work }) {
  const child = spawn(process.execPath, [`--max-old-space-size=${heap}`, `--import=${pathToFileURL(FIRST).href}`, CHILD, String(module), JSON.stringify({ memory, work })], {
    stdio: ['pipe', 'ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH ?? '', ...FREED },
  });
  let said = '';
  child.stderr.on('data', (chunk) => {
    said = `${said}${chunk}`.slice(-4000);
  });
  // A process that has ended is written to no further, which its end tells of.
  child.stdin.on('error', () => {});
  const ended = new Promise((done) => {
    child.on('error', (error) => done({ error }));
    child.on('close', (code, signal) => done({ code, signal }));
  });
  const pipes = [child, child.stdin, child.stderr, child.stdio[3]];
  return {
    next: comingFrom(child.stdio[3]),
    give: (values) => handOver(child.stdin, values, { ends: false }),
    ended,
    said: () => said.trim(),
    // Nothing waits for its own end: a Node may stop for good as it exits (src/node-exit.js).
    end() {
      this.goesOn();
      child.kill('SIGKILL');
      return ended;
    },
    // While it rests it keeps no program from ending, and one that ends it waits for that.
    rests: () => pipes.forEach((one) => one.unref()),
    goesOn: () => pipes.forEach((one) => one.ref()),
    calls: 0,
  };
}

/**
 * The functions of `module`, each called in a process of its own, one call at a time. A function takes and
 * gives JSON, bytes and maps of files' bytes, and gives them as the properties of an object.
 * @param {URL | string} module The module's address.
 * @param {object} limits
 * @param {number} limits.memory The most the process may hold, in MB, all that the system counts as its own.
 * @param {number} limits.heap Of it, what JavaScript may hold, so that it clears up after itself in time.
 * @param {number | null} [limits.work] The most of the processors' time one call may take, in ms.
 * @param {number | null} [limits.within] How long one call may take by the clock, in ms.
 * @param {boolean} [limits.alone] Whether each call waits for the program's one turn, since it may take as
 *   much memory as there is room for.
 * @param {number} [limits.rests] How long the process waits for the next call, in ms, since one takes a tenth
 *   of a second or more to start: 0 for a process for each call, or Infinity for one that end() ends.
 * @param {boolean} [limits.gives] Whether the bytes a call is given may be gone once it is called.
 * @returns {{ call: (name: string, ...values: unknown[]) => Promise<object>, end: () => Promise<void> }}
 *   `call` rejects with TookTooMuch where the call passed a limit, with WorkFailed where the function threw,
 *   and with an Error of another kind where no process could do the work, which says nothing of the work.
 */
export function apart(module, { memory, heap, work = null, within = null, alone = false, rests = 0, gives = false }) {
  const turn = alone ? inTurn : oneByOne();
  let held = null;
  let timer = null;

  const letRest = async (one) => {
    if (rests === 0) return one.end();
    held = one;
    if (alone) endResting = end;
    one.rests();
    if (rests !== Infinity) timer = setTimeout(() => end(), rests).unref();
  };

  const end = async () => {
    clearTimeout(timer);
    if (endResting === end) endResting = null;
    const one = held;
    held = null;
    if (one !== null) await one.end();
  };

  // `handed` takes the promise of each time the values have gone over to a process.
  const attempt = async (name, values, handed) => {
    clearTimeout(timer);
    if (alone && endResting !== end) await endResting?.();
    const one = held ?? started(module, { memory, heap, work });
    held = null;
    one.goesOn();
    one.calls += 1;
    let late = false;
    const clock = within === null ? null : setTimeout(() => {
      late = true;
      one.end();
    }, within);
    const answer = one.next().catch(() => null);
    // Let go of at once, while the process does its work, but where they may be needed again, below.
    handed.push(one.give([name, ...values]).then(() => gives && one.calls === 1 && letGo(values), () => {}));
    const given = await Promise.race([answer, one.ended.then(() => answer)]);
    clearTimeout(clock);
    if (given !== null) {
      await letRest(one);
      const [parts, ...made] = given;
      if (parts === null) throw new WorkFailed(made[0]);
      return Object.fromEntries(parts.map((part, at) => [part, made[at]]));
    }
    const { error, code, signal } = await one.ended;
    if (error) throw error;
    if (late) throw new TookTooMuch('clock');
    if (signal === null) throw new Error(`the process ended with ${code} and no answer: ${one.said()}`);
    const over = signal === OVER.work ? 'work' : signal === 'SIGKILL' ? 'system' : 'memory';
    // What it held from the calls before counts against none of them.
    if (over !== 'work' && one.calls > 1) return attempt(name, values, handed);
    throw new TookTooMuch(over);
  };

  const call = async (name, values) => {
    const handed = [];
    try {
      return await attempt(name, values, handed);
    } finally {
      await Promise.all(handed);
      if (gives) letGo(values);
    }
  };

  return { call: (name, ...values) => turn(() => call(name, values)), end: () => turn(end) };
}
