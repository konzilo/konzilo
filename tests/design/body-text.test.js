// Body text in the browser: a quotation that cannot be taken for the text round it, its source under it, and a table in
// its place among the words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { designStyles } from '../../src/design/draw.js';
import { inEngines } from './lib/engines.js';
import { renderMarkdown, testDesign } from '../lib/design.js';

const browsers = inEngines();
const styles = designStyles(testDesign());
// A quotation as Markdown writes one, its source alone in its last paragraph, beside what the design's styles of text and
// its colours make of an element of the test's own.
const typed = (id, style, color, weight = `var(--kz-type-${style}-weight)`) => `<p id="${id}" style="font-size: var(--kz-type-${style}-size); font-weight: ${weight}; color: var(${color}); border-inline-start: 0.125rem solid var(--kz-accent)">Words.</p>`;
const markup = `<div class="kz-body-text" id="flow"><p>A paragraph before it.</p><blockquote><p>The soil decides almost everything.</p><p><cite>A. Grower, the allotments</cite></p></blockquote><p>A paragraph after it.</p>
    <article class="kz-card" data-konzilo-surface="raised"><h3 class="kz-card-heading" data-konzilo-type="heading-5">A card</h3><blockquote id="small"><p>Quoted small.</p></blockquote></article></div>${typed('quoted', 'heading-4', '--kz-text', 'var(--kz-type-body-weight)')}${typed('attributed', 'small', '--kz-text-muted')}`;

test('a quotation in body text is in the fourth heading\'s size at the body\'s weight, after a rule in the accent, its source under it in small, muted type', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await browser.newPage({ viewport: { width: 1024, height: 900 } });
    await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="light"><head><style>${styles}</style></head><body data-konzilo-surface="page">${markup}</body></html>`);
    const read = await tab.evaluate(() => {
      const style = (selector) => getComputedStyle(document.querySelector(selector));
      const pick = (s) => ({ size: s.fontSize, weight: s.fontWeight, color: s.color, rule: `${s.borderInlineStartWidth} ${s.borderInlineStartColor}` });
      return {
        body: pick(style('#flow > p')), words: pick(style('#flow > blockquote > p')), rule: pick(style('#flow > blockquote')),
        source: pick(style('#flow > blockquote p:last-child')), cite: style('#flow cite').fontStyle,
        quoted: pick(style('#quoted')), attributed: pick(style('#attributed')),
        small: style('#small').fontSize, card: style('#small').parentElement && getComputedStyle(document.querySelector('#small p')).fontSize,
      };
    });
    assert.deepEqual([read.words.size, read.words.weight, read.words.color], [read.quoted.size, read.quoted.weight, read.quoted.color], `${name}: its words`);
    assert.notEqual(read.words.size, read.body.size, `${name}: not the body text's size`);
    assert.equal(read.rule.rule, read.quoted.rule, `${name}: its rule, in the accent`);
    assert.deepEqual([read.source.size, read.source.color], [read.attributed.size, read.attributed.color], `${name}: its source`);
    assert.equal(read.cite, 'normal', `${name}: the source is not in italics`);
    assert.notEqual(read.small, read.words.size, `${name}: in a card a quotation keeps the card's size`);
    await tab.close();
  }
});

// Tables as the Konzilo core writes them in a body: bare, at the top of the body text and in a part, and in the wrapper
// it is asked to write, `.kz-table`.
const WIDE = '<table><thead><tr><th>Service</th><th>What it holds</th><th>Price</th><th>Term</th></tr></thead><tbody><tr><td>Planning</td><td>A plan for the beds over a whole season</td><td data-align="end">1200</td><td>Monthly</td></tr></tbody></table>';
const NARROW = '<table><thead><tr><th>Plan</th><th>Price</th></tr></thead><tbody><tr><td>Small</td><td>10</td></tr></tbody></table>';
const tables = (table) => `<div class="kz-body-text" id="flow" style="inline-size: min(100%, 40rem)">${table.replace('<table', '<table id="top"')}
  <aside class="kz-fact-box" data-konzilo-surface="raised"><p class="kz-fact-box-label" data-konzilo-type="label">In short</p>${table.replace('<table', '<table id="fact"')}</aside>
  <details class="kz-tabs-item" name="tabs" open><summary class="kz-tabs-tab">A tab</summary><div class="kz-tabs-panel">${table.replace('<table', '<table id="tab"')}</div></details>
  <article class="kz-card" data-konzilo-surface="raised"><h3 class="kz-card-heading" data-konzilo-type="heading-5">A card</h3>${table.replace('<table', '<table id="card"')}</article>
  <div class="kz-table">${table.replace('<table', '<table id="wrapped"')}</div></div>`;
