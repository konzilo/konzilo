// The colours of a design's logos, its setting `logos.colors`. In one colour, a hero's logo and each logo of a list of
// logos is a one-colour picture (one-color.css) in the text's colour of the Surface it stands on; in their own colours,
// each is drawn as its file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { oneColor } from '../../src/design/render/one-color.js';
import { testDesign } from '../lib/design.js';
import { inEngines } from './lib/engines.js';
import { decodePng } from './lib/ink.js';
import { encodePng } from './lib/png.js';
import { steady } from './lib/settle.js';

// The pictures: a black one-colour SVG, the same shape as a PNG with transparency, a wide wordmark, and a green PNG with
// none, a photo's case. The middle of each is its shape.
const SIZE = 400;
const disc = (x, y) => (x - SIZE / 2) ** 2 + (y - SIZE / 2) ** 2 < (0.45 * SIZE) ** 2;
const FILES = {
  'black.svg': ['image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.8"/></svg>'],
  'clear.png': ['image/png', encodePng(SIZE, SIZE, (x, y) => (disc(x, y) ? [0, 0, 0, 255] : [0, 0, 0, 0]))],
  'wide.svg': ['image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 24"><rect x="4" y="4" width="88" height="16" rx="4"/></svg>'],
  // A wordmark ten times as wide as high, wider than a hero's logo may be, so drawn narrower and lower than its file.
  'banner.png': ['image/png', encodePng(1000, 100, (x, y) => (x >= 20 && x < 980 && y >= 20 && y < 80 ? [0, 0, 0, 255] : [0, 0, 0, 0]))],
  'photo.png': ['image/png', encodePng(SIZE, SIZE, () => [0, 160, 0, 255])],
};
const BLACK = [0, 0, 0];
const GREEN = [0, 160, 0];
const SURFACES = ['page', 'inverse'];
const near = (a, b) => a.every((value, i) => Math.abs(value - b[i]) <= 8);

const browsers = inEngines();

// A logo as the renderer writes it: its <img> in `.kz-logo`, a one-colour picture of it (src/design/render/render.js).
const logo = (file, alt, img = '', colors = undefined) => {
  const attributes = Object.entries(oneColor(`/${file}`, { class: 'kz-logo', ...(colors ? { 'data-konzilo-colors': colors } : {}) })).map(([name, value]) => `${name}="${value.replace(/"/g, '&quot;')}"`).join(' ');
  return `<span ${attributes}><img${img} src="/${file}" alt="${alt}"></span>`;
};
// On each Surface, a list of logos, one of them a link, and a hero for each picture; and a hero with a picture behind its
// text, under each overlay. Beside each, a swatch of the text's colour, which a logo's shape is to take.
const swatch = '<i class="swatch" style="display: block; inline-size: 2rem; block-size: 2rem; background: var(--kz-text)"></i>';
// A list or a hero given colours of its own has `data-konzilo-colors` as the renderer writes it, and an id of its own.
const list = (surface, colors = undefined) => `<section class="kz-band kz-section" data-konzilo-surface="${surface}" id="list-${surface}${colors ? `-${colors}` : ''}"><div class="kz-band-content">${swatch}
  <div class="kz-logos"${colors ? ` data-konzilo-colors="${colors}"` : ''}><p class="kz-logos-label" data-konzilo-type="label">Trusted by</p><ul class="kz-logos-list" role="list">
    <li>${logo('black.svg', 'Black')}</li><li><a href="#clear">${logo('clear.png', 'Clear')}</a></li><li>${logo('wide.svg', 'Wide')}</li><li>${logo('banner.png', 'Banner')}</li><li>${logo('photo.png', 'Photo')}</li>
  </ul></div></div></section>`;
const hero = (surface, file, id, behind = '', colors = undefined) => `<section class="kz-band kz-hero" data-konzilo-surface="${surface}" data-konzilo-height="third" data-konzilo-place="bottom" id="${id}"><div class="kz-band-content kz-hero-content"><div class="kz-hero-text">
  ${logo(file, file, ' class="kz-hero-logo" loading="eager"', colors)}<hgroup class="kz-heading-group"><h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">A title</h1></hgroup>${swatch}
  </div></div>${behind}</section>`;
