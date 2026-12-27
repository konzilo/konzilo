// A table that scrolls inside a frame: its box reaches the frame's inner edges and carries the frame's inline padding
// along, so that scrolled to the start its first cell starts where the frame's content does, scrolled to the end its last
// cell ends there, and in between the table slides under both edges of the frame. A table that fits stands where it did.
// A shade at an edge shows while there is more to scroll that way, and only then, on every table that scrolls, on the
// frame's own ground. Cells take their inline padding from the design, with none on the outer side of the first and last
// columns. In Chromium, Firefox and WebKit, left to right and right to left.
import test from 'node:test';
import assert from 'node:assert/strict';
import { transform } from 'lightningcss';
import { designStyles } from '../../src/design/draw.js';
import { render } from '../lib/astro-component.js';
import { renderMarkdown, testDesign } from '../lib/design.js';
import { inEngines } from './lib/engines.js';
import { decodePng } from './lib/ink.js';

// A rank, a holder, a number of shares and a share in per cent, too wide for a phone's frame; and a table of two
// short columns that fits anywhere.
const NBSP = ' ';
const WIDE = {
  head: ['#', 'Holder', 'Shares', 'Share of capital and votes'],
  rows: [
    ['1', 'A foundation with a rather long name', `1${NBSP}637${NBSP}008`, `27.4${NBSP}%`],
    ['2', 'A pension insurance company', `489${NBSP}451`, `8.2${NBSP}%`],
    ['3', 'Another holder', `247${NBSP}551`, `4.1${NBSP}%`],
  ],
  numeric: [2, 3],
};
// The same with two columns more, which overflows by more than the covers are wide in every form, a bare table too.
const WIDER = { head: [...WIDE.head, 'Votes', 'Since'], rows: WIDE.rows.map((row, at) => [...row, `${12 + at}${NBSP}000`, String(1990 + at)]), numeric: [2, 3, 4, 5] };
const NARROW = { head: ['Plan', 'Price'], rows: [['Small', '10'], ['Large', '30']], numeric: [1] };
const cellsOf = ({ head, rows, numeric }) => `<thead><tr>${head.map((cell, at) => `<th${numeric.includes(at) ? ' data-align="end"' : ''}>${cell}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell, at) => `<td${numeric.includes(at) ? ' data-align="end"' : ''}>${cell}</td>`).join('')}</tr>`).join('')}</tbody>`;
const tableOf = (table, id) => `<table id="${id}"><caption>Holders</caption>${cellsOf(table)}</table>`;

// Each form a table takes: the core's box, alone and in its figure with a note, and a bare table in body text, its own
// box. Each given an id on its table.
const FORMS = {
  core: (table, id) => `<div class="kz-table">${tableOf(table, id)}</div>`,
  'core with a note': (table, id) => `<figure class="kz-table-figure"><div class="kz-table">${tableOf(table, id)}</div><figcaption>Source: the register</figcaption></figure>`,
  bare: (table, id) => tableOf(table, id),
};

// Every framed part that can hold a table, each marked `data-frame`, the table where `TABLE` stands. The parts the core
// draws come from a body as it renders one; the rest are the components.
const TABLE = '<!--table-->';
const MARKER = '| A | B |\n| --- | --- |\n| 1 | 2 |';
const fromBody = (markdown, frame) => (copy) => renderMarkdown(markdown)
  .replace(/="(accordion|tabs|choice)-(\d+)"/g, `="$1-$2-${copy}"`)
  .replace(/<details class="kz-choice-item"/, '$& open')
  .replace(frame, '$& data-frame')
  .replace(/<div class="kz-table"><table>[^]*?<\/table><\/div>/, TABLE);
