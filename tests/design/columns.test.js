// A section whose body stands in two columns: a post list beside a quotation, laid out without script. Ordinary lists keep
// their columns; a paired body's lone teaser fills its half.
import test from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { inEngines } from './lib/engines.js';
import { pageContext } from '../../src/design/render/context.js';
import { presentationHtml } from '../../src/design/render/teasers.js';
import { renderMarkdown, testDesign } from '../lib/design.js';
import { picture } from './lib/designs.js';

const browsers = inEngines();
const design = testDesign();
const styles = designStyles(design);

const quotation = '> We used to walk straight through the courtyard. Now we stop to see what has grown.\n>\n> <cite>A. Gardener, resident and volunteer</cite>';
const list = '::post-list{type="article" number="1" presentation="cards"}';
const markdown = (reverse = false, paired = true) => `:::section{anchor="courtyard" surface="raised"${paired ? ' body="columns"' : ''}}\n\n## A courtyard made for growing\n\n${reverse ? `${quotation}\n\n${list}` : `${list}\n\n${quotation}`}\n\n:::`;
const post = (index) => ({ entry: { id: `garden-${index}`, data: { title: 'From paving to planting', excerpt: 'How one shared courtyard became a garden for everyone around it.', eyebrow: 'Case study', image: { src: picture(800, 450), alt: 'Raised beds in a sheltered courtyard' } } }, url: `/gardens/${index}/` });
const pager = { label: 'Pages', items: [{ number: 1, url: '/', label: 'Page 1', current: true }, { number: 2, url: '/page/2/', label: 'Page 2', current: false }], next: { url: '/page/2/', label: 'Next page' } };
// The last of two pages, whose lone teaser goes on with the series of the page before it.
const last = { label: 'Pages', items: [{ number: 1, url: '/', label: 'Page 1', current: false }, { number: 2, url: '/page/2/', label: 'Page 2', current: true }], previous: { url: '/', label: 'Previous page' }, next: null };

async function fixture({ reverse = false, paired = true, count = 1, pages = false, lastPage = false } = {}) {
  const posts = await presentationHtml('cards', { posts: Array.from({ length: count }, (_, index) => post(index)), options: {}, empty: 'No case studies yet.', pager: lastPage ? last : pages ? pager : undefined }, pageContext({ design, title: 'Shared gardens' }));
  return renderMarkdown(markdown(reverse, paired), { design }).replace(/<div class="test-post-list"[^>]*><\/div>/, posts);
}
async function open(browser, { width = 1440, root = 16, mode = 'light', dir = 'ltr', ...options } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, javaScriptEnabled: false });
  const tab = await context.newPage();
  await tab.setContent(`<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="${mode}" style="font-size:${root}px"><head><style>${styles}</style></head><body data-konzilo-surface="page"><main>${await fixture(options)}</main></body></html>`);
  tab.on('close', () => context.close().catch(() => {}));
  return tab;
}
const geometry = (tab) => tab.evaluate(() => {
  const body = document.querySelector('.kz-section-body'), head = document.querySelector('.kz-section-head');
  const box = (element) => { const { x, y, width, height, right, bottom } = element.getBoundingClientRect(); return { x, y, width, height, right, bottom }; };
  const first = body.firstElementChild, second = body.lastElementChild;
  const source = body.querySelector('cite'), quote = body.querySelector('blockquote'), card = body.querySelector('.kz-card');
  const probe = body.appendChild(document.createElement('div'));
  probe.style.inlineSize = 'var(--kz-space-column-gap)';
  const gap = probe.getBoundingClientRect().width;
  probe.remove();
  return {
    body: box(body), head: box(head), first: box(first), second: box(second), list: box(body.querySelector('.kz-post-list')),
    quote: box(quote), source: box(source), card: card ? box(card) : null, gap,
    align: getComputedStyle(head).textAlign,
    sourceSize: parseFloat(getComputedStyle(source).fontSize), quoteSize: parseFloat(getComputedStyle(quote).fontSize),
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    order: [...body.children].map((element) => element.tagName),
  };
});
const near = (one, other, words) => assert.ok(Math.abs(one - other) < 1.5, `${words}: ${one} and ${other}`);

test('a paired body has two equal columns under a start-aligned head, and stacks with narrow windows or larger text', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const options of [
    { width: 1440, beside: true },
    { width: 390, beside: false },
    { width: 768, root: 24, beside: false },
    { width: 1440, dir: 'rtl', beside: true },
    { width: 390, mode: 'dark', beside: false },
    { width: 1440, mode: 'dark', reverse: true, beside: true },
  ]) {
    const tab = await open(browser, options), found = await geometry(tab), label = `${name}: ${JSON.stringify(options)}`;
    assert.equal(found.align, 'start', label);
    assert.ok(found.head.bottom <= found.body.y, `${label}: the head stands above both`);
    near(found.head.x, found.body.x, `${label}: head and body share the start edge`);
    near(found.card.width, found.list.width, `${label}: the lone card fills its column`);
    assert.deepEqual(found.order, options.reverse ? ['BLOCKQUOTE', 'DIV'] : ['DIV', 'BLOCKQUOTE'], label);
    near(found.first.width, found.second.width, `${label}: equal widths`);
    if (options.beside) {
      near(found.first.y + found.first.height / 2, found.second.y + found.second.height / 2, `${label}: centred vertically`);
      near(options.dir === 'rtl' ? found.first.x - found.second.right : found.second.x - found.first.right, found.gap, `${label}: column gap`);
    } else {
      near(found.first.width, found.body.width, `${label}: full width`);
      near(found.second.y - found.first.bottom, found.gap, `${label}: stacked at the column gap`);
    }
    assert.ok(found.sourceSize < found.quoteSize && found.source.bottom <= found.quote.bottom + 1, `${label}: the source fits under the quotation`);
    assert.equal(found.overflow, 0, label);
    await tab.close();
  }
});

test('the list keeps several teasers, its pager and its empty text in its own column', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const width of [390, 1440]) for (const count of [0, 2, 4]) {
    const tab = await open(browser, { width, count, pages: count > 0 }), found = await geometry(tab);
    assert.equal(await tab.locator('.kz-post-list .kz-card').count(), count, `${name}: ${count} cards at ${width}`);
    if (count === 0) assert.equal(await tab.locator('.kz-post-list').textContent(), 'No case studies yet.');
    else assert.equal(await tab.locator('.kz-post-list > .kz-pager').count(), 1);
    assert.equal(found.overflow, 0, `${name}: ${count} cards at ${width} fit`);
    if (width === 1440) near(found.first.width, found.second.width, `${name}: ${count} cards still take half the body`);
    else assert.ok(found.second.y >= found.first.bottom, `${name}: ${count} cards stack before their quotation`);
    await tab.close();
  }
});

test('an ordinary section keeps its list above the quotation, and the lone teaser on the last of several pages at the series width', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await open(browser, { paired: false, lastPage: true }), found = await geometry(tab);
    assert.ok(found.second.y >= found.first.bottom, `${name}: ordinary blocks stay stacked`);
    assert.ok(found.card.width < found.list.width / 2, `${name}: an ordinary lone teaser keeps its existing column`);
    assert.equal(await tab.locator('[data-konzilo-body]').count(), 0);
    await tab.close();
  }
});
