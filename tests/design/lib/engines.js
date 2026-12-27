// The browsers of the drawn tests. A run of them all (acceptance/drawn.test.js) starts each once and hands every file
// its address; a file that runs alone starts its own. Whichever starts one has the machine's turn first (ADR 0014): a
// file waits for it here, before its first test, whose time it would else take, and one of a run rides on the run's.

import { after, before } from 'node:test';

import { chromium, firefox, webkit } from 'playwright-core';

import { takeTurn } from '../../../scripts/turn.js';

await takeTurn();

// The engines, by the name a failure says.
export const ENGINES = Object.freeze(['chromium', 'firefox', 'webkit']);

// Firefox as Firefox 160 and later run it, with scroll-driven animations, which Playwright's has turned off; its style
// queries miss a value such an animation sets.
export const FIREFOX_WITH_TIMELINES = 'firefox with scroll timelines';

const BROWSERS = {
  chromium: () => [chromium],
  firefox: () => [firefox],
  webkit: () => [webkit],
  [FIREFOX_WITH_TIMELINES]: () => [firefox, { firefoxUserPrefs: { 'layout.css.scroll-driven-animations.enabled': true } }],
};

// Where a run keeps the addresses of the browsers it started, by their names, as JSON.
const ADDRESSES = 'KONZILO_DRAWN_BROWSERS';

/**
 * Starts every browser the tests ask for by name, for a run of several files.
 * @returns {Promise<{ env: Record<string, string>, close: () => Promise<void> }>} `env` hands them to the files.
 */
export async function startBrowsers() {
  const servers = await Promise.all(Object.values(BROWSERS).map((browser) => {
    const [type, options] = browser();
    return type.launchServer(options);
  }));
  return {
    env: { [ADDRESSES]: JSON.stringify(Object.fromEntries(Object.keys(BROWSERS).map((name, at) => [name, servers[at].wsEndpoint()]))) },
    close: async () => { await Promise.all(servers.map((server) => server.close())); },
  };
}

/**
 * A browser: the run's own, reached by its address, or one started here. One that `options` ask something of is always
 * started here.
 * @param {string} name One of ENGINES, or FIREFOX_WITH_TIMELINES.
 * @param {object} [options] Playwright's launch options.
 */
export function openBrowser(name, options) {
  const [type, own] = BROWSERS[name]();
  const address = options === undefined ? JSON.parse(process.env[ADDRESSES] ?? '{}')[name] : undefined;
  return address === undefined ? type.launch({ ...own, ...options }) : type.connect(address);
}

/**
 * The browsers a file's tests draw in, opened before its first test and closed after its last: `[[name, browser], …]`,
 * filled once they are open.
 * @param {string[]} [names] Every engine, unless the file needs others.
 */
export function inEngines(names = ENGINES) {
  const browsers = [];
  before(async () => {
    for (const name of names) browsers.push([name, await openBrowser(name)]);
  }, { timeout: 120_000 });
  after(() => Promise.all(browsers.map(([, browser]) => browser.close())));
  return browsers;
}
