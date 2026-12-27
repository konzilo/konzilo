// A callout and a sidenote as an editor writes them (ADR 0100): where a sidenote of an article stands, beside the text or
// in it, and what it looks like there, and the room and the edge a callout keeps its text to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { pageContext } from '../../src/design/render/context.js';
import { articleBody } from '../../src/design/render/parts.js';
import { renderMarkdown, testDesign } from '../lib/design.js';
import { inEngines } from './lib/engines.js';

const browsers = inEngines();

const design = testDesign();
const css = `${designStyles(design)}:root { scrollbar-width: none; }`;
const ctx = pageContext({ design, title: 'A page' });
const words = 'We followed the path past the old bridge and stopped where the trees opened onto a meadow. Each person noticed something different, and back at the table these small observations became sketches.';
const note = ':::sidenote\n\n### Hardening off\n\nA week **outdoors** by day, and [in again at night](/nights/).\n\n:::';
const box = ':::aside\n\n### In short\n\nSow in March.\n\n:::';

// An article with two notes of its own, one in a callout and one in an accordion's answer, a fact box, and headings
// enough for a contents list.
const ARTICLE = articleBody(renderMarkdown([
  words, '## Sowing', words, note, words, ':::sidenote\n\nA second note.\n\n:::', box, '## Planting out', words,
  `::::callout{status="warning"}\n\n### Frost\n\n${words}\n\n${note}\n\n::::`,
  `::::accordion{first="open"}\n\n### When?\n\n${words}\n\n${note}\n\n::::`,
  '## Harvest', words, words, words,
].join('\n\n'), ctx), ctx);

async function open(browser, html, { width = 1440, mode = 'light' } = {}) {
  const tab = await browser.newPage({ viewport: { width, height: 900 } });
  await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="${mode}"><head><meta charset="utf-8"><style>${css}</style></head><body data-konzilo-surface="page"><main>${html}</main></body></html>`);
  return tab;
}

// Every note: where it stands to its article's text and to what holds it, and its look beside a fact box's.
const notesOf = (tab) => tab.evaluate(() => {
  const flow = document.querySelector('.kz-reading-area-flow');
  const text = flow.querySelector(':scope > p').getBoundingClientRect();
  const plate = (element) => { const { backgroundColor, paddingTop, paddingLeft, borderLeftWidth } = getComputedStyle(element); return { backgroundColor, paddingTop, paddingLeft, borderLeftWidth }; };
  return {
    list: getComputedStyle(document.querySelector('.kz-aside-block')).position,
    box: plate(flow.querySelector(':scope > .kz-fact-box')),
    notes: [...document.querySelectorAll('.kz-sidenote')].map((one) => {
      const at = one.getBoundingClientRect();
      const holder = one.parentElement.getBoundingClientRect();
      return {
        own: one.parentElement === flow,
        beside: at.right <= text.left ? 'before' : at.left >= text.right ? 'after' : null,
        within: at.left >= holder.left - 1 && at.right <= holder.right + 1 && at.left >= text.left - 1 && at.right <= text.right + 1,
        follows: at.top >= one.previousElementSibling.getBoundingClientRect().bottom - 1,
        plate: plate(one),
      };
    }),
  };
});

test('an article\'s sidenote stands beside the text, on the page behind a rule, where the text lies to one side, and one within another part stands in it on a fact box\'s plate', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const mode of ['light', 'dark']) for (const [side, beside] of [['start', 'before'], ['end', 'after']]) {
    const tab = await open(browser, ARTICLE.replace('data-konzilo-side="start"', `data-konzilo-side="${side}"`), { mode });
    const { notes, box: factBox, list } = await notesOf(tab);
    const label = `${name}, ${mode}, ${side}`;
    assert.deepEqual(notes.map(({ own }) => own), [true, true, false, false], label);
    for (const one of notes) {
      assert.ok(one.follows, `${label}: after its block`);
      if (!one.own) {
        assert.ok(one.within, `${label}: a nested note in the text`);
        assert.deepEqual(one.plate, factBox, `${label}: a nested note's plate`);
        continue;
      }
      assert.equal(one.beside, beside, label);
      assert.deepEqual([one.plate.backgroundColor, one.plate.paddingTop, one.plate.borderLeftWidth], ['rgba(0, 0, 0, 0)', '0px', '1px'], `${label}: no plate beside the text`);
    }
    // The notes share the column with the contents list, which would lie over them if it followed.
    assert.equal(list, 'static', label);
    await tab.close();
  }
});

test('in a centred column and in a narrow window every sidenote stands in the text on a fact box\'s plate', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const mode of ['light', 'dark']) for (const [side, width] of [['none', 1440], ['start', 390], ['end', 390]]) {
    const tab = await open(browser, ARTICLE.replace('data-konzilo-side="start"', `data-konzilo-side="${side}"`), { mode, width });
    const { notes, box: factBox } = await notesOf(tab);
    for (const [at, one] of notes.entries()) {
      const label = `${name}, ${mode}, ${side} at ${width}px: note ${at}`;
      assert.ok(one.within && one.follows, label);
      assert.deepEqual(one.plate, factBox, label);
    }
    await tab.close();
  }
});

test('a callout keeps the same room over its title and under its last block, and its text at the start edge in a centred section', { timeout: 120000 }, async () => {
  const callout = (attributes, body) => `:::callout${attributes}\n\n${body}\n\n:::`;
  const html = renderMarkdown(`:::::section{align="center"}\n\n## Centred\n\n${words}\n\n${[
    callout('', `### A title\n\n${words}`), callout('{status="error" style="outlined"}', words), callout('{status="warning"}', '::eyebrow[Before you begin]\n\n### Save first'),
  ].join('\n\n')}\n\n:::::`, ctx);
  for (const [name, browser] of browsers) for (const width of [390, 1440]) {
    const tab = await open(browser, html, { width });
    const seen = await tab.$$eval('.kz-callout', (callouts) => callouts.map((one) => {
      const outer = one.getBoundingClientRect();
      const heading = one.querySelector('.kz-callout-heading').getBoundingClientRect();
      const last = (one.querySelector('.kz-callout-content > :last-child') ?? one.querySelector('.kz-callout-heading')).getBoundingClientRect();
      return { over: heading.top - outer.top, under: outer.bottom - last.bottom, align: getComputedStyle(one.querySelector('.kz-callout-title')).textAlign };
    }));
    assert.equal(seen.length, 3);
    for (const [at, { over, under, align }] of seen.entries()) {
      assert.ok(Math.abs(over - under) <= 1, `${name} at ${width}px, callout ${at}: ${over} over and ${under} under`);
      assert.equal(align, 'start', `${name} at ${width}px, callout ${at}`);
    }
    await tab.close();
  }
});
