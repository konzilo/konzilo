// How the header's bar gives way as the window narrows, by its script before the page first paints, and by CSS alone
// where there is no script.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inEngines } from './lib/engines.js';
import { framePage, FRAME_ENGINES, IDENTITY, openFrame, ORIGIN } from './lib/frame.js';
import { settle } from './lib/settle.js';

// Notes at each frame, before it is painted, which step the header has.
const EACH_FRAME = "window.steps=[];(function look(){var h=document.querySelector('.kz-header');steps.push(h?(h.dataset.konziloHeaderStep||'narrow'):'no header');if(steps.length<120)requestAnimationFrame(look)})();";

const browsers = inEngines(FRAME_ENGINES);

test('the bar gives way in order as the window narrows, never overflows, and comes back as it widens', { timeout: 240000 }, async () => {
  const files = {
    '/flow.html': framePage(),
  };
  const order = ['slogan', 'name', 'links', 'word', 'language', 'cta', 'search'];
  const named = {};
  for (const [name, browser] of browsers) {
    const { tab, close } = await openFrame(browser, files);
    try {
      await tab.goto(`${ORIGIN}/flow.html`);
      named[name] = {};
      await tab.waitForFunction(() => document.querySelector('.kz-header').dataset.konziloHeaderStep);
      for (let width = 320; width <= 1600; width += 40) {
        await tab.setViewportSize({ width, height: 700 });
        // The script measures when the browser says the window has changed, which WebKit says a little later.
        await settle(tab);
        const { gone, over, scroll } = await tab.evaluate(() => {
          const row = document.querySelector('.kz-header-row');
          const shown = (selector) => !!row.querySelector(selector)?.getClientRects().length;
          const gone = Object.entries({ slogan: '.kz-header-slogan', name: '.kz-brand-name', links: '.kz-header-link-menu', word: '.kz-header-menu-word', language: '.kz-header-group > .kz-header-language', cta: '.kz-header-group > .kz-header-cta', search: '.kz-header-group > .kz-header-search-trigger' }).filter(([, selector]) => !shown(selector)).map(([step]) => step);
          const inner = document.querySelector('.kz-header-inner').getBoundingClientRect();
          const groups = [...row.querySelectorAll(':scope > .kz-header-group')].map((group) => group.getBoundingClientRect());
          return { gone, over: Math.max(...groups.map((box) => box.right)) - inner.right, scroll: document.documentElement.scrollWidth > innerWidth };
        });
        assert.deepEqual(gone, order.slice(0, gone.length), `${name} at ${width}: the steps are taken in order`);
        assert.ok(over <= 0.01 && !scroll, `${name} at ${width}: the bar overflows by ${over}`);
        if ([360, 760, 1040, 1440].includes(width)) named[name][width] = gone.join(' ');
      }
      // Wide again, the whole bar is back, and the menu holds no moved item.
      await tab.setViewportSize({ width: 1600, height: 700 });
      await settle(tab);
      assert.equal(await tab.evaluate(() => getComputedStyle(document.querySelector('.kz-header-row .kz-header-moved')).display), 'none', name);
      // Narrow, what went from the bar stands at the menu's top. The menu is closed, so its parts are read from style.
      await tab.setViewportSize({ width: 320, height: 700 });
      await settle(tab);
      const moved = await tab.evaluate(() => [...document.querySelectorAll('.kz-header-row .kz-header-moved > *')].filter((node) => getComputedStyle(node).display !== 'none').map((node) => node.dataset.konziloMoved));
      const left = await tab.evaluate(() => ['search', 'language', 'cta'].filter((item) => !document.querySelector(`.kz-header-row .kz-header-group > .kz-header-${item === 'search' ? 'search-trigger' : item}`).getClientRects().length));
      assert.ok(left.length > 0, `${name}: something has moved at 320`);
      assert.deepEqual(moved, ['search', 'language', 'cta'].filter((item) => left.includes(item)), `${name}: what went from the bar stands at the menu's top`);
    } finally { await close(); }
  }
  const [first, ...rest] = Object.values(named);
  for (const other of rest) assert.deepEqual(other, first, 'every engine gives way alike at the widths that matter');
});

