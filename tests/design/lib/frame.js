// Pages with a header and a footer, as the core writes them (src/design/frame/), served to a browser with the scripts
// they load, for the tests that scroll them, open their panels and change their window.

import { readFileSync } from 'node:fs';

import { designStyles } from '../../../src/design/draw.js';
import { footerHtml } from '../../../src/design/frame/footer-html.js';
import { headerHtml } from '../../../src/design/frame/header-html.js';
import { pageHtml } from '../../../src/design/frame/page-html.js';
import { designWith, NO_SHADOWS } from './designs.js';
import { ENGINES, FIREFOX_WITH_TIMELINES } from './engines.js';
import { settle } from './settle.js';

// Every engine, and Firefox with scroll timelines too, as a released one runs a page that scrolls.
export const FRAME_ENGINES = Object.freeze([...ENGINES, FIREFOX_WITH_TIMELINES]);

// Whether the scroll timelines' polyfill stands in: where a browser lacks scroll timelines, and in Firefox, whose style
// queries miss what they set.
export const timelinePolyfill = (name, timelines) => !timelines || name.startsWith('firefox');

export const ORIGIN = 'http://drawn.test';
const script = (name) => readFileSync(new URL(`../../../src/design/frame/${name}`, import.meta.url), 'utf8');
const SCRIPTS = '/scripts/';
const PARTS = { scrollTimeline: `${SCRIPTS}scroll-timeline-polyfill.js`, scrollState: `${SCRIPTS}scroll-state-polyfill.js` };

const logo = (fill) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" width="36" height="36"><circle cx="18" cy="18" r="16" fill="${fill}"/></svg>`)}`;
export const IDENTITY = { label: 'Example', href: '#home', name: 'Example', slogan: 'A made-up slogan', logo: { light: logo('#222222'), dark: logo('#ffffff') } };
const menu = ['Products', 'Services', 'Markets', 'Knowledge'].map((label, i) => ({ label, href: `#m${i}`, linkMenu: i < 3, children: [{ label: `${label} one`, href: `#m${i}a` }] }));
const HEADER = { identity: IDENTITY, menu, linkMenu: true, menuButton: { word: 'Menu' }, languages: [{ label: 'English', code: 'en', href: '#en', current: true }, { label: 'Svenska', code: 'sv', href: '#sv' }], search: { action: '#search' }, cta: { label: 'Get in touch', href: '#contact' } };
export const FOOTER = { upper: { surface: 'brand', cells: { a1: { text: 'Example' }, b2: { links: [{ label: 'About', href: '#about' }] } } }, lower: { surface: 'inverse', cells: { a1: { text: 'Street 1' }, b2: { links: [{ label: 'Privacy', href: '#privacy' }] } } } };

export const drawHeader = (props = {}) => headerHtml({ ...HEADER, ...props }, { ...PARTS, fit: script('header-fit.js') });
export const drawFooter = (props = {}) => footerHtml({ ...FOOTER, ...props }, { ...PARTS, fit: `${SCRIPTS}footer-fit.js` });

/** So many bands, each with a heading, some words and a link, the surface of each by its number from `surface`. */
export const bands = (count, surface = () => undefined) => Array.from({ length: count }, (_, i) => `<section class="kz-band" id="b${i}"${surface(i) ? ` data-konzilo-surface="${surface(i)}"` : ''}><div class="kz-band-content"><h2>Band ${i}</h2><p>Some words in band ${i}.</p><p><a href="#b${i}">A link in band ${i}</a></p></div></section>`).join('');

// The default design's stylesheet, and the same with no shadow anywhere.
export const SHADOWED = designStyles(designWith());
export const FLAT = designStyles(designWith({ values: NO_SHADOWS }));

/** A whole page's text round what stands in its body. */
export const documentOf = (body, { css = FLAT, mode = 'light', dir = 'ltr', head = '', attributes = '' } = {}) => `<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="${mode}"><head><meta charset="utf-8"><title>Frame</title><style>${css}</style>${head}</head><body${attributes}>${body}</body></html>`;

/**
 * A whole page with a header and a footer.
 * @param {object} [header] The header's props over those here.
 * @param {object} [footer] The footer's.
 * @param {{ main?: string, page?: object }} [rest] `main`, the page's content, ten bands by default, the first on the
 *   brand's Surface; `page`, pageHtml()'s props; and what documentOf() takes.
 */
export const framePage = (header = {}, footer = {}, { main = bands(10, (i) => (i === 0 ? 'brand' : undefined)), page = {}, ...rest } = {}) => documentOf(pageHtml(page, { header: drawHeader(header), main, footer: drawFooter(footer) }), rest);

/**
 * A tab of a context of its own, to which `files` are served by their paths under ORIGIN, with the scripts they load.
 * @returns {Promise<{ tab: object, loaded: string[], ready: (page?: object) => Promise<void>, close: () => Promise<void> }>}
 *   `loaded` names each script the pages asked for, in order. `ready` waits for a page, the tab's own or one in a frame
 *   of it, to come to rest with every script it asked for run: each is a module, so that asking for it again gives the
 *   one that has run, or waits until it has.
 */
export async function openFrame(browser, files, { javaScriptEnabled = true, viewport = { width: 1280, height: 700 } } = {}) {
  const context = await browser.newContext({ viewport, javaScriptEnabled });
  const loaded = [];
  // Where in `loaded` the scripts of the page now shown start.
  let first = 0;
  await context.route(`${ORIGIN}/**`, (route) => {
    const address = new URL(route.request().url()).pathname;
    if (address.startsWith(SCRIPTS)) {
      const name = address.slice(SCRIPTS.length);
      loaded.push(name);
      return route.fulfill({ contentType: 'text/javascript', body: script(name) });
    }
    first = loaded.length;
    return files[address] ? route.fulfill({ contentType: 'text/html', body: files[address] }) : route.fulfill({ status: 404 });
  });
  const tab = await context.newPage();
  const ready = async (page = tab) => {
    await settle(page, { script: javaScriptEnabled });
    if (!javaScriptEnabled) return;
    await page.evaluate((addresses) => Promise.all(addresses.map((address) => import(address))), [...new Set(loaded.slice(first))].map((name) => `${SCRIPTS}${name}`));
    await settle(page);
  };
  return { tab, loaded, ready, close: () => context.close() };
}

/** How a header's bar looks: where it stands, whether it is clear, and whether a line parts it from the page. */
export const look = (tab) => tab.evaluate(() => {
  const head = document.querySelector('.kz-header');
  const bar = getComputedStyle(head.querySelector('.kz-header-bar'));
  return { top: Math.round(head.getBoundingClientRect().top), clear: bar.backgroundColor === 'rgba(0, 0, 0, 0)', text: bar.color, line: bar.borderBlockEndColor !== 'rgba(0, 0, 0, 0)' };
});