const measureTables = (tab) => tab.evaluate(() => Object.fromEntries(['top', 'fact', 'tab', 'card', 'wrapped'].map((id) => {
  const table = document.getElementById(id);
  const port = id === 'wrapped' ? table.parentElement : table;
  const room = port.parentElement.getBoundingClientRect().width - Number.parseFloat(getComputedStyle(port.parentElement).paddingInlineStart) - Number.parseFloat(getComputedStyle(port.parentElement).paddingInlineEnd);
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const cells = [...table.querySelectorAll('th, td')].map((cell) => cell.getBoundingClientRect().width / rem);
  const row = table.querySelector('tr').getBoundingClientRect().width;
  // The box's room inside its own padding, which a box that reaches across its part's padding has.
  const own = Number.parseFloat(getComputedStyle(port).paddingInlineStart) + Number.parseFloat(getComputedStyle(port).paddingInlineEnd);
  return [id, { room, port: port.clientWidth - own, scrolls: port.scrollWidth > port.clientWidth + 1, least: Math.min(...cells), row, page: document.documentElement.scrollWidth - document.documentElement.clientWidth }];
})));

test('a table at a phone\'s width scrolls in its own box, in a part too, and squeezes no column under 6rem', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="light"><head><style>${styles}</style></head><body data-konzilo-surface="page" style="padding-inline: 1rem">${tables(WIDE)}</body></html>`);
    for (const [id, found] of Object.entries(await measureTables(tab))) {
      assert.equal(found.page, 0, `${name}: the page does not scroll sideways for ${id}`);
      assert.ok(found.scrolls, `${name}: ${id} scrolls inside its box`);
      assert.ok(found.port <= found.room + 1, `${name}: ${id}'s box keeps to its column`);
      assert.ok(found.least >= 5.99, `${name}: ${id}'s narrowest column is ${found.least}rem`);
    }
    await tab.close();
  }
});

