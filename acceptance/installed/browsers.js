// The browsers people have installed, and what drives each (ADR 0014): Google Chrome and Firefox by
// the core's own Playwright, which starts an installed Chrome by its channel `chrome` and an
// installed Firefox by its channel `moz-firefox`, over WebDriver BiDi; and Safari by Apple's
// safaridriver, which comes with it, through the suite's WebDriver client (webdriver.js).
//
// Nobody's own browsing is touched. Chrome and Firefox start with no window shown, each on a profile
// of its own in a temporary folder, which goes with it, beside one that already runs, and Firefox is
// told to leave an update that waits for its next start alone, since it would be put in under the
// one that runs. Safari has no such start: safaridriver opens an automation window, which knows
// nothing of the person's history, sign-ins or settings, beside any window of theirs, and it alone
// is closed.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import * as playwright from 'playwright-core';

import { openEditor } from '../lib/editor.js';
import { freePort } from '../lib/taken-port.js';
import { command, openSession } from './webdriver.js';

// The guided script that makes a browser ready where a person has to.
export const GUIDE = 'scripts/ready-browsers.sh';

// What a browser waits on before it can be checked, in words that follow `waits for`.
export class Waiting extends Error {
  constructor(what) {
    super(`${what}: bash ${GUIDE}`);
    this.name = 'Waiting';
  }
}

// How long safaridriver may take to answer once started, and to end once told to.
const DRIVER_WITHIN = 15_000;

const pause = (ms) => new Promise((go) => {
  setTimeout(go, ms);
});

// A session in Safari, as openSession() gives one, by a safaridriver of its own, `driver`, a program
// and its arguments, at a port free just now, which ends with the session.
export async function startSafari({ driver: [program, ...args] = ['/usr/bin/safaridriver'] } = {}) {
  const port = await freePort();
  const driver = spawn(program, [...args, '-p', String(port)], { stdio: 'ignore' });
  let ended = null;
  driver.on('error', (error) => {
    ended ??= error;
  });
  driver.on('exit', (code, signal) => {
    ended ??= new Error(`${program} ended with ${code ?? signal}`);
  });
  // A driver started here never outlives the run, however the run ends.
  const endWithRun = () => driver.kill();
  process.once('exit', endWithRun);
  const stop = async () => {
    process.off('exit', endWithRun);
    if (ended) return;
    const gone = new Promise((go) => {
      driver.once('exit', go);
    });
    driver.kill();
    await gone;
  };

  const address = `http://127.0.0.1:${port}`;
  try {
    for (const deadline = Date.now() + DRIVER_WITHIN; ;) {
      if (ended) throw ended;
      const ready = await command(address, 'GET', '/status').then(() => true, () => false);
      if (ready) break;
      if (Date.now() > deadline) throw new Error(`${program} did not answer within ${DRIVER_WITHIN / 1000} s`);
      await pause(100);
    }
    const session = await openSession(address, { browserName: 'safari' });
    const close = session.browser.close;
    session.browser.close = async () => {
      try {
        await close();
      } finally {
        await stop();
      }
    };
    return { ...session, driver };
  } catch (error) {
    await stop();
    if (error.code === 'session not created' && /allow remote automation/i.test(error.message)) throw new Waiting('its remote automation to be allowed, once');
    throw error;
  }
}

// `ready`: opens the browser and ends it, or throws what it waits on. `open`: a session of it at
// `start`, as openEditor() gives one.
const byPlaywright = (engine, channel, program, env = {}) => {
  const launch = (app) => () => playwright[engine].launch({ channel, executablePath: join(app, 'Contents/MacOS', program), env: { ...process.env, ...env } });
  return {
    ready: async (app) => (await launch(app)()).close(),
    open: (app, site, start) => openEditor(engine, site, { start, launch: launch(app) }),
  };
};

export const BROWSERS = Object.freeze({
  chrome: { name: 'Google Chrome', program: 'Google Chrome.app', ...byPlaywright('chromium', 'chrome', 'Google Chrome') },
  firefox: { name: 'Firefox', program: 'Firefox.app', ...byPlaywright('firefox', 'moz-firefox', 'firefox', { MOZ_DISABLE_UPDATE_PROCESSING: '1' }) },
  safari: {
    name: 'Safari',
    program: 'Safari.app',
    ready: async () => (await startSafari()).browser.close(),
    open: async (app, site, start) => {
      const session = await startSafari();
      try {
        await session.page.goto(start);
      } catch (error) {
        await session.browser.close();
        throw error;
      }
      return session;
    },
  },
});

// Which of BROWSERS to check: those `named`, in their own order, or all where none is.
export function chosen(named) {
  const all = Object.keys(BROWSERS);
  const unknown = named.find((one) => !all.includes(one));
  if (unknown !== undefined) throw new Error(`no browser ${unknown}: ${all.slice(0, -1).join(', ')} or ${all.at(-1)}`);
  return named.length === 0 ? all : all.filter((one) => named.includes(one));
}

// Where `browser`, one of BROWSERS, is installed, { app, version }, in the first of `folders` that
// holds it, or null.
export function foundAt({ program }, { folders = ['/Applications', join(homedir(), 'Applications')] } = {}) {
  const app = folders.map((folder) => join(folder, program)).find((one) => existsSync(one));
  if (!app) return null;
  const read = spawnSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(app, 'Contents/Info.plist')], { encoding: 'utf8' });
  return { app, version: read.status === 0 ? read.stdout.trim() : null };
}