const FRAMES = {
  'fact box': fromBody(`:::aside\n\nBefore.\n\n${MARKER}\n\nAfter.\n\n:::`, /<aside class="kz-fact-box"/),
  "choice's panel": fromBody(`:::choice\n\n### Yes\n\nBefore.\n\n${MARKER}\n\nAfter.\n\n### No\n\nWords.\n\n:::`, /<div class="kz-choice-panel"/),
  "question's answer": fromBody(`:::accordion{first="open"}\n\n### What does it cost?\n\nBefore.\n\n${MARKER}\n\nAfter.\n\n:::`, /<div class="kz-body-text kz-accordion-content"/),
  callout: async () => (await render('components/Callout', { heading: 'Note' }, { default: `<p>Before.</p>${TABLE}<p>After.</p>` })).replace('<div class="kz-callout"', '$& data-frame'),
  'aside block on a Surface': async () => (await render('components/AsideBlock', { heading: 'Facts', surface: 'tint' }, { default: `<p>Before.</p>${TABLE}<p>After.</p>` })).replace('<aside class="kz-aside-block"', '$& data-frame'),
  "accordion's answer": fromBody(`:::accordion{first="open"}\n\n### More\n\nBefore.\n\n${MARKER}\n\nAfter.\n\n:::`, /<div class="kz-body-text kz-accordion-content"/),
  'card on a Surface': async () => `<article class="kz-card" data-konzilo-surface="raised" data-frame><h3 class="kz-card-heading">A card</h3>${TABLE}</article>`,
};

const browsers = inEngines();
const styles = designStyles(testDesign());

async function open(browser, body, { width = 390, height = 844, dir = 'ltr', print = false, mode = 'light', extra = '' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, javaScriptEnabled: false });
  const tab = await context.newPage();
  if (print) await tab.emulateMedia({ media: 'print' });
  await tab.setContent(`<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="${mode}"><head><style>${styles}${extra}</style></head><body data-konzilo-surface="page"><main style="inline-size: min(100% - 2rem, 40rem); margin-inline: auto">${body}</main></body></html>`);
  tab.on('close', () => context.close().catch(() => {}));
  return tab;
}

// Where a table's box, its frame and the table's ends stand, as distances along the line from the page's start edge,
// so that the same numbers hold right to left: at rest, scrolled fully to the start, and scrolled fully to the end.
const geometry = (tab, id) => tab.evaluate((id) => {
  const table = document.getElementById(id);
  const box = table.closest('.kz-table') ?? table;
  const frame = table.closest('[data-frame]');
  const rtl = getComputedStyle(box).direction === 'rtl';
  const along = (rect) => (rtl ? { start: innerWidth - rect.right, end: innerWidth - rect.left } : { start: rect.left, end: rect.right });
  const px = (element, property, pseudo) => parseFloat(getComputedStyle(element, pseudo)[property]) || 0;
  const f = along(frame.getBoundingClientRect());
  // A question's answer is set off by the accent's rule, which stands in its padding: that rule is its edge.
  const rule = getComputedStyle(frame, '::before').content !== 'none' && frame.matches('[data-konzilo-all-questions] .kz-accordion-content');
  const inner = {
    start: f.start + px(frame, 'borderInlineStartWidth') + (rule ? px(frame, 'insetInlineStart', '::before') + px(frame, 'inlineSize', '::before') : 0),
    end: f.end - px(frame, 'borderInlineEndWidth'),
  };
  const content = { start: f.start + px(frame, 'borderInlineStartWidth') + px(frame, 'paddingInlineStart'), end: f.end - px(frame, 'borderInlineEndWidth') - px(frame, 'paddingInlineEnd') };
  const cells = table.querySelectorAll('tbody tr:first-child > *');
  const text = (cell) => { const range = document.createRange(); range.selectNodeContents(cell); return along(range.getBoundingClientRect()); };
  box.scrollLeft = 0;
  const atStart = { first: along(cells[0].getBoundingClientRect()).start, text: text(cells[0]).start };
  box.scrollLeft = rtl ? -box.scrollWidth : box.scrollWidth;
  const atEnd = { last: along(cells[cells.length - 1].getBoundingClientRect()).end };
  box.scrollLeft = 0;
  const note = box.parentElement.querySelector(':scope > figcaption');
  return { overflow: box.scrollWidth - box.clientWidth, box: along(box.getBoundingClientRect()), inner, content, atStart, atEnd, note: note && text(note).start };
}, id);

const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= 1, `${label}: ${actual} where ${expected} was wanted`);

