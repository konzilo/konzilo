// A sticky header as the page scrolls: clear over the page's start, sliding away and coming back, its shadow and its
// line, and the polyfills it loads only where a browser needs them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inEngines } from './lib/engines.js';
import { bands, framePage, FRAME_ENGINES, look, openFrame, ORIGIN, SHADOWED, timelinePolyfill } from './lib/frame.js';
import { decodePng } from './lib/ink.js';
import { settle, wheel } from './lib/settle.js';

const browsers = inEngines(FRAME_ENGINES);

test('a sticky header over the page\'s start is clear at the top, opaque and parted by its line after T, loading a polyfill only where one is missing', { timeout: 240000 }, async () => {
  const files = {
    '/under.html': framePage({ attachment: 'sticky', start: 'under' }),
    '/flow.html': framePage(),
  };
  const seen = {};
  for (const [name, browser] of browsers) {
    const { tab, loaded, ready, close } = await openFrame(browser, files);
    try {
      await tab.goto(`${ORIGIN}/under.html`);
      await ready();
      const top = await look(tab);
      await wheel(tab, 400);
      const down = await look(tab);
      assert.equal(top.clear, true, `${name}: clear at the top`);
      assert.equal(top.line, false, `${name}: no line at the top`);
      assert.equal(down.clear, false, `${name}: opaque past T`);
      assert.equal(down.line, true, `${name}: a line, at shadow strength zero`);
      assert.equal(down.top, 0, `${name}: sticky`);
      seen[name] = { top, down };
      // The polyfill for scroll-driven animations loads where they are missing or style queries miss what they set, and
      // nothing else loads.
      const polyfill = timelinePolyfill(name, await tab.evaluate(() => CSS.supports('animation-timeline: scroll()')));
      assert.deepEqual(loaded.filter((file) => file !== 'header-fit.js'), polyfill ? ['scroll-timeline-polyfill.js'] : [], `${name}: ${loaded}`);
      assert.ok(!loaded.includes('header-fit.js'), `${name}: the giving way's script is inline, not fetched`);
      await tab.goto(`${ORIGIN}/flow.html`);
      await ready();
      assert.deepEqual(loaded.filter((file) => file !== 'header-fit.js'), polyfill ? ['scroll-timeline-polyfill.js'] : [], `${name}: a flow header loads no polyfill`);
    } finally { await close(); }
  }
  const [first, ...rest] = Object.values(seen);
  for (const other of rest) assert.deepEqual(other, first, 'every engine looks the same');
});

test('a header that slides away does so on the way down and comes back on the way up, opaque', { timeout: 240000 }, async () => {
  const files = {
    '/slides.html': framePage({ attachment: 'sticky', start: 'under', autohide: true }),
  };
  for (const [name, browser] of browsers) {
    const { tab, loaded, ready, close } = await openFrame(browser, files);
    try {
      await tab.goto(`${ORIGIN}/slides.html`);
      await ready();
      await wheel(tab, 30);
      assert.deepEqual(await look(tab).then(({ top, clear }) => ({ top, clear })), { top: 0, clear: true }, `${name}: clear on its way down, before its own height`);
      await wheel(tab, 400);
      const away = await look(tab);
      assert.ok(away.top < 0 && away.clear, `${name}: away, still clear`);
      await wheel(tab, -40);
      assert.deepEqual(await look(tab).then(({ top, clear }) => ({ top, clear })), { top: 0, clear: false }, `${name}: back, opaque`);
      // An open panel keeps it.
      await tab.click('.kz-header-row [data-konzilo-trigger="menu"]');
      await tab.mouse.wheel(0, 300);
      await settle(tab);
      assert.equal((await look(tab)).top, 0, `${name}: an open panel keeps it`);
      await tab.keyboard.press('Escape');
      const native = await tab.evaluate(() => [CSS.supports('animation-timeline: scroll()'), CSS.supports('container-type: scroll-state')]);
      assert.deepEqual(loaded.filter((file) => file !== 'header-fit.js').sort(), [timelinePolyfill(name, native[0]) ? ['scroll-timeline-polyfill.js'] : [], native[1] ? [] : ['scroll-state-polyfill.js']].flat().sort(), `${name}: ${loaded}`);
    } finally { await close(); }
  }
});

