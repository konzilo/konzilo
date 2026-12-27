// Formulas in body text: the MathML the core writes, drawn by the design's stylesheets and its typefaces, served beside
// the page as a site serves them. In STIX Two Math, inline at the size of the text round it, a block formula centred in
// the reading column and scrolling in its own box where it is wider, in the text colour of its Surface.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { designStyles } from '../../src/design/draw.js';
import { SURFACE_KINDS } from '../../src/design/format.js';
import { mathML } from '../../src/format/mathml.js';
import { renderMarkdown, testDesign } from '../lib/design.js';
import { ENGINES, inEngines } from './lib/engines.js';
import { serve } from './lib/serve.js';

const styles = designStyles(testDesign());
const MATH_FONT = 'STIXTwoMath-Regular.woff2';
const TYPEFACES = '/typefaces/';

const INLINE = Object.fromEntries(Object.entries({
  euler: String.raw`e^{i\pi} + 1 = 0`,
  derivative: "f'(x)",
  root: String.raw`\sqrt{a^2 + b^2}`,
  half: String.raw`\tfrac{1}{2}`,
  reals: String.raw`x \in \mathbb{R}`,
}).map(([name, latex]) => [name, mathML(latex)]));
const BLOCK = Object.fromEntries(Object.entries({
  integral: String.raw`\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}`,
  quotient: String.raw`\frac{d}{dx}\left(\frac{u}{v}\right) = \frac{u'v - uv'}{v^2}`,
  matrix: String.raw`A = \begin{pmatrix} a & b \\ c & d \end{pmatrix}, \qquad \det A = ad - bc`,
  brackets: String.raw`\left[\, \sum_{k=1}^{n} \left( \frac{x_k}{1 + x_k^2} \right)^{2} \right]^{1/2} \le \left\lVert x \right\rVert`,
  cases: String.raw`|x| = \begin{cases} x & \text{if } x \ge 0 \\ -x & \text{if } x < 0 \end{cases}`,
  notations: String.raw`\cancel{x} + \vec{v} + \widehat{abc} + \mathscr{L} \quad \boxed{E = mc^2}`,
  wide: String.raw`f(x) = \sum_{n=0}^{\infty} \frac{f^{(n)}(a)}{n!}(x-a)^n = f(a) + f'(a)(x-a) + \frac{f''(a)}{2!}(x-a)^2 + \frac{f'''(a)}{3!}(x-a)^3 + \cdots`,
}).map(([name, latex]) => [name, `<div class="kz-math">${mathML(latex, true)}</div>`]));

// The pages, with the default design's files beside them, where its stylesheet looks for them.
const browsers = inEngines();
const documents = new Map();
let server;
before(async () => {
  server = await serve(fileURLToPath(new URL('../../src/design/default/', import.meta.url)), { pages: documents });
});
after(() => server.close());

// A page of a site holding a body.
let pages = 0;
async function open(browser, body, { width = 1280, mode = 'light', media = 'screen', dir = 'ltr' } = {}) {
  const path = `/page-${pages += 1}`;
  documents.set(path, `<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="${mode}"><head><meta charset="utf-8"><style>${styles}</style></head><body data-konzilo-surface="page">${body}</body></html>`);
  const context = await browser.newContext({ viewport: { width, height: 900 }, javaScriptEnabled: true });
  const tab = await context.newPage();
  const requests = [];
  tab.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await tab.emulateMedia({ media });
  await tab.goto(server.origin + path);
  await tab.evaluate(() => document.fonts.ready);
  tab.on('close', () => context.close().catch(() => {}));
  return { tab, requests };
}

// An article's body, as a template places it: a Band, and Body Text in the Narrow column.
const article = (blocks, surface = 'page') => `<main class="kz-page-main"><section class="kz-band" data-konzilo-surface="${surface}"><div class="kz-band-content"><div class="kz-body-text" data-konzilo-width="narrow" id="column">${blocks}</div></div></section></main>`;
const BODY = `<p id="before">Euler's identity, ${INLINE.euler}, holds, and so does ${INLINE.derivative} for a function of ${INLINE.reals}; the length is ${INLINE.root}, and half of it ${INLINE.half}.</p>
${Object.entries(BLOCK).map(([name, box]) => box.replace('<div class="kz-math">', `<div class="kz-math" id="${name}">`)).join('\n<p>A paragraph between two formulas.</p>\n')}
<p id="after">A paragraph after the formulas.</p>`;