const LOGOS = ['black.svg', 'clear.png', 'wide.svg', 'banner.png', 'photo.png'];
const BODY = [
  ...SURFACES.flatMap((surface) => [list(surface), ...LOGOS.map((file, n) => hero(surface, file, `hero-${surface}-${n + 1}`))]),
  ...['dark', 'light'].flatMap((overlay) => LOGOS.map((file, n) => hero(`picture-${overlay}`, file, `hero-picture-${overlay}-${n + 1}`, '<img class="kz-band-picture" src="/photo.png" alt="A field" loading="eager">'))),
].join('');

async function open(browser, mode, { colors, body = BODY, width = 1280 } = {}) {
  const tab = await browser.newPage({ viewport: { width, height: 900 } });
  await tab.route('https://fixture.test/**', (route) => {
    const file = FILES[new URL(route.request().url()).pathname.slice(1)];
    return file ? route.fulfill({ body: file[1], contentType: file[0] }) : route.fulfill({ body: '<!doctype html><title>Fixture</title>', contentType: 'text/html' });
  });
  await tab.goto('https://fixture.test/');
  const styles = designStyles(testDesign(colors ? { logos: { colors } } : {}));
  await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="${mode}"><head><base href="https://fixture.test/"><style>${styles}</style></head><body data-konzilo-surface="page"><div class="kz-page"><main>${body}</main></div></body></html>`, { waitUntil: 'load' });
  // Every face and picture in place, and every mask's picture decoded, which the page asks for apart from its own load;
  // what is then drawn is screenshot once it holds still (drawn, below).
  await tab.evaluate(() => Promise.all([
    ...[...document.images].map((image) => image.decode()),
    ...[...document.querySelectorAll('.kz-one-color')].map((logo) => {
      const picture = new Image();
      picture.src = /url\(\s*(["']?)(.*?)\1\s*\)/.exec(getComputedStyle(logo).getPropertyValue('--kz-one-color-shape'))[2];
      return picture.decode();
    }),
    document.fonts.ready,
  ]));
  return tab;
}

// One picture of the whole page, once it holds still, and the colour it shows in the middle of an element.
async function drawing(tab) {
  const shot = decodePng(await steady(tab, { fullPage: true }));
  return async (locator) => {
    const { x, y, width, height } = await locator.evaluate((element) => { const box = element.getBoundingClientRect(); return { x: box.x + scrollX, y: box.y + scrollY, width: box.width, height: box.height }; });
    const at = (Math.floor(y + height / 2) * shot.width + Math.floor(x + width / 2)) * shot.channels;
    return [...shot.pixels.subarray(at, at + 3)];
  };
}
const BANDS = [...SURFACES.map((surface) => `#list-${surface}`), ...[...SURFACES, 'picture-dark', 'picture-light'].flatMap((surface) => LOGOS.map((_, n) => `#hero-${surface}-${n + 1}`))];

test('in one colour a list\'s logos and a hero\'s logo take the text\'s colour of their Surface by their shape, and a photo is drawn as it is', { timeout: 300000 }, async () => {
  for (const [name, browser] of browsers) for (const mode of ['light', 'dark']) {
    const tab = await open(browser, mode, { colors: 'one' });
    const drawn = await drawing(tab);
    for (const band of BANDS) {
      const where = `${name}, ${mode}, ${band}`;
      const read = await tab.$eval(band, (element) => [...element.querySelectorAll('.kz-logo')].map((one) => {
        const probe = one.appendChild(document.createElement('i'));
        probe.style.backgroundColor = 'var(--kz-text)';
        const role = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const [outer, inner] = [one.getBoundingClientRect(), one.querySelector('img').getBoundingClientRect()];
        return { filled: getComputedStyle(one, '::before').backgroundColor === role, fits: ['left', 'top', 'width', 'height'].every((side) => Math.abs(outer[side] - inner[side]) < 0.5) };
      }));
      assert.ok(read.length > 0 && read.every(({ filled }) => filled), `${where}: the mask is filled with the text's colour`);
      assert.ok(read.every(({ fits }) => fits), `${where}: each logo's box is its picture's`);
      const text = await drawn(tab.locator(`${band} .swatch`));
      const logos = tab.locator(`${band} .kz-logo`);
      for (let n = 0; n < await logos.count(); n++) {
        const shown = await drawn(logos.nth(n));
        const file = band.startsWith('#list') ? LOGOS[n] : LOGOS[Number(band.slice(-1)) - 1];
        if (file === 'photo.png') assert.ok(near(shown, GREEN), `${where}: the photo is drawn as it is, ${shown}`);
        else assert.ok(near(shown, text), `${where}: ${file} is ${shown}, the text ${text}`);
      }
    }
    await tab.close();
  }
});

// The page with each <img> where the renderer wrote it, and no one-colour picture round it.
const unwrapped = (html) => html.replace(/<span class="kz-logo[^"]*"(?: style="[^"]*")?>(<img[^>]*>)<\/span>/g, '$1');

