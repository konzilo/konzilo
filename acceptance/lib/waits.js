// Waiting for a state in the acceptance suite, in place of a pause of a set length (ADR 0105): a
// test goes on once what it waits for is so, and fails saying what it waited for where that never
// comes, so that a slow machine makes a test slower and never makes it pass or fail by chance.
//
// On a live copy (live-copy.js) every wait is three times as long, since each answer there comes
// over the internet from a server the size of a small site's (ADR 0014): the waits here, those a
// test counts itself by waits(), each limit Playwright holds a call to, and each test's own. This
// module alone says so, and widens the last two for the whole file as it is loaded, before Node's
// test runner is, as scripts/acceptance.js has it loaded there.

import { appendFileSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';

import { liveCopy } from './live-copy.js';

// How many times as long a wait is where this file runs.
const TIMES = liveCopy ? 3 : 1;

// `milliseconds` as this file waits for them, for a test that counts a deadline itself.
export const waits = (milliseconds) => milliseconds * TIMES;

// The limits of Playwright's calls, those a call names and those it has where it names none, which
// its client works out in one class, which it does not export: reached through a client that opens
// no browser, and an error where the pinned version has it no more, so that no run on a live copy
// goes on with waits as short as this machine's.
async function widenPlaywright() {
  const { request } = await import('playwright-core');
  const client = await request.newContext();
  const limits = client._timeoutSettings && Object.getPrototypeOf(client._timeoutSettings);
  for (const of of ['timeout', 'navigationTimeout']) {
    const said = limits?.[of];
    if (typeof said !== 'function') throw new Error(`playwright-core keeps its limits elsewhere than in ${of}(), so a live copy's waits cannot be made longer (acceptance/lib/waits.js)`);
    limits[of] = function widened(options) {
      const limit = said.call(this, options);
      return { ...limit, timeout: waits(limit.timeout) };
    };
  }
  await client.dispose();
}

// The limit each test, suite and hook names in its options, `timeout`. A file that has loaded the
// runner before this keeps the runner as it was, so it is refused. Each test the file has, and each
// suite it leaves out whole, is written as it ends to the file KONZILO_LIVE_NAMES names, a line of
// JSON each, { name, why }, `name` with the suites it is in and `why` it is left out, or null, since
// the runner says nothing of a test that a name pattern did not choose (live-reporter.js).
async function widenTests() {
  const runner = createRequire(import.meta.url)('node:test');
  const longer = (value) => (value !== null && typeof value === 'object' && Number.isFinite(value.timeout) ? { ...value, timeout: waits(value.timeout) } : value);
  const has = [];
  // The suites whose tests are being named, outermost first.
  let suites = [];
  const named = (given, isSuite) => {
    const [name] = given;
    if (typeof name !== 'string') return given;
    const path = [...suites, name];
    const why = given.find((value) => value !== null && typeof value === 'object')?.skip || null;
    if (!isSuite || why) has.push({ name: path.join(' > '), why: why === true ? 'it says not why' : why });
    if (!isSuite) return given;
    return given.map((value) => (typeof value !== 'function' ? value : function namesIts(...args) {
      const outer = suites;
      // What a suite left out whole has is left out with it.
      suites = path;
      try {
        return value.apply(this, args);
      } finally {
        suites = outer;
      }
    }));
  };
  for (const name of ['test', 'it', 'describe', 'suite', 'before', 'after', 'beforeEach', 'afterEach']) {
    const isSuite = ['describe', 'suite'].includes(name);
    runner[name] = new Proxy(runner[name], { apply: (target, self, given) => Reflect.apply(target, self, (isSuite || ['test', 'it'].includes(name) ? named(given, isSuite) : given).map(longer)) });
  }
  if (process.env.KONZILO_LIVE_NAMES) process.on('exit', () => appendFileSync(process.env.KONZILO_LIVE_NAMES, has.map((one) => `${JSON.stringify(one)}\n`).join('')));
  syncBuiltinESMExports();
  const { test } = await import('node:test');
  if (test !== runner.test) throw new Error('on a live copy a file of the suite runs by `npm run acceptance -- <file>`, which makes its tests\' limits longer before they are read (acceptance/lib/waits.js)');
}

if (liveCopy) {
  await widenTests();
  await widenPlaywright();
}

// Settles with what `check()` gives once it gives something truthy, asking again each `every`
// milliseconds, and fails once `within` milliseconds, as waits() has them, have passed, saying that
// it waited in vain for `what`.
export async function until(what, check, { within: given = 30_000, every = 100 } = {}) {
  const within = waits(given);
  const deadline = Date.now() + within;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (Date.now() >= deadline) throw new Error(`waited ${within} ms in vain for ${what}`);
    await new Promise((go) => setTimeout(go, every));
  }
}

// Settles once `page` has drawn `count` frames after it is called, by which time what the page
// does in the frame after an event has been done and drawn.
export const drawn = (page, count = 2) => page.evaluate((frames) => new Promise((done) => {
  const next = (left) => (left === 0 ? done() : requestAnimationFrame(() => next(left - 1)));
  next(frames);
}), count);
