// Layouts that larger text sizes, or one engine and not another, may break: at 16, 24 and 32px text.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { footerHtml } from '../../src/design/frame/footer-html.js';
import { headerHtml } from '../../src/design/frame/header-html.js';
import { renderMarkdown, testDesign } from '../lib/design.js';
import { picture } from './lib/designs.js';
import { inEngines } from './lib/engines.js';

const unscripted = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '');
const browsers = inEngines();
let styles;
before(async () => {
  styles = designStyles(testDesign());
}, { timeout: 120000 });

async function page(browser, body, { width = 1280, height = 800, text = 16 } = {}) {
  const tab = await browser.newPage({ viewport: { width, height } });
  await tab.setContent(`<!doctype html><html style="font-size: ${text}px"><head><style>${styles}</style></head><body data-konzilo-surface="page">${body}</body></html>`);
  return tab;
}
// How many items stand in each row of a grid: "4", "2+2" or "1+1+1+1".
const rows = (tab, selector) => tab.$eval(selector, (grid) => {
  const counts = new Map();
  for (const item of grid.children) { const top = Math.round(item.getBoundingClientRect().top); counts.set(top, (counts.get(top) ?? 0) + 1); }
  return [...counts.values()].join('+');
});

test('four Key Figures fall from four columns straight to two, never to three and one, and so does a series of four cards', { timeout: 240000 }, async () => {
  const figures = renderMarkdown(`:::list{type="figures"}\n\n${['1,200', '98 %', '24', '7'].map((value, i) => `- **${value}** Figure number ${i + 1}`).join('\n')}\n\n:::`);
  const cards = renderMarkdown(`:::cards\n\n${[1, 2, 3, 4].map((n) => `### Card ${n}\n\nA short text.`).join('\n\n')}\n\n:::`);
  const body = `<section class="kz-band"><div class="kz-band-content">${figures}${cards}</div></section>`;
  for (const [name, browser] of browsers) for (const text of [16, 24, 32]) for (const width of [1440, 1280, 1024, 800, 390]) {
    const tab = await page(browser, body, { width, text });
    for (const selector of ['.kz-key-figures', '.kz-cards']) assert.match(await rows(tab, selector), /^(4|2\+2|1\+1\+1\+1)$/, `${selector} in ${name} at ${text}px text and ${width}`);
    if (text === 16 && width >= 1280) for (const selector of ['.kz-key-figures', '.kz-cards']) assert.equal(await rows(tab, selector), '4', `${name} keeps four where four fit`);
    await tab.close();
  }
});

test('a long button label wraps within its column and the window, and its words break before they leave it', { timeout: 120000 }, async () => {
  const button = '<a class="kz-button" href="#">Download the complete annual collection overview</a>';
  const body = `<section class="kz-band"><div class="kz-band-content"><div class="probe" style="display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 1rem"><div>${button}</div><p>Text beside it.</p></div></div></section>`;
  for (const [name, browser] of browsers) for (const text of [16, 32]) {
    const tab = await page(browser, body, { width: 390, height: 844, text });
    const fit = await tab.$eval('.kz-button', (element) => {
      const box = element.getBoundingClientRect();
      const column = element.parentElement.getBoundingClientRect();
      return { inWindow: box.right <= innerWidth + 0.5, inColumn: box.right <= column.right + 0.5, contentFits: element.scrollWidth <= element.clientWidth + 1, centred: getComputedStyle(element).textAlign };
    });
    assert.deepEqual(fit, { inWindow: true, inColumn: true, contentFits: true, centred: 'center' }, `${name} at ${text}px text`);
    await tab.close();
  }
});

test('a checkbox and a radio button have one size in every engine, which follows the text size', { timeout: 120000 }, async () => {
  const field = '<form class="kz-form"><fieldset class="kz-form-field kz-form-radio"><legend>Choose</legend><div class="kz-form-choice"><input type="radio" id="one" name="choice" value="One"><label for="one">One</label></div></fieldset><div class="kz-form-field kz-form-checkbox"><input type="checkbox" id="two" name="two"><label for="two">Two</label></div></form>';
  for (const text of [16, 24]) {
    const sizes = [];
    for (const [, browser] of browsers) {
      const tab = await page(browser, field, { text });
      sizes.push(...await tab.$$eval('.kz-form input', (inputs) => inputs.map((input) => Math.round(input.getBoundingClientRect().width * 10) / 10)));
      await tab.close();
    }
    assert.equal(new Set(sizes).size, 1, `${sizes} at ${text}px text`);
    assert.ok(Math.abs(sizes[0] - 0.9167 * text) < 0.2, `${sizes[0]} at ${text}px text`);
  }
});

test('the megamenu drops its rows above and below where its columns fall to two', { timeout: 120000 }, async () => {
  const items = [1, 2, 3, 4].map((n) => ({ label: `Area ${n}`, href: `#${n}`, children: [{ label: 'Page', href: `#${n}-page` }] }));
  const header = headerHtml({ identity: { label: 'Example', href: '#', name: 'Example' }, menu: items, menuButton: { word: 'Menu' } }, { above: '<p>Above</p>', below: '<p>Below</p>' });
  for (const [name, browser] of browsers) for (const [width, shown] of [[1440, true], [961, true], [960, false], [600, false]]) {
    // A media query's rem is the browser's text size, not the page's: 60rem is 960px here.
    const tab = await page(browser, unscripted(header).replace(/hidden(?:="")?/g, '').replace(/popover(?:="[^"]*")?/g, ''), { width });
    const display = await tab.$$eval('.kz-megamenu-above, .kz-megamenu-below', (rows) => rows.map((row) => getComputedStyle(row).display !== 'none'));
    assert.deepEqual(display, [shown, shown], `${name} at ${width}`);
    await tab.close();
  }
});

test('a Heading Group stands a column-gap above what follows it in a Band, and the band\'s other content is untouched', { timeout: 120000 }, async () => {
  const group = '<hgroup class="kz-heading-group"><h2 class="kz-heading-group-heading" data-konzilo-type="heading-2">A heading</h2></hgroup>';
  const body = `<section class="kz-band"><div class="kz-band-content">${group}<p class="next" style="margin: 0">Content after it.</p></div></section><section class="kz-band"><div class="kz-band-content">${group}</div></section>`;
  for (const [name, browser] of browsers) {
    const tab = await page(browser, body);
    const { space, gap, last } = await tab.evaluate(() => {
      const [first, second] = document.querySelectorAll('.kz-heading-group');
      const probe = document.body.appendChild(document.createElement('div'));
      probe.style.blockSize = 'var(--kz-space-column-gap)';
      const gap = probe.getBoundingClientRect().height;
      return { space: document.querySelector('.next').getBoundingClientRect().top - first.getBoundingClientRect().bottom, gap, last: getComputedStyle(second).marginBlockEnd };
    });
    assert.ok(gap > 0 && Math.abs(space - gap) < 0.5, `${name}: ${space} against ${gap}`);
    assert.equal(last, '0px', `${name}: nothing follows the second`);
    await tab.close();
  }
});