test('nothing of a header that has slid away shows, its shadow included, and it comes back with its shadow, on a wide window and a phone', { timeout: 240000 }, async () => {
  // Moved out of the window by its own height alone, the header would leave its shadow, which reaches below it, as a
  // grey band a few pixels deep at the window's top.
  const files = {};
  for (const [file, start] of [['below', 'below'], ['under', 'under']]) for (const mode of ['light', 'dark']) {
    files[`/${file}-${mode}.html`] = framePage({ attachment: 'sticky', start, autohide: true }, {}, { main: bands(10), page: { shadow: true }, css: SHADOWED, mode });
  }
  // The window's top rows over the side margin, where the page has nothing but its own colour: the most any pixel there
  // differs from the page's colour further down the same margin.
  const fringe = async (tab) => {
    const { width, pixels, channels } = decodePng(await tab.screenshot({ clip: { x: 0, y: 0, width: 12, height: 300 } }));
    const ground = [...pixels.subarray(299 * width * channels, 299 * width * channels + 3)];
    let most = 0;
    for (let i = 0; i < 24 * width * channels; i += channels) for (let c = 0; c < 3; c++) most = Math.max(most, Math.abs(pixels[i + c] - ground[c]));
    return most;
  };
  for (const [name, browser] of browsers) for (const width of [1280, 390]) {
    const { tab, ready, close } = await openFrame(browser, files);
    try {
      await tab.setViewportSize({ width, height: 700 });
      const scroll = (by) => wheel(tab, by, { x: width / 2 });
      for (const file of ['below', 'under']) for (const mode of ['light', 'dark']) {
        const what = `${name} at ${width}px, ${file}, ${mode}`;
        await tab.goto(`${ORIGIN}/${file}-${mode}.html`);
        await ready();
        await scroll(900);
        assert.ok((await look(tab)).top < 0, `${what}: away`);
        assert.ok(await fringe(tab) <= 2, `${what}: nothing of it shows at the window's top, ${await fringe(tab)}`);
        await scroll(-40);
        const back = await tab.evaluate(() => getComputedStyle(document.querySelector('.kz-header-bar')).boxShadow);
        assert.equal((await look(tab)).top, 0, `${what}: back`);
        assert.notEqual(back, 'none', `${what}: back with its shadow`);
      }
    } finally { await close(); }
  }
});

test('a sticky header casts its shadow only while something lies under it: none at the top, its shadow once scrolled, none again back at the top', { timeout: 240000 }, async () => {
  // Where a browser's style queries miss what a scroll-driven animation sets, a header brought back to the top would keep
  // the shadow it had while scrolled, and one that slides away would stay.
  const files = {};
  for (const [file, props] of [['sticky', { attachment: 'sticky' }], ['slides', { attachment: 'sticky', autohide: true, translucent: true }]]) {
    files[`/${file}.html`] = framePage(props, {}, { main: bands(10), css: SHADOWED });
  }
  const shadow = (tab) => tab.evaluate(() => getComputedStyle(document.querySelector('.kz-header-bar')).boxShadow !== 'none');
  for (const [name, browser] of browsers) {
    const { tab, ready, close } = await openFrame(browser, files);
    try {
      for (const file of ['sticky', 'slides']) {
        const what = `${name}, ${file}`;
        await tab.goto(`${ORIGIN}/${file}.html`);
        await ready();
        assert.equal(await shadow(tab), false, `${what}: none at the top`);
        await wheel(tab, 30);
        assert.equal(await shadow(tab), true, `${what}: its shadow once scrolled`);
        await tab.evaluate(() => scrollTo(0, 0));
        await settle(tab);
        assert.equal(await shadow(tab), false, `${what}: none again, back at the top by a jump`);
        await wheel(tab, 30);
        assert.equal(await shadow(tab), true, `${what}: its shadow again`);
        await tab.keyboard.press('Home');
        await tab.waitForFunction(() => scrollY === 0);
        await settle(tab);
        assert.equal(await shadow(tab), false, `${what}: none again, back at the top by the Home key`);
        if (file === 'slides') {
          await wheel(tab, 600);
          assert.ok((await look(tab)).top < 0, `${what}: away on the way down`);
          await wheel(tab, -40);
          assert.deepEqual([(await look(tab)).top, await shadow(tab)], [0, true], `${what}: back on the way up, with its shadow`);
        }
      }
    } finally { await close(); }
  }
});

