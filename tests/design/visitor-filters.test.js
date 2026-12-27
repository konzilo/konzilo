// A filtered list with no script: with JavaScript off, pills that filter at once, by keyboard too, and a form that submits
// as GET. The keys it filters by are held by tests/design-visitor-filters.test.js.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { pageContext } from '../../src/design/render/context.js';
import { presentationHtml } from '../../src/design/render/teasers.js';
import { testDesign } from '../lib/design.js';
import { inEngines } from './lib/engines.js';

const titles = ['A walk by the river', 'Notes from the bench', 'Tools for the garden', 'A walk with notes', 'The 2025 notebook'];
const NAMES = { walks: 'Walks', notes: 'Notes', tools: 'Tools', guides: 'Guides', news: 'News' };
const ref = (collection, id) => ({ collection, id });
const post = (title, topics, category) => ({ entry: { id: title, collection: 'articles', data: { title, category: [ref('categories', category)], topics: topics.map((topic) => ref('topics', topic)) } }, url: '/article/' });
const POSTS = [post(titles[0], ['walks'], 'guides'), post(titles[1], ['notes'], 'guides'), post(titles[2], ['tools'], 'guides'), post(titles[3], ['walks', 'notes'], 'guides'), post(titles[4], ['notes'], 'news')];
const browsers = inEngines();
let styles, markup;
before(async () => {
  styles = designStyles(testDesign());
  // Two lists on one page, one with a row of categories, one of topics and a search, and one with topics alone.
  const ctx = pageContext({ design: testDesign(), title: 'Notes', search: 'https://fixture.test/search/', warn: () => {} });
  const list = (filters) => presentationHtml('filtered', { posts: POSTS, options: { filters } }, ctx, { getEntry: async ({ collection, id }) => ({ id, collection, data: { name: NAMES[id] } }), getImage: async () => ({}) });
  markup = `<div id="both-scope">${await list('category topics search')}</div><div id="topics-scope">${await list('topics')}</div>`;
});

async function open(browser, { width = 1440, text = 16 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, javaScriptEnabled: false });
  const tab = await context.newPage();
  await tab.route('https://fixture.test/**', (route) => route.fulfill({ body: '<!doctype html><title>Fixture</title>', contentType: 'text/html' }));
  await tab.goto('https://fixture.test/');
  await tab.setContent(`<!doctype html><html lang="en" style="font-size: ${text}px"><head><style>${styles}</style></head><body data-konzilo-surface="page"><main class="kz-page" style="padding: 1rem">${markup}</main></body></html>`);
  return { tab, close: () => context.close() };
}
const shown = (tab, scope) => tab.$$eval(`#${scope} [data-konzilo-item]`, (items) => items.filter((item) => item.getClientRects().length > 0).map((item) => item.querySelector('.kz-card-heading').textContent));
const visible = (tab, selector) => tab.$eval(selector, (element) => element.getClientRects().length > 0);
const pill = (scope, value) => `#${scope} input[type="checkbox"][value="${value}"]`;