async function page(browser, options) {
  const parts = [];
  const ids = [];
  for (const [frame, holder] of Object.entries(FRAMES)) for (const [form, draw] of Object.entries(FORMS)) for (const [kind, table] of [['wide', WIDE], ['narrow', NARROW]]) {
    const id = `t${ids.length}`;
    ids.push({ id, frame, form, kind });
    parts.push(`<div class="kz-body-text">${(await holder(id)).replace(TABLE, draw(table, id))}</div>`);
  }
  return { tab: await open(browser, parts.join(''), options), ids };
}

test('at a phone\'s width a table that scrolls in a frame reaches the frame\'s inner edges and scrolls its padding along, in every frame and every form, left to right and right to left', { timeout: 300000 }, async () => {
  for (const [name, browser] of browsers) for (const dir of ['ltr', 'rtl']) {
    const { tab, ids } = await page(browser, { dir });
    for (const { id, frame, form, kind } of ids.filter((one) => one.kind === 'wide')) {
      const label = `${name} ${dir}, ${form} in a ${frame}`;
      const at = await geometry(tab, id);
      assert.ok(at.overflow > 0, `${label}: the wide table scrolls`);
      near(at.box.start, at.inner.start, `${label}: its box starts at the frame's inner edge`);
      near(at.box.end, at.inner.end, `${label}: its box ends at the frame's inner edge`);
      near(at.atStart.first, at.content.start, `${label}: scrolled to the start, its first cell starts where the frame's content does`);
      near(at.atEnd.last, at.content.end, `${label}: scrolled to the end, its last cell ends where the frame's content does`);
      if (at.note !== null) near(at.note, at.content.start, `${label}: its note stands where the frame's content starts`);
    }
    await tab.close();
  }
});

test('a table that fits stands where it did: it does not scroll, and its first cell\'s text starts at the frame\'s content edge', { timeout: 300000 }, async () => {
  for (const [name, browser] of browsers) for (const dir of ['ltr', 'rtl']) {
    const { tab, ids } = await page(browser, { dir });
    for (const { id, frame, form } of ids.filter((one) => one.kind === 'narrow')) {
      const label = `${name} ${dir}, ${form} in a ${frame}`;
      const at = await geometry(tab, id);
      assert.equal(at.overflow, 0, `${label}: the narrow table does not scroll`);
      near(at.atStart.text, at.content.start, `${label}: its first cell's text starts at the frame's content edge`);
    }
    await tab.close();
  }
});

test('a box that stands inside a column within a frame does not reach', { timeout: 120000 }, async () => {
  const inner = `<aside class="kz-fact-box" data-konzilo-surface="tint"><ul><li id="item">${FORMS.core(WIDE, 'listed')}</li></ul></aside>`;
  for (const [name, browser] of browsers) {
    const tab = await open(browser, `<div class="kz-body-text">${inner}</div>`);
    const found = await tab.evaluate(() => {
      const item = document.getElementById('item').getBoundingClientRect();
      const listed = document.getElementById('listed').parentElement.getBoundingClientRect();
      return { item: [item.left, item.right], listed: [listed.left, listed.right] };
    });
    near(found.listed[0], found.item[0], `${name}: the box in a list item starts with the item`);
    near(found.listed[1], found.item[1], `${name}: the box in a list item ends with the item`);
    await tab.close();
  }
});

// The middle colour of a column of pixels one pixel wide, `inset` pixels inside an edge of an element: what most of
// that column shows, so a glyph or a rule that crosses it does not count.
async function edgeColour(tab, selector, side, inset = 1) {
  const rect = await tab.evaluate((selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, height: r.height }; }, selector);
  const x = Math.round(side === 'left' ? rect.left + inset : rect.right - inset - 1);
  const { height, channels, pixels } = decodePng(await tab.screenshot({ clip: { x, y: Math.round(rect.top), width: 1, height: Math.floor(rect.height) } }));
  const colours = Array.from({ length: height }, (_, y) => [0, 1, 2].map((c) => pixels[y * channels + c]));
  colours.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
  return colours[Math.floor(height / 2)];
}
const groundOf = (tab, selector) => tab.evaluate((selector) => {
  let element = document.querySelector(selector);
  while (getComputedStyle(element).backgroundColor === 'rgba(0, 0, 0, 0)') element = element.parentElement;
  return getComputedStyle(element).backgroundColor.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
}, selector);
const distance = (one, other) => Math.max(...one.map((value, at) => Math.abs(value - other[at])));
// After a little while, so that a scroll timeline has followed.
const scrollTo = (tab, selector, to) => tab.evaluate(([selector, to]) => {
  const box = document.querySelector(selector);
  const rtl = getComputedStyle(box).direction === 'rtl';
  box.scrollLeft = to === 'start' ? 0 : to === 'end' ? (rtl ? -1 : 1) * box.scrollWidth : (rtl ? -1 : 1) * (box.scrollWidth - box.clientWidth) / 2;
}, [selector, to]).then(() => tab.waitForTimeout(100));

