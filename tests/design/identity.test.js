// The site's identity in the header, its logo, its name and its slogan, measured in the browsers' own pixels: that they
// line up as the eye sees it, however the design places them.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { designStyles } from '../../src/design/draw.js';
import { headerHtml } from '../../src/design/frame/header-html.js';
import { designWith, picture } from './lib/designs.js';
import { ENGINES, inEngines } from './lib/engines.js';
import { decodePng, inkBounds } from './lib/ink.js';
import { serve } from './lib/serve.js';

const IDENTITIES = ['logo', 'name', 'both'];
const PLACES = ['beside', 'below'];

// A line of words stands on its baseline up to its cap height, so
// these capitals' ink is what the optical middle is defined by, and the logo's ink fills its box.
const browsers = inEngines();
// Two of the default design's typefaces, each with its own measures.
const FACES = ['Mona Sans', 'Mona Sans Mono'];
const WORDS = 'HEH';
const SCALE = 4;
const LIMIT = 1;
let server;
const documents = new Map();
before(async () => {
  server = await serve(fileURLToPath(new URL('../../src/design/default/', import.meta.url)), { pages: documents });
});
after(() => server.close());

function documentFor(face, direction) {
  const logo = picture(36, 36, '#000');
  const design = designWith({ values: { '--kz-typeface-main': `"${face}"`, '--kz-typeface-heading': `"${face}"` } });
  const rows = [];
  for (const identity of IDENTITIES) for (const place of PLACES) for (const axis of ['row', 'column']) {
    rows.push(headerHtml({ id: `${identity}-${place}-${axis}`, 'data-konzilo-header-step': 'none', identity: { label: WORDS, href: '#home', slogan: WORDS, sloganPlace: place, brandAxis: axis, name: identity === 'logo' ? undefined : WORDS, logo: identity === 'name' ? undefined : { light: logo, dark: logo } } }));
  }
  return `<!doctype html><html lang="en" dir="${direction}"><head><style>${designStyles(design)}
    .measuring .kz-header * { visibility: hidden; }
    .measuring .kz-header [data-measure], .measuring .kz-header [data-measure] * { visibility: visible; }
    .measuring .kz-header .kz-header-slogan::after { visibility: hidden; }
    .measuring-line .kz-header .kz-header-slogan::after { visibility: visible; border-color: #000; }
    .measuring-line .kz-header .kz-header-slogan > span { visibility: hidden; }
  </style></head><body data-konzilo-surface="page">${rows.join('')}</body></html>`;
}

// Each part's own ink and box, in CSS pixels, with everything else hidden.
async function measure(page, row, selector, { line = false } = {}) {
  const part = page.locator(`#${row} ${selector}`);
  await part.evaluate((node, asLine) => {
    document.querySelectorAll('[data-measure]').forEach((other) => other.removeAttribute('data-measure'));
    node.setAttribute('data-measure', '');
    document.body.classList.add('measuring');
    document.body.classList.toggle('measuring-line', asLine);
  }, line);
  const bar = await page.locator(`#${row} .kz-header-bar`).boundingBox();
  const shot = decodePng(await page.screenshot({ clip: bar }));
  const ink = inkBounds(shot, 64);
  const box = await part.boundingBox();
  assert.ok(ink, `${row} ${selector} has ink`);
  const at = (edge, origin) => origin + edge / SCALE;
  return {
    ink: { top: at(ink.top, bar.y), bottom: at(ink.bottom, bar.y), left: at(ink.left, bar.x), right: at(ink.right, bar.x) },
    middle: (at(ink.top, bar.y) + at(ink.bottom, bar.y)) / 2,
    box,
  };
}