test('a translucent header shows a hint of the page through its bar and its panels, blurred, and stays clear over the page\'s start', { timeout: 240000 }, async () => {
  // Headless Firefox and WebKit paint no backdrop-filter, so the blur is read from the computed style.
  const files = {
    '/translucent.html': framePage({ attachment: 'sticky', start: 'under', autohide: true, translucent: true }),
    '/translucent-below.html': framePage({ attachment: 'sticky', translucent: true }),
    '/under.html': framePage({ attachment: 'sticky', start: 'under' }),
  };
  const glass = (tab, selector) => tab.$eval(selector, (element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, blur: style.backdropFilter ?? style.webkitBackdropFilter, role: getComputedStyle(element).getPropertyValue('--kz-background-translucent').trim() };
  });
  const alpha = (colour) => Number(colour.match(/[\d.]+/g)[3] ?? 1);
  for (const [name, browser] of browsers) {
    const { tab, ready, close } = await openFrame(browser, files);
    try {
      await tab.goto(`${ORIGIN}/translucent.html`);
      await ready();
      const top = await glass(tab, '.kz-header-bar');
      assert.deepEqual([top.background, top.blur], ['rgba(0, 0, 0, 0)', 'none'], `${name}: clear over the page's start`);
      await wheel(tab, 300);
      await wheel(tab, -60);
      const past = await glass(tab, '.kz-header-bar');
      assert.ok(alpha(past.background) >= 0.85 && alpha(past.background) < 1, `${name}: a hint of the page through the bar, ${past.background}`);
      assert.match(past.blur, /blur\(16px\)/, `${name}: blurred`);
      await tab.click('.kz-header-row [data-konzilo-trigger="menu"]');
      await settle(tab);
      const menu = await glass(tab, '.kz-megamenu');
      assert.ok(alpha(menu.background) >= 0.85 && alpha(menu.background) < 1 && /blur\(16px\)/.test(menu.blur), `${name}: and through the megamenu, ${menu.background}`);
      await tab.keyboard.press('Escape');
      // Below the header, opaque at once, and the same in the page's Surface as the role says.
      await tab.goto(`${ORIGIN}/translucent-below.html`);
      await ready();
      const below = await glass(tab, '.kz-header-bar');
      assert.ok(alpha(below.background) < 1 && /blur/.test(below.blur), `${name}: translucent from the start where the page starts below it`);
      await tab.goto(`${ORIGIN}/under.html`);
      await ready();
      await wheel(tab, 300);
      const opaque = await glass(tab, '.kz-header-bar');
      assert.deepEqual([alpha(opaque.background), opaque.blur], [1, 'none'], `${name}: a header that is not translucent stays opaque`);
    } finally { await close(); }
  }
});

test('in dark mode a hairline stands with every shadow, and a header at the top keeps its line over a band of its colour', { timeout: 240000 }, async () => {
  // A shadow does not show on a dark page, so in dark mode the header, its open menu and the page over the footer keep
  // their hairline beside the shadow. And at the top, before anything lies under it, a header casts no shadow, so a first
  // band of its own colour is parted from it by the line in either mode.
  const files = Object.fromEntries(['light', 'dark'].map((mode) => [`/${mode}.html`, framePage({ attachment: 'sticky' }, {}, { main: bands(8), page: { shadow: true }, css: SHADOWED, mode })]));
  const edges = (tab) => tab.evaluate(() => {
    const bar = getComputedStyle(document.querySelector('.kz-header-bar'));
    return { shadow: bar.boxShadow !== 'none', line: bar.borderBlockEndColor !== 'rgba(0, 0, 0, 0)', page: getComputedStyle(document.querySelector('.kz-page-main')).borderBlockEndStyle };
  });
  for (const [name, browser] of browsers) {
    const { tab, ready, close } = await openFrame(browser, files);
    try {
      for (const mode of ['light', 'dark']) {
        const dark = mode === 'dark';
        await tab.goto(`${ORIGIN}/${mode}.html`);
        await ready();
        const top = await edges(tab);
        assert.deepEqual([top.shadow, top.line], [false, true], `${name} ${mode}: at the top no shadow, and a line over the first band of its colour`);
        await wheel(tab, 400);
        const down = await edges(tab);
        assert.deepEqual([down.shadow, down.line], [true, dark], `${name} ${mode}: over content the shadow, and the line only in dark mode`);
        assert.equal(down.page, dark ? 'solid' : 'none', `${name} ${mode}: the page's edge over the footer`);
        await tab.locator('[data-konzilo-trigger="menu"]').first().click();
        await settle(tab);
        const menu = await tab.evaluate(() => getComputedStyle(document.querySelector('.kz-megamenu')).borderBlockEndStyle);
        assert.equal(menu, dark ? 'solid' : 'none', `${name} ${mode}: the open menu's lower edge`);
        await tab.keyboard.press('Escape');
      }
    } finally { await close(); }
  }
});
