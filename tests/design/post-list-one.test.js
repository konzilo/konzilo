// A post list that asked for one post, or asked for more and found one: in `cards` and `featured` its teaser stands across
// the list's width, its picture at the start edge and its words beside it, and stacks as a card where the list is too
// narrow for the two; a lone teaser on the last of several pages keeps its column. Laid out without script.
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

const post = (linked) => ({ entry: { id: 'courtyard', data: { title: 'From paving to planting', excerpt: 'How one shared courtyard became a garden for everyone around it.', eyebrow: 'Case study', image: { src: picture(800, 450), alt: 'Raised beds' } } }, url: linked ? '/gardens/courtyard/' : null });
const quotation = '> We stop to see what has grown.\n>\n> <cite>A. Gardener, resident</cite>';
const section = (presentation, columns) => `:::section${columns ? '{body="columns"}' : ''}\n\n## From the journal\n\n::post-list{type="article" number="1" presentation="${presentation}"}${columns ? `\n\n${quotation}` : ''}\n\n:::`;

// A list of one post, drawn by its presentation in a section across a band or beside a quotation, as the core hands it:
// `asked` for one of four, `found` one where it asked for three, or `paged`, the last post of seven on the third page.
const LISTS = {
  asked: { list: { number: 1, total: 4 } },
  found: { list: { number: 3, total: 1 } },
  paged: { list: { number: 3, total: 7 }, pager: { label: 'Pages', items: [1, 2, 3].map((number) => ({ number, url: `/${number}/`, label: `Page ${number}`, current: number === 3 })), previous: { url: '/2/', label: 'Previous' }, next: null } },
};
async function fixture({ presentation = 'cards', shows = 'asked', linked = true, columns = false }) {
  const list = await presentationHtml(presentation, { posts: [post(linked)], options: {}, ...LISTS[shows] }, pageContext({ design, title: 'Journal' }));
  return renderMarkdown(section(presentation, columns), { design }).replace(/<div class="test-post-list"[^>]*><\/div>/, list);
}
async function open(browser, { width = 1440, dir = 'ltr', ...options } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, javaScriptEnabled: false });
  const tab = await context.newPage();
  await tab.setContent(`<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="light"><head><style>${styles}</style></head><body data-konzilo-surface="page"><main>${await fixture(options)}</main></body></html>`);
  tab.on('close', () => context.close().catch(() => {}));
  return tab;
}
const geometry = (tab) => tab.evaluate(() => {
  const box = (element) => { const { x, y, width, height, right, bottom } = element.getBoundingClientRect(); return { x, y, width, height, right, bottom }; };
  const list = document.querySelector('.kz-post-list'), card = list.querySelector('.kz-card');
  const probe = list.appendChild(document.createElement('div'));
  probe.style.inlineSize = 'var(--kz-space-column-gap)';
  const gap = probe.getBoundingClientRect().width;
  probe.remove();
  const words = card.querySelector('.kz-card-body') ?? card.querySelector('.kz-card-heading');
  return {
    list: box(list), card: box(card), picture: box(card.querySelector('.kz-card-picture')), words: box(words), gap,
    frame: parseFloat(getComputedStyle(card).borderInlineStartWidth),
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
});
const near = (one, other, words, by = 1.5) => assert.ok(Math.abs(one - other) <= by, `${words}: ${one} and ${other}`);

test('a list that asked for one post, or found one, draws its teaser across its row in cards and featured, its picture at the start edge beside its words', { timeout: 180000 }, async () => {
  for (const [name, browser] of browsers) for (const presentation of ['cards', 'featured']) for (const options of [{}, { dir: 'rtl' }, { linked: false }, { width: 1024 }, { shows: 'found' }]) {
    const tab = await open(browser, { presentation, ...options }), found = await geometry(tab), label = `${name}: ${presentation} ${JSON.stringify(options)}`;
    near(found.card.width, found.list.width, `${label}: the card fills the list`);
    // Its picture half the list less half the column gap, within the card's frame, cropped to 16:9 of its width.
    near(found.picture.width, (found.list.width - found.gap) / 2 - found.frame, `${label}: the picture takes half`);
    near(found.picture.height, found.picture.width * 9 / 16, `${label}: 16:9`);
    near(found.picture.y, found.card.y + found.frame, `${label}: the picture at the card's top`);
    if (options.dir === 'rtl') {
      near(found.picture.right, found.card.right - found.frame, `${label}: the picture at the start edge`);
      assert.ok(found.words.right <= found.picture.x - found.gap + 1.5, `${label}: the words beside the picture, a column gap from it`);
    } else {
      near(found.picture.x, found.card.x + found.frame, `${label}: the picture at the start edge`);
      assert.ok(found.words.x >= found.picture.right + found.gap - 1.5, `${label}: the words beside the picture, a column gap from it`);
    }
    assert.ok(found.words.y >= found.card.y && found.words.bottom <= found.card.bottom, `${label}: the words within the card`);
    assert.equal(found.overflow, 0, label);
    await tab.close();
  }
});

test('on a window too narrow for the two side by side, and beside a quotation, the teaser of a list that asked for one post, or found one, stacks as a card', { timeout: 180000 }, async () => {
  for (const [name, browser] of browsers) for (const presentation of ['cards', 'featured']) for (const options of [{ width: 390 }, { width: 600 }, { columns: true }, { columns: true, shows: 'found' }]) {
    const tab = await open(browser, { presentation, ...options }), found = await geometry(tab), label = `${name}: ${presentation} ${JSON.stringify(options)}`;
    near(found.card.width, found.list.width, `${label}: the card fills the list`);
    near(found.picture.width, found.card.width - 2 * found.frame, `${label}: the picture as wide as the card`);
    assert.ok(found.words.y >= found.picture.bottom, `${label}: the words under the picture`);
    assert.equal(found.overflow, 0, label);
    await tab.close();
  }
});

test('the last of several pages that shows one post keeps its lone teaser in its column, as the pages before it', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await open(browser, { presentation: 'cards', shows: 'paged' }), found = await geometry(tab);
    near(found.card.width, (found.list.width - 2 * found.gap) / 3, `${name}: a third of the row`, 2);
    assert.ok(found.words.y >= found.picture.bottom, `${name}: its words under its picture`);
    await tab.close();
  }
});
