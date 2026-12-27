// The browsers people have installed, and what drives each (ADR 0014): Google Chrome and Firefox by
// the core's own Playwright, which starts an installed Chrome by its channel `chrome` and an
// installed Firefox by its channel `moz-firefox`, over WebDriver BiDi; and Safari by Apple's
// safaridriver, which comes with it, through the suite's WebDriver client (webdriver.js).
//
// Where Google Chrome is not installed, Google Chrome for Testing stands in for it: Google's build of
// each Chrome for programs to drive, which never updates itself. So what is proved is that version of
// it, and not the Chrome people have, which the run says.
//
// Nobody's own browsing is touched. Chrome and Firefox start with no window shown, each on a profile
// of its own in a temporary folder, which goes with it, beside one that already runs, and Firefox is
// told to leave an update that waits for its next start alone, since it would be put in under the
// one that runs. Safari has no such start: safaridriver opens an automation window, which knows
// nothing of the person's history, sign-ins or settings, and the session's end closes it. Safari
// itself is never ended or signalled, nor driven where the person started it: whoever opens Safari
// while a check's runs has their windows in that very process, and nothing tells it from one with
// none of theirs. So a Safari that a check had started stays, with no window, and the next drives it.
// And since its window comes up on the screen of whoever uses the computer, Safari is driven only
// with their leave for that very run, KONZILO_MAY_OPEN_SAFARI=1, which nothing but they, or whoever
// they gave it to, sets: without it Safari waits, whoever asks.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, globSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

import * as playwright from 'playwright-core';

import { openEditor } from '../lib/editor.js';
import { freePort } from '../lib/taken-port.js';
import { signInHanded } from './handed-over.js';
import { command, NoAnswer, openSession } from './webdriver.js';

// The guided script that makes a browser ready where a person has to.
export const GUIDE = 'scripts/ready-browsers.sh';

// What a browser waits on before it can be checked, in words that follow `waits for`, and `how` it
// is had, the guided script where nothing else is said.
export class Waiting extends Error {
  constructor(what, how = `bash ${GUIDE}`) {
    super(`${what}: ${how}`);
    this.name = 'Waiting';
  }
}

// How long safaridriver may take to answer once started.
const DRIVER_WITHIN = 15_000;
// How long a session's end may take where the run is stopped.
const ENDS_WITHIN = 5000;
// Safari's own program, wherever macOS keeps it.
const SAFARI = '/Safari.app/Contents/MacOS/Safari';

const pause = (ms) => new Promise((go) => {
  setTimeout(go, ms);
});

// How this user runs the program whose path ends with `program`: `own`, started by the person,
// `driven`, started for a driver, which macOS marks, or null.
function running(program) {
  const { stdout } = spawnSync('ps', ['-xww', '-o', 'command='], { encoding: 'utf8' });
  const lines = stdout.split('\n').filter((line) => line.trimStart().split(' ')[0].endsWith(program));
  if (lines.length === 0) return null;
  return lines.every((line) => / --automation\b/.test(line)) ? 'driven' : 'own';
}

// Throws what Safari, the program `safari`, waits for before a driver may be started at all.
function mayDrive(safari = SAFARI) {
  if (process.env.KONZILO_MAY_OPEN_SAFARI !== '1') throw new Waiting('the leave of whoever uses this computer, since it opens a window on their screen', 'KONZILO_MAY_OPEN_SAFARI=1, for this run alone');
  if (running(safari) === 'own') throw new Waiting('the person\'s own Safari, which runs, to be quit');
}

// A session in Safari, as openSession() gives one, by a safaridriver of its own, `driver`, a program
// and its arguments, at a port free just now. The session and the driver end together, with the run
// too, however it ends, and where a command is not answered `within` its time. `say` tells the
// person at the computer when to leave Safari alone, and what is left of it.
export async function startSafari({ driver: [program, ...args] = ['/usr/bin/safaridriver'], safari = SAFARI, within, say = () => {} } = {}) {
  mayDrive(safari);
  const port = await freePort();
  say('Safari is driven for the next half-minute or so, in a window of its own: leave Safari alone until this says that it is done');
  const driver = spawn(program, [...args, '-p', String(port)], { stdio: 'ignore' });
  let ended = null;
  driver.on('error', (error) => {
    ended ??= error;
  });
  driver.on('exit', (code, signal) => {
    ended ??= new Error(`${program} ended with ${code ?? signal}`);
  });
  // As the process ends nothing can be waited for, so another asks for the session's end.
  let session = null;
  const endWithRun = () => {
    if (session) spawnSync(process.execPath, ['-e', 'fetch(process.argv[1], { method: "DELETE" })', session], { timeout: ENDS_WITHIN, stdio: 'ignore' });
    driver.kill();
  };
  process.once('exit', endWithRun);
  const stop = async () => {
    process.off('exit', endWithRun);
    if (!ended) {
      const gone = new Promise((go) => {
        driver.once('exit', go);
      });
      driver.kill();
      await gone;
    }
  };
  const left = (error) => {
    if (error instanceof NoAnswer) say('Safari did not answer, and may still show the check\'s window, or a question: press Cancel there, and close the window');
    else if (session) say(`Safari is done${running(safari) ? '. Safari still runs, with no window of the check\'s: quit it or use it as you like' : ''}`);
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
    const opened = await openSession(address, { browserName: 'safari' }, {
      within,
      opened: (path) => {
        session = `${address}${path}`;
      },
    });
    const close = opened.browser.close;
    opened.browser.close = async () => {
      let why = null;
      try {
        await close();
      } catch (error) {
        why = error;
        throw error;
      } finally {
        await stop();
        left(why);
      }
    };
    return { ...opened, driver };
  } catch (error) {
    await stop();
    left(error);
    if (error.code === 'session not created' && /allow remote automation/i.test(error.message)) throw new Waiting('its remote automation to be allowed, once');
    throw error;
  }
}

