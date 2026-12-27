// A table's title and its note: its caption, the table's title, always above it, and a note, such as the source of its
// figures, under it, the `figcaption` of the `figure` the core writes round a table with a note.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { render } from '../lib/astro-component.js';
import { renderMarkdown } from '../lib/design.js';
import { designWith } from './lib/designs.js';
import { inEngines } from './lib/engines.js';

const browsers = inEngines();
// The small type set apart from body text in weight and features, as a design may set it, so that a note drawn in body
// type shows.
const styles = designStyles(designWith({ values: { '--kz-type-small-weight': '600', '--kz-type-small-features': '"smcp"' } }));
let figure;
before(async () => {
  figure = await render('components/Figure', { src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', alt: 'A dot', caption: 'A dot' });
}, { timeout: 120000 });

// A table as the core writes one (content-format.md, Tables): with a caption and a note, with a note alone and
// with a caption alone; and a wide one with a note, whose box scrolls.
const ROWS = '<thead><tr><th>Plan</th><th data-align="end">Price</th></tr></thead><tbody><tr><td>Small</td><td data-align="end">10</td></tr><tr><td>Large</td><td data-align="end">30</td></tr></tbody>';
const WIDE = `<thead><tr>${Array.from({ length: 12 }, (_, at) => `<th>Column ${at + 1}</th>`).join('')}</tr></thead><tbody><tr>${Array.from({ length: 12 }, (_, at) => `<td>${at}</td>`).join('')}</tr></tbody>`;
const NOTE = 'Source: <a href="https://example.com/prices">the price list</a>, 2026';
const core = (id, { caption = 'The prices', note = NOTE, rows = ROWS } = {}) => {
  const box = `<div class="kz-table"><table id="${id}">${caption ? `<caption>${caption}</caption>` : ''}${rows}</table></div>`;
  return note ? `<figure class="kz-table-figure">${box}<figcaption>${note}</figcaption></figure>` : box;
};
const TABLES = { both: core('both'), note: core('note', { caption: '' }), caption: core('caption', { note: '' }), wide: core('wide', { rows: WIDE }) };
// Each in each part a table may stand in, as the core renders a body: body text, a fact box, a tab, a card and an answer.
const MARKER = '| A | B |\n| --- | --- |\n| 1 | 2 |';
const PARTS = Object.fromEntries(Object.entries({
  'body text': `Before.\n\n${MARKER}\n\nAfter.`,
  'fact box': `:::aside\n\nBefore.\n\n${MARKER}\n\nAfter.\n\n:::`,
  tab: `:::tabs\n\n### Small\n\nBefore.\n\n${MARKER}\n\nAfter.\n\n### Large\n\nWords.\n\n:::`,
  card: `:::cards\n\n### A card\n\nBefore.\n\n${MARKER}\n\nAfter.\n\n:::`,
  answer: `:::accordion{first="open"}\n\n### What does it cost?\n\nBefore.\n\n${MARKER}\n\nAfter.\n\n### How long?\n\nWords.\n\n:::`,
}).map(([part, markdown], at) => {
  const html = renderMarkdown(markdown);
  // Each copy's details named apart, so that opening one closes none in another.
  return [part, (table, copy) => `<div class="kz-body-text">${html.replace(/="(accordion|tabs|choice)-(\d+)"/g, `="$1-$2-${at}-${copy}"`).replace(/<div class="kz-table"><table>[^]*?<\/table><\/div>/, () => table)}</div>`];
}));

async function open(browser, body, { dir = 'ltr', width = 1024 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, javaScriptEnabled: false });
  const tab = await context.newPage();
  await tab.setContent(`<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="light"><head><style>${styles}</style></head><body data-konzilo-surface="page"><main style="inline-size: min(100% - 2rem, 40rem); margin-inline: auto">${body}</main></body></html>`);
  tab.on('close', () => context.close().catch(() => {}));
  return tab;
}

// Each table's caption, rows, box and note, and the look of its note, its link's and an image's caption's beside it.
const measure = (tab) => tab.evaluate(() => {
  const box = (node) => {
    if (!node) return null;
    const range = document.createRange();
    range.selectNodeContents(node);
    const { top, bottom, left, right } = range.getBoundingClientRect();
    return { top, bottom, left, right };
  };
  const look = (node) => node && (({ color, fontSize, lineHeight, textAlign, fontFamily, fontWeight, fontFeatureSettings, fontStretch, fontVariationSettings }) => ({ color, fontSize, lineHeight, textAlign, fontFamily, fontWeight, fontFeatureSettings, fontStretch, fontVariationSettings }))(getComputedStyle(node));
  return [...document.querySelectorAll('[data-at]')].map((holder) => {
    const table = holder.querySelector('table');
    const scroller = table.closest('.kz-table');
    const note = holder.querySelector('figcaption');
    const rows = [...table.querySelectorAll('tr')].map((row) => row.getBoundingClientRect());
    const own = scroller.getBoundingClientRect();
    return {
      at: holder.dataset.at, caption: box(table.querySelector('caption')), note: box(note), noteLook: look(note),
      link: note?.querySelector('a') && getComputedStyle(note.querySelector('a')).color,
      rows: { top: Math.min(...rows.map((row) => row.top)), bottom: Math.max(...rows.map((row) => row.bottom)) },
      // Its edges inside its padding, which a box that reaches across its part's padding has: where its table
      // starts at rest.
      scroller: { bottom: own.bottom, left: own.left + Number.parseFloat(getComputedStyle(scroller).paddingLeft), right: own.right - Number.parseFloat(getComputedStyle(scroller).paddingRight), wide: scroller.scrollWidth > scroller.clientWidth + 1 },
      gap: note ? box(note).top - own.bottom : null,
      figure: note && (({ marginInlineStart, marginInlineEnd }) => ({ marginInlineStart, marginInlineEnd }))(getComputedStyle(note.parentElement)),
    };
  });
});
// An image's figure in body text, and the Figure component, for the look and the space a note takes after them.
const figureLooks = (tab) => tab.evaluate(() => Object.fromEntries(['#image', '.kz-figure'].map((selector) => {
  const caption = document.querySelector(`${selector} figcaption`);
  const { color, fontSize, lineHeight, fontFamily, fontWeight, fontFeatureSettings, fontStretch, fontVariationSettings } = getComputedStyle(caption);
  const range = document.createRange();
  range.selectNodeContents(caption);
  return [selector, { color, fontSize, lineHeight, type: { fontFamily, fontWeight, fontFeatureSettings, fontStretch, fontVariationSettings }, gap: range.getBoundingClientRect().top - caption.previousElementSibling.getBoundingClientRect().bottom, link: getComputedStyle(caption.querySelector('a') ?? caption).color }];
})));
const near = (one, other, words, by = 1) => assert.ok(Math.abs(one - other) <= by, `${words}: ${one} and ${other}`);

test('a table\'s caption stands above it and its note under it, in body text and in every part', { timeout: 240000 }, async () => {
  const body = Object.entries(PARTS).map(([part, wrap]) => Object.entries(TABLES).map(([kind, table]) => `<div data-at="${part}: ${kind}">${wrap(table.replaceAll(/id="(\w+)"/g, `id="$1-${part.replace(' ', '-')}"`), kind)}</div>`).join('')).join('')
    + `<div class="kz-body-text"><figure id="image"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="A dot" width="40" height="40"><figcaption>A dot, from <a href="https://example.com">the dots</a></figcaption></figure></div>${figure}`;
  for (const [name, browser] of browsers) for (const dir of ['ltr', 'rtl']) {
    const tab = await open(browser, body, { dir });
    const [found, images] = [await measure(tab), await figureLooks(tab)];
    assert.equal(found.length, Object.keys(PARTS).length * Object.keys(TABLES).length, `${name}: every table measured`);
    for (const one of found) {
      const label = `${name} ${dir}, ${one.at}`;
      if (one.caption) assert.ok(one.caption.bottom <= one.rows.top, `${label}: the caption above the rows`);
      if (one.at.endsWith('caption')) {
        assert.equal(one.note, null, `${label}: no note`);
        continue;
      }
      // The note under the box, as far under it as an image's caption under its image, in its caption's look.
      assert.ok(one.note.top >= one.scroller.bottom, `${label}: the note under the box`);
      assert.ok(one.gap > 4, `${label}: the note a gap under the box, ${one.gap}`);
      near(one.gap, images['#image'].gap, `${label}: the space between the box and its note as between an image and its caption`);
      for (const key of ['color', 'fontSize', 'lineHeight']) assert.equal(one.noteLook[key], images['#image'][key], `${label}: the note's ${key} as an image's caption's`);
      // The whole of the small type, its weight and features too, as a Figure's caption, where the small role is not
      // the body's.
      for (const key of Object.keys(images['.kz-figure'].type)) assert.equal(one.noteLook[key], images['.kz-figure'].type[key], `${label}: the note's ${key} as a Figure's caption's`);
      assert.equal(one.noteLook.textAlign, 'start', `${label}: the note at the start`);
      if (one.link) assert.equal(one.link, images['#image'].link, `${label}: a link in the note as one in a caption`);
      assert.deepEqual(one.figure, { marginInlineStart: '0px', marginInlineEnd: '0px' }, `${label}: the figure no wider than its column`);
      // At the start edge of the box.
      if (dir === 'rtl') near(one.note.right, one.scroller.right, `${label}: the note at the start edge`);
      else near(one.note.left, one.scroller.left, `${label}: the note at the start edge`);
    }
    // The Figure component's caption has the same look.
    assert.deepEqual([images['.kz-figure'].color, images['.kz-figure'].fontSize], [images['#image'].color, images['#image'].fontSize], `${name}: the Figure's caption as an image's`);
    assert.deepEqual(images['#image'].type, images['.kz-figure'].type, `${name}: an image's caption in the whole of the small type, as the Figure's`);
    assert.equal(images['.kz-figure'].type.fontWeight, '600', `${name}: the small role's own weight`);
    await tab.close();
  }
});

test('a wide table with a note scrolls in its box while its note stays put under it', { timeout: 180000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await open(browser, `<div data-at="wide">${PARTS['body text'](TABLES.wide, 'wide')}</div>`, { width: 390 });
    const [before] = await measure(tab);
    assert.ok(before.scroller.wide, `${name}: the box scrolls`);
    await tab.evaluate(() => { document.querySelector('.kz-table').scrollLeft = 200; });
    const [after] = await measure(tab);
    assert.deepEqual(after.note, before.note, `${name}: the note stays put`);
    assert.ok(after.note.right <= 390, `${name}: within the window`);
    assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth), 390, `${name}: the page does not scroll`);
    await tab.close();
  }
});

test('in print a table\'s note stays whole and with the table\'s end', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await open(browser, PARTS['body text'](TABLES.both, 'print'));
    await tab.emulateMedia({ media: 'print' });
    const notes = await tab.evaluate(() => [...document.querySelectorAll('figcaption')].map((note) => (({ breakBefore, breakInside }) => ({ breakBefore, breakInside }))(getComputedStyle(note))));
    assert.deepEqual(notes, [{ breakBefore: 'avoid', breakInside: 'avoid' }], name);
    await tab.close();
  }
});
