// A following menu marks the link of the section being read: Chromium by its CSS scroll markers, with no script, and Firefox and WebKit by a polyfill that marks the
// same link at the same scroll positions, loaded only where the browser lacks them. With script off nothing is marked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { designStyles } from '../../src/design/draw.js';
import { inEngines } from './lib/engines.js';
import { headerHtml } from '../../src/design/frame/header-html.js';
import { pageHtml } from '../../src/design/frame/page-html.js';
import { followingMenuLoader } from '../../src/design/render/table-of-contents.js';
import { pageContext } from '../../src/design/render/context.js';
import { renderDirective } from '../../src/design/render/render.js';
import { testDesign, treeOf } from '../lib/design.js';

const ORIGIN = 'http://drawn.test';
const POLYFILL = 'scroll-markers-polyfill.js';
const SCRIPT = readFileSync(new URL(`../../src/design/render/${POLYFILL}`, import.meta.url), 'utf8');

// Blocks of a fixed height stand for the text, so a page is laid out alike in every engine, and its headings stand where
// a link's rule has something to decide: a section shorter than half the window, and the last ones the page cannot
// scroll to the top of.
const filler = (rem) => `<div class="kz-test-filler" style="block-size: ${rem}rem"></div>`;
const SECTIONS = [['Soil', 30], ['Water', 4], ['Light', 18], ['Seeds', 2], ['Tools', 25], ['Harvest', 10], ['Winter', 6]];
const tocMarkdown = `:::toc\n\nIn depth\n\n${SECTIONS.map(([heading, rem]) => `### ${heading}\n\n${filler(rem)}`).join('\n\n')}\n\n:::`;
const identity = { label: 'Example', href: '#home', name: 'Example' };

const MODES = ['light', 'dark'];
// Surfaces a section, and with it the Aside its menu stands in, may take.
const SURFACES = ['page', 'tint', 'brand', 'inverse'];

const css = designStyles(testDesign());
const section = (inner, surface) => `<section class="kz-band kz-section"${surface ? ` data-konzilo-surface="${surface}"` : ''}><div class="kz-band-content"><div class="kz-section-body kz-body-text">${inner}</div></div></section>`;
const band = (rem, surface) => `<section class="kz-band"${surface ? ` data-konzilo-surface="${surface}"` : ''}><div class="kz-band-content">${filler(rem)}</div></section>`;
const header = headerHtml({ identity, menu: [], attachment: 'sticky' });
const page = (main, { sticky = true, mode = 'light' } = {}) => `<!doctype html><html lang="en" data-konzilo-mode="${mode}"><head><meta charset="utf-8"><title>Menu</title><style>${css}</style></head><body>${pageHtml({}, { header: sticky ? header : '', main })}</body></html>`;
const { attributes, content } = treeOf(tocMarkdown);
const toc = renderDirective('toc', attributes, content, pageContext({ design: testDesign(), title: 'Planning a garden' }), { loader: followingMenuLoader(`/_astro/${POLYFILL}`) });
// A table of contents that does not follow, as a template of a site's own may hold one, beside a following menu whose
// polyfill runs on the page.
const plain = `<nav class="kz-toc" aria-label="Contents" data-konzilo-type="small"><ol>${SECTIONS.map(([text]) => `<li><a href="#${text.toLowerCase()}">${text}</a></li>`).join('')}</ol></nav>`;
const files = {
  '/toc.html': page(band(24, 'brand') + section(toc) + band(4)),
  '/top.html': page(section(toc), { sticky: false }),
  '/plain.html': page(section(plain) + section(toc) + band(4)),
};
for (const mode of MODES) for (const surface of SURFACES) files[`/look-${surface}-${mode}.html`] = page(band(24) + section(toc, surface === 'page' ? undefined : surface) + band(4), { mode });

const browsers = inEngines();

