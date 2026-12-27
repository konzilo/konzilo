// The panels of a header, the large menu, the search box and the language list: how they open, where they stand while
// the page scrolls, and what closes them, with script and without.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inEngines } from './lib/engines.js';
import { framePage, FRAME_ENGINES, look, openFrame, ORIGIN } from './lib/frame.js';
import { settle, wheel } from './lib/settle.js';

const browsers = inEngines(FRAME_ENGINES);

test('the panels open, close and give focus back by pointer and keyboard, under the bar, with script and without', { timeout: 240000 }, async () => {
  const files = {
    '/under.html': framePage({ attachment: 'sticky', start: 'under' }),
  };
  for (const [name, browser] of browsers) {
    for (const script of [true, false]) {
      const { tab, ready, close } = await openFrame(browser, files, { javaScriptEnabled: script });
      const what = `${name}${script ? '' : ' without script'}`;
      try {
        await tab.goto(`${ORIGIN}/under.html`);
        await ready();
        await wheel(tab, 600, { script });
        const panel = () => tab.evaluate(() => {
          const open = document.querySelector('.kz-header-panel:is([open], :popover-open)');
          const bar = document.querySelector('.kz-header-bar').getBoundingClientRect();
          return open && { name: open.dataset.konziloPanel, top: Math.round(open.getBoundingClientRect().top), bar: Math.round(bar.bottom), locked: getComputedStyle(document.documentElement).overflow === 'hidden' };
        });
        const trigger = (kind) => `.kz-header-row [data-konzilo-trigger="${kind}"]`;
        await tab.click(trigger('menu'));
        // Once it has come in: it slides down into place.
        await settle(tab, { script });
        const megamenu = await panel();
        assert.deepEqual(megamenu, { name: 'menu', top: megamenu.bar, bar: megamenu.bar, locked: true }, `${what}: the megamenu hangs under the bar and locks the page`);
        await tab.keyboard.press('Escape');
        assert.equal(await panel(), null, `${what}: Esc closes it`);
        await tab.click(trigger('menu'));
        await tab.mouse.click(300, 30);
        assert.equal(await panel(), null, `${what}: a click outside it, on the bar, closes it`);
        // Without script the bar shows its narrowest step: the search field and the languages stand in the menu.
        if (!script) {
          await tab.click(trigger('menu'));
          assert.equal(await tab.evaluate(() => [...document.querySelectorAll('.kz-megamenu .kz-header-moved > *')].filter((node) => node.getClientRects().length).length), 3, `${what}: the menu holds the moved items`);
          await tab.keyboard.press('Escape');
        }
        if (script) {
        await tab.click(trigger('search'));
        assert.equal((await panel()).name, 'search');
        assert.equal(await tab.evaluate(() => document.activeElement.name), 'q', `${what}: focus moves to the field`);
        await tab.mouse.click(100, 600);
        assert.equal(await panel(), null, `${what}: a click beside the box closes it`);
        await tab.click(trigger('language'));
        await settle(tab, { script });
        const list = await tab.evaluate(() => {
          const globe = document.querySelector('.kz-header-row [data-konzilo-trigger="language"]').getBoundingClientRect();
          const box = document.querySelector('.kz-header-language-list').getBoundingClientRect();
          return { end: Math.round(box.right - globe.right), below: box.top > globe.bottom };
        });
        assert.deepEqual(list, { end: 0, below: true }, `${what}: the list hangs under the globe, its end on the globe's`);
        await tab.keyboard.press('Escape');
        }
        // By the keyboard: the button opens it, and Esc gives focus back to the button.
        await tab.focus(trigger('menu'));
        await tab.keyboard.press('Enter');
        assert.equal((await panel())?.name, 'menu', `${what}: Enter opens it`);
        await tab.keyboard.press('Escape');
        assert.equal(await tab.evaluate(() => document.activeElement.dataset.konziloTrigger), 'menu', `${what}: focus is back on the button`);
      } finally { await close(); }
    }
  }
});