test('in their own colours, every logo is drawn as its file, the page exactly as with no one-colour picture in it', { timeout: 300000 }, async () => {
  assert.equal(unwrapped(BODY).includes('kz-logo"'), false);
  for (const [name, browser] of browsers) for (const mode of ['light', 'dark']) {
    const own = await open(browser, mode, { colors: 'own' });
    const drawn = await drawing(own);
    for (const [band, file] of [['#list-inverse', 0], ['#hero-inverse-2', 0], ['#hero-picture-dark-3', 0], ['#list-page', 4]]) {
      const shown = await drawn(own.locator(`${band} .kz-logo`).nth(file));
      assert.ok(near(shown, file === 4 ? GREEN : BLACK), `${name}, ${mode}, ${band}: ${shown}`);
    }
    const before = await open(browser, mode, { colors: 'own', body: unwrapped(BODY) });
    const [now, then] = await Promise.all([own, before].map((tab) => steady(tab, { fullPage: true })));
    assert.ok(now.equals(then), `${name}, ${mode}: the page is drawn byte for byte as without them`);
    await Promise.all([own.close(), before.close()]);
  }
  // In the narrowest window too, where a wide logo is as wide as its row.
  for (const [name, browser] of browsers) {
    const [now, then] = await Promise.all([BODY, unwrapped(BODY)].map(async (body) => {
      const tab = await open(browser, 'light', { colors: 'own', body, width: 320 });
      const shot = await steady(tab, { fullPage: true });
      await tab.close();
      return shot;
    }));
    assert.ok(now.equals(then), `${name}, 320px: the page is drawn byte for byte as without them`);
    const tab = await open(browser, 'light', { colors: 'one', width: 320 });
    const misfits = await tab.$$eval('.kz-logo', (logos) => logos.filter((one) => {
      const [outer, inner] = [one.getBoundingClientRect(), one.querySelector('img').getBoundingClientRect()];
      return !['left', 'top', 'width', 'height'].every((side) => Math.abs(outer[side] - inner[side]) < 0.5);
    }).map((one) => one.querySelector('img').alt));
    assert.deepEqual(misfits, [], `${name}, 320px: each logo's box is its picture's`);
    await tab.close();
  }
});