// `lacking`: Chromium told it lacks scroll markers, so the loader fetches the polyfill there too, beside the native marker.
async function open(browser, path, { width = 1280, height = 700, script = true, lacking = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, javaScriptEnabled: script, reducedMotion: 'reduce' });
  if (lacking) await context.addInitScript(() => { const supports = CSS.supports.bind(CSS); CSS.supports = (...args) => (String(args.join(':')).replace(/\s/g, '') === 'scroll-target-group:auto' ? false : supports(...args)); });
  const loaded = [];
  await context.route(`${ORIGIN}/**`, (route) => {
    const file = new URL(route.request().url()).pathname;
    if (file.startsWith('/_astro/')) {
      loaded.push(file.slice(8));
      return route.fulfill({ contentType: 'text/javascript', body: SCRIPT });
    }
    return files[file] ? route.fulfill({ contentType: 'text/html', body: files[file] }) : route.fulfill({ status: 404 });
  });
  const tab = await context.newPage();
  await tab.goto(`${ORIGIN}${path}`);
  // Once the polyfill it asked for has run: a module, so that asking for it again waits until it has.
  if (script && loaded.length > 0) await tab.evaluate((address) => import(address), `/_astro/${POLYFILL}`);
  return { tab, loaded, close: () => context.close() };
}

// What each following menu marks: by the native marker, by the polyfill's state, and by its look, the link whose bar on
// the rail is not transparent.
const marks = (tab) => tab.evaluate(() => [...document.querySelectorAll('.kz-toc[data-konzilo-follow]')].map((menu) => {
  const links = [...menu.querySelectorAll('a')];
  const native = links.filter((link) => { try { return link.matches(':target-current'); } catch { return false; } });
  return {
    native: native.map((link) => link.hash),
    polyfill: links.filter((link) => link.getAttribute('aria-current') === 'location').map((link) => link.hash),
    look: links.filter((link) => getComputedStyle(link).borderInlineStartColor !== 'rgba(0, 0, 0, 0)').map((link) => link.hash),
  };
}));
const frames = (tab) => tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
const scrollTo = async (tab, y) => { await tab.evaluate((to) => scrollTo(0, to), y); await frames(tab); };

test('in Chromium the CSS alone marks the link of the section being read, with no script loaded for it', { timeout: 120000 }, async () => {
  const [, browser] = browsers.find(([name]) => name === 'chromium');
  const { tab, loaded, close } = await open(browser, '/toc.html');
  try {
    await scrollTo(tab, 0);
    assert.deepEqual(await marks(tab), [{ native: ['#soil'], polyfill: [], look: ['#soil'] }]);
    // Where a click on its link takes the reader: the heading at the reading line, under the header.
    await tab.$eval('#water', (heading) => heading.scrollIntoView());
    await frames(tab);
    assert.deepEqual(await marks(tab), [{ native: ['#water'], polyfill: [], look: ['#water'] }]);
    await scrollTo(tab, 1e6);
    assert.deepEqual(await marks(tab), [{ native: ['#winter'], polyfill: [], look: ['#winter'] }], 'the last at the page\'s end');
    assert.ok(!loaded.includes(POLYFILL), `no polyfill: ${loaded}`);
  } finally { await close(); }
});

// Every scroll position from the top to the end, in steps of 7 to 13 pixels, down and back up, and what each menu marks
// at each, read once the browser has painted it; and, between two positions where the mark moved, the pixel it moved
// at, each way.
const walk = (tab) => tab.evaluate(async () => {
  const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const read = () => [...document.querySelectorAll('.kz-toc[data-konzilo-follow]')].map((menu) => {
    const links = [...menu.querySelectorAll('a')];
    return {
      native: links.filter((link) => { try { return link.matches(':target-current'); } catch { return false; } }).map((link) => link.hash).join(),
      polyfill: links.filter((link) => link.getAttribute('aria-current') === 'location').map((link) => link.hash).join(),
      look: links.filter((link) => getComputedStyle(link).borderInlineStartColor !== 'rgba(0, 0, 0, 0)').map((link) => link.hash).join(),
    };
  });
  const markOf = (menus) => menus.map(({ native, polyfill }) => native || polyfill).join(' ');
  const root = document.documentElement, end = root.scrollHeight - root.clientHeight, steps = [7, 9, 11, 13], ys = [];
  for (let y = 0, at = 0; y < end; y += steps[at++ % steps.length]) ys.push(y);
  ys.push(end);
  const samples = [], moves = { down: [], up: [] };
  for (const [way, path] of [['down', ys], ['up', ys.toReversed()]]) {
    let last;
    for (const y of path) {
      scrollTo(0, y);
      await frame();
      const menus = read();
      samples.push({ y: scrollY, menus });
      if (last !== undefined && markOf(menus) !== last.mark) {
        const by = way === 'down' ? 1 : -1;
        let at = last.y + by;
        for (; at !== y; at += by) { scrollTo(0, at); await frame(); if (markOf(read()) === markOf(menus)) break; }
        moves[way].push([at, markOf(menus)]);
      }
      last = { y, mark: markOf(menus) };
    }
  }
  return { samples, moves };
});
// Where each heading stands on the page, which must be the same in each engine for their marks to be compared.
const layout = (tab) => tab.evaluate(() => ({
  end: document.documentElement.scrollHeight - document.documentElement.clientHeight,
  headings: [...document.querySelectorAll('.kz-reading-area-flow h3')].map((heading) => Math.round(heading.getBoundingClientRect().top + scrollY)),
}));