test('with no script the pills of a row widen the result, each further row narrows it, and the count steps aside while untrue', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const { tab, close } = await open(browser);
    assert.equal(await tab.evaluate(() => document.scripts.length), 0, name);
    assert.equal((await shown(tab, 'both-scope')).length, 5, name);
    assert.ok(await visible(tab, '#both-scope .kz-visitor-filter-count'), `${name}: the server's count while it is true`);
    await tab.check(pill('both-scope', 'walks'));
    assert.deepEqual(await shown(tab, 'both-scope'), [titles[0], titles[3]], `${name}: walks`);
    assert.equal(await visible(tab, '#both-scope .kz-visitor-filter-count'), false, `${name}: the count is no longer true`);
    await tab.check(pill('both-scope', 'notes'));
    assert.deepEqual(await shown(tab, 'both-scope'), [titles[0], titles[1], titles[3], titles[4]], `${name}: walks or notes`);
    await tab.check(pill('both-scope', 'news'));
    assert.deepEqual(await shown(tab, 'both-scope'), [titles[4]], `${name}: and news`);
    await tab.uncheck(pill('both-scope', 'news'));
    await tab.uncheck(pill('both-scope', 'walks'));
    await tab.uncheck(pill('both-scope', 'notes'));
    assert.equal((await shown(tab, 'both-scope')).length, 5, `${name}: all again`);
    assert.ok(await visible(tab, '#both-scope .kz-visitor-filter-count'), `${name}: and the count with them`);
    // Each form filters only the items beside it.
    await tab.check(pill('topics-scope', 'tools'));
    assert.deepEqual(await shown(tab, 'topics-scope'), [titles[2]], name);
    assert.equal((await shown(tab, 'both-scope')).length, 5, `${name}: the other list is untouched`);
    // A checked pill is filled from the design's roles, an unchecked one is not.
    const look = await tab.$$eval('#topics-scope .kz-pill', (labels) => labels.map((label) => getComputedStyle(label).backgroundColor));
    assert.equal(new Set(look).size, 2, name);
    const checked = await tab.$$eval('#topics-scope .kz-pill input', (inputs) => inputs.findIndex((input) => input.checked));
    assert.notEqual(look[checked], 'rgba(0, 0, 0, 0)', name);
    // A form of pills alone needs no button; a search field keeps its own.
    assert.equal(await visible(tab, '#topics-scope .kz-visitor-filter-submit'), false, name);
    assert.ok(await visible(tab, '#both-scope .kz-visitor-filter-submit'), name);
    await close();
  }
});

test('the keyboard reaches each pill as a native checkbox, with the design\'s focus ring on the pill', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const { tab, close } = await open(browser);
    const [first, second] = await tab.$$eval('#topics-scope .kz-pill input', (inputs) => inputs.map((input) => input.value));
    await tab.focus(pill('topics-scope', second));
    await tab.keyboard.press('Shift+Tab');
    // WebKit, as Safari, leaves checkboxes out of Tab unless the system's full keyboard access is on.
    if (name !== 'webkit') assert.equal(await tab.evaluate(() => document.activeElement.value), first, `${name}: Tab moves from pill to pill`);
    await tab.focus(pill('topics-scope', 'walks'));
    await tab.keyboard.press('Space');
    assert.equal(await tab.$eval(pill('topics-scope', 'walks'), (input) => input.checked), true, name);
    assert.deepEqual(await shown(tab, 'topics-scope'), [titles[0], titles[3]], name);
    const ring = await tab.$eval('#topics-scope .kz-pill:has(input[value="walks"])', (label) => getComputedStyle(label).outlineStyle);
    assert.equal(ring, 'solid', `${name}: the focus ring is on the pill`);
    assert.equal(await tab.$eval(pill('topics-scope', 'walks'), (input) => [input.labels[0].textContent.trim(), input.closest('fieldset').querySelector('legend').textContent].join(' / ')), 'Walks / Topic', `${name}: named by its pill, grouped by its legend`);
    await tab.keyboard.press('Space');
    assert.equal((await shown(tab, 'topics-scope')).length, 5, name);
    await close();
  }
});

test('the form submits as an ordinary GET form to the site\'s own page, with the search and every checked value', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const { tab, close } = await open(browser);
    await tab.check(pill('both-scope', 'notes'));
    await tab.check(pill('both-scope', 'tools'));
    await tab.fill('#both-scope input[type="search"]', 'bench');
    const [request] = await Promise.all([tab.waitForRequest((r) => r.url().startsWith('https://fixture.test/search/')), tab.press('#both-scope input[type="search"]', 'Enter')]);
    const query = new URL(request.url()).searchParams;
    assert.equal(request.method(), 'GET', name);
    assert.deepEqual(query.getAll('topics'), ['notes', 'tools'], name);
    assert.equal(query.get('q'), 'bench', name);
    await close();
  }
});

test('nothing scrolls sideways or clips, on a phone and a wide window, at the default and a large text size', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const width of [390, 1440]) for (const text of [16, 24]) {
    const { tab, close } = await open(browser, { width, text });
    const read = await tab.evaluate(() => ({
      sideways: document.scrollingElement.scrollWidth > innerWidth,
      clipped: [...document.querySelectorAll('.kz-pill, .kz-visitor-filter-panel')].filter((element) => element.scrollWidth > element.clientWidth + 1).length,
    }));
    assert.deepEqual(read, { sideways: false, clipped: 0 }, `${name} at ${width} and ${text}px text`);
    await close();
  }
});