test('an open megamenu makes a header over the page\'s start opaque, and it is clear again once the menu closes', { timeout: 240000 }, async () => {
  const files = {
    '/under.html': framePage({ attachment: 'sticky', start: 'under' }),
  };
  const seen = {};
  for (const [name, browser] of browsers) {
    const { tab, ready, close } = await openFrame(browser, files);
    try {
      await tab.goto(`${ORIGIN}/under.html`);
      await ready();
      const top = await look(tab);
      await tab.click('.kz-header-row [data-konzilo-trigger="menu"]');
      await settle(tab);
      const opened = await look(tab);
      await tab.keyboard.press('Escape');
      await settle(tab);
      const closed = await look(tab);
      assert.equal(top.clear, true, `${name}: clear at the top`);
      assert.equal(opened.clear, false, `${name}: opaque while the megamenu is open`);
      assert.notEqual(opened.text, top.text, `${name}: in its own colours, not the first band's`);
      assert.deepEqual(closed, top, `${name}: clear again once it closes`);
      seen[name] = { top, opened, closed };
    } finally { await close(); }
  }
  const [first, ...rest] = Object.values(seen);
  for (const other of rest) assert.deepEqual(other, first, 'every engine looks the same');
});

test('a header at the window\'s edge that slides away keeps its panels under its bar, on a wide window and a phone', { timeout: 240000 }, async () => {
  // Attached to the window's edge, the page below it, sliding away, translucent. Its megamenu and search box open under the bar it came back with, keep it while open, and leave it
  // where it was when they close; then it slides away again on the way down.
  const files = {
    '/slides-below.html': framePage({ attachment: 'sticky', autohide: true, translucent: true }),
  };
  for (const [name, browser] of browsers) for (const width of [1280, 390]) {
    const { tab, ready, close } = await openFrame(browser, files);
    try {
      await tab.setViewportSize({ width, height: 700 });
      await tab.goto(`${ORIGIN}/slides-below.html`);
      await ready();
      // The pointer within the window, which a phone's is narrower than the others' tests.
      await wheel(tab, 600, { x: width / 2 });
      assert.ok((await look(tab)).top < 0, `${name} at ${width}: away on the way down`);
      await wheel(tab, -40, { x: width / 2 });
      assert.equal((await look(tab)).top, 0, `${name} at ${width}: back on the way up`);
      for (const [trigger, panel] of [['menu', '.kz-megamenu'], ['search', '.kz-header-search-overlay']]) {
        const button = await tab.$(`.kz-header-row [data-konzilo-trigger="${trigger}"]`);
        if (!(await button.isVisible())) continue;
        const box = await button.boundingBox();
        await tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await settle(tab);
        const [bar, opened] = await tab.evaluate((selector) => [document.querySelector('.kz-header-bar').getBoundingClientRect().bottom, document.querySelector(selector).getBoundingClientRect().top], panel);
        assert.ok(Math.abs(bar - opened) <= 1, `${name} at ${width}: the ${trigger} opens under the bar, at ${opened} under ${bar}`);
        await tab.mouse.move(width / 2, 400);
        await tab.mouse.wheel(0, 300);
        await settle(tab);
        assert.equal((await look(tab)).top, 0, `${name} at ${width}: the open ${trigger} keeps the header`);
        await tab.keyboard.press('Escape');
        await settle(tab);
        assert.equal((await look(tab)).top, 0, `${name} at ${width}: and leaves it where it was as it closes`);
      }
      await tab.evaluate(() => document.activeElement?.blur());
      await wheel(tab, 400, { x: width / 2 });
      assert.ok((await look(tab)).top < 0, `${name} at ${width}: away again on the way down`);
    } finally { await close(); }
  }
});