test('a shade shows at an edge only while there is more to scroll that way, on the frame\'s own ground, in light and dark mode, on a tinted Surface and on the page, either way of writing', { timeout: 300000 }, async () => {
  const PLACES = {
    'fact box': (form) => `<aside class="kz-fact-box" data-konzilo-surface="tint">${form}</aside>`,
    'body text': (form) => form,
    "accordion's answer": (form) => `<div class="kz-accordion"><details class="kz-accordion-item" open><summary class="kz-accordion-summary">More</summary><div class="kz-body-text kz-accordion-content">${form}</div></details></div>`,
  };
  for (const [name, browser] of browsers) for (const mode of ['light', 'dark']) for (const dir of ['ltr', 'rtl']) for (const [place, holder] of Object.entries(PLACES)) for (const form of ['core', 'bare']) {
    const label = `${name} ${mode} ${dir}, ${form} in ${place}`;
    const body = `<div class="kz-body-text">${holder(FORMS[form](WIDER, 'wide'))}${holder(FORMS[form](NARROW, 'narrow'))}</div>`;
    const tab = await open(browser, body, { dir, mode });
    const port = async (id) => (form === 'bare' ? `#${id}` : await tab.evaluate((id) => {
      const holder = document.getElementById(id).parentElement;
      holder.id = `${id}-box`;
      return `#${id}-box`;
    }, id));
    const [wide, narrow] = [await port('wide'), await port('narrow')];
    const ground = await groundOf(tab, wide);
    const [startSide, endSide] = dir === 'rtl' ? ['right', 'left'] : ['left', 'right'];
    const shade = async (selector, side) => distance(await edgeColour(tab, selector, side), ground);
    // A table that fits: no shade at either edge, and its ground as the frame's.
    assert.ok(await shade(narrow, 'left') <= 2 && await shade(narrow, 'right') <= 2, `${label}: no shade on a table that fits`);
    await scrollTo(tab, wide, 'start');
    assert.ok(await shade(wide, startSide) <= 2, `${label}: at rest, no shade on the start side, and no patch`);
    assert.ok(await shade(wide, endSide) >= 8, `${label}: at rest, a shade on the end side`);
    await scrollTo(tab, wide, 'middle');
    const between = [await shade(wide, startSide), await shade(wide, endSide)];
    assert.ok(between[0] >= 8 && between[1] >= 8, `${label}: in between, a shade on both sides, ${between}`);
    await scrollTo(tab, wide, 'end');
    assert.ok(await shade(wide, endSide) <= 2, `${label}: scrolled to the end, no shade on the end side, and no patch`);
    assert.ok(await shade(wide, startSide) >= 8, `${label}: scrolled to the end, a shade on the start side`);
    await tab.close();
  }
});

// How far a shade reaches in from an edge of an element, in whole pixels: the columns from the edge inwards whose
// middle colour (as `edgeColour` reads it) stands apart from the ground, up to the first that does not. A full shade
// reaches about 0.75rem, one half grown about half that, none 0.
async function shadeReach(tab, selector, side, ground) {
  const rect = await tab.evaluate((selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, height: r.height }; }, selector);
  const span = 24;
  const x = Math.round(side === 'left' ? rect.left : rect.right - span);
  const { width, height, channels, pixels } = decodePng(await tab.screenshot({ clip: { x, y: Math.round(rect.top), width: span, height: Math.floor(rect.height) } }));
  const column = (at) => {
    const colours = Array.from({ length: height }, (_, y) => [0, 1, 2].map((c) => pixels[(y * width + at) * channels + c]));
    colours.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
    return colours[Math.floor(height / 2)];
  };
  let reach = 0;
  for (let step = 0; step < width; step++) {
    if (distance(column(side === 'left' ? step : width - 1 - step), ground) < 3) break;
    reach = step + 1;
  }
  return reach;
}

