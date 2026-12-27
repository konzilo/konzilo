// The search box over the page: the veil it draws, the focus it gives and gives back, and the ways it closes.
import test from 'node:test';
import assert from 'node:assert/strict';
import defaultDesign from '../../src/design/default/design.json' with { type: 'json' };
import { inEngines } from './lib/engines.js';
import { bands, framePage, FRAME_ENGINES, openFrame, ORIGIN } from './lib/frame.js';
import { channelsOf, decodePng } from './lib/ink.js';
import { settle } from './lib/settle.js';

const browsers = inEngines(FRAME_ENGINES);

test('the search box fades and blurs the whole window behind it, the header bar included, and closes by Esc and by a click outside it with its close button or without', { timeout: 240000 }, async () => {
  const files = {
    '/under.html': framePage({ attachment: 'sticky', start: 'under' }),
    '/search-bare.html': framePage({ attachment: 'sticky', start: 'under', search: { action: '#search', heading: false, placeholder: 'icon' } }),
    '/search-plain.html': framePage({ attachment: 'sticky', start: 'under', search: { action: '#search', heading: false, close: false, blur: false, placeholder: 'none' } }),
  };
  const trigger = '.kz-header-row [data-konzilo-trigger="search"]';
  const isOpen = (tab) => tab.evaluate(() => document.querySelector('.kz-header-search-overlay').open);
  for (const [name, browser] of browsers) {
    const { tab, ready, close } = await openFrame(browser, files);
    try {
      // The backdrop that blurs and the layer that fades lie over the whole window: what is under the bar's middle is
      // the dialog, not the bar. The fading layer is the page's translucent background, fixed to the window, which a
      // click passes (its opacity is held with the megamenu's, below).
      const behind = () => tab.evaluate(() => {
        const dialog = document.querySelector('.kz-header-search-overlay');
        const backdrop = getComputedStyle(dialog, '::backdrop');
        const fade = getComputedStyle(dialog, '::before');
        const bar = document.querySelector('.kz-header-bar').getBoundingClientRect();
        return {
          blur: [backdrop.position, backdrop.top, backdrop.width === `${innerWidth}px`, backdrop.backdropFilter],
          fade: [fade.position, fade.top, fade.left, fade.opacity, fade.pointerEvents],
          colour: fade.backgroundColor,
          page: getComputedStyle(document.documentElement).backgroundColor,
          overBar: document.elementFromPoint(bar.left + bar.width / 2, bar.top + bar.height / 2) === dialog,
        };
      });
      // A point of the bar with nothing on it, over the first band, as the screen shows it.
      const pixel = async () => [...decodePng(await tab.screenshot({ clip: { x: 500, y: 32, width: 1, height: 1 } })).pixels.subarray(0, 3)];
      await tab.goto(`${ORIGIN}/under.html`);
      await ready();
      const band = await pixel();
      await tab.click(trigger);
      await settle(tab);
      const seen = await behind();
      assert.deepEqual(seen.blur, ['fixed', '0px', true, 'blur(16px)'], `${name}: the whole window blurred`);
      assert.deepEqual(seen.fade, ['fixed', '0px', '0px', '1', 'none'], `${name}: the whole window faded`);
      const [ground, colour] = [seen.page, seen.colour].map(channelsOf);
      const alpha = colour[3];
      assert.ok(alpha < 1, `${name}: by a translucent layer, ${seen.colour}`);
      assert.deepEqual(colour.slice(0, 3), ground.slice(0, 3), `${name}: in the page's colour`);
      assert.equal(seen.overBar, true, `${name}: the bar under it`);
      const faded = await pixel();
      faded.forEach((value, i) => assert.ok(Math.abs(value - (alpha * ground[i] + (1 - alpha) * band[i])) <= 4, `${name}: the bar faded to ${faded}, from ${band} towards ${seen.page}`));
      await tab.mouse.click(300, 30);
      assert.equal(await isOpen(tab), false, `${name}: a click on the bar closes it`);

      // No heading: the close button keeps its room above the field, and the field shows a magnifier until typed in.
      await tab.goto(`${ORIGIN}/search-bare.html`);
      await ready();
      await tab.click(trigger);
      await settle(tab);
      const field = () => tab.evaluate(() => {
        const box = document.querySelector('.kz-header-search-overlay');
        const input = box.querySelector('input[name="q"]');
        const icon = box.querySelector('.kz-search-field > .kz-icon');
        const close = box.querySelector('.kz-header-search-close')?.getBoundingClientRect();
        const middle = (rect) => rect.top + rect.height / 2;
        return { room: close ? input.getBoundingClientRect().top - close.bottom : null, word: input.getAttribute('placeholder'), icon: icon && getComputedStyle(icon).display !== 'none', centred: icon ? Math.abs(middle(icon.getBoundingClientRect()) - middle(input.getBoundingClientRect())) < 1 : null };
      });
      const empty = await field();
      assert.ok(empty.room >= 8, `${name}: the field begins ${empty.room}px under the close button`);
      assert.deepEqual([empty.word, empty.icon, empty.centred], [' ', true, true], `${name}: a magnifier in the empty field`);
      await tab.keyboard.type('walks');
      assert.equal((await field()).icon, false, `${name}: the magnifier goes as the visitor types`);
      await tab.keyboard.press('Escape');

      // No close button, no blur: Esc closes it and gives focus back to the magnifier, and so does a click beside it.
      await tab.goto(`${ORIGIN}/search-plain.html`);
      await ready();
      await tab.focus(trigger);
      await tab.keyboard.press('Enter');
      await settle(tab);
      assert.equal(await tab.evaluate(() => !document.querySelector('.kz-header-search-close') && document.activeElement.name), 'q', `${name}: no close button, and focus in the field`);
      assert.deepEqual(await behind().then(({ blur, fade, overBar }) => [blur[3], fade[3], overBar]), ['none', '1', true], `${name}: only faded, the bar too`);
      assert.equal(await tab.evaluate(() => document.querySelector('.kz-header-search-overlay input[name="q"]').hasAttribute('placeholder')), false, `${name}: nothing in the field`);
      await tab.keyboard.press('Escape');
      assert.deepEqual([await isOpen(tab), await tab.evaluate(() => document.activeElement.dataset.konziloTrigger)], [false, 'search'], `${name}: Esc closes it, focus on the magnifier`);
      await tab.keyboard.press('Enter');
      await settle(tab);
      await tab.mouse.click(100, 600);
      assert.deepEqual([await isOpen(tab), await tab.evaluate(() => document.activeElement.dataset.konziloTrigger)], [false, 'search'], `${name}: a click beside the box closes it, focus on the magnifier`);
      await tab.keyboard.press('Enter');
      await settle(tab);
      await tab.mouse.click(300, 30);
      assert.equal(await isOpen(tab), false, `${name}: and a click on the bar`);
    } finally { await close(); }
  }
});