test('a narrow table in the core\'s wrapper takes the whole column, as the library\'s Table does; a bare one keeps its own width', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await browser.newPage({ viewport: { width: 1024, height: 900 } });
    await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="light"><head><style>${styles}</style></head><body data-konzilo-surface="page">${tables(NARROW)}</body></html>`);
    const found = await measureTables(tab);
    assert.ok(Math.abs(found.wrapped.row - found.wrapped.room) < 1, `${name}: the wrapped table is ${found.wrapped.row} of ${found.wrapped.room}`);
    assert.equal(found.wrapped.scrolls, false, name);
    assert.ok(found.top.row < found.top.room - 100, `${name}: a bare table keeps its own width in every engine alike`);
    await tab.close();
  }
});

// A table's columns as the core aligns them, by `data-align` and no style: at the top of the body text, in the core's
// wrapper and bare in a fact box, on a page read from left to right and on one read from right to left.
const ALIGNED = '<table><thead><tr><th>Plan</th><th data-align="center">Term</th><th data-align="end">Price</th></tr></thead><tbody><tr><td>Small</td><td data-align="center">Monthly</td><td data-align="end">1200</td></tr><tr><td>Large</td><td data-align="center">Yearly</td><td data-align="end">11</td></tr></tbody></table>';

test('a column the core aligns stands as aligned, the end mirrored on a page read from right to left, and a column at the end takes tabular figures', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    for (const dir of ['ltr', 'rtl']) {
      const tab = await browser.newPage({ viewport: { width: 1024, height: 900 } });
      await tab.setContent(`<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="light"><head><style>${styles}</style></head><body data-konzilo-surface="page"><div class="kz-body-text" style="inline-size: 40rem">
        <div class="kz-table">${ALIGNED}</div>
        <aside class="kz-fact-box" data-konzilo-surface="raised">${ALIGNED}</aside></div></body></html>`);
      const cells = await tab.evaluate(() => [...document.querySelectorAll('tbody tr:first-child td')].map((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        const words = range.getBoundingClientRect();
        const box = cell.getBoundingClientRect();
        const style = getComputedStyle(cell);
        // Each side's own padding, since a first or last column has none on its outer side.
        return { left: words.left - box.left - Number.parseFloat(style.paddingLeft), right: box.right - Number.parseFloat(style.paddingRight) - words.right, figures: style.fontVariantNumeric };
      }));
      assert.equal(cells.length, 6, name);
      for (const [at, cell] of cells.entries()) {
        const [plain, centred, ended] = [at % 3 === 0, at % 3 === 1, at % 3 === 2];
        const [near, far] = dir === 'ltr' ? [cell.left, cell.right] : [cell.right, cell.left];
        if (plain) assert.ok(Math.abs(near) < 1 && far > 1, `${name}, ${dir}: an unaligned cell stands at the start, ${JSON.stringify(cell)}`);
        if (centred) assert.ok(Math.abs(cell.left - cell.right) < 1, `${name}, ${dir}: a centred cell stands in the middle, ${JSON.stringify(cell)}`);
        if (ended) assert.ok(Math.abs(far) < 1 && near > 1, `${name}, ${dir}: a cell aligned to the end stands at the end, ${JSON.stringify(cell)}`);
        assert.equal(cell.figures, ended ? 'tabular-nums' : 'normal', `${name}, ${dir}: figures`);
      }
      await tab.close();
    }
  }
});

// A body's table in each place it may stand, as the core renders the body: in the body text between paragraphs, under a
// heading and over one, alone; in a fact box, a tab, an answer, a choice's panel and a card, between paragraphs and alone.
const TABLE = '| Service | What it holds | Price | Term |\n| --- | --- | ---: | --- |\n| Planning | A plan for the beds | 1200 | Monthly |';
const PLACES = {
  flow: `Words before.\n\n${TABLE}\n\nWords after.`,
  headings: `## A heading\n\n${TABLE}\n\n### Another heading\n\nWords.`,
  alone: TABLE,
  'fact box': `Words.\n\n:::aside\n\n::eyebrow[In short]\n\n${TABLE}\n\nWords in the box.\n\n:::\n\nWords.`,
  'fact box, alone': `Words.\n\n:::aside\n\n${TABLE}\n\n:::\n\nWords.`,
  tab: `Words.\n\n:::tabs\n\n### Small\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n### Large\n\nWords.\n\n:::\n\nWords.`,
  'tab, alone': `:::tabs\n\n### Small\n\n${TABLE}\n\n### Large\n\nWords.\n\n:::`,
  answer: `:::accordion{first="open"}\n\n### What does it cost?\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n### How long?\n\nWords.\n\n:::`,
  'answer, alone': `:::accordion{first="open"}\n\n### What does it cost?\n\n${TABLE}\n\n### How long?\n\nWords.\n\n:::\n\nWords.`,
  choice: `:::choice\n\n### Yes\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n### No\n\nWords.\n\n:::`,
  'choice, alone': `:::choice\n\n### Yes\n\n${TABLE}\n\n### No\n\nWords.\n\n:::`,
  card: `:::cards\n\n### A card\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n:::`,
  'card, last': `:::cards\n\n### A card\n\nWords.\n\n${TABLE}\n\n:::`,
};
// The same tables without the box the core writes round each.
const unboxed = (boxed) => boxed.replace(/<div class="kz-table">(<table[^]*?<\/table>)<\/div>/g, '$1');
// The same tables, each with a note under it, in the figure the core writes round its box and the note.
const figured = (boxed) => boxed.replace(/<div class="kz-table">/g, '<figure class="kz-table-figure">$&').replace(/<\/table><\/div>/g, '$&<figcaption>Source: the price list</figcaption></figure>');
// Where each table's box stands in its place: its top, the space under it to what follows, and the place's height.
const placeOfTables = (tab, port) => tab.evaluate((port) => Object.fromEntries([...document.querySelectorAll('[data-place]')].flatMap((place) => {
  const edge = place.getBoundingClientRect();
  return [...place.querySelectorAll(port)].map((box, at) => {
    const own = box.getBoundingClientRect();
    const next = box.nextElementSibling?.getBoundingClientRect().top ?? box.parentElement.getBoundingClientRect().bottom - Number.parseFloat(getComputedStyle(box.parentElement).paddingBlockEnd);
    return [`${place.dataset.place} ${at + 1}`, { top: own.top - edge.top, under: next - own.bottom, height: edge.height }];
  });
})), port);

