// The one-colour picture (one-color.css): a picture drawn in one colour by its own shape, as a CSS mask filled with the
// colour of the text round it, which a card's symbol uses, `symbol="item"` and `symbol="heading"`, and is read on here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { testDesign } from '../lib/design.js';
import { inEngines } from './lib/engines.js';
import { decodePng } from './lib/ink.js';
import { encodePng } from './lib/png.js';
import { oneColor } from '../../src/design/render/one-color.js';


// The pictures: a black one-colour SVG, the same shape as a PNG with transparency, and a green PNG with none, a photo's
// case. Each is square, a disc in the middle of the transparent ones, so the middle of the box's start is the shape.
const SIZE = 400;
const disc = (x, y) => (x - SIZE / 2) ** 2 + (y - SIZE / 2) ** 2 < (0.45 * SIZE) ** 2;
const FILES = {
  'black.svg': ['image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.8"/></svg>'],
  'clear.png': ['image/png', encodePng(SIZE, SIZE, (x, y) => (disc(x, y) ? [0, 0, 0, 255] : [0, 0, 0, 0]))],
  'photo.png': ['image/png', encodePng(SIZE, SIZE, () => [0, 160, 0, 255])],
  // A drawing that fills its whole frame, of other proportions than the box, has no transparency either.
  'photo.svg': ['image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#00a000"/></svg>'],
};
const GREEN = [0, 160, 0];
const SURFACES = ['page', 'inverse', 'brand'];
const browsers = inEngines();
const styles = designStyles(testDesign());

// A card with each picture as its symbol, by the card, on each Surface, as the renderer writes it; and beside each
// series a swatch of the accent, which the symbol's shape is to take.
const symbol = (file, alt = '') => `<span ${Object.entries(oneColor(`/${file}`, { class: 'kz-card-symbol' })).map(([name, value]) => `${name}="${value.replace(/"/g, '&quot;')}"`).join(' ')}><img src="/${file}" alt="${alt}"></span>`;
const series = (surface) => `<section class="kz-band kz-section" data-konzilo-surface="${surface}" id="on-${surface}"><div class="kz-band-content">
  <i class="swatch" style="display: block; inline-size: 2rem; block-size: 2rem; background: var(--kz-accent)"></i>
  <div class="kz-card-grid kz-cards" data-konzilo-symbol="item">${Object.keys(FILES).map((file) => `<article class="kz-card">${symbol(file)}<h3 class="kz-card-heading" data-konzilo-type="heading-5">${file}</h3></article>`).join('')}</div>
</div></section>`;

async function page(browser, mode, body = SURFACES.map(series).join('')) {
  const tab = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await tab.route('https://fixture.test/**', (route) => {
    const file = FILES[new URL(route.request().url()).pathname.slice(1)];
    return file ? route.fulfill({ body: file[1], contentType: file[0] }) : route.fulfill({ body: '<!doctype html><title>Fixture</title>', contentType: 'text/html' });
  });
  await tab.goto('https://fixture.test/');
  await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="${mode}"><head><base href="https://fixture.test/"><style>${styles}</style></head><body data-konzilo-surface="page"><div class="kz-page">${body}</div></body></html>`, { waitUntil: 'load' });
  await tab.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
  return tab;
}

// The colour a screenshot shows in the middle of an element's start square, where each picture is drawn.
async function drawn(tab, selector) {
  const element = tab.locator(selector);
  const box = await element.boundingBox();
  const shot = decodePng(await tab.screenshot({ clip: { x: box.x, y: box.y, width: box.height, height: box.height } }));
  const at = (Math.floor(shot.height / 2) * shot.width + Math.floor(shot.width / 2)) * shot.channels;
  return [...shot.pixels.subarray(at, at + 3)];
}
const near = (a, b) => a.every((value, i) => Math.abs(value - b[i]) <= 6);

test('a card\'s symbol takes the accent of its Surface by its shape, an SVG and a PNG with transparency alike, and a photo is drawn as it is', { timeout: 240000 }, async () => {
  for (const [name, browser] of browsers) for (const mode of ['light', 'dark']) {
    const tab = await page(browser, mode);
    for (const surface of SURFACES) {
      const accent = await drawn(tab, `#on-${surface} .swatch`);
      const fills = await tab.$$eval(`#on-${surface} .kz-card-symbol`, (symbols) => symbols.map((one) => {
        const probe = one.appendChild(document.createElement('i'));
        probe.style.backgroundColor = 'var(--kz-accent)';
        const role = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return getComputedStyle(one, '::before').backgroundColor === role;
      }));
      assert.deepEqual(fills, [true, true, true, true], `${name}, ${mode}, ${surface}: the mask is filled with the accent`);
      const [svg, png, photo, drawing] = await Promise.all([1, 2, 3, 4].map((n) => drawn(tab, `#on-${surface} .kz-card:nth-child(${n}) .kz-card-symbol`)));
      assert.ok(near(svg, accent), `${name}, ${mode}, ${surface}: the SVG is ${svg}, the accent ${accent}`);
      assert.ok(near(png, accent), `${name}, ${mode}, ${surface}: the PNG is ${png}, the accent ${accent}`);
      assert.ok(near(photo, GREEN), `${name}, ${mode}, ${surface}: the photo is ${photo}`);
      assert.ok(near(drawing, GREEN), `${name}, ${mode}, ${surface}: the drawing that fills its frame is ${drawing}`);
    }
    await tab.close();
  }
});

