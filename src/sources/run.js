// One run of a data source's module (ADR 0044), in a process of its own, child.js, started in a
// process group of its own with nothing of this program's environment, and ended with every
// process it started once it has answered or at the time a run may take, so that a run leaves
// nothing running into the next. A process the module started in a session of its own leaves that
// group, so the container's program also ends, after each run, every process in the container
// that is not its own (endLeftOver()), lest one read the next run, with another source's settings.

import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isObject } from '../checks.js';
import { ANSWER_FAILURES, answerJson, MOST_ANSWER_BYTES } from '../format/sources.js';
import { RUN_TIME } from './failures.js';

const CHILD = fileURLToPath(new URL('./child.js', import.meta.url));

// The time a run may take, its fetches and its answer whole (failures.js).
export { RUN_TIME };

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
// `privateHosts`: the hosts its fetch reaches despite a private address. `afterRun()`: what is done
// once the run's process has ended, before the run gives its result, such as endLeftOver() in the
// container `sources`. Gives { answer }, as JSON
// carried it, or { failure, message } for `threw`, { failure, reasons } for `too-large` and
// `invalid`, as checkAnswer() names them, or { failure } for `timeout`.
export function runSource({ module, state, settings, now, cwd, privateHosts = [], timeLimit = RUN_TIME, most = MOST_ANSWER_BYTES, afterRun = () => {} }) {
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
    const finish = () => {
      afterRun();
      done(result);
    };
    child.on('error', (error) => {
      end({ failure: RUN_FAILURES.THREW, message: `the run could not start: ${error.message}` });
      if (child.pid === undefined) finish();
    });
    child.on('exit', (code, signal) => {
      end({ failure: RUN_FAILURES.THREW, message: `the run ended before it answered, ${signal ? `by ${signal}` : `with ${code}`}` });
      finish();
    });
    child.send({ module, state, settings, now, privateHosts, most });
  });
}

// The most rounds endLeftOver() takes, for a process that starts others as fast as they are ended.
const ROUNDS = 10;

// The processes /proc lists, `proc`, each by its ID with its parent's, as its `stat` names it after
// the process's name in brackets, which may hold spaces and brackets itself. One gone before it is
// read is passed over.
function processesIn(proc) {
  const parents = new Map();
  for (const name of readdirSync(proc)) {
    if (!/^\d+$/.test(name)) continue;
    let stat;
    try {
      stat = readFileSync(join(proc, name, 'stat'), 'utf8');
    } catch {
      continue;
    }
    const parent = Number(stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/)[1]);
    if (Number.isInteger(parent)) parents.set(Number(name), parent);
  }
  return parents;
}

// Ends, in the container `sources`, every process a run left over: each but the container's first,
// PID 1, this program, `self`, and what it started, and what is run in the container from outside,
// such as its health check, whose parent is outside the container and so 0 within it. A process
// the module started in a session of its own lives on its own once the run's process has ended,
// and the first process takes it in, so it is ended as a child of PID 1's. Round after round, while
// a round finds one, `ROUNDS` at most. `proc`: where the processes are listed. `kill`: what ends a
// process, as process.kill() does.
export function endLeftOver({ proc = '/proc', self = process.pid, kill = process.kill.bind(process) } = {}) {
  for (let round = 0; round < ROUNDS; round += 1) {
    const parents = processesIn(proc);
    // Whether a process is the program's own, or run from outside: what it descends from below PID 1.
    const spared = (pid) => {
      for (let at = pid, steps = 0; steps <= parents.size; steps += 1) {
        if (at === self) return true;
        const parent = parents.get(at);
        if (parent === undefined) return true;
        if (parent === 0) return at !== 1;
        if (parent === 1) return false;
        at = parent;
      }
      return true;
    };
    const left = [...parents.keys()].filter((pid) => pid !== 1 && !spared(pid));
    if (left.length === 0) return;
    for (const pid of left) {
      try {
        kill(pid, 'SIGKILL');
      } catch {
        // Gone already.
      }
    }
  }
}
