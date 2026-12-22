// A one-off container of a site's local copy, as a developer's `konzilo dev`, `konzilo build` and
// `konzilo run <script>` start `develop` (ADR 0011), which goes when the command does, whatever ends it.
// To hand a signal on to Compose is not enough: without a terminal, Compose ends at once and may leave
// the container running, as it does where it can no longer write what the container says, and in a
// terminal it takes no signal sent to it alone. So the container is ended by the name it is given here.
// That of `konzilo run` is asked to end by the same signal, and has time to: the image's program tells
// the site's script, waits for it and gives back what it wrote (script-end.js, give-back.js). It is
// removed by force where Docker does not end it, or does not know it yet, as while the command starts;
// the container of `konzilo dev` and `konzilo build` always is, since neither has anything to give back.
//
// Ctrl-C in a terminal is no signal to this command once the container runs: Compose hands the key
// to the container, which ends by itself, and its status is the command's.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

import { siteCompose, siteComposeEnvironment } from '../site-compose.js';
import { AGAIN, onEnding, statusBy } from './ending.js';
import { noDocker, projectOf } from './local-copy.js';

// How long Compose, told to end, has to end with its container gone, before it is killed, since it
// may be fetching an image; and how long Docker has to answer.
const PATIENCE = 5000;
// How long Docker gives a script's container to end, in seconds: as `develop`'s stop_grace_period in
// compose/compose.yaml. The image's program bounds the script's own time (ending.js), so that this is
// for what the script wrote to be given back, thousands of files among it.
const STOP = 120;
// How long Compose has to say the last of what the container said, and end, once that has ended; and
// how long a container that is to end at once has to do so by itself.
const LAST_WORDS = 2000;

const pause = (ms) => new Promise((go) => setTimeout(go, ms));
// Once `promise` has ended, however it does, or `ms` are gone.
const within = (ms, promise) => new Promise((go) => {
  const late = setTimeout(go, ms);
  const ended = () => {
    clearTimeout(late);
    go();
  };
  promise.then(ended, ended);
});

// Runs `develop` on the site at `site` in a container of its own, with Compose's `options` and the
// container's `args`, in the environment `env`, its streams this process's, but its standard input
// where `input` is 'ignore', which gives it none, for a person whose user in a container is `user`,
// or null where that is the image's own (person.js): its exit status. Where a signal ends this, the
// container goes first, and this process then ends by that signal. Where `givesBack` is set, the
// container has time to end by itself, at a second signal too, and give back what its script wrote,
// and is removed by force at a third.
export async function oneOff(site, options, args, env, { user, input = 'inherit', givesBack = false } = {}) {
  const composeEnv = siteComposeEnvironment({ site, env, user });
  // As Compose names one by itself.
  const container = `${projectOf(site, env)}-develop-run-${randomBytes(6).toString('hex')}`;
  const run = (command, options) => spawn('docker', command, { cwd: site, env: composeEnv, ...options });
  // Asks Docker for `command` on the container, within `patience`, in ms: what it answered, or null
  // where it did not do it. It runs in a group of its own, so that no signal to this one's ends it
  // before Docker has answered.
  const docker = (command, patience = PATIENCE) => new Promise((done) => {
    let answer = '';
    const asking = run([...command, container], { stdio: ['ignore', 'pipe', 'ignore'], timeout: patience, detached: true });
    asking.stdout.on('data', (chunk) => { answer += chunk; });
    asking.on('error', () => done(null)).on('close', (status) => done(status === 0 ? answer.trim() : null));
  });
  const removed = async () => await docker(['rm', '--force']) !== null;

  // Compose gives the container a terminal where its own output is one. Where it is not, Compose
  // hands each signal it gets on to the container, so that one to the whole group would reach the
  // script twice: there it has a group of its own.
  const terminal = process.stdout.isTTY === true;
  const compose = run(siteCompose(site, ['run', '--rm', '--name', container, ...options, 'develop', ...args]), { stdio: [input, 'inherit', 'inherit'], detached: givesBack && !terminal });
  let composeRuns = true;
  const composeEnded = new Promise((done, fail) => {
    compose.on('error', (error) => fail(error.code === 'ENOENT' ? noDocker() : error));
    compose.on('close', (status, signal) => {
      composeRuns = false;
      done({ status, signal });
    });
  });

  const remove = async () => {
    compose.kill('SIGTERM');
    for (const from = Date.now(); composeRuns; await pause(100)) {
      await removed();
      if (Date.now() - from > PATIENCE) compose.kill('SIGKILL');
    }
    // Docker refuses to remove a container while it goes by itself.
    for (const from = Date.now(); !await removed() && Date.now() - from < PATIENCE;) await pause(100);
  };
  // In a terminal SIGINT is a key's, which the terminal tells every program in the container of, so
  // that the image's program tells its script nothing of it: one from here is another signal there.
  const toldAs = (signal) => (terminal && signal === 'SIGINT' ? 'SIGTERM' : signal);
  let force;
  const forced = new Promise((done) => { force = done; });
  const stop = async (signal) => {
    const stopped = await Promise.race([docker(['stop', '--signal', toldAs(signal), '-t', String(STOP)], STOP * 1000 + PATIENCE), forced]);
    if (stopped !== null) await within(LAST_WORDS, composeEnded);
    await remove();
  };

  // How many times the container has been asked to end, and its end, once it has.
  let times = 0;
  let gone = null;
  const end = (signal) => {
    times += 1;
    if (times === 1) gone = givesBack ? stop(signal) : remove();
    if (times === 1 || !givesBack) return;
    docker(['kill', '--signal', AGAIN]);
    if (times > 2) setTimeout(force, LAST_WORDS, null);
  };
  // The signal that ends this, the first of any.
  let by = null;
  const release = onEnding((signal) => {
    by ??= signal;
    end(signal);
  });
  try {
    const { status, signal } = await composeEnded;
    if (times === 0 && await docker(['inspect', '--format', '{{.State.Running}}']) === 'true' && times === 0) {
      // Compose has ended before its container, whose last words nobody hears any more.
      const words = new Promise((done) => {
        run(['attach', '--no-stdin', '--sig-proxy=false', container], { stdio: ['ignore', terminal ? 'inherit' : 'ignore', 'inherit'], detached: true }).on('error', done).on('close', done);
      });
      end('SIGTERM');
      await gone;
      await within(LAST_WORDS, words);
    }
    await gone;
    return by === null ? status ?? statusBy(signal) : statusBy(by);
  } finally {
    release();
    if (by !== null) process.kill(process.pid, by);
  }
}
