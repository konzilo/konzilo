// One run of a data source's module (ADR 0044), in a process of its own, child.js, started in a
// process group of its own with nothing of this program's environment but the mark of its run and,
// on a server, the proxy that is its one way out (ADR 0087, proxy.js), and
// ended with every process it started once it has answered or at the time a run may take, so that
// a run leaves nothing running into the next. A process the module started in a session of its own
// leaves that group, so the container's program also ends, after each run, every process in the
// container that carries the mark (endLeftOver()), lest one read the next run, with another
// source's settings, and nothing else, so that `sources` may share a container with other programs.

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isObject } from '../checks.js';
import { ANSWER_FAILURES, answerJson, MOST_ANSWER_BYTES } from '../format/sources.js';
import { RUN_TIME } from './failures.js';
import { proxyEnvironment } from './proxy.js';

const CHILD = fileURLToPath(new URL('./child.js', import.meta.url));

// The variable in a run's environment that marks each process of the run, named so that no other
// program's is mistaken for it, its value naming the run. A process inherits its parent's
// environment, so every process the module starts carries it, one in a session of its own too,
// unless the module hands it an environment without it.
export const RUN_MARK = 'KONZILO_SOURCE_RUN';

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
// `privateHosts`: the hosts its fetch reaches despite a private address. `proxies`: the proxy its
// requests go through, by scheme, { http, https }, as proxiesIn() gives them, which its process is
// handed, so that its fetch, `node:http`, `node:https` and what it starts reach the outside through
// it, and none where none is given. `afterRun()`: what is done
// once the run's process has ended, before the run gives its result, such as endLeftOver() in the
// container `sources`. Gives { answer }, as JSON
// carried it, or { failure, message } for `threw`, { failure, reasons } for `too-large` and
// `invalid`, as checkAnswer() names them, or { failure } for `timeout`.
export function runSource({ module, state, settings, now, cwd, privateHosts = [], proxies = {}, timeLimit = RUN_TIME, most = MOST_ANSWER_BYTES, afterRun = () => {} }) {
  return new Promise((done) => {
    const env = { PATH: process.env.PATH, [RUN_MARK]: randomUUID(), ...proxyEnvironment(proxies) };
    const child = spawn(process.execPath, [CHILD], { cwd, detached: true, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env, serialization: 'advanced' });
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

// The IDs of the processes /proc lists, `proc`.
function processesIn(proc) {
  return readdirSync(proc).filter((name) => /^\d+$/.test(name)).map(Number);
}

// Whether a process carries the mark of a run, by its environment as it started, which /proc gives
// for a process of the program's own user alone: one that may not be read, or is gone, carries none.
function marked(proc, pid) {
  let environment;
  try {
    environment = readFileSync(join(proc, String(pid), 'environ'), 'latin1');
  } catch {
    return false;
  }
  return environment.split('\0').some((line) => line.startsWith(`${RUN_MARK}=`));
}

// Ends, in the container `sources`, every process a run left over: each that carries the mark of a
// run, whatever its parent, a process the module started in a session of its own, which the
// container's first process takes in once the run's process has ended, among them, and nothing
// else, so that the container's first process, a supervisor and every program under it, the health
// check and `sources` itself are spared, in a container of their own or a shared one. A run's mark,
// whichever run it names, since runs go one at a time, so that one an earlier run left over is
// ended too. Round after round, while a round finds one, `ROUNDS` at most. `proc`: where the
// processes are listed. `kill`: what ends a process, as process.kill() does.
export function endLeftOver({ proc = '/proc', kill = process.kill.bind(process) } = {}) {
  for (let round = 0; round < ROUNDS; round += 1) {
    const left = [...processesIn(proc)].filter((pid) => marked(proc, pid));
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
