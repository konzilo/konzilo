#!/usr/bin/env node
// Sign-in with both factors, a save and a publish in the browsers installed on this Mac, Google
// Chrome, Firefox and Safari, as people have them, which no engine of Playwright's own is
// (ADR 0014). It is run at each release (docs/agents/release.md), and is no part of the gate.
//
// Where Google Chrome is not installed, `chrome` is the newest Google Chrome for Testing in the usual
// places (acceptance/installed/browsers.js), and the run says so, and what that leaves unproved.
//
//   npm run browsers                          each of them, against a site of its own in Compose
//   npm run browsers -- firefox safari        those named
//   npm run browsers -- --ready [<browser>…]  only whether each can be driven, with no site
//
// Safari opens a window on the screen, so it waits, and is not started, unless whoever uses this
// computer has given their leave for this very run, KONZILO_MAY_OPEN_SAFARI=1
// (acceptance/installed/browsers.js).
//
// Where KONZILO_LIVE_COPY names a live copy (acceptance/lib/live-copy.js), it is against that, over
// HTTPS, whose certificates each browser checks as it checks any site's, against what this Mac
// trusts, and whose names it looks up as it looks up any.
//
// Into Safari Forgejo's session is handed over, so that the sign-in form itself is not proved there
// (acceptance/installed/handed-over.js). Safari waits while the person's own runs, and is never ended
// here: one started for the check stays, with no window (acceptance/installed/browsers.js).
//
// It takes the machine's one turn, touches no profile, window or session of anybody's, and ends by
// saying of each browser its version and whether it passed, failed, or waits, and then for what and
// which script says how. It ends with 0 where each passed, 1 where one failed, and 2 where none
// failed and one waits, which is no pass (acceptance/installed/outcome.js). The server test, which
// runs it after its live run, is told when it holds the turn, and then what each browser came to
// (server/lib/installed-browsers.js).

import { lookup } from 'node:dns/promises';
import { parseArgs } from 'node:util';

import { onPinnedNode } from './pinned-node.js';
import { takeTurn } from './turn.js';

const refuse = (why) => {
  console.error(`${why}\nusage: npm run browsers [-- [--ready] [chrome] [firefox] [safari]]`);
  process.exit(1);
};

await onPinnedNode();
// The waits first, since on a live copy it makes every limit longer, before anything reads one.
const { until } = await import('../acceptance/lib/waits.js');
const { BROWSERS, chosen, foundAt, GUIDE, Waiting } = await import('../acceptance/installed/browsers.js');
const { statusOf, toldOf } = await import('../acceptance/installed/outcome.js');
const { liveCopy } = await import('../acceptance/lib/live-copy.js');

let named;
let ready;
try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { ready: { type: 'boolean', default: false } } });
  named = chosen(positionals);
  ready = values.ready;
} catch (error) {
  refuse(error.message);
}
if (liveCopy?.roots) refuse(`the live copy ${liveCopy.origins.site} cannot be checked in installed browsers: its certificates come from a CA this computer does not trust, and no check of one is turned off`);
if (process.platform !== 'darwin') refuse('the browsers checked are those installed on a Mac');

const say = (line) => console.error(`browsers: ${line}`);
// Tells the process that started this one, where it listens.
const report = (message) => new Promise((told) => {
  if (process.send) process.send(message, () => told());
  else told();
});
await takeTurn();
await report({ turn: true });

// What each browser came to: `work(browser, app)` done in it, where it is there and can be driven.
const inEach = async (work) => {
  const results = [];
  for (const one of named) {
    const browser = BROWSERS[one];
    const found = foundAt(browser);
    // What a browser that is only looked at leaves unproved is what it stands in for.
    const { name, but } = { ...browser, ...(ready ? { but: undefined } : {}), ...found };
    const result = { name, version: found?.version ?? null, ...(but ? { but } : {}) };
    const from = performance.now();
    try {
      if (!found) throw new Waiting('it to be installed');
      say(`${name} ${found.version}${found.name ? `, at ${found.app}` : ''}`);
      await work({ ...browser, one }, found.app);
      result.outcome = 'passed';
    } catch (error) {
      result.outcome = error instanceof Waiting ? 'waits' : 'failed';
      result.why = error.message;
      if (result.outcome === 'failed') console.error(error);
    }
    results.push({ ...result, seconds: (performance.now() - from) / 1000 });
    await report({ browser: results.at(-1) });
  }
  return results;
};

if (ready) {
  const readyNow = await inEach((browser, app) => browser.ready(app, say));
  for (const { name, version, outcome, why, but } of readyNow) console.log(`${name}${version ? ` ${version}` : ''}: ${outcome === 'passed' ? `ready${but ? `, ${but}` : ''}` : `${outcome === 'waits' ? 'waits for ' : ''}${why}`}`);
  process.exit(statusOf(readyNow));
}

const { checkIn, sourceOf } = await import('../acceptance/installed/check.js');
const { makeSite } = await import('../acceptance/lib/site.js');

// Whether `one` of BROWSERS is there, and nothing known keeps it from being driven.
const drivable = (one) => {
  try {
    BROWSERS[one].mayDrive?.();
    return foundAt(BROWSERS[one]) !== null;
  } catch {
    return false;
  }
};
let results;
if (!named.some(drivable)) {
  // Each waits, and no site is made for that.
  results = await inEach(({ mayDrive }) => mayDrive());
} else {
  // A browser looks a name up by this computer's resolver, which may keep an answer from before the
  // name was moved.
  if (liveCopy?.address) {
    for (const { hostname } of Object.values(liveCopy.origins).map((origin) => new URL(origin))) {
      await until(`this computer to find ${hostname} at ${liveCopy.address}`, async () => (await lookup(hostname, { family: 4 }).catch(() => null))?.address === liveCopy.address, { within: 90_000, every: 2000 });
    }
  }
  const site = await makeSite({ name: `browsers-${process.pid}`, templates: 'built-in' });
  try {
    site.up('--build');
    const source = sourceOf(site);
    results = await inEach(async ({ one, open, signsIn }, app) => {
      const session = await open(app, site, `${site.origin.site}/admin`, say);
      try {
        await checkIn(session, { site, source, post: await source.draft(one), signsIn });
      } finally {
        await session.browser.close();
      }
    });
  } finally {
    site.remove();
  }
}

console.log(`\n${toldOf(results, liveCopy ? `${liveCopy.origins.site}, a live copy` : 'a site in Compose on this computer').join('\n')}`);
if (results.some(({ outcome, why }) => outcome === 'waits' && why.includes(GUIDE))) console.log(`${GUIDE} goes through what a person has to do, step by step`);
process.exit(statusOf(results));