test('a logo keeps its alternative text and its link, stays visible in forced colours and prints in the text\'s colour', { timeout: 240000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await open(browser, 'light', { colors: 'one', body: list('page') + list('inverse') });
    assert.deepEqual(await tab.locator('#list-page').getByRole('img').evaluateAll((images) => images.map((image) => image.alt)), ['Black', 'Clear', 'Wide', 'Banner', 'Photo'], `${name}: each named by its alternative text`);
    assert.equal(await tab.locator('#list-page').getByRole('link', { name: 'Clear' }).count(), 1, `${name}: a logo that is a link is named by its picture`);
    // On paper a dark band takes the page's light colours, and the logo the text's colour there.
    await tab.emulateMedia({ media: 'print' });
    const printing = await drawing(tab);
    const text = await printing(tab.locator('#list-inverse .swatch'));
    const printed = await tab.$eval('#list-inverse .kz-logo', (one) => { const style = getComputedStyle(one, '::before'); return style.printColorAdjust ?? style.webkitPrintColorAdjust; });
    assert.equal(printed, 'exact', `${name}: the fill prints`);
    assert.ok(near(await printing(tab.locator('#list-inverse .kz-logo').first()), text), `${name}: in print`);
    await tab.emulateMedia({ media: 'screen', forcedColors: 'active' });
    if (await tab.evaluate(() => matchMedia('(forced-colors: active)').matches)) {
      const drawn = await drawing(tab);
      for (const n of [0, 1]) {
        const ground = await drawn(tab.locator('#list-page .kz-logos-label'));
        const shape = await drawn(tab.locator('#list-page .kz-logo').nth(n));
        assert.ok(!near(shape, ground), `${name}: in forced colours logo ${n + 1} shows, ${shape} on ${ground}`);
      }
    }
    await tab.close();
  }
});

// Colours of a logo's own where it stands: a hero's `logoColors`
// and a list's `colors`, written as `data-konzilo-colors`, decide over the design's `logos.colors`, and another list on the
// same page keeps the design's. A photo is drawn as it is either way, and the fill prints as it does.
const BEHIND = '<img class="kz-band-picture" src="/photo.png" alt="A field" loading="eager">';
const chosen = (colors) => [
  list('inverse'), list('inverse', colors), list('page', colors),
  ...LOGOS.map((file, n) => hero('inverse', file, `chosen-inverse-${n + 1}`, '', colors)),
  ...LOGOS.map((file, n) => hero('picture-dark', file, `chosen-behind-${n + 1}`, BEHIND, colors)),
].join('');

test('a hero\'s logo and a list of logos drawn in colours of their own, over the design\'s, while another list keeps the design\'s', { timeout: 300000 }, async () => {
  for (const [design, colors] of [['one', 'own'], ['own', 'one']]) for (const [name, browser] of browsers) for (const mode of ['light', 'dark']) {
    const tab = await open(browser, mode, { colors: design, body: chosen(colors) });
    const drawn = await drawing(tab);
    const bands = [['#list-inverse', design], [`#list-inverse-${colors}`, colors], [`#list-page-${colors}`, colors], ...LOGOS.flatMap((_, n) => [[`#chosen-inverse-${n + 1}`, colors], [`#chosen-behind-${n + 1}`, colors]])];
    for (const [band, drawnIn] of bands) {
      const where = `design ${design}, ${name}, ${mode}, ${band}`;
      const text = await drawn(tab.locator(`${band} .swatch`));
      const logos = tab.locator(`${band} .kz-logo`);
      for (let n = 0; n < await logos.count(); n++) {
        const shown = await drawn(logos.nth(n));
        const file = band.startsWith('#list') ? LOGOS[n] : LOGOS[Number(band.slice(-1)) - 1];
        const expected = file === 'photo.png' ? GREEN : drawnIn === 'one' ? text : BLACK;
        assert.ok(near(shown, expected), `${where}: ${file} is ${shown}, drawn ${drawnIn === 'one' ? `in the text's colour ${text}` : 'as its file'}`);
      }
    }
    if (colors === 'one' && mode === 'light') {
      await tab.emulateMedia({ media: 'print' });
      const printing = await drawing(tab);
      const text = await printing(tab.locator('#list-inverse-one .swatch'));
      const printed = await tab.$eval('#list-inverse-one .kz-logo', (one) => { const style = getComputedStyle(one, '::before'); return style.printColorAdjust ?? style.webkitPrintColorAdjust; });
      assert.equal(printed, 'exact', `design own, ${name}: the fill of a list in one colour prints`);
      assert.ok(near(await printing(tab.locator('#list-inverse-one .kz-logo').first()), text), `design own, ${name}: in print`);
    }
    await tab.close();
  }
});
