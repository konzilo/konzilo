// How the service for editors hands a data source's run to the container `sources`, and gets the
// answer back (ADR 0044): the one way between them, a folder only the two of them mount, kept in
// memory alone, which holds no more than one run and one answer, each written whole and then moved
// into place, so that a reader never meets half a file. The run, with the source's settings, is
// taken as soon as `sources` reads it, and taken back where no answer comes in time, so that the
// settings are kept there no longer than the run waits; the answer is taken as soon as the service
// reads it. One run at a time: the service asks for the next once the last has answered.
//
// The service's side is run(); the container's, serve().

import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { RUN_FAILURES, RUN_TIME } from './run.js';

const RUN = 'run.json';
const ANSWER = 'answer.json';

// How much longer than a run may take the service waits for its answer, for the hand-in and the
// answer's way back.
const MARGIN = 30_000;

const pause = (ms) => new Promise((go) => setTimeout(go, ms));

// `folder`: the folder the two share.
export function sourcesControl(folder) {
  const write = (name, value) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${name}.new`), JSON.stringify(value));
    renameSync(join(folder, `${name}.new`), join(folder, name));
  };
  const read = (name) => {
    try {
      const value = JSON.parse(readFileSync(join(folder, name), 'utf8'));
      return typeof value?.id === 'string' ? value : null;
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
      throw error;
    }
  };
  const take = (name) => rmSync(join(folder, name), { force: true });

  return {
    // The service's side: hands in a run of the source `name`, with its `state`, its `settings` and
    // `now`, the moment of the run as text, and gives its answer, as run.js gives one, or
    // { failure: 'timeout' } where none comes within `waitAtMost`.
    async run({ name, state, settings, now }, { waitAtMost = RUN_TIME + MARGIN, every = 250, sleep = pause } = {}) {
      const id = randomUUID();
      take(ANSWER);
      write(RUN, { id, name, state, settings, now });
      const deadline = Date.now() + waitAtMost;
      for (;;) {
        const answer = read(ANSWER);
        if (answer?.id === id) {
          take(ANSWER);
          const { id: _, ...result } = answer;
          return result;
        }
        if (Date.now() >= deadline) {
          if (read(RUN)?.id === id) take(RUN);
          return { failure: RUN_FAILURES.TIMEOUT };
        }
        await sleep(every);
      }
    },

    // The container's side: takes each run as it comes, has `runOne({ name, state, settings, now })`
    // run it, and answers by the run's ID with what it gives, or `threw` where it breaks, saying
    // why in its own log too, so that the service is never left waiting.
    async serve(runOne, { going = () => true, every = 250, sleep = pause, warn = console.error } = {}) {
      while (going()) {
        const asked = read(RUN);
        if (asked === null) {
          await sleep(every);
          continue;
        }
        take(RUN);
        const { id, name, state, settings, now } = asked;
        let result;
        try {
          result = await runOne({ name, state, settings, now });
        } catch (error) {
          warn(`The run of the source ${name} broke: ${error.stack ?? error.message}`);
          result = { failure: RUN_FAILURES.THREW, message: error.message };
        }
        write(ANSWER, { ...result, id });
      }
    },
  };
}