// The design's styles as a site ships them, minified with Lightning CSS, which writes a shorthand out in its longhands, each with a value of its own.
const shipped = () => transform({ filename: 'design.css', code: Buffer.from(styles), minify: true }).code.toString();

test('as a site ships the styles, a shade grows over the first 2rem of scrolling and fades over the last, and a table that overflows by less still shows one while there is more to scroll', { timeout: 300000 }, async () => {
  const css = shipped();
  const SMALL = 8;
  const body = `<div class="kz-body-text">${FORMS.core(WIDER, 'wide')}<div style="inline-size: 20rem">${FORMS.core(NARROW, 'small').replace('<table id="small"', `<table id="small" style="inline-size: calc(20rem + ${SMALL}px); min-inline-size: calc(20rem + ${SMALL}px); max-inline-size: none"`)}</div></div>`;
  for (const [name, browser] of browsers) for (const dir of ['ltr', 'rtl']) {
    const timeline = name !== 'firefox';
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    const tab = await context.newPage();
    await tab.setContent(`<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="light"><head><style>${css}</style></head><body data-konzilo-surface="page"><main style="inline-size: min(100% - 2rem, 40rem); margin-inline: auto">${body}</main></body></html>`);
    const [wide, small] = await tab.evaluate(() => ['wide', 'small'].map((id) => { const box = document.getElementById(id).parentElement; box.id = `${id}-box`; return { selector: `#${id}-box`, overflow: box.scrollWidth - box.clientWidth }; }));
    assert.ok(wide.overflow > 64, `${name} ${dir}: the wide table overflows by more than twice 2rem, ${wide.overflow}px`);
    assert.ok(Math.abs(small.overflow - SMALL) <= 1, `${name} ${dir}: the small table overflows by ${SMALL}px, ${small.overflow}px`);
    const ground = await groundOf(tab, wide.selector);
    const [startSide, endSide] = dir === 'rtl' ? ['right', 'left'] : ['left', 'right'];
    const at = async ({ selector }, by) => {
      await tab.evaluate(([selector, by]) => {
        const box = document.querySelector(selector);
        const max = box.scrollWidth - box.clientWidth;
        box.scrollLeft = (getComputedStyle(box).direction === 'rtl' ? -1 : 1) * (by === 'end' ? max : by < 0 ? max + by : by);
      }, [selector, by]);
      await tab.waitForTimeout(100);
      return { start: await shadeReach(tab, selector, startSide, ground), end: await shadeReach(tab, selector, endSide, ground) };
    };
    const label = `${name} ${dir}`;
    const full = (reach) => reach >= 9;
    const part = (reach) => reach >= 2 && reach <= 8;
    let found = await at(wide, 0);
    assert.ok(found.start === 0 && full(found.end), `${label}: at rest, no shade on the start side and a full one on the end side, ${JSON.stringify(found)}`);
    if (timeline) {
      found = await at(wide, 16);
      assert.ok(part(found.start) && full(found.end), `${label}: 1rem in, the start side's shade half grown, ${JSON.stringify(found)}`);
      found = await at(wide, -16);
      assert.ok(full(found.start) && part(found.end), `${label}: 1rem from the end, the end side's shade half faded, ${JSON.stringify(found)}`);
    }
    found = await at(wide, Math.round(wide.overflow / 2));
    assert.ok(full(found.start) && full(found.end), `${label}: in between, a full shade on both sides, ${JSON.stringify(found)}`);
    found = await at(wide, 'end');
    assert.ok(full(found.start) && found.end === 0, `${label}: scrolled to the end, a full shade on the start side and none on the end side, ${JSON.stringify(found)}`);
    if (timeline) {
      found = await at(small, 0);
      assert.ok(found.start === 0 && full(found.end), `${label}: a table overflowing by ${SMALL}px, at rest, a full shade on the end side only, ${JSON.stringify(found)}`);
      found = await at(small, SMALL / 2);
      assert.ok(part(found.start) && part(found.end), `${label}: a table overflowing by ${SMALL}px, half way, a shade half grown on both sides, ${JSON.stringify(found)}`);
      found = await at(small, 'end');
      assert.ok(full(found.start) && found.end === 0, `${label}: a table overflowing by ${SMALL}px, scrolled to the end, a full shade on the start side only, ${JSON.stringify(found)}`);
    }
    await context.close();
  }
});

