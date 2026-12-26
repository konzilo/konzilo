#!/usr/bin/env node
// A developer's `konzilo dev`, `konzilo build` and `konzilo run <script>` in Konzilo's image, as
// Compose's one-off service `develop` runs them, with the site's folder mounted at /site (ADR 0011):
// in a copy of the site's code, content included, in the service's own work volume, in the folder
// there of whom it runs as (src/developer/person.js), that takes the core and Astro from the image
// and, where the site has no templates of its own, Konzilo's built-in templates (src/site-code.js).
// `dev` is Astro's dev server at KONZILO_PORT_DEV, the copy following the site's folder, so that a
// save there reloads its pages, and the copy made again where the site's packages or its Astro
// configuration change; `build` Astro's build, its pages given back to the site's dist/; `run` the
// site's own script, what it wrote given back to the site's folder, also where a signal ends it,
// once it has had its time to end (src/developer/script-end.js). A signal ends the rest at once, and
// gives nothing back. Several of them may be in the one copy at a time (src/developer/shared-copy.js).
//
//   node konzilo-develop.js dev [<option of astro dev>...]
//   node konzilo-develop.js build [<option of astro build>...]
//   node konzilo-develop.js run <script> [<argument>...]

import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { UsageError } from '../src/archive/command.js';
import { CONFIG_FILES } from '../src/astro/site-config.js';
import { DEV_PORT } from '../src/developer/develop.js';
import { followSite } from '../src/developer/follow.js';
import { buildInCopy, copyIn, CopyNotReady, makeCopy, runInCopy } from '../src/developer/in-copy.js';
import { workFolderOf } from '../src/developer/person.js';
import { sharedCopy } from '../src/developer/shared-copy.js';

const SITE = '/site';
const WORK = workFolderOf(process.getuid());
const COPY = copyIn(WORK);
const DEMO_CONTENT = fileURLToPath(new URL('./konzilo-demo-content.js', import.meta.url));
// Of the site's files, those whose change makes the copy again: what it installs, and what says
// whether it has templates of its own.
const REMAKES = new Set(['package.json', 'package-lock.json', ...CONFIG_FILES]);

const log = (line) => console.error(`konzilo: ${line}`);
const env = { ...process.env, HOME: join(WORK, 'home'), ASTRO_TELEMETRY_DISABLED: '1' };

const [command, ...args] = process.argv.slice(2);
if (!['dev', 'build', 'run'].includes(command)) {
  log(`no such command: ${command ?? '(none)'}; dev, build or run <script>`);
  process.exit(2);
}

// Runs `act`, and ends this where the site's code could not be made ready, or `run` was asked for what
// it cannot take.
async function orEnd(act) {
  try {
    return await act();
  } catch (error) {
    if (!(error instanceof UsageError || error instanceof CopyNotReady)) throw error;
    log(error.message);
    process.exit(error instanceof UsageError ? 2 : 1);
  }
}

if (command !== 'dev') {
  const does = command === 'build' ? buildInCopy : runInCopy;
  process.exit(await orEnd(() => does(args, { work: WORK, site: SITE, env, log })));
}

// Astro's dev server, on every address of the container, whose port Compose publishes on this
// machine's alone; made again, with the copy, where the site's packages or configuration change.
const shared = sharedCopy(WORK, { what: 'konzilo dev', follows: true, log });
const made = async () => {
  const { demo } = await orEnd(() => makeCopy(WORK, SITE, shared, { origin: env.KONZILO_ORIGIN }));
  demo.said.forEach(log);
};
await made();
const port = process.env.KONZILO_PORT_DEV || DEV_PORT;
let server = null;
let remaking = null;
let stopping = false;
const start = () => {
  const demo = spawnSync(process.execPath, [DEMO_CONTENT], { cwd: COPY, env, stdio: 'inherit' });
  if (demo.status !== 0) process.exit(demo.status ?? 1);
  server = spawn(join(COPY, 'node_modules/.bin/astro'), ['dev', '--host', '0.0.0.0', '--port', port, ...args], { cwd: COPY, env, stdio: 'inherit' });
  server.on('exit', (status, signal) => {
    if (!remaking && !stopping) process.exit(signal ? 128 : status ?? 1);
  });
};
const stopped = () => new Promise((resolve) => {
  if (!server || server.exitCode !== null || server.signalCode !== null) return resolve();
  server.once('exit', resolve);
  server.kill('SIGTERM');
});
const remake = async (paths) => {
  log(`${paths.join(', ')} changed: making the site's code ready again`);
  await stopped();
  await made();
  start();
};

start();
const stop = followSite({
  site: SITE,
  copy: COPY,
  paused: () => remaking !== null,
  changed: (paths) => {
    const remakes = paths.filter((path) => REMAKES.has(path));
    if (remakes.length === 0 || remaking) return;
    remaking = remake(remakes).finally(() => {
      remaking = null;
    });
  },
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    stopping = true;
    stop();
    await stopped();
    process.exit(0);
  });
}