test('at 20rem the last resort wraps a long name to two lines, never cut, with the menu button in the bar', { timeout: 240000 }, async () => {
  const files = {
    '/long-name.html': framePage({ identity: { label: 'A rather long made-up company name', href: '#home', name: 'A rather long made-up company name' } }),
  };
  const seen = {};
  for (const [name, browser] of browsers) {
    const { tab, close } = await openFrame(browser, files);
    try {
      await tab.setViewportSize({ width: 320, height: 600 });
      await tab.goto(`${ORIGIN}/long-name.html`);
      await tab.waitForFunction(() => document.querySelector('.kz-header').dataset.konziloHeaderStep);
      seen[name] = await tab.evaluate(() => {
        const row = document.querySelector('.kz-header-row');
        const inner = document.querySelector('.kz-header-inner').getBoundingClientRect();
        const button = row.querySelector('.kz-header-menu-button').getBoundingClientRect();
        const words = row.querySelector('.kz-brand-name > span');
        const bar = document.querySelector('.kz-header-bar').getBoundingClientRect();
        const box = words.getBoundingClientRect();
        const lines = Math.round(box.height / parseFloat(getComputedStyle(words).lineHeight));
        return { scale: getComputedStyle(row).getPropertyValue('--kz-header-identity-scale'), button: button.right <= inner.right + 0.01, lines, whole: words.scrollWidth <= words.clientWidth + 0.5 && box.top >= bar.top && box.bottom <= bar.bottom, size: Math.round(parseFloat(getComputedStyle(words).fontSize)) };
      });
      assert.deepEqual(seen[name], { scale: '0.8', button: true, lines: 2, whole: true, size: 15 }, name);
    } finally { await close(); }
  }
});

test('without script the header shows its narrowest step, and its panels and identity still work', { timeout: 240000 }, async () => {
  const files = {
    '/flow.html': framePage(),
    '/long-name.html': framePage({ identity: { label: 'A rather long made-up company name', href: '#home', name: 'A rather long made-up company name' } }),
  };
  for (const [name, browser] of browsers) {
    const { tab, close } = await openFrame(browser, files, { javaScriptEnabled: false });
    try {
      for (const [file, width] of [['flow.html', 1600], ['flow.html', 320], ['long-name.html', 320]]) {
        await tab.setViewportSize({ width, height: 700 });
        await tab.goto(`${ORIGIN}/${file}`);
        const seen = await tab.evaluate(() => {
          const row = document.querySelector('.kz-header-row');
          const shown = [...row.querySelectorAll(':scope > .kz-header-group > *')].filter((node) => node.getClientRects().length).map((node) => node.className.split(' ').find((name) => /^kz-header-(identity|menu-button|link-menu|cta|language|search-trigger)$/.test(name)));
          const inner = document.querySelector('.kz-header-inner').getBoundingClientRect();
          const button = row.querySelector('.kz-header-menu-button').getBoundingClientRect();
          return { step: document.querySelector('.kz-header').dataset.konziloHeaderStep ?? null, shown, button: button.right <= inner.right + 0.01 };
        });
        assert.deepEqual(seen, { step: null, shown: ['kz-header-identity', 'kz-header-menu-button'], button: true }, `${name}, ${file} at ${width}px`);
      }
      await tab.click('.kz-header-row [data-konzilo-trigger="menu"]');
      assert.equal(await tab.evaluate(() => document.querySelector('.kz-megamenu').open), true, `${name}: the menu opens`);
      assert.deepEqual(await tab.evaluate(() => [...document.querySelectorAll('.kz-megamenu .kz-header-moved > *')].filter((node) => node.getClientRects().length).map((node) => node.dataset.konziloMoved)), ['search', 'language', 'cta'], `${name}: with everything that is not in the bar`);
    } finally { await close(); }
  }
});

test('the header has its step before the page first paints, wide or narrow', { timeout: 240000 }, async () => {
  const files = {
    // Its name alone, whose width is known as it is parsed: a logo's is known only once it has loaded.
    '/painted.html': framePage({ identity: { ...IDENTITY, logo: undefined } }, {}, { head: `<script>${EACH_FRAME}</script>` }),
  };
  for (const [name, browser] of browsers) {
    for (const width of [1440, 390]) {
      const { tab, close } = await openFrame(browser, files);
      try {
        await tab.setViewportSize({ width, height: 800 });
        await tab.goto(`${ORIGIN}/painted.html`);
        // Each animation frame notes the step before it paints, for 120 frames: none may paint without one, or with another.
        await tab.waitForFunction(() => window.steps.length >= 120);
        const steps = (await tab.evaluate(() => window.steps)).filter((step) => step !== 'no header');
        assert.ok(steps.length > 0, name);
        assert.deepEqual([...new Set(steps)], [steps.at(-1)], `${name} at ${width}px: ${[...new Set(steps)]}`);
        assert.notEqual(steps.at(-1), 'narrow', name);
      } finally { await close(); }
    }
  }
});
