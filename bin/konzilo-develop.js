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
// gives nothing back.
//
//   node konzilo-develop.js dev [<option of astro dev>...]
//   node konzilo-develop.js build [<option of astro build>...]
//   node konzilo-develop.js run <script> [<argument>...]

import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONFIG_FILES } from '../src/astro/site-config.js';
import { holdsOwnTemplates, templateEntries } from '../src/built-in-templates.js';
import { filesOf, followSite, writeBack } from '../src/developer/follow.js';
import { astroIn } from '../src/developer/in-image.js';
import { DEV_PORT, runRequest } from '../src/developer/develop.js';
import { ENDS } from '../src/developer/ending.js';
import { workFolderOf } from '../src/developer/person.js';
import { runScript } from '../src/developer/script-end.js';
import { prepareSiteCode } from '../src/site-code.js';

const SITE = '/site';
const WORK = workFolderOf(process.getuid());
const COPY = join(WORK, 'site');
const DEMO_CONTENT = fileURLToPath(new URL('./konzilo-demo-content.js', import.meta.url));
// Of the site's files, those whose change makes the copy again: what it installs, and what says
// whether it has templates of its own.
const REMAKES = new Set(['package.json', 'package-lock.json', ...CONFIG_FILES]);

const log = (line) => console.error(`konzilo: ${line}`);
const env = { ...process.env, HOME: join(WORK, 'home'), ASTRO_TELEMETRY_DISABLED: '1' };

// The copy made again from the site's folder as it now is: what an earlier one left goes first, but
// what was installed, so that a file gone from the site is gone from the copy.
async function prepared() {
  mkdirSync(COPY, { recursive: true });
  for (const entry of readdirSync(COPY)) if (entry !== 'node_modules') rmSync(join(COPY, entry), { recursive: true, force: true });
  await prepareSiteCode(WORK, SITE, { content: true });
  return holdsOwnTemplates(SITE) ? [] : templateEntries();
}

const [command, ...args] = process.argv.slice(2);
let laid;
try {
  laid = await prepared();
} catch (error) {
  log(`the site's code could not be made ready: ${error.message}`);
  process.exit(1);
}

if (command === 'build') {
  const status = astroIn(COPY, 'build', args, env);
  if (status === 0) {
    rmSync(join(SITE, 'dist'), { recursive: true, force: true });
    cpSync(join(COPY, 'dist'), join(SITE, 'dist'), { recursive: true });
    log('wrote the site\'s pages into its dist/');
  }
  process.exit(status);
}

if (command === 'run') {
  let request;
  try {
    request = runRequest(args, COPY);
  } catch (error) {
    log(error.message);
    process.exit(2);
  }
  const { script, rest } = request;
  const before = filesOf(COPY);
  // From here to the end no signal ends this program itself, which has what the script wrote to give
  // back, whole.
  for (const signal of ENDS) process.on(signal, () => {});
  const { status } = await runScript(COPY, script, rest, env, { log });
  const given = writeBack({ copy: COPY, site: SITE, before, laid });
  if (given.length > 0) log(`gave back to the site's folder what ${script} wrote: ${given.join(', ')}`);
  process.exit(status);
}

if (command !== 'dev') {
  log(`no such command: ${command ?? '(none)'}; dev, build or run <script>`);
  process.exit(2);
}

// Astro's dev server, on every address of the container, whose port Compose publishes on this
// machine's alone; made again, with the copy, where the site's packages or configuration change.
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
  try {
    laid = await prepared();
  } catch (error) {
    log(`the site's code could not be made ready: ${error.message}`);
    process.exit(1);
  }
  start();
};

start();
const stop = followSite({
  site: SITE,
  copy: COPY,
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