// `ready`: opens the browser and ends it, or throws what it waits on. `open`: a session of it at
// `start`, as openEditor() gives one. Both `say` what the person at the computer is to know.
// `mayDrive`: throws what it is known to wait on before anything is started, which `ready` and `open`
// throw too. `signsIn`: how one signs in there, but for Forgejo's form, and `but`: what that leaves
// unproved, in words that follow `passed`. `standIn`: what is taken where the browser itself is not
// installed, with its own `name`, `program` and `but`, and `kept`, the patterns, from a person's home
// folder, of where tools that drive a browser keep it.
const byPlaywright = (engine, channel, programIn, env = {}) => {
  const launch = (app) => () => playwright[engine].launch({ channel, executablePath: join(app, 'Contents/MacOS', programIn(app)), env: { ...process.env, ...env } });
  return {
    ready: async (app) => (await launch(app)()).close(),
    open: (app, site, start) => openEditor(engine, site, { start, launch: launch(app) }),
  };
};

export const BROWSERS = Object.freeze({
  chrome: {
    name: 'Google Chrome',
    program: 'Google Chrome.app',
    // Puppeteer's folder, and agent-browser's. Playwright's own is left out: its engines are the ones
    // the acceptance suite runs in.
    standIn: {
      name: 'Google Chrome for Testing',
      program: 'Google Chrome for Testing.app',
      kept: ['.cache/puppeteer/chrome/*/*', '.agent-browser/browsers/*'],
      but: 'in place of Google Chrome, which is not installed, so that Chrome as people have it, which updates itself, is not proved',
    },
    ...byPlaywright('chromium', 'chrome', (app) => basename(app, '.app')),
  },
  firefox: { name: 'Firefox', program: 'Firefox.app', ...byPlaywright('firefox', 'moz-firefox', () => 'firefox', { MOZ_DISABLE_UPDATE_PROCESSING: '1' }) },
  safari: {
    name: 'Safari',
    program: 'Safari.app',
    mayDrive: () => mayDrive(),
    signsIn: signInHanded,
    but: 'its session handed over, so that Forgejo\'s sign-in form is not proved there',
    ready: async (app, say) => (await startSafari({ say })).browser.close(),
    open: async (app, site, start, say) => {
      const session = await startSafari({ say });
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

// The version of the program `app`, as macOS reads it, or null.
function versionOf(app) {
  const read = spawnSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(app, 'Contents/Info.plist')], { encoding: 'utf8' });
  return read.status === 0 ? read.stdout.trim() : null;
}

// Where `browser`, one of BROWSERS, is installed, { app, version }, in the first of `folders` that
// holds it, or null. Where it is not, and has a stand-in, the newest of those there are, in `folders`
// or where tools keep them below `home`, with the stand-in's own { name, but } too.
export function foundAt({ program, standIn }, { folders = ['/Applications', join(homedir(), 'Applications')], home = homedir() } = {}) {
  const app = folders.map((folder) => join(folder, program)).find((one) => existsSync(one));
  if (app) return { app, version: versionOf(app) };
  if (!standIn) return null;
  const [newest] = [...folders, ...globSync(standIn.kept, { cwd: home }).map((folder) => join(home, folder))]
    .map((folder) => join(folder, standIn.program))
    .filter((one) => existsSync(one))
    .map((one) => ({ app: one, version: versionOf(one) }))
    .sort((a, b) => (b.version ?? '').localeCompare(a.version ?? '', 'en', { numeric: true }));
  return newest ? { ...newest, name: standIn.name, but: standIn.but } : null;
}