test('the polyfill marks the link Chromium marks, at every scroll position, down and up, to the page\'s end, at three widths', { timeout: 240000 }, async () => {
  const [, browser] = browsers.find(([name]) => name === 'chromium');
  // Side by side, since each waits for the browser to paint every position.
  await Promise.all([['/toc.html', 1280], ['/toc.html', 768], ['/toc.html', 390], ['/top.html', 1280]].map(async ([path, width]) => {
    const { tab, loaded, close } = await open(browser, path, { width, lacking: true });
    try {
      assert.deepEqual(loaded.filter((file) => file === POLYFILL), [POLYFILL], `${path} at ${width}: the polyfill loads once`);
      const { samples } = await walk(tab);
      const differ = samples.filter(({ menus }) => menus.some(({ native, polyfill }) => native !== polyfill));
      assert.deepEqual(differ, [], `${path} at ${width}: ${differ.length} of ${samples.length} positions differ`);
      const marked = new Set(samples.flatMap(({ menus }) => menus.map(({ native }) => native)));
      assert.ok(!marked.has(''), `${path} at ${width}: a link is marked at every position`);
      assert.equal(marked.size, SECTIONS.length, `${path} at ${width}: every link is marked somewhere: ${[...marked]}`);
    } finally { await close(); }
  }));
});

test('in Firefox and WebKit the polyfill loads and marks the link Chromium marks, at the same scroll positions, down and up', { timeout: 240000 }, async () => {
  const seen = {};
  await Promise.all(browsers.map(async ([name, browser]) => {
    const { tab, loaded, close } = await open(browser, '/toc.html');
    try {
      const native = name === 'chromium';
      assert.deepEqual(loaded.filter((file) => file === POLYFILL), native ? [] : [POLYFILL], `${name}: ${loaded}`);
      const { samples, moves } = await walk(tab);
      seen[name] = { layout: await layout(tab), moves };
      for (const { y, menus } of samples) for (const { native: marker, polyfill, look } of menus) {
        assert.notEqual(native ? marker : polyfill, '', `${name} at ${y}: a link is marked`);
        assert.equal(native ? polyfill : marker, '', `${name} at ${y}: only ${native ? 'the native marker' : 'the polyfill'} marks`);
        assert.equal(look, native ? marker : polyfill, `${name} at ${y}: the mark is drawn`);
      }
    } finally { await close(); }
  }));
  const { chromium: reference, ...others } = seen;
  for (const [name, found] of Object.entries(others)) {
    // Each engine lays a page out to its own fraction of a pixel, and rounds its end to a whole one, so a mark may move
    // a pixel apart.
    assert.deepEqual(found.layout.headings, reference.layout.headings, `${name}: the page is laid out as in Chromium`);
    assert.ok(Math.abs(found.layout.end - reference.layout.end) <= 1, `${name}: it ends at ${found.layout.end}, in Chromium at ${reference.layout.end}`);
    for (const way of ['down', 'up']) {
      assert.deepEqual(found.moves[way].map(([, mark]) => mark), reference.moves[way].map(([, mark]) => mark), `${name}, ${way}: the same links in turn`);
      const apart = found.moves[way].map(([at, mark], index) => [mark, at - reference.moves[way][index][0]]).filter(([, by]) => Math.abs(by) > 1);
      assert.deepEqual(apart, [], `${name}, ${way}: each mark moves where Chromium's does`);
    }
  }
});