test('cells take their inline padding from the design, the outer columns none on their outer side, except where a cell spans rows at an edge', { timeout: 120000 }, async () => {
  const merged = '<div class="kz-table"><table><thead><tr><th>Group</th><th>Item</th><th data-align="end">Count</th></tr></thead><tbody><tr><th rowspan="2">Fruit</th><td>Apple</td><td data-align="end">3</td></tr><tr><td>Pear</td><td data-align="end">4</td></tr></tbody></table></div>';
  const body = [
    `<div data-case="core">${FORMS.core(WIDE, 'a')}</div>`,
    `<div data-case="bare">${tableOf(WIDE, 'b')}</div>`,
    `<div data-case="merged" data-merged>${merged}</div>`,
  ].join('');
  for (const [name, browser] of browsers) for (const dir of ['ltr', 'rtl']) {
    const tab = await open(browser, `<div class="kz-body-text">${body}</div><p id="probe" style="padding-inline: var(--kz-space-table-cell)"></p>`, { dir, width: 1280 });
    const found = await tab.evaluate(() => {
      const step = parseFloat(getComputedStyle(document.getElementById('probe')).paddingInlineStart);
      return { step, cases: [...document.querySelectorAll('[data-case]')].map((holder) => ({
        name: holder.dataset.case, merged: holder.hasAttribute('data-merged'),
        rows: [...holder.querySelectorAll('tr')].map((row) => [...row.cells].map((cell) => [parseFloat(getComputedStyle(cell).paddingInlineStart), parseFloat(getComputedStyle(cell).paddingInlineEnd)])),
      })) };
    });
    assert.ok(found.step >= 12 && found.step <= 16, `${name}: a cell's padding is ${found.step}px at 1280px`);
    for (const { name: kind, merged, rows } of found.cases) for (const [at, row] of rows.entries()) for (const [column, [start, end]] of row.entries()) {
      const label = `${name} ${dir}, ${kind}, row ${at + 1}, cell ${column + 1}`;
      // A row under a cell that spans rows starts in the second column: its first cell is no outer cell.
      const outerStart = column === 0 && !merged;
      const outerEnd = column === row.length - 1;
      near(start, outerStart ? 0 : found.step, `${label}: its start padding`);
      near(end, outerEnd ? 0 : found.step, `${label}: its end padding`);
    }
    await tab.close();
  }
});