for (const name of ENGINES) {
  const browser = () => browsers.find(([one]) => one === name)[1];

  test(`in ${name} a formula in a body is drawn in STIX Two Math, at the size of the text round it, and a block formula stands a paragraph's space from the text`, { timeout: 120000 }, async () => {
    const { tab } = await open(browser(), article(BODY));
    const read = await tab.evaluate(() => {
      const style = (element) => getComputedStyle(element);
      const inline = document.querySelector('#before math');
      const block = document.querySelector('#integral math');
      const font = [...document.fonts].find((face) => face.family.replace(/"/g, '') === 'STIX Two Math');
      const box = (id) => document.getElementById(id).getBoundingClientRect();
      const integral = box('integral');
      return {
        inline: style(inline).fontFamily, block: style(block).fontFamily, status: font?.status,
        sizes: [style(inline).fontSize, style(document.getElementById('before')).fontSize, style(block).fontSize, style(document.getElementById('column')).fontSize],
        above: integral.top - box('before').bottom, below: document.getElementById('integral').nextElementSibling.getBoundingClientRect().top - integral.bottom,
        em: parseFloat(style(document.getElementById('column')).fontSize),
      };
    });
    assert.match(read.inline, /^"?STIX Two Math"?,/, 'inline');
    assert.match(read.block, /^"?STIX Two Math"?,/, 'block');
    assert.equal(read.status, 'loaded', 'the font is the one drawn');
    assert.equal(new Set(read.sizes).size, 1, `one size: ${read.sizes}`);
    assert.ok(Math.abs(read.above - read.em) < 1 && Math.abs(read.below - read.em) < 1, `1em above and below: ${read.above}, ${read.below}`);
    await tab.close();
  });

  // core.css writes Temml's lengths in ex in em, at this x-height, so they are Temml's to a hair.
  test(`in ${name} STIX Two Math's x-height is 0.473em, at which core.css writes Temml's lengths in ex`, { timeout: 120000 }, async () => {
    const { tab } = await open(browser(), article(`<p id="before">A formula, ${INLINE.euler}.</p>`));
    const height = await tab.evaluate(() => {
      const probe = document.createElementNS('http://www.w3.org/1998/Math/MathML', 'mrow');
      probe.style.cssText = 'display: block; padding-block-start: 100ex;';
      document.querySelector('#before math semantics').append(probe);
      return parseFloat(getComputedStyle(probe).paddingBlockStart) / 100 / parseFloat(getComputedStyle(probe).fontSize);
    });
    assert.ok(Math.abs(height - 0.473) < 0.001, `${height}em`);
    await tab.close();
  });

  test(`in ${name} a block formula is centred in the reading column, in an article's body and in a section's`, { timeout: 120000 }, async () => {
    const section = renderMarkdown(`:::section\n\n## Formulas\n\nThe section's deck.\n\nThe words before it.\n\n${BLOCK.quotient.replace('<div class="kz-math">', '<div class="kz-math" id="in-section">')}\n\nThe words after it.\n\n:::`);
    for (const body of [article(BODY), `<main class="kz-page-main">${section}</main>`]) {
      const { tab } = await open(browser(), body);
      const centres = await tab.evaluate(() => [...document.querySelectorAll('.kz-math')].filter((box) => box.id !== 'wide').map((box) => {
        const middle = (rect) => rect.left + rect.width / 2;
        const words = box.previousElementSibling.getBoundingClientRect();
        // The formula itself, the first child of its semantics, whatever the width of its math element.
        return { id: box.id, formula: middle(box.querySelector('semantics > :first-child').getBoundingClientRect()), column: middle(words), box: box.getBoundingClientRect().width, words: words.width };
      }));
      assert.ok(centres.length > 0);
      for (const one of centres) {
        assert.ok(Math.abs(one.formula - one.column) < 1, `${one.id}: its middle at ${one.formula}, the column's at ${one.column}`);
        assert.ok(Math.abs(one.box - one.words) < 1, `${one.id}: its box is the column's width, ${one.box} and ${one.words}`);
      }
      await tab.close();
    }
  });

  test(`in ${name}, on a phone, a formula wider than its column scrolls in its own box, left to right and right to left, and the page is no wider than the window`, { timeout: 120000 }, async () => {
    for (const dir of ['ltr', 'rtl']) {
    const { tab } = await open(browser(), article(BODY), { width: 390, dir });
    const read = await tab.evaluate(() => {
      const box = document.getElementById('wide');
      const column = document.getElementById('column').getBoundingClientRect();
      // The formula's ends, its box scrolled as far left and as far right as it goes, in either direction: it can be
      // read whole.
      const formula = box.querySelector('semantics > :first-child');
      box.scrollLeft = -box.scrollWidth;
      const left = formula.getBoundingClientRect().left - box.getBoundingClientRect().left;
      box.scrollLeft = box.scrollWidth;
      const right = box.getBoundingClientRect().right - formula.getBoundingClientRect().right;
      box.scrollLeft = 0;
      return {
        left, right,
        scrolls: box.scrollWidth > box.clientWidth + 1, overflow: getComputedStyle(box).overflowX,
        within: box.getBoundingClientRect().right <= column.right + 0.5 && box.getBoundingClientRect().left >= column.left - 0.5,
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        narrow: document.getElementById('integral').scrollWidth - document.getElementById('integral').clientWidth,
      };
    });
    assert.ok(read.scrolls, `${dir}: the wide formula is wider than its box`);
    assert.ok(read.left > -0.5 && read.right > -0.5, `${dir}: the formula is read whole, from one end to the other: ${read.left}, ${read.right}`);
    assert.equal(read.overflow, 'auto');
    assert.ok(read.within, `${dir}: its box stays in the column`);
    assert.equal(read.page, 0, `${dir}: the page does not widen`);
    assert.equal(read.narrow, 0, `${dir}: a formula that fits does not scroll`);
    await tab.close();
    }
  });

  test(`in ${name} a formula takes the text colour of the Surface it stands on, in both modes and on every Surface`, { timeout: 120000 }, async () => {
    const bands = SURFACE_KINDS.map((kind) => article(`<p>A formula, ${INLINE.euler}, in the text.</p>${BLOCK.integral}<p style="color: var(--kz-text)" class="probe">The Surface's text.</p>`, kind)).join('');
    for (const mode of ['light', 'dark']) {
      const { tab } = await open(browser(), bands, { mode });
      const colours = await tab.evaluate(() => [...document.querySelectorAll('.kz-band')].map((band) => ({
        kind: band.dataset.konziloSurface,
        text: getComputedStyle(band.querySelector('.probe')).color,
        formulas: [...band.querySelectorAll('math, math mi, math mo')].map((element) => getComputedStyle(element).color),
      })));
      for (const { kind, text, formulas } of colours) for (const colour of formulas) assert.equal(colour, text, `${mode}, ${kind}`);
      await tab.close();
    }
  });

  test(`in ${name} a page without a formula does not fetch the formulas' font, and a page with one does`, { timeout: 120000 }, async () => {
    const without = await open(browser(), article('<p>Words, and no formula.</p><h2>A heading</h2><p>More words.</p>'));
    assert.ok(without.requests.some((path) => path.startsWith(TYPEFACES)), 'the page fetches the typefaces of its text');
    assert.ok(!without.requests.some((path) => path.endsWith(MATH_FONT)), `no request for the font: ${without.requests}`);
    await without.tab.close();
    const withOne = await open(browser(), article(`<p>A formula, ${INLINE.euler}.</p>`));
    assert.ok(withOne.requests.some((path) => path.endsWith(MATH_FONT)), `a request for the font: ${withOne.requests}`);
    await withOne.tab.close();
  });

  test(`in ${name}, in print, a block formula shows whole and is kept on one page`, { timeout: 120000 }, async () => {
    const { tab } = await open(browser(), article(BODY), { width: 390, media: 'print' });
    const read = await tab.evaluate(() => [...document.querySelectorAll('.kz-math')].map((box) => ({ overflow: getComputedStyle(box).overflowX, breaks: getComputedStyle(box).breakInside })));
    for (const one of read) assert.deepEqual(one, { overflow: 'visible', breaks: 'avoid' });
    await tab.close();
  });
}