// The colours of a menu's links, with those of the text, the muted text and the accent where the menu stands.
const colours = (tab) => tab.evaluate(() => {
  const menu = document.querySelector('.kz-toc[data-konzilo-follow]');
  const probe = menu.appendChild(document.createElement('i'));
  const colour = (value) => { probe.style.color = value; return getComputedStyle(probe).color; };
  const roles = { text: colour('var(--kz-text)'), muted: colour('var(--kz-text-muted)'), accent: colour('var(--kz-accent)') };
  probe.remove();
  return { roles, links: [...menu.querySelectorAll('a')].map((link) => ({ href: link.hash, color: getComputedStyle(link).color, bar: getComputedStyle(link).borderInlineStartColor })) };
});
// Firefox with script off calls no animation frame back, not even the test's own, so there the test waits a while instead.
const toWater = async (tab, { script = true } = {}) => { await tab.$eval('#water', (heading) => heading.scrollIntoView()); if (script) await frames(tab); await tab.waitForTimeout(script ? 100 : 300); };

test('the mark is the text colour with an accent bar on the rail, the same in all three engines, in both modes, on each Surface', { timeout: 240000 }, async () => {
  const seen = {};
  for (const [name, browser] of browsers) for (const mode of MODES) for (const surface of SURFACES) {
    const { tab, close } = await open(browser, `/look-${surface}-${mode}.html`);
    try {
      await toWater(tab);
      const { roles, links } = await colours(tab);
      const label = `${name}, ${mode}, ${surface}`;
      assert.notEqual(roles.text, roles.muted, label);
      for (const { href, color, bar } of links) {
        if (href === '#water') assert.deepEqual({ color, bar }, { color: roles.text, bar: roles.accent }, `${label}: the current link`);
        else assert.deepEqual({ color, bar }, { color: roles.muted, bar: 'rgba(0, 0, 0, 0)' }, `${label}: ${href}`);
      }
      (seen[`${mode} ${surface}`] ??= {})[name] = links;
    } finally { await close(); }
  }
  for (const [where, engines] of Object.entries(seen)) {
    const [[first, links], ...rest] = Object.entries(engines);
    for (const [name, other] of rest) assert.deepEqual(other, links, `${where}: ${name} as ${first}`);
  }
});

test('with script off in Firefox nothing is marked and the menu keeps its height; a table of contents that does not follow is marked by nothing in any engine', { timeout: 240000 }, async () => {
  const look = (tab) => tab.evaluate(() => [...document.querySelectorAll('.kz-toc')].map((menu) => ({
    follows: menu.hasAttribute('data-konzilo-follow'),
    height: menu.getBoundingClientRect().height,
    group: getComputedStyle(menu).scrollTargetGroup ?? 'none',
    links: [...menu.querySelectorAll('a')].map((link) => {
      const style = getComputedStyle(link);
      return { current: link.getAttribute('aria-current'), color: style.color, bar: style.borderInlineStartWidth === '0px' ? 'none' : style.borderInlineStartColor };
    }),
  })));
  for (const [name, browser] of browsers) {
    const pages = {};
    for (const script of [true, false]) {
      if (!script && name !== 'firefox') continue;
      const { tab, loaded, close } = await open(browser, '/plain.html', { script });
      try {
        await toWater(tab, { script });
        pages[script] = await look(tab);
        if (!script) assert.ok(!loaded.includes(POLYFILL), `${name}: no polyfill without script`);
      } finally { await close(); }
    }
    const [plain, following] = pages[true];
    assert.deepEqual([plain.follows, following.follows], [false, true], name);
    assert.equal(plain.group, 'none', `${name}: a menu that does not follow is no group of scroll markers`);
    assert.ok(plain.links.every(({ current, bar }) => current === null && bar === 'none'), `${name}: nothing marks a menu that does not follow, and it has no rail: ${JSON.stringify(plain.links)}`);
    assert.equal(following.links.filter(({ bar }) => bar !== 'rgba(0, 0, 0, 0)').length, 1, `${name}: the following menu beside it is marked`);
    if (name !== 'firefox') continue;
    const [plainOff, followingOff] = pages[false];
    assert.deepEqual(plainOff, plain, 'firefox: a menu that does not follow is the same with script and without');
    assert.ok(followingOff.links.every(({ current, color, bar }) => current === null && color === followingOff.links[0].color && bar === 'rgba(0, 0, 0, 0)'), 'firefox without script: nothing marked');
    assert.equal(followingOff.height, following.height, 'firefox: the menu keeps its height');
  }
});
