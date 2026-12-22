// A one-off container of a site's local copy, as a developer's `konzilo dev`, `konzilo build` and
// `konzilo run <script>` start `develop` (ADR 0011), which goes when the command does, whatever
// signal ends it (ending.js). Handing the signal on to Compose is not enough: without a terminal,
// Compose ends at once and may leave the container running, and in one it takes no signal sent to it
// alone, so the container is ended by the name it is given here. That of `konzilo run` is asked to
// end by the same signal, and has time to: the image's program tells the site's script, waits for it
// and gives back what it wrote (script-end.js). The others' are removed by force, as is that one
// where Docker does not end it, or does not know it yet, as the command starts.
//
// Ctrl-C in a terminal is no signal to this command once the container runs: Compose hands the key
// to the container, which ends by itself, and its status is the command's.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

import { siteCompose, siteComposeEnvironment } from '../site-compose.js';
import { onEnding, statusBy, TIME_TO_END } from './ending.js';
import { noDocker, projectOf } from './local-copy.js';

// How long Compose, told to end, has to end with its container gone, before it is killed, since it
// may be fetching an image; and how long Docker has to answer a removal, or a script's container to
// end at a second signal.
const PATIENCE = 5000;
// How long Docker gives a script's container to end, in seconds: the script's own time, and as much
// again to give back what it wrote; as `develop`'s stop_grace_period in compose/compose.yaml.
const STOP = (2 * TIME_TO_END) / 1000;
// How long Compose has to say the last of what the container said, and end, once that has ended.
const LAST_WORDS = 2000;

const pause = (ms) => new Promise((go) => setTimeout(go, ms));

// Runs `develop` on the site at `site` in a container of its own, with Compose's `options` and the
// container's `args`, in the environment `env`, its streams this process's, but its standard input
// where `input` is 'ignore', which gives it none, for a person whose user in a container is `user`,
// or null where that is the image's own (person.js): its exit status. Where a signal ends this, the
// container goes first, and this process then ends by that signal; where `gives` is set, the
// container has time to end by itself and give back what it has, unless a second signal comes.
export async function oneOff(site, options, args, env, { user, input = 'inherit', gives = false } = {}) {
  const composeEnv = siteComposeEnvironment({ site, env, user });
  // As Compose names one by itself.
  const container = `${projectOf(site, env)}-develop-run-${randomBytes(6).toString('hex')}`;
  const run = (command, options) => spawn('docker', command, { cwd: site, env: composeEnv, ...options });
  // Asks Docker for `command` on the container: whether it did it within `patience`, in ms. It runs
  // in a group of its own, so that no signal to this one's ends it before Docker has answered.
  const docker = (command, patience = PATIENCE) => new Promise((done) => {
    run([...command, container], { stdio: 'ignore', timeout: patience, detached: true }).on('error', () => done(false)).on('close', (status) => done(status === 0));
  });
  const removed = () => docker(['rm', '--force']);

  // Compose gives the container a terminal where its own output is one. Where it is not, Compose
  // hands each signal it gets on to the container, so that one to the whole group would reach the
  // script twice: there it has a group of its own.
  const terminal = process.stdout.isTTY === true;
  const compose = run(siteCompose(site, ['run', '--rm', '--name', container, ...options, 'develop', ...args]), { stdio: [input, 'inherit', 'inherit'], detached: gives && !terminal });
  let ended = null;
  const ending = new Promise((done, fail) => {
    compose.on('error', (error) => fail(error.code === 'ENOENT' ? noDocker() : error));
    compose.on('close', (status, signal) => done(ended = { status, signal }));
  });

  const remove = async () => {
    compose.kill('SIGTERM');
    for (const from = Date.now(); ended === null; await pause(100)) {
      await removed();
      if (Date.now() - from > PATIENCE) compose.kill('SIGKILL');
    }
    // Docker refuses to remove a container while it goes by itself.
    for (const from = Date.now(); !await removed() && Date.now() - from < PATIENCE;) await pause(100);
  };
  // In a terminal SIGINT is a key's, which the terminal tells every program in the container of, so
  // that the image's program tells its script nothing of it: one from here is another signal there.
  const within = (signal) => (terminal && signal === 'SIGINT' ? 'SIGTERM' : signal);
  let hurry;
  const hurried = new Promise((done) => { hurry = done; });
  const stop = async (signal) => {
    const stopped = await Promise.race([docker(['stop', '--signal', within(signal), '-t', String(STOP)], STOP * 1000 + PATIENCE), hurried]);
    if (stopped) await Promise.race([ending.catch(() => {}), pause(LAST_WORDS)]);
    await remove();
  };

  // The signal that ends this, the first of any, and the container's end by it.
  let by = null;
  let gone = null;
  const release = onEnding({
    first(signal) {
      by = signal;
      gone = gives ? stop(signal) : remove();
    },
    again(signal) {
      if (!gives) return;
      docker(['kill', '--signal', within(signal)]);
      setTimeout(hurry, PATIENCE, false);
    },
  });
  try {
    const { status, signal } = await ending;
    if (by === null && signal !== null) await removed();
    await gone;
    return by === null ? status ?? statusBy(signal) : statusBy(by);
  } finally {
    release();
    if (by !== null) process.kill(process.pid, by);
  }
}
