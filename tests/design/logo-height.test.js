// A design sets its logo's height, `--kz-header-logo-height`. The width follows, keeping the logo's shape, and so do the
// bar, the footer's brand and the scale of the last resort; a logo is never wider than 14rem.
import test from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { footerBrand } from '../../src/design/frame/brand.js';
import { designWith, picture } from './lib/designs.js';
import { inEngines } from './lib/engines.js';
import { framePage, openFrame, ORIGIN } from './lib/frame.js';

const browsers = inEngines();
// A logo of the given shape, width to height, in a colour for each mode.
const logos = (ratio) => ({ light: picture(36 * ratio, 36, '#222222'), dark: picture(36 * ratio, 36, '#ffffff') });

// A page with the full header and a footer whose A1 holds the brand, in a design whose logo is so many pixels high at
// the browser's default text size, or as high as the default design's.
function page(height, { ratio = 1 } = {}) {
  const design = designWith({ settings: { header: { identity: 'logo' }, footer: { upper: { surface: 'page' } } }, values: height === undefined ? {} : { '--kz-header-logo-height': `${height / 16}rem` } });
  return framePage(
    { identity: { label: 'Example', href: '#home', logo: logos(ratio) } },
    { upper: { surface: 'page', cells: { a1: { content: footerBrand(design, { name: 'Example', logo: logos(ratio) }) } } }, lower: { surface: 'inverse', cells: { a1: { text: 'Street 1' } } } },
    { css: designStyles(design), main: '<h2>A band</h2><p>Some words.</p>' },
  );
}

// What the eye measures: the logo shown in the header and in the footer, the bar, and the height the page reads.
const measure = (tab) => tab.evaluate(() => {
  const shown = (scope) => [...document.querySelectorAll(`${scope} .kz-brand-logo img`)].find((image) => image.getClientRects().length).getBoundingClientRect();
  const header = shown('.kz-header .kz-header-row');
  const footer = shown('.kz-footer');
  return {
    header: { width: header.width, height: header.height },
    footer: { width: footer.width, height: footer.height },
    bar: document.querySelector('.kz-header-bar').getBoundingClientRect().height,
    // Registered as a length, so the browser gives it in pixels.
    published: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kz-header-height')),
    step: document.querySelector('.kz-header').dataset.konziloHeaderStep,
  };
});
// The header has its step and its logos have loaded, and the script has fitted the bar to them: a logo image has no
// width until it has loaded, and the script measures again once the browser says the bar has changed, which WebKit
// says a little later, and later still on a busy machine. So it waits until the
// step and the groups' widths hold still over two frames 100ms apart.
const ready = async (tab) => {
  await tab.waitForFunction(() => document.querySelector('.kz-header').dataset.konziloHeaderStep && [...document.images].every((image) => image.complete && image.naturalWidth));
  let last;
  for (let tries = 0; tries < 30; tries++) {
    const now = await tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(`${document.querySelector('.kz-header').dataset.konziloHeaderStep} ${[...document.querySelectorAll('.kz-header-row > .kz-header-group')].map((group) => group.getBoundingClientRect().width).join(' ')}`)))));
    if (now === last) return;
    last = now;
    await tab.waitForTimeout(100);
  }
  throw new Error(`the header never held still: ${last}`);
};
const near = (actual, expected, what) => assert.ok(Math.abs(actual - expected) < 0.1, `${what}: ${actual}, not ${expected}`);

test('the logo in the header and the footer takes the design\'s height, and the bar follows it', { timeout: 240000 }, async () => {
  // The bar: the taller of 4rem and the logo with 0.75rem above and below, and its 1 px hairline.
  const cases = [[undefined, 36, 65], [24, 24, 65], [48, 48, 73], [64, 64, 89]];
  const files = Object.fromEntries(cases.map(([height]) => [`/${height ?? 'none'}.html`, page(height)]));
  for (const [name, browser] of browsers) {
    const { tab, close } = await openFrame(browser, files);
    for (const [height, logoHeight, bar] of cases) {
      const what = `${name}, logo-height ${height ?? 'unset'}`;
      await tab.goto(`${ORIGIN}/${height ?? 'none'}.html`);
      await ready(tab);
      const seen = await measure(tab);
      near(seen.header.height, logoHeight, `${what}: the header's logo`);
      near(seen.header.width, logoHeight, `${what}: a square logo keeps its shape`);
      near(seen.footer.height, logoHeight, `${what}: the footer's logo`);
      near(seen.bar, bar, `${what}: the bar`);
      near(seen.published, bar, `${what}: the height the page reads`);
    }
    await close();
  }
});

