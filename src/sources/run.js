// One run of a data source's module (ADR 0044), in a process of its own, child.js, started in a
// process group of its own with nothing of this program's environment, and ended with every
// process it started once it has answered or at the time a run may take, so that a run leaves
// nothing running into the next.

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { isObject } from '../checks.js';
import { ANSWER_FAILURES, answerJson, MOST_ANSWER_BYTES } from '../format/sources.js';

const CHILD = fileURLToPath(new URL('./child.js', import.meta.url));

// The time a run may take, its fetches and its answer whole.
export const RUN_TIME = 120_000;

// The kinds of failure a run gives, beside those of the answer's check (format/sources.js), of
// which a run gives `too-large` and `invalid`: `timeout`, past the time a run may take, and
// `threw`, with the module's message, also for a module that cannot be read, has no `read()` or
// ends its process.
export const RUN_FAILURES = Object.freeze({ TIMEOUT: 'timeout', THREW: 'threw', ...ANSWER_FAILURES });

// What the run told its parent, as runSource() gives it. The module runs in that process and may
// send its parent anything, so only the shapes child.js sends are taken, an answer's JSON held to
// its limit again; anything else is `threw`, saying so.
function resultOf(told) {
  const none = (why) => ({ failure: RUN_FAILURES.THREW, message: `the run sent its parent something that is no answer: ${why}` });
  if (!isObject(told)) return none('no object');
  const keys = Object.keys(told).sort().join(',');
  if (keys === 'text') {
    if (typeof told.text !== 'string') return none('its text is no text');
    let answer;
    try {
      answer = JSON.parse(told.text);
    } catch {
      return none('its text is no JSON');
    }
    const json = answerJson(answer);
    return json.failure ? json : { answer };
  }
  if (keys === 'failure,message' && told.failure === RUN_FAILURES.THREW && typeof told.message === 'string') return { failure: told.failure, message: told.message };
  const reason = (one) => isObject(one) && typeof one.at === 'string' && isObject(one.reason) && typeof one.reason.name === 'string' && (one.reason.values === undefined || isObject(one.reason.values));
  if (keys === 'failure,reasons' && Object.values(ANSWER_FAILURES).includes(told.failure) && Array.isArray(told.reasons) && told.reasons.every(reason)) return { failure: told.failure, reasons: told.reasons };
  return none('of no shape a run gives');
}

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
    child.on('message', (told) => end(resultOf(told)));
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