test('a table in the core\'s wrapper, or in its figure with a note, stands where the bare table stood, in body text, a fact box, a tab, an answer, a choice and a card', { timeout: 180000 }, async () => {
  // Each place's own names, so that opening one <details> closes none in another, and a choice's first answer chosen.
  const boxed = Object.entries(PLACES).map(([place, markdown], at) => `<div data-place="${place}" style="display: flow-root"><div class="kz-body-text">${
    renderMarkdown(markdown).replace(/="(accordion|tabs|choice)-1"/g, `="$1-${at}"`).replace(/<details class="kz-choice-item"/, '$& open')}</div></div>`).join('');
  const bare = unboxed(boxed);
  assert.equal(boxed.match(/class="kz-table"/g).length, Object.keys(PLACES).length);
  for (const [name, browser] of browsers) {
    for (const width of [1280, 390]) {
      const tab = await browser.newPage({ viewport: { width, height: 900 } });
      // A table in the box whose columns overflow it anyway, as in a narrow card, takes 9rem a column, where a bare one
      // keeps its own width (table-width.test.js), so its height would differ by its width alone: here each
      // stands as wide as the bare one, and only where the box stands is measured.
      const placed = async (body, port) => {
        await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="light"><head><style>${styles}.kz-table > table { inline-size: 100% !important; min-inline-size: auto !important; max-inline-size: none !important; }</style></head><body data-konzilo-surface="page" style="padding-inline: 1rem"><main style="inline-size: min(100%, 40rem); margin-inline: auto">${body}</main></body></html>`);
        return placeOfTables(tab, port);
      };
      const before = await placed(bare, 'table');
      // The wrapper where the bare table stood; the figure with a note where the bare table stood too, only taller.
      for (const [form, body, port, measures] of [['in its wrapper', boxed, '.kz-table', ['top', 'under', 'height']], ['in its figure with a note', figured(boxed), '.kz-table-figure', ['top', 'under']]]) {
        const after = await placed(body, port);
        assert.deepEqual(Object.keys(after), Object.keys(before), `${name}, ${form}`);
        const moved = Object.entries(before).flatMap(([at, was]) => measures
          .filter((measure) => Math.abs(after[at][measure] - was[measure]) >= 0.5)
          .map((measure) => `${at}: its ${measure} ${after[at][measure].toFixed(2)}, the bare one's ${was[measure].toFixed(2)}`));
        assert.deepEqual(moved, [], `${name} at ${width}px, ${form}`);
      }
      await tab.close();
    }
  }
});

// A table between two paragraphs in every part whose words flow as body text's do, alone and inside another, as the core
// renders the body; and in a card, whose children stand apart by its gap.
const FLOWS = {
  'body text': `Words before.\n\n${TABLE}\n\nWords after.`,
  'fact box': `:::aside\n\n::eyebrow[In short]\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n:::`,
  tab: `:::tabs\n\n### Small\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n### Large\n\nWords.\n\n:::`,
  answer: `:::accordion{first="open"}\n\n### What does it cost?\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n### How long?\n\nWords.\n\n:::`,
  choice: `:::choice\n\n### Yes\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n### No\n\nWords.\n\n:::`,
  'table of contents': `:::toc\n\n### The first part\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n### The second part\n\nWords.\n\n:::`,
  'fact box in a tab': `::::tabs\n\n### Small\n\nWords.\n\n:::aside\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n:::\n\n### Large\n\nWords.\n\n::::`,
  'fact box in a choice': `::::choice\n\n### Yes\n\nWords.\n\n:::aside\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n:::\n\n### No\n\nWords.\n\n::::`,
  'tab in an answer': `::::accordion{first="open"}\n\n### What does it cost?\n\n:::tabs\n\n### Small\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n### Large\n\nWords.\n\n:::\n\n### How long?\n\nWords.\n\n::::`,
  'fact box in a tab in an answer': `:::::accordion{first="open"}\n\n### What does it cost?\n\n::::tabs\n\n### Small\n\nWords.\n\n:::aside\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n:::\n\n### Large\n\nWords.\n\n::::\n\n### How long?\n\nWords.\n\n:::::`,
  card: `:::cards\n\n### A card\n\nWords before.\n\n${TABLE}\n\nWords after.\n\n:::`,
};
// The space between each table's box and the paragraphs on either side of it.
const spaceOfTables = (tab, port) => tab.evaluate((port) => Object.fromEntries([...document.querySelectorAll('[data-place]')].map((place) => {
  const box = place.querySelector(port);
  const own = box.getBoundingClientRect();
  return [place.dataset.place, {
    above: own.top - box.previousElementSibling.getBoundingClientRect().bottom,
    under: box.nextElementSibling.getBoundingClientRect().top - own.bottom,
    size: Number.parseFloat(getComputedStyle(place.querySelector('table')).fontSize),
    gap: Number.parseFloat(getComputedStyle(box.parentElement).rowGap) || 0,
  }];
})), port);

