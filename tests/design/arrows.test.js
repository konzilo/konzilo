// Every arrow the design draws points the way the convention for where it sits says, in each state and in either
// direction of writing. The way an arrow points is read from what the browser
// draws: the corner its strokes meet in, or the tip of its icon, turned by its computed transform, scale and rotation.
//
// - A marker before its label is a disclosure triangle: towards the text's end while closed, down while open.
// - A chevron at the end of a row is an accordion's, and a menu button's opens a panel below it: down closed, up open.
// - An arrow that leads on points the way of the writing, and so does a mark between two breadcrumbs; the way up
//   a level points back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iconHtml } from '../../src/design/directives/icons.js';
import { designStyles } from '../../src/design/draw.js';
import { headerHtml } from '../../src/design/frame/header-html.js';
import { pageContext } from '../../src/design/render/context.js';
import { breadcrumbsHtml } from '../../src/design/render/render.js';
import { renderMarkdown, testDesign } from '../lib/design.js';
import { inEngines } from './lib/engines.js';

// The core's consent markup, as a built site has it, with its dialog.
const consent = `${readFileSync(new URL('fixtures/built-page.html', import.meta.url), 'utf8').match(/<div class="kz-consent"[\s\S]*?<\/dialog>/)[0]}</div>`;
const breadcrumbs = (id, settings) => `<div id="${id}">${breadcrumbsHtml(pageContext({ design: testDesign({ breadcrumbs: { current: true, ...settings } }), breadcrumbs: [{ name: 'Home', href: '/' }, { name: 'Notes', href: '/notes/' }, { name: 'A note', href: '/notes/a/' }] }))}</div>`;

const sheets = designStyles(testDesign());
const markup = [
  consent,
  renderMarkdown(':::accordion\n\n### A question?\n\nAn answer.\n\n### Another?\n\nAnother answer.\n\n:::'),
  headerHtml({ identity: { label: 'Example', href: '/', name: 'Example' }, menu: [{ label: 'One', href: '/one', children: [{ label: 'One A', href: '/one/a' }] }], menuButton: { word: 'Menu' } }),
  // As a template of a site's own writes a button whose arrow leads on.
  `<a class="kz-button" data-konzilo-variant="arrow" href="#more">See every plan${iconHtml('arrow-right', 'kz-button-arrow')}</a>`,
  renderMarkdown(':::cards{type="navigation"}\n\n### [Plans](/plans/)\n\nWhere this page leads.\n\n### [Prices](/prices/)\n\nWhat it costs.\n\n:::'),
  '<ul class="kz-cards"><li>A card</li></ul><ul class="kz-actions"><li><a class="kz-action" data-konzilo-main-action href="#all">Every card</a></li></ul>',
  breadcrumbs('breadcrumbs-chevron', { separator: 'chevron' }),
  breadcrumbs('breadcrumbs-arrow', { separator: 'arrow' }),
  breadcrumbs('breadcrumbs-parent', { narrow: 'parent' }),
].join('');

// The way each arrow points, by its selector, as the page draws it now.
const ways = (page) => page.evaluate(() => {
  const name = (x, y) => {
    const angle = Math.atan2(y, x) * 180 / Math.PI;
    const near = (to) => Math.abs(((angle - to + 540) % 360) - 180) < 10;
    return near(0) ? 'right' : near(90) ? 'down' : near(180) ? 'left' : near(-90) ? 'up' : `askew at ${Math.round(angle)}°`;
  };
  // `tip` is where the drawing points before any transform; without it, the corner its strokes meet in.
  const drawn = (element, pseudo, tip) => {
    const style = getComputedStyle(element, pseudo);
    const stroke = (side) => Number.parseFloat(style[`border${side}Width`]) > 0 ? 1 : 0;
    let [x, y] = tip ?? [stroke('Right') - stroke('Left'), stroke('Bottom') - stroke('Top')];
    if (style.transform !== 'none') {
      const [a, b, c, d] = style.transform.slice(style.transform.indexOf('(') + 1).split(',').map(Number);
      [x, y] = [a * x + c * y, b * x + d * y];
    }
    if (style.scale !== 'none') {
      const [sx, sy = sx] = style.scale.split(' ').map(Number);
      [x, y] = [x * sx, y * sy];
    }
    if (style.rotate !== 'none') {
      const turn = Number.parseFloat(style.rotate.match(/(-?[\d.]+)deg$/)[1]) * Math.PI / 180;
      [x, y] = [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)];
    }
    return name(x, y);
  };
  const glyph = (element, pseudo) => ({ '"›"': 'right', '"‹"': 'left', '"→"': 'right', '"←"': 'left' })[getComputedStyle(element, pseudo).content] ?? getComputedStyle(element, pseudo).content;
  const DOWN = [0, 1], END = [1, 0];
  const one = (selector) => document.querySelector(selector);
  return {
    'core consent services': drawn(one('.kz-consent-services > summary'), '::before'),
    accordion: drawn(one('.kz-accordion-chevron'), null, DOWN),
    'menu button': drawn(one('.kz-header-chevron'), null, DOWN),
    'arrow button': drawn(one('.kz-button-arrow'), null, END),
    'card that leads on': drawn(one('.kz-card-arrow'), null, END),
    'lone action after a series': drawn(one('.kz-cards + .kz-actions .kz-action'), '::after'),
    'chevron between steps': glyph(one('#breadcrumbs-chevron li:nth-child(2) .kz-breadcrumbs-separator'), '::before'),
    'arrow between steps': glyph(one('#breadcrumbs-arrow li:nth-child(2) .kz-breadcrumbs-separator'), '::before'),
  };
});

const open = (page) => page.evaluate(() => {
  for (const details of document.querySelectorAll('details')) details.open = true;
  document.querySelector('.kz-megamenu').showModal();
});

const browsers = inEngines();

for (const dir of ['ltr', 'rtl']) {
  const end = dir === 'ltr' ? 'right' : 'left', start = dir === 'ltr' ? 'left' : 'right';
  test(`every arrow points the way its convention says, closed and open, ${dir}`, { timeout: 120000 }, async () => {
    for (const [name, browser] of browsers) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      // No arrow is caught halfway through its turn.
      await page.setContent(`<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="light"><head><meta charset="utf-8"><style>${sheets}</style><style>*, ::before, ::after { transition: none !important; }</style></head><body data-konzilo-surface="page">${markup}</body></html>`);
      const leading = { 'arrow button': end, 'card that leads on': end, 'lone action after a series': end, 'chevron between steps': end, 'arrow between steps': end };
      assert.deepEqual(await ways(page), { 'core consent services': end, accordion: 'down', 'menu button': 'down', ...leading }, `${name}, closed`);
      await open(page);
      assert.deepEqual(await ways(page), { 'core consent services': 'down', accordion: 'up', 'menu button': 'up', ...leading }, `${name}, open`);
      // On a phone the breadcrumbs may show only the way up a level, which points back.
      await page.setViewportSize({ width: 375, height: 800 });
      const back = await page.$eval('#breadcrumbs-parent li:nth-last-child(2) a', (link) => getComputedStyle(link, '::before').content);
      assert.equal(back, dir === 'ltr' ? '"←"' : '"→"', `${name}: the way up a level points ${start}`);
      await context.close();
    }
  });
}
