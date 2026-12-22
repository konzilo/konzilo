// A one-off container of a site's local copy, as a developer's `konzilo dev`, `konzilo build` and
// `konzilo run <script>` start `develop` (ADR 0011), which goes when the command does, whatever
// signal ends it: SIGTERM, as a program that stops it sends, SIGHUP, as a terminal window that is
// closed does, or SIGINT. Handing the signal on to Compose is not enough: without a terminal,
// Compose ends at once and may leave the container running, and in one it takes no signal sent to it
// alone, so the container is removed by the name it is given here, and by force: a time to end by
// itself would reach the image's program alone, which ends at once, and no script of the site's.
// Ctrl-C in a terminal is no signal to this command once the container runs: Compose hands the key
// to the container, which ends by itself, and its status is the command's.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants } from 'node:os';

import { siteCompose, siteComposeEnvironment } from '../site-compose.js';
import { noDocker, projectOf } from './local-copy.js';

const ENDS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
// How long Compose, told to end, has to end with its container gone, before it is killed, since it
// may be fetching an image; and how long Docker has to answer a removal.
const PATIENCE = 5000;

const pause = (ms) => new Promise((go) => setTimeout(go, ms));

// Runs `develop` on the site at `site` in a container of its own, with Compose's `options` and the
// container's `args`, in the environment `env`, its streams this process's, but its standard input
// where `input` is 'ignore', which gives it none, for a person whose user in a container is `user`,
// or null where that is the image's own (person.js): its exit status. Where a signal ends this, the
// container is removed first, and this process then ends by that signal.
export async function oneOff(site, options, args, env, { user, input = 'inherit' } = {}) {
  const composeEnv = siteComposeEnvironment({ site, env, user });
  // As Compose names one by itself.
  const container = `${projectOf(site, env)}-develop-run-${randomBytes(6).toString('hex')}`;
  const run = (command, options) => spawn('docker', command, { cwd: site, env: composeEnv, ...options });
  const removed = () => new Promise((done) => {
    run(['rm', '--force', container], { stdio: 'ignore', timeout: PATIENCE }).on('error', done).on('close', done);
  });

  const compose = run(siteCompose(site, ['run', '--rm', '--name', container, ...options, 'develop', ...args]), { stdio: [input, 'inherit', 'inherit'] });
  let ended = null;
  const ending = new Promise((done, fail) => {
    compose.on('error', (error) => fail(error.code === 'ENOENT' ? noDocker() : error));
    compose.on('close', (status, signal) => done(ended = { status, signal }));
  });

  // The signal that ends this, the first of any, and the container's removal by it.
  let by = null;
  let removal = null;
  const remove = async () => {
    compose.kill('SIGTERM');
    for (const from = Date.now(); ended === null; await pause(100)) {
      await removed();
      if (Date.now() - from > PATIENCE) compose.kill('SIGKILL');
    }
    await removed();
  };
  const handlers = ENDS.map((signal) => [signal, () => {
    by ??= signal;
    removal ??= remove();
  }]);
  for (const [signal, handler] of handlers) process.on(signal, handler);
  try {
    const { status, signal } = await ending;
    if (by === null && signal !== null) await removed();
    await removal;
    return by === null ? status ?? 128 + constants.signals[signal] : 128 + constants.signals[by];
  } finally {
    for (const [signal, handler] of handlers) process.off(signal, handler);
    if (by !== null) process.kill(process.pid, by);
  }
}