test('a table stands off the paragraphs round it as in body text, bare, in the core\'s wrapper or in its figure with a note, in a fact box, a tab, an answer, a choice and a table of contents, at any depth; in a card by its gap', { timeout: 180000 }, async () => {
  const boxed = Object.entries(FLOWS).map(([place, markdown], at) => `<div data-place="${place}" style="display: flow-root"><div class="kz-body-text">${
    renderMarkdown(markdown).replace(/="(accordion|tabs|choice)-(\d+)"/g, `="$1-$2-${at}"`).replace(/<details class="kz-choice-item"/, '$& open')}</div></div>`).join('');
  const bare = unboxed(boxed);
  for (const [name, browser] of browsers) {
    for (const width of [1280, 390]) {
      const tab = await browser.newPage({ viewport: { width, height: 900 } });
      for (const [form, body, port] of [['bare', bare, 'table'], ['in its wrapper', boxed, '.kz-table'], ['in its figure with a note', figured(boxed), '.kz-table-figure']]) {
        await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="light"><head><style>${styles}</style></head><body data-konzilo-surface="page" style="padding-inline: 1rem"><main style="inline-size: min(100%, 40rem); margin-inline: auto">${body}</main></body></html>`);
        const found = await spaceOfTables(tab, port);
        const flow = found['body text'];
        // In body text one and a half times the table's own size, above and below it.
        assert.ok(Math.abs(flow.under - 1.5 * flow.size) < 0.5, `${name} at ${width}px, ${form}: ${flow.under} under it in body text`);
        assert.ok(Math.abs(flow.above - 1.5 * flow.size) < 0.5, `${name} at ${width}px, ${form}: ${flow.above} above it in body text`);
        const off = Object.entries(found).flatMap(([place, at]) => {
          const want = place === 'card' ? at.gap : 1.5 * at.size;
          return ['above', 'under'].filter((side) => Math.abs(at[side] - want) >= 0.5).map((side) => `${place}: ${at[side].toFixed(2)} ${side} it, not ${want.toFixed(2)}`);
        });
        assert.deepEqual(off, [], `${name} at ${width}px, ${form}`);
      }
      await tab.close();
    }
  }
});

test('a table alone in a fact box, a tab or a choice\'s panel stands at its edges, bare, in the core\'s wrapper or in its figure with a note', { timeout: 120000 }, async () => {
  const alone = ['fact box, alone', 'tab, alone', 'choice, alone'].map((place, at) => `<div data-place="${place}" style="display: flow-root"><div class="kz-body-text">${
    renderMarkdown(PLACES[place]).replace(/="(accordion|tabs|choice)-1"/g, `="$1-${at}"`).replace(/<details class="kz-choice-item"/, '$& open')}</div></div>`).join('');
  const boxed = alone.replace(/<table/g, '<div class="kz-table"><table').replace(/<\/table>/g, '</table></div>');
  for (const [name, browser] of browsers) {
    const tab = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    for (const [form, body, port] of [['bare', alone, 'table'], ['in its wrapper', boxed, '.kz-table'], ['in its figure with a note', figured(boxed), '.kz-table-figure']]) {
      await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="light"><head><style>${styles}</style></head><body data-konzilo-surface="page"><main style="inline-size: 40rem">${body}</main></body></html>`);
      const off = await tab.evaluate((port) => [...document.querySelectorAll('[data-place]')].flatMap((place) => {
        const box = place.querySelector(port);
        const part = box.parentElement.getBoundingClientRect();
        const style = getComputedStyle(box.parentElement);
        const own = box.getBoundingClientRect();
        const top = own.top - (part.top + Number.parseFloat(style.borderBlockStartWidth) + Number.parseFloat(style.paddingBlockStart));
        const bottom = part.bottom - Number.parseFloat(style.borderBlockEndWidth) - Number.parseFloat(style.paddingBlockEnd) - own.bottom;
        return Math.abs(top) < 0.5 && Math.abs(bottom) < 0.5 ? [] : [`${place.dataset.place}: ${top.toFixed(2)} from its top edge, ${bottom.toFixed(2)} from its bottom`];
      }), port);
      assert.deepEqual(off, [], `${name}, ${form}`);
    }
    await tab.close();
  }
});
