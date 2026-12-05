// One run of a data source's module (ADR 0044), in a process of its own, child.js, started in a
// process group of its own with nothing of this program's environment, and ended with every
// process it started once it has answered or at the time a run may take, so that a run leaves
// nothing running into the next.

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { ANSWER_FAILURES, MOST_ANSWER_BYTES } from '../format/sources.js';

const CHILD = fileURLToPath(new URL('./child.js', import.meta.url));

// The time a run may take, its fetches and its answer whole.
export const RUN_TIME = 120_000;

// The kinds of failure a run gives, beside those of the answer's check (format/sources.js), of
// which a run gives `too-large` and `invalid`: `timeout`, past the time a run may take, and
// `threw`, with the module's message, also for a module that cannot be read, has no `read()` or
// ends its process.
export const RUN_FAILURES = Object.freeze({ TIMEOUT: 'timeout', THREW: 'threw', ...ANSWER_FAILURES });

// `module`: the file of the source's module. `state`, `settings`: as the module is handed them.
// `now`: the moment of the run, as text. `cwd`: the folder it runs in, the site's code.
// `privateHosts`: the hosts its fetch reaches despite a private address. Gives { answer }, as JSON
// carried it, or { failure, message } for `threw`, { failure, reasons } for `too-large` and
// `invalid`, as checkAnswer() names them, or { failure } for `timeout`.
export function runSource({ module, state, settings, now, cwd, privateHosts = [], timeLimit = RUN_TIME, most = MOST_ANSWER_BYTES }) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [CHILD], { cwd, detached: true, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { PATH: process.env.PATH }, serialization: 'advanced' });
    let result = null;
    const end = (given) => {
      result ??= given;
      clearTimeout(timer);
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // The group is gone already.
      }
    };
    const timer = setTimeout(() => end({ failure: RUN_FAILURES.TIMEOUT }), timeLimit);
    child.on('message', (told) => end(told.text === undefined ? told : { answer: JSON.parse(told.text) }));
    child.on('error', (error) => {
      end({ failure: RUN_FAILURES.THREW, message: `the run could not start: ${error.message}` });
      if (child.pid === undefined) done(result);
    });
    child.on('exit', (code, signal) => {
      end({ failure: RUN_FAILURES.THREW, message: `the run ended before it answered, ${signal ? `by ${signal}` : `with ${code}`}` });
      done(result);
    });
    child.send({ module, state, settings, now, privateHosts, most });
  });
}