// Every run of a table cell that a line ends inside. A run is what stands between breakable spaces (a no-break space
// joins a figure's groups and its unit), read across inline elements; a line break, a block or an inline block ends it.
// A line may end inside a run only after a hyphen, a dash, a slash, a soft hyphen or a zero-width space.
const brokenRuns = () => {
  const offered = /[-‐–—/­​]/;
  const run = /(?:[^\s​]|[   ])+/g;
  const broken = new Set();
  const collect = (node, glyphs) => {
    if (node.nodeType === Node.TEXT_NODE) {
      for (let offset = 0; offset < node.data.length; offset++) glyphs.push({ node, offset });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const inline = node.localName !== 'br' && getComputedStyle(node).display === 'inline';
    if (!inline) glyphs.push(null);
    for (const child of node.childNodes) collect(child, glyphs);
    if (!inline) glyphs.push(null);
  };
  for (const cell of document.querySelectorAll(':is(.kz-table, .kz-body-text) :is(th, td)')) {
    const glyphs = [];
    collect(cell, glyphs);
    const text = glyphs.map((glyph) => (glyph ? glyph.node.data[glyph.offset] : ' ')).join('');
    for (const found of text.matchAll(run)) {
      let previous = null, after = found.index;
      for (let index = found.index; index < found.index + found[0].length; index++) {
        const range = document.createRange();
        range.setStart(glyphs[index].node, glyphs[index].offset);
        range.setEnd(glyphs[index].node, glyphs[index].offset + 1);
        const glyph = [...range.getClientRects()].find((rect) => rect.width > 0);
        if (!glyph) continue;
        // A new line: this glyph's middle lies below the previous glyph's bottom.
        if (previous && (glyph.top + glyph.bottom) / 2 > previous.bottom && !offered.test(text.slice(after, index))) broken.add(found[0]);
        previous = glyph;
        after = index;
      }
    }
  }
  return [...broken];
};

test('no line in a cell ends inside a word or a figure, at 320, 390 and 430 px, at the default text size and a larger one', { timeout: 300000 }, async () => {
  for (const [name, browser] of browsers) for (const width of [320, 390, 430]) for (const size of ['100%', '125%']) {
    const { tab } = await page(browser, { width, extra: `html { font-size: ${size}; }` });
    assert.deepEqual(await tab.evaluate(brokenRuns), [], `${name} at ${width}px, text at ${size}`);
    await tab.close();
  }
});

test('in print a table in a frame stands as it did, within the frame\'s content, and draws no shade', { timeout: 120000 }, async () => {
  // Each table as it would stand without reaching, set on what holds `data-unreached`.
  const unreached = '[data-unreached] :is(.kz-table, table) { margin-inline: 0 !important; padding-inline: 0 !important; }';
  const framed = (form, unreached) => `<div class="kz-body-text"${unreached ? ' data-unreached' : ''}><aside class="kz-fact-box" data-konzilo-surface="tint">${form}</aside></div>`;
  const body = Object.values(FORMS).map((draw, at) => framed(draw(WIDE, `p${at}`), false) + framed(draw(WIDE, `p${at}t`), true)).join('');
  for (const [name, browser] of browsers) {
    const tab = await open(browser, body, { print: true, extra: unreached });
    const found = await tab.evaluate(() => [...document.querySelectorAll('table')].map((table) => {
      const box = table.closest('.kz-table') ?? table;
      const { left, width, height } = table.tBodies[0].getBoundingClientRect();
      return { id: table.id, left, width, height, image: getComputedStyle(box).backgroundImage };
    }));
    for (const one of found.filter((table) => !table.id.endsWith('t'))) {
      const other = found.find((table) => table.id === `${one.id}t`);
      assert.ok(Math.abs(one.left - other.left) <= 0.5 && Math.abs(one.width - other.width) <= 0.5 && Math.abs(one.height - other.height) <= 0.5, `${name}, ${one.id}: ${JSON.stringify(one)} where it was ${JSON.stringify(other)}`);
      assert.equal(one.image, 'none', `${name}, ${one.id}: no shade on paper`);
    }
    await tab.close();
  }
});

test('a box that reaches a frame\'s edge draws its focus ring inside itself, within the frame', { timeout: 120000 }, async () => {
  // Given a place in the tab order, since WebKit gives a box that scrolls none of its own.
  const table = FORMS['core with a note'](WIDE, 'wide').replace('<div class="kz-table"', '$& tabindex="0" role="region" aria-label="Holders"');
  for (const [name, browser] of browsers) {
    const tab = await open(browser, `<div class="kz-body-text"><aside class="kz-fact-box" data-konzilo-surface="tint">${table}</aside></div>`);
    await tab.keyboard.press('Tab');
    const found = await tab.evaluate(() => {
      const box = document.activeElement;
      const style = getComputedStyle(box);
      const frame = box.closest('.kz-fact-box').getBoundingClientRect();
      const rect = box.getBoundingClientRect();
      const reach = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
      return { focused: box.matches('.kz-table:focus-visible'), outer: [rect.left - reach + 0.5, rect.right + reach - 0.5], frame: [frame.left, frame.right] };
    });
    assert.ok(found.focused, `${name}: the box takes the focus`);
    assert.ok(found.outer[0] >= found.frame[0] && found.outer[1] <= found.frame[1], `${name}: its ring ${found.outer} within the frame ${found.frame}`);
    await tab.close();
  }
});