test('the last resort scales a taller logo to 0.8, and a wide one stops at 14rem, keeping its shape', { timeout: 240000 }, async () => {
  const files = { '/scaled.html': page(48, { ratio: 5 }), '/wide.html': page(64, { ratio: 5 }) };
  for (const [name, browser] of browsers) {
    const { tab, close } = await openFrame(browser, files);
    // The 14rem cap leaves a logo room beside the menu button at 20rem, so the last resort comes only below it.
    await tab.setViewportSize({ width: 280, height: 600 });
    await tab.goto(`${ORIGIN}/scaled.html`);
    await ready(tab);
    const scaled = await measure(tab);
    assert.equal(scaled.step, 'scale', `${name}: a wide logo in a window under 20rem takes the last resort`);
    // The box is 0.8 of 3rem; the logo may shrink within it, so its painted shape is not measured here.
    near(scaled.header.height, 38.4, `${name}: the scaled logo`);
    near(scaled.footer.height, 48, `${name}: the footer's logo does not scale`);
    await tab.setViewportSize({ width: 1280, height: 700 });
    await tab.goto(`${ORIGIN}/wide.html`);
    await ready(tab);
    const wide = await measure(tab);
    // 5:1 at 4rem would be 20rem wide: it stands 14rem wide, its box 4rem tall, and the image is fitted inside it.
    near(wide.header.width, 224, `${name}: the header's wide logo`);
    near(wide.footer.width, 224, `${name}: the footer's wide logo`);
    near(wide.header.height, 64, `${name}: the wide logo's box`);
    await close();
  }
});

test('a logo of about 2.3:1 at 3rem leaves the menu button in the bar at 20rem and needs no scaling from 24.375rem, in light and dark mode', { timeout: 240000 }, async () => {
  const files = { '/logo.html': page(48, { ratio: 2.3 }) };
  for (const [name, browser] of browsers) {
    const { tab, close } = await openFrame(browser, files);
    for (const mode of ['light', 'dark']) {
      for (const width of [320, 390, 768, 1280]) {
        const what = `${name}, ${mode}, ${width}`;
        await tab.setViewportSize({ width, height: 700 });
        await tab.goto(`${ORIGIN}/logo.html`);
        await tab.evaluate((mode) => { document.documentElement.dataset.konziloMode = mode; }, mode);
        await ready(tab);
        const seen = await measure(tab);
        const { button, over, shownMode } = await tab.evaluate(() => {
          const row = document.querySelector('.kz-header-row');
          const inner = document.querySelector('.kz-header-inner').getBoundingClientRect();
          const box = row.querySelector('.kz-header-menu-button').getBoundingClientRect();
          const groups = [...row.querySelectorAll(':scope > .kz-header-group')].map((group) => group.getBoundingClientRect());
          const shown = [...row.querySelectorAll('.kz-brand-logo img')].find((image) => image.getClientRects().length);
          return { button: box.width > 0 && box.left >= inner.left && box.right <= inner.right + 0.01, over: Math.max(...groups.map((group) => group.right)) - inner.right, shownMode: shown.dataset.konziloLogo };
        });
        assert.equal(shownMode, mode, `${what}: the logo for the mode shows`);
        assert.ok(button, `${what}: the menu button stands in the bar`);
        assert.ok(over <= 0.01, `${what}: the bar overflows by ${over}`);
        if (width >= 390) {
          assert.notEqual(seen.step, 'scale', `${what}: no scaling`);
          near(seen.header.height, 48, `${what}: the logo`);
          near(seen.header.width, 48 * 2.3, `${what}: the logo keeps its shape`);
        }
      }
    }
    await close();
  }
});