for (const engine of ENGINES) {
  test(`in ${engine} the identity's parts line up within a pixel, in two typefaces and both directions`, { timeout: 120000 }, async (t) => {
    const [name, browser] = browsers.find(([one]) => one === engine);
    for (const face of FACES) for (const direction of ['ltr', 'rtl']) {
      const path = `/${face.replaceAll(' ', '-')}-${direction}`;
      documents.set(path, documentFor(face, direction));
      const context = await browser.newContext({ viewport: { width: 900, height: 1600 }, deviceScaleFactor: SCALE });
      const page = await context.newPage();
      await page.goto(server.origin + path);
      const family = await page.evaluate(async () => {
        const name = getComputedStyle(document.querySelector('.kz-brand-name'));
        await document.fonts.load(`${name.fontWeight} 24px ${name.fontFamily}`);
        await document.fonts.load(`16px ${getComputedStyle(document.body).fontFamily}`);
        await document.fonts.ready;
        return name.fontFamily;
      });
      assert.ok(family.includes(face), `the name is set in ${face}, not ${family}`);
      const close = (a, b, what, limit = LIMIT) => assert.ok(Math.abs(a - b) <= limit, `${name}, ${face}, ${direction}: ${what}: ${a} and ${b}`);
      const startOf = (box) => (direction === 'ltr' ? box.x : box.x + box.width);

      // Beside: logo, name, slogan and the hairline, all on one line, the slogan at the end side.
      const logo = await measure(page, 'both-beside-row', '.kz-brand-logo');
      const brandName = await measure(page, 'both-beside-row', '.kz-brand-name');
      const slogan = await measure(page, 'both-beside-row', '.kz-header-slogan');
      const line = await measure(page, 'both-beside-row', '.kz-header-slogan', { line: true });
      const report = `${face} ${direction}: logo ${logo.middle.toFixed(2)}, name ${brandName.middle.toFixed(2)}, slogan ${slogan.middle.toFixed(2)}, line ${line.middle.toFixed(2)}`;
      t.diagnostic(report);
      close(logo.middle, brandName.middle, 'logo and name');
      close(logo.middle, slogan.middle, 'logo and slogan');
      close(logo.middle, line.middle, 'logo and hairline');
      assert.ok(direction === 'ltr' ? slogan.box.x > brandName.box.x + brandName.box.width : slogan.box.x + slogan.box.width < brandName.box.x, `${report}: the slogan stands at the end side`);
      assert.equal(logo.box.height, 36);
      close(brandName.box.height, brandName.ink.bottom - brandName.ink.top, 'the name\'s box is as tall as its capitals');

      // Logo alone and name alone, the slogan beside.
      close((await measure(page, 'logo-beside-row', '.kz-brand-logo')).middle, (await measure(page, 'logo-beside-row', '.kz-header-slogan')).middle, 'logo alone and slogan');
      close((await measure(page, 'name-beside-row', '.kz-brand-name')).middle, (await measure(page, 'name-beside-row', '.kz-header-slogan')).middle, 'name alone and slogan');

      // Below, with both: the logo beside the two lines, the slogan from the name's start edge.
      const belowLogo = await measure(page, 'both-below-row', '.kz-brand-logo');
      const belowName = await measure(page, 'both-below-row', '.kz-brand-name');
      const belowSlogan = await measure(page, 'both-below-row', '.kz-header-slogan');
      close(belowLogo.middle, (belowName.ink.top + belowSlogan.ink.bottom) / 2, 'the logo and the two lines');
      close(startOf(belowName.box), startOf(belowSlogan.box), 'the boxes of name and slogan start together', 0.05);
      assert.ok(belowSlogan.ink.top > belowName.ink.bottom, `${report}: the slogan stands under the name`);
      assert.ok(direction === 'ltr' ? belowName.box.x >= belowLogo.box.x + belowLogo.box.width : belowName.box.x + belowName.box.width <= belowLogo.box.x, `${report}: the logo stands beside them`);

      // Below, with one of them: from its start edge.
      for (const [row, part] of [['logo-below-row', '.kz-brand-logo'], ['name-below-row', '.kz-brand-name']]) {
        const first = await measure(page, row, part);
        const under = await measure(page, row, '.kz-header-slogan');
        close(startOf(first.box), startOf(under.box), `${row}: the slogan starts where it starts`, 0.05);
        assert.ok(under.ink.top > first.ink.bottom, `${row}: the slogan stands under it`);
      }

      // Stacked: all from one start edge, the slogan following them when below.
      const stackedLogo = await measure(page, 'both-below-column', '.kz-brand-logo');
      const stackedName = await measure(page, 'both-below-column', '.kz-brand-name');
      const stackedSlogan = await measure(page, 'both-below-column', '.kz-header-slogan');
      close(startOf(stackedLogo.box), startOf(stackedName.box), 'stacked logo and name', 0.05);
      close(startOf(stackedName.box), startOf(stackedSlogan.box), 'stacked name and slogan', 0.05);
      assert.ok(stackedLogo.ink.bottom < stackedName.ink.top && stackedName.ink.bottom < stackedSlogan.ink.top, `${report}: the stack runs logo, name, slogan`);

      // What the bar reads for its height is what the identity takes, with nothing shifted past it.
      const identity = await page.locator('#both-below-column .kz-brand').boundingBox();
      close(identity.height, stackedName.ink.bottom - stackedLogo.ink.top, 'a stack\'s box is as tall as its ink');
      for (const row of ['both-beside-row', 'both-below-row', 'logo-below-row']) {
        const bar = await page.locator(`#${row} .kz-header-bar`).boundingBox();
        const whole = await page.locator(`#${row} .kz-header-identity`).evaluate((node) => { const { height } = node.getBoundingClientRect(); return height - 16; });
        assert.ok(bar.height <= Math.max(64, whole + 24) + 1, `${row}: the bar is ${bar.height} for an identity of ${whole}`);
      }
      await context.close();
    }
  });
}
