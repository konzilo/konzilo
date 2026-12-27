// Where the blocks under the label of tabs, of cards that lead on and of a list of logos stand on the page: between the
// label and the row of tabs, the cards or the logos, running text at the reading measure. What is drawn of them is held by
// tests/design-intro.test.js.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { renderMarkdown, testDesign } from '../lib/design.js';
import { inEngines } from './lib/engines.js';

const md = String.raw;
const browsers = inEngines();
const LONG = 'A paragraph under the label, drawn as a paragraph and long enough to run past the reading measure on a wide window, so that where its line ends says which measure it keeps, however wide the component around it stands.';
const LAID_OUT = md`::::::section

:::::tabs

Our plans

${LONG}

- First
- Second

A last paragraph.

## One

Text one.

## Two

Text two.

:::::

:::::cards{type="navigation"}

Where next

${LONG}

> A quotation under the label.

### [A page](/a/)

### [Another](/b/)

:::::

:::::list{type="logos"}

Trusted by

### A heading over the logos

${LONG}

::eyebrow[A line of its own]

> A quotation over the logos.

- ![A name](/media/a.svg)

:::::

::::::`;

let styles;
before(() => {
  styles = designStyles(testDesign());
});

test('the blocks under a label stand between it and the component\'s row, running text at the reading measure', { timeout: 240000 }, async () => {
  const body = renderMarkdown(LAID_OUT).trim();
  for (const [name, browser] of browsers) for (const [width, media] of [[1440, 'screen'], [390, 'screen'], [1440, 'print']]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const tab = await context.newPage();
    await tab.emulateMedia({ media });
    await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="light"><head><style>${styles}</style></head><body data-konzilo-surface="page">${body}</body></html>`);
    const read = await tab.evaluate(() => {
      const box = (element) => element.getBoundingClientRect();
      // A length of the design's as the browser computes it, in the font size of `within`.
      const length = (value, within) => {
        const probe = within.appendChild(Object.assign(document.createElement('i'), { style: `display: block; position: absolute; inline-size: ${value}` }));
        const found = box(probe).width;
        probe.remove();
        return found;
      };
      // The room between each block and the next, and the same blocks one after another in the section's body text.
      const gaps = (element) => [...element.children].slice(1).map((child, at) => box(child).top - box(element.children[at]).bottom);
      const inFlow = (element) => {
        const flow = document.querySelector('.kz-section-body').appendChild(document.createElement('div'));
        for (const child of element.children) flow.append(child.cloneNode(true));
        return flow;
      };
      const part = (root, label, intro, row) => {
        const [component, top, blocks] = [document.querySelector(root), document.querySelector(label), document.querySelector(intro)];
        const rows = [...component.querySelectorAll(row)].map(box);
        return {
          width: box(component).width,
          label: box(top), intro: box(blocks), row: Math.min(...rows.map((one) => one.top)),
          paragraph: box(blocks.querySelector('p')).width,
          children: [...blocks.children].map((child) => box(child)).map((one) => [one.top, one.bottom]),
          gaps: gaps(blocks), flow: gaps(inFlow(blocks)),
          narrow: length('var(--kz-layout-narrow)', component), component: length('var(--kz-space-component-gap)', component), column: length('var(--kz-space-column-gap)', component), em: length('1em', component),
        };
      };
      const logos = document.querySelector('.kz-logos');
      const centre = (element) => (box(element).left + box(element).right) / 2;
      return {
        tabs: part('.kz-tabs', '.kz-tabs-label', '.kz-tabs-intro', '.kz-tabs-tab'),
        cards: part('.kz-cards-nav', '.kz-cards-label', '.kz-cards-intro', '.kz-cards'),
        logos: part('.kz-logos', '.kz-logos-label', '.kz-logos-intro', '.kz-logos-list'),
        middle: { logos: centre(logos), heading: centre(logos.querySelector('h3')), paragraph: centre(logos.querySelector('.kz-logos-intro > p')), quotation: centre(logos.querySelector('blockquote')) },
        align: Object.fromEntries(['h3', '.kz-logos-intro > p', '.kz-logos-intro > p[data-konzilo-type="label"]', 'blockquote', 'blockquote p'].map((selector) => [selector, getComputedStyle(logos.querySelector(selector)).textAlign])),
      };
    });
    const where = `${name} at ${width} in ${media}`;
    const near = (found, wanted, what) => assert.ok(Math.abs(found - wanted) < 1, `${where}: ${what}: ${found}, not ${wanted}`);
    for (const [component, one] of Object.entries({ tabs: read.tabs, cards: read.cards, logos: read.logos })) {
      assert.ok(one.intro.top >= one.label.bottom - 0.5, `${where}: ${component}: the blocks under the label`);
      assert.ok(one.row >= one.intro.bottom - 0.5, `${where}: ${component}: the row under the blocks`);
      near(one.intro.width, one.width, `${component}: the blocks have the component's whole width`);
      near(one.paragraph, Math.min(one.narrow, one.width), `${component}: a paragraph keeps the reading measure`);
      near(one.children[0][0], one.intro.top, `${component}: the first block at the top`);
      near(one.children.at(-1)[1], one.intro.bottom, `${component}: the last block at the foot`);
      assert.equal(one.gaps.length, one.flow.length, `${where}: ${component}`);
      one.gaps.forEach((gap, at) => near(gap, one.flow[at], `${component}: block ${at + 2} follows the one before it as in body text`));
    }
    // The row of tabs stands as far under the blocks as tabs stand under a paragraph before them, 1.5em, and the blocks
    // as far under the label as the row of tabs would.
    near(read.tabs.row - read.tabs.intro.bottom, 1.5 * read.tabs.em, 'the row of tabs 1.5em under the blocks');
    near(read.tabs.intro.top - read.tabs.label.bottom, 0.5 * read.tabs.em, 'the blocks 0.5em under the tabs\' label');
    // Cards stand a column gap under the blocks, as a series under its intro, and logos the band's own gap.
    near(read.cards.row - read.cards.intro.bottom, read.cards.column, 'the cards a column gap under the blocks');
    near(read.cards.intro.top - read.cards.label.bottom, read.cards.component, 'the blocks a component gap under the cards\' label');
    near(read.logos.row - read.logos.intro.bottom, read.logos.component, 'the logos a component gap under the blocks');
    near(read.logos.intro.top - read.logos.label.bottom, read.logos.component, 'the blocks a component gap under the logos\' label');
    // Over logos each block stands in the middle. A heading and an eyebrow on a line of its own are centred, as the
    // label is, short lines of display text; a paragraph and a quotation are running text, and read from their start
    // edge.
    for (const block of ['heading', 'paragraph', 'quotation']) near(read.middle[block], read.middle.logos, `the ${block} in the middle over the logos`);
    assert.deepEqual(read.align, { h3: 'center', '.kz-logos-intro > p': 'start', '.kz-logos-intro > p[data-konzilo-type="label"]': 'center', blockquote: 'start', 'blockquote p': 'start' }, where);
    await context.close();
  }
});