test('the search box gives its field the focus with no autofocus, on a page of its own and in a frame from another origin, where no line about a blocked focus comes in the console, and Tab goes through the box in its order', { timeout: 240000 }, async () => {
  // The live preview draws a page in a frame from another origin than the editor's, where a browser gives no focus by
  // `autofocus`, and Chromium and WebKit say so in the console for each page drawn. So the field is the first thing in
  // the dialog that takes a focus, which a dialog gives it as it opens.
  const files = {
    '/search-links.html': framePage({ attachment: 'sticky', search: { action: '#search', links: [{ label: 'Opening hours', href: '#hours' }, { label: 'Contact', href: '#contact' }] } }),
  };
  const EDITOR = 'http://editor.test';
  const host = `<!doctype html><html lang="en" data-konzilo-mode="light"><head><meta charset="utf-8"><title>Preview</title><style>html, body { block-size: 100%; margin: 0; } iframe { display: block; inline-size: 100%; block-size: 100%; border: 0; }</style></head><body><iframe title="The page" src="${ORIGIN}/search-links.html"></iframe></body></html>`;
  const trigger = '.kz-header-row [data-konzilo-trigger="search"]';
  for (const [name, browser] of browsers) {
    const { tab, ready, close } = await openFrame(browser, files);
    try {
      await tab.context().route(`${EDITOR}/**`, (route) => route.fulfill({ contentType: 'text/html', body: host }));
      const said = [];
      tab.on('console', (message) => said.push(message.text()));
      for (const where of ['a page of its own', 'a frame from another origin']) {
        const what = `${name}, ${where}`;
        await tab.goto(where === 'a page of its own' ? `${ORIGIN}/search-links.html` : `${EDITOR}/preview.html`);
        const page = where === 'a page of its own' ? tab.mainFrame() : tab.frames().find((frame) => frame.url().startsWith(ORIGIN));
        // A tab's network is idle once its frames' is; the page in the frame comes to rest by itself.
        await ready(page);
        // What has the focus, as a visitor would name it.
        const focused = () => page.evaluate(() => {
          const at = document.activeElement;
          if (at === document.body) return 'nothing';
          if (at.dataset.konziloTrigger === 'search') return 'the magnifier';
          if (!at.closest('.kz-header-search-box')) return `outside the box: ${at.outerHTML.slice(0, 120)}`;
          if (at.name === 'q') return 'the field';
          if (at.matches('button[type="submit"]')) return 'the search button';
          if (at.matches('.kz-header-search-close')) return 'the close button';
          return at.matches('.kz-header-search-links a') ? at.textContent.trim() : at.outerHTML.slice(0, 120);
        });
        const isOpen = () => page.evaluate(() => document.querySelector('.kz-header-search-overlay').open);
        // Safari goes by Tab to fields alone, and to every control by Option and Tab, until its user asks for more.
        const key = name === 'webkit' ? 'Alt+Tab' : 'Tab';
        const tabs = async (count) => { const reached = []; for (let i = 0; i < count; i++) { await tab.keyboard.press(key); reached.push(await focused()); } return reached; };

        // By the pointer: the field has the focus, and Tab goes on from it through the box, the close button last.
        await page.click(trigger);
        await settle(page);
        assert.deepEqual([await isOpen(), await focused()], [true, 'the field'], `${what}: opened by the magnifier, the field has the focus`);
        assert.deepEqual(await tabs(4), ['the search button', 'Opening hours', 'Contact', 'the close button'], `${what}: Tab from the field`);
        await tab.keyboard.press('Enter');
        assert.equal(await isOpen(), false, `${what}: the close button closes it`);

        // The button behind the box that closes it lies behind it: a click in the box lands on what the box holds.
        await page.click(trigger);
        await settle(page);
        const heading = await page.evaluate(() => { const { left, top, width, height } = document.querySelector('.kz-header-search-box > :is(h1, h2, h3, h4, h5, h6)').getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; });
        await tab.mouse.click(heading.x, heading.y);
        assert.equal(await isOpen(), true, `${what}: a click on the box's heading leaves it open`);
        await tab.keyboard.press('Escape');

        // By the keyboard, from the magnifier, where the focus goes back however the box closes: by its close button,
        // by Esc and by a click beside it. A click gives a button no focus in Safari on a Mac, so there the focus has
        // nowhere to go back to after the pointer opened the box.
        await page.focus(trigger);
        await tab.keyboard.press('Enter');
        await settle(page);
        assert.deepEqual([await isOpen(), await focused()], [true, 'the field'], `${what}: opened by the keyboard, the field has the focus`);
        await tabs(4);
        await tab.keyboard.press('Enter');
        assert.deepEqual([await isOpen(), await focused()], [false, 'the magnifier'], `${what}: the close button closes it, focus on the magnifier`);
        await tab.keyboard.press('Enter');
        await settle(page);
        await tab.keyboard.press('Escape');
        assert.deepEqual([await isOpen(), await focused()], [false, 'the magnifier'], `${what}: Esc closes it, focus on the magnifier`);
        await tab.keyboard.press('Enter');
        await settle(page);
        await tab.mouse.click(100, 600);
        assert.deepEqual([await isOpen(), await focused()], [false, 'the magnifier'], `${what}: a click beside the box closes it, focus on the magnifier`);
        // Tab past the close button reaches nothing of the page outside the box: a browser goes round to the field,
        // leaves the page for its own window or for the page round the frame, or stays, as one with no window does.
        await tab.keyboard.press('Enter');
        await settle(page);
        const [past] = (await tabs(5)).slice(4);
        assert.ok(['the field', 'nothing', 'the close button'].includes(past), `${what}: Tab past the close button reaches ${past}`);
        // Last in the box's order, the close button stands where it stood: 0.75rem inside the box's border at its top end
        // corner, in a language written from the right too.
        const corner = () => page.evaluate(() => {
          const box = document.querySelector('.kz-header-search-box').getBoundingClientRect();
          const close = document.querySelector('.kz-header-search-close').getBoundingClientRect();
          const rtl = getComputedStyle(document.documentElement).direction === 'rtl';
          return [close.top - box.top, rtl ? close.left - box.left : box.right - close.right].map((gap) => Math.round(gap * 100) / 100);
        });
        assert.deepEqual(await corner(), [13, 13], `${what}: the close button at the box's top end corner`);
        await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
        await settle(page);
        assert.deepEqual(await corner(), [13, 13], `${what}: and at its top end corner from the right`);
      }
      assert.deepEqual(said.filter((line) => /focus/i.test(line)), [], `${name}: no line in the console about a focus`);
    } finally { await close(); }
  }
});