test('the symbol keeps its alternative text as its name, stays visible in forced colours and prints in the accent', { timeout: 240000 }, async () => {
  const named = `<section class="kz-band kz-section" data-konzilo-surface="page" id="named"><div class="kz-band-content"><div class="kz-card-grid kz-cards" data-konzilo-symbol="heading">
    <article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5">${symbol('black.svg', 'A disc')}Named</h3></article>
    <article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5">${symbol('clear.png')}Decorative</h3></article>
  </div></div></section>`;
  for (const [name, browser] of browsers) {
    const tab = await page(browser, 'light', named + series('page'));
    assert.equal(await tab.getByRole('img', { name: 'A disc' }).count(), 1, `${name}: the picture is named by its alternative text`);
    assert.equal(await tab.locator('#named').getByRole('img').count(), 1, `${name}: an empty alternative text leaves the picture decorative`);
    // In the heading too the shape takes the accent.
    const accent = await drawn(tab, '#on-page .swatch');
    assert.ok(near(await drawn(tab, '#named .kz-card:nth-child(2) .kz-card-symbol'), accent), `${name}: a symbol in its heading`);

    await tab.emulateMedia({ media: 'print' });
    const printed = await tab.$eval('#on-page .kz-card-symbol', (one) => { const style = getComputedStyle(one, '::before'); return style.printColorAdjust ?? style.webkitPrintColorAdjust; });
    assert.equal(printed, 'exact', `${name}: the fill prints`);
    assert.ok(near(await drawn(tab, '#on-page .kz-card:nth-child(1) .kz-card-symbol'), accent), `${name}: in print`);
    await tab.emulateMedia({ media: 'screen', forcedColors: 'active' });
    // WebKit answers the media query but forces no colour, and has no forced-color-adjust: there the symbol need only show.
    if (await tab.evaluate(() => matchMedia('(forced-colors: active)').matches)) {
      const forces = await tab.evaluate(() => CSS.supports('forced-color-adjust', 'none'));
      const ground = await drawn(tab, '#on-page .kz-card:nth-child(1) .kz-card-heading');
      const shape = await drawn(tab, '#on-page .kz-card:nth-child(1) .kz-card-symbol');
      const text = await tab.$eval('#on-page .kz-card-symbol', (one) => {
        const probe = one.appendChild(document.createElement('i'));
        probe.style.cssText = 'forced-color-adjust: none; background-color: CanvasText';
        const colour = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return colour === getComputedStyle(one, '::before').backgroundColor;
      });
      if (forces) assert.ok(text, `${name}: in forced colours the fill is the system's text colour`);
      assert.ok(!near(shape, ground), `${name}: in forced colours the symbol shows, ${shape} on ${ground}`);
    }
    await tab.close();
  }
});

test('in a page written from right to left the symbol stands at the start of its box, at the right', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await page(browser, 'light', `<div dir="rtl">${series('page')}</div>`);
    const accent = await drawn(tab, '#on-page .swatch');
    const box = await tab.locator('#on-page .kz-card:nth-child(1) .kz-card-symbol').boundingBox();
    const shot = decodePng(await tab.screenshot({ clip: { x: box.x + box.width - box.height, y: box.y, width: box.height, height: box.height } }));
    const at = (Math.floor(shot.height / 2) * shot.width + Math.floor(shot.width / 2)) * shot.channels;
    assert.ok(near([...shot.pixels.subarray(at, at + 3)], accent), name);
    await tab.close();
  }
});

test('without its shape, where a site\'s policy refuses the style, the picture is drawn as its file and no fill shows', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await page(browser, 'light', series('page').replace(/ style="--kz-one-color-shape: [^"]*"/g, ''));
    for (const [n, colour] of [[1, [0, 0, 0]], [3, GREEN]]) {
      const shown = await drawn(tab, `#on-page .kz-card:nth-child(${n}) .kz-card-symbol`);
      assert.ok(near(shown, colour), `${name}, card ${n}: ${shown}`);
    }
    await tab.close();
  }
});