test('a sticky header\'s panels open where the page is, under the bar, and stay under it wherever the page is then scrolled, also when the header had slid away, on a wide window and a phone', { timeout: 240000 }, async () => {
  // Placed in the top layer by the sticky bar as its anchor, a dialog would lie at the document's top in Firefox, which
  // takes the anchor at its unscrolled place, or be left behind once the page scrolls, so the page is scrolled under the
  // open panel here; and a header on its way back would mislead Chromium's and WebKit's anchor too. A header in the flow
  // scrolls away with its panel under it. The language list keeps its anchor, the globe: a released Firefox keeps it
  // under the globe as the page scrolls, and only Playwright's Firefox leaves it behind under a sticky header, so there
  // it is checked only as it opens. Without motion, so that a panel is in place as soon as it opens, except where the
  // header has slid away.
  const files = {
    '/sticky.html': framePage({ attachment: 'sticky' }),
    '/under.html': framePage({ attachment: 'sticky', start: 'under' }),
    '/slides-below.html': framePage({ attachment: 'sticky', autohide: true, translucent: true }),
    '/slides.html': framePage({ attachment: 'sticky', start: 'under', autohide: true }),
    '/flow.html': framePage(),
  };
  const PANELS = [['menu', '.kz-megamenu'], ['search', '.kz-header-search-overlay'], ['language', '.kz-header-language-list']];
  const at = (tab, selector) => tab.evaluate((selector) => {
    const box = document.querySelector(selector).getBoundingClientRect();
    const bar = document.querySelector('.kz-header-bar').getBoundingClientRect();
    const globe = document.querySelector('.kz-header-row [data-konzilo-trigger="language"]').getBoundingClientRect();
    return { y: scrollY, panel: box.top, bar: bar.bottom, globe: [Math.round(box.top - globe.bottom), Math.round(box.right - globe.right)] };
  }, selector);
  const under = (seen) => Math.abs(seen.panel - seen.bar) <= 1;
  const shown = (tab, trigger) => tab.evaluate((trigger) => document.querySelector(`.kz-header-row [data-konzilo-trigger="${trigger}"]`).getClientRects().length > 0, trigger);
  for (const [name, browser] of browsers) {
    const { tab, ready, close } = await openFrame(browser, files);
    try {
      for (const width of [1280, 390]) {
        await tab.setViewportSize({ width, height: 700 });
        // Where the page is when the panel opens: 1200px down, or at the top of a header in the flow, or wherever a
        // header that slides away has just gone.
        const cases = [['sticky', 'sticky', 1200], ['over the page\'s start', 'under', 1200], ['sliding away', 'slides-below', 'away'], ['over the page\'s start and sliding away', 'slides', 'away'], ...(width > 400 ? [['in the flow', 'flow', 0]] : [])];
        for (const [variant, file, start] of cases) {
          const away = start === 'away';
          await tab.emulateMedia({ reducedMotion: away ? 'no-preference' : 'reduce' });
          await tab.goto(`${ORIGIN}/${file}.html`);
          await ready();
          for (const [trigger, selector] of PANELS) {
            if (!(await shown(tab, trigger)) || (away && trigger === 'language')) continue;
            const what = `${name} at ${width}px, ${variant}, the ${trigger}`;
            if (away) {
              // Scrolled down by the wheel, so that the header slides away; a panel opened now, as Tab and Enter can open
              // one, brings it back.
              await wheel(tab, 600, { x: width / 2 });
              assert.ok((await look(tab)).top < 0, `${what}: away`);
            } else {
              // A jump down, as a link to a place on the page makes, which would leave a header that slides away in place.
              await tab.evaluate((y) => scrollTo(0, y), start);
              await settle(tab);
            }
            const before = await tab.evaluate(() => scrollY);
            if (away) await tab.evaluate((trigger) => document.querySelector(`.kz-header-row [data-konzilo-trigger="${trigger}"]`).click(), trigger);
            else {
              const button = await tab.locator(`.kz-header-row [data-konzilo-trigger="${trigger}"]`).boundingBox();
              await tab.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
            }
            await settle(tab);
            const opened = await at(tab, selector);
            assert.equal(opened.y, before, `${what}: opening it scrolls nothing`);
            if (away) assert.equal((await look(tab)).top, 0, `${what}: the header is back`);
            if (trigger === 'language') assert.deepEqual(opened.globe, [10, 0], `${what}: the list hangs 0.625rem under the globe, its end on the globe's`);
            else assert.ok(under(opened), `${what}: it opens under the bar, at ${opened.panel} under ${opened.bar}`);
            // The page scrolled under the open panel, as a script may scroll it though the root's overflow is hidden.
            await tab.evaluate((y) => { document.documentElement.scrollTop = y; }, start === 0 ? 300 : before - 500);
            await settle(tab);
            const moved = await at(tab, selector);
            assert.notEqual(moved.y, before, `${what}: the page has scrolled`);
            if (trigger !== 'language') assert.ok(under(moved), `${what}: scrolled to ${moved.y}, it stays under the bar, at ${moved.panel} under ${moved.bar}`);
            else if (start === 0 || !name.startsWith('firefox')) assert.deepEqual(moved.globe, opened.globe, `${what}: scrolled to ${moved.y}, the list still hangs under the globe`);
            await tab.keyboard.press('Escape');
            await tab.evaluate(() => document.activeElement?.blur());
          }
        }
      }
    } finally { await close(); }
  }
});