test('the search box and a translucent header share one veil: the page Surface\'s translucent background, translucent or not, over the page blurred by one value, in light and dark mode', { timeout: 240000 }, async () => {
  // The search box fades and blurs the page as a translucent megamenu does, and takes the translucent background whether
  // or not the header is translucent. Headless Firefox and WebKit paint no backdrop-filter, so the blur is read from the
  // computed style; the colours expected are the default design's.
  const doc = (mode, props, head) => framePage({ attachment: 'sticky', ...props }, {}, { main: bands(6), mode, head });
  const files = { '/wider.html': doc('light', { translucent: true }, '<style>.kz-header { --kz-header-veil-blur: 2rem; }</style>') };
  for (const mode of ['light', 'dark']) {
    files[`/${mode}-translucent.html`] = doc(mode, { translucent: true });
    files[`/${mode}-opaque.html`] = doc(mode, { translucent: false });
    // A header and a search box on other Surfaces: the panels and the fade stay on the page's.
    files[`/${mode}-brand.html`] = doc(mode, { translucent: true, surface: 'brand', search: { action: '#search', surface: 'tint' } });
  }
  const veil = (kind, mode) => {
    const [background, opacity] = ['background', 'opacity'].map((role) => defaultDesign.values[`--kz-${kind}-${role}-${mode}`]);
    return [...[1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16)), Number(opacity)];
  };
  const read = (tab, selector, pseudo = null) => tab.$eval(selector, (element, pseudo) => {
    const style = getComputedStyle(element, pseudo);
    return { background: style.backgroundColor, opacity: style.opacity, blur: style.backdropFilter ?? style.webkitBackdropFilter };
  }, pseudo);
  const opened = async (tab, trigger, selector, pseudo) => {
    await tab.click(`.kz-header-row [data-konzilo-trigger="${trigger}"]`);
    await settle(tab);
    const seen = await read(tab, selector, pseudo);
    await tab.keyboard.press('Escape');
    return seen;
  };
  for (const [name, browser] of browsers) {
    const { tab, ready, close } = await openFrame(browser, files);
    try {
      for (const mode of ['light', 'dark']) {
        const page = veil('page', mode);
        for (const look of ['translucent', 'opaque', 'brand']) {
          const what = `${name}, ${mode} mode, ${look}`;
          await tab.goto(`${ORIGIN}/${mode}-${look}.html`);
          await ready();
          const bar = await read(tab, '.kz-header-bar');
          const fade = await opened(tab, 'search', '.kz-header-search-overlay', '::before');
          assert.deepEqual([channelsOf(fade.background), fade.opacity], [page, '1'], `${what}: the search box fades the page in its translucent background, at full opacity`);
          assert.equal((await opened(tab, 'search', '.kz-header-search-overlay', '::backdrop')).blur, 'blur(16px)', `${what}: over the page blurred by 1rem`);
          const menu = await opened(tab, 'menu', '.kz-megamenu');
          if (look === 'opaque') {
            assert.deepEqual([channelsOf(menu.background), menu.blur], [[...page.slice(0, 3), 1], 'none'], `${what}: the megamenu is opaque`);
            continue;
          }
          assert.deepEqual([channelsOf(menu.background), menu.blur], [page, 'blur(16px)'], `${what}: the megamenu is the same veil`);
          const list = await opened(tab, 'language', '.kz-header-language-list');
          assert.deepEqual([channelsOf(list.background), list.blur], [page, 'blur(16px)'], `${what}: and the language list`);
          assert.deepEqual([channelsOf(bar.background), bar.blur], [veil(look === 'brand' ? 'brand' : 'page', mode), 'blur(16px)'], `${what}: the bar on its own Surface, blurred alike`);
        }
      }
      // One value blurs them all: set once, it changes the search box's blur and the translucent bar's and panels'.
      await tab.goto(`${ORIGIN}/wider.html`);
      await ready();
      const blurs = [(await read(tab, '.kz-header-bar')).blur];
      blurs.push((await opened(tab, 'search', '.kz-header-search-overlay', '::backdrop')).blur);
      blurs.push((await opened(tab, 'menu', '.kz-megamenu')).blur);
      blurs.push((await opened(tab, 'language', '.kz-header-language-list')).blur);
      assert.deepEqual(blurs, Array(4).fill('blur(32px)'), `${name}: one blur for the bar, the search box, the megamenu and the language list`);
    } finally { await close(); }
  }
});
