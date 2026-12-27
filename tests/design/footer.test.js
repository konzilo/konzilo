// The footer in every browser: under the page at the edge of the screen while it fits, the shadow the page casts on it,
// how its cells stack on a phone, how its second column stands, and its links.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOOTER_CELLS } from '../../src/design/frame/footer.js';
import { footerHtml } from '../../src/design/frame/footer-html.js';
import { inEngines } from './lib/engines.js';
import { bands, documentOf, FLAT, FOOTER, framePage, FRAME_ENGINES, openFrame, ORIGIN, SHADOWED } from './lib/frame.js';
import { settle, wheel } from './lib/settle.js';

const browsers = inEngines(FRAME_ENGINES);

test('a footer at the edge of the screen lies under the page while it fits in the window, and is in the flow when it does not or without script', { timeout: 300000 }, async () => {
  const files = {
    '/reveal.html': framePage({ attachment: 'sticky' }, { attachment: 'reveal' }),
  };
  for (const [name, browser] of browsers) {
    for (const script of [true, false]) {
      const { tab, loaded, ready, close } = await openFrame(browser, files, { javaScriptEnabled: script });
      const what = `${name}${script ? '' : ' without script'}`;
      try {
        await tab.goto(`${ORIGIN}/reveal.html`);
        await ready();
        if (script) assert.ok(loaded.includes('footer-fit.js'), `${what}: the footer loads its script`);
        const height = await tab.evaluate(() => document.querySelector('.kz-footer').getBoundingClientRect().height);
        // The window a pixel taller than the footer, as tall, and a pixel shorter; the page scrolled so that the footer's
        // place in the flow starts 40px above the window's bottom edge.
        for (const [room, fits] of [[Math.ceil(height) + 1, true], [Math.ceil(height), true], [Math.floor(height) - 1, false]]) {
          await tab.setViewportSize({ width: 1280, height: room });
          await settle(tab, { script });
          const seen = await tab.evaluate(() => {
            const footer = document.querySelector('.kz-footer');
            const main = document.querySelector('.kz-page-main');
            scrollTo(0, main.getBoundingClientRect().bottom + scrollY - innerHeight + 40);
            const box = footer.getBoundingClientRect();
            return { bottom: Math.round(box.bottom), top: Math.round(box.top), place: Math.round(main.getBoundingClientRect().bottom), window: innerHeight, fit: footer.dataset.konziloFit ?? null };
          });
          if (script && fits) assert.equal(seen.bottom, seen.window, `${what}, a window of ${room}px for ${height}px: the footer lies still at the window's bottom edge`);
          else assert.equal(seen.top, seen.place, `${what}, a window of ${room}px for ${height}px: the footer is in the flow`);
          assert.equal(seen.fit, script ? String(fits) : null, `${what}: data-konzilo-fit`);
        }
        if (!script) continue;
        await tab.setViewportSize({ width: 1280, height: 700 });
        await tab.evaluate(() => scrollTo(0, 0));
        await tab.focus('#b9 a');
        await tab.keyboard.press(name === 'webkit' ? 'Alt+Tab' : 'Tab');
        const focus = await tab.evaluate(() => {
          const node = document.activeElement;
          const box = node.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + 2, box.top + 2);
          return { inFooter: !!node.closest('.kz-footer'), seen: node === hit || node.contains(hit), inside: box.top >= 0 && box.bottom <= innerHeight };
        });
        assert.deepEqual(focus, { inFooter: true, seen: true, inside: true }, `${what}: focus in the footer is shown, not under the page`);
      } finally { await close(); }
    }
  }
});

test('the page casts its shadow on the footer in the ink of the band it falls on, so it shows on a dark footer too', { timeout: 240000 }, async () => {
  // A shadow on a dark plate is black at three times the opacity; in the page's own ink it would hardly show there.
  const page = (surface) => framePage({ attachment: 'sticky', autohide: true, translucent: true }, { upper: { ...FOOTER.upper, surface }, attachment: 'reveal' }, { main: bands(6, (i) => (i % 2 ? 'tint' : undefined)), page: { shadow: true }, css: SHADOWED });
  const files = { '/brand.html': page('brand'), '/inverse.html': page('inverse'), '/raised.html': page('raised') };
  // Each colour of a shadow, but those of the clear hairline at its head.
  const ink = (value) => value.match(/rgba?\([^)]*\)/g).filter((colour) => !/^rgba\([^)]*,\s*0\)$/.test(colour));
  for (const [name, browser] of browsers) {
    const { tab, ready, close } = await openFrame(browser, files);
    try {
      for (const [file, ground] of [['brand', 'brand'], ['inverse', 'inverse'], ['raised', 'page']]) {
        await tab.goto(`${ORIGIN}/${file}.html`);
        // Where the polyfill says the page covers the footer, once it has run.
        await ready();
        const [cast, band, own] = await tab.evaluate(() => [
          getComputedStyle(document.querySelector('.kz-page-main')).boxShadow,
          getComputedStyle(document.querySelector('.kz-footer-band')).getPropertyValue('--kz-shadow-page'),
          getComputedStyle(document.querySelector('.kz-page')).getPropertyValue('--kz-shadow-page'),
        ]);
        const want = ground === 'page' ? own : band;
        assert.notEqual(cast, 'none', `${name}, ${file}`);
        // Each shadow's colour, as the engine writes it, compared as numbers.
        const numbers = (value) => ink(value).map((colour) => colour.match(/[\d.]+/g).map(Number));
        const probe = await tab.evaluate((value) => { const node = document.body.appendChild(document.createElement('i')); node.style.boxShadow = value; const found = getComputedStyle(node).boxShadow; node.remove(); return found; }, want);
        assert.deepEqual(numbers(cast), numbers(probe), `${name}, a footer on ${file}: the page's shadow in ${ground}'s ink, ${cast}`);
      }
      // On a dark band it is black, on a light one the page's own text colour.
      await tab.goto(`${ORIGIN}/brand.html`);
      await ready();
      assert.match(await tab.evaluate(() => getComputedStyle(document.querySelector('.kz-page-main')).boxShadow), /^rgba\(0, 0, 0, /, name);
    } finally { await close(); }
  }
});

for (const engine of FRAME_ENGINES) test(`the page casts its shadow on a footer at the edge of the screen only while it covers part of it, and lies in one plane with it at the end, wide and on a phone, in ${engine}`, { timeout: 300000 }, async () => {
  const [name, browser] = browsers.find(([one]) => one === engine);
  // The footer's reveal mirrors the header. As the header casts its shadow only once the page
  // slides under it, the page casts its shadow on the footer only while it lies over part of it; scrolled to the very
  // end, the whole footer showing, page and footer lie in one plane, with no shadow, and scrolling back brings it back.
  // What stands for the shadow, the page's edge line, does the same. A footer that does not fit is in the flow.
  const doc = (css, { count = 8, last = 'tint', page = { shadow: true }, mode, head = { attachment: 'sticky', autohide: true } } = {}) => framePage(head, { attachment: 'reveal' }, { main: bands(count, (i) => (i === count - 1 ? last : undefined)), page, css, mode });
  const files = {
    '/shadow.html': doc(SHADOWED),
    '/dark.html': doc(SHADOWED, { mode: 'dark' }),
    '/line.html': doc(FLAT, { page: { edgeLine: true } }),
    // The page's last band of the footer's first band's colour, and no shadow or line chosen: the edge needs one.
    '/same.html': doc(SHADOWED, { last: 'brand', page: {} }),
    '/short.html': doc(SHADOWED, { count: 1 }),
    // A header in the flow, so that nothing but the footer could load a script.
    '/alone.html': doc(SHADOWED, { head: {} }),
  };
  // What the page's main draws at its foot: a shadow that shows, and a hairline, a shadow of 1px offset with no blur.
  const edge = (tab) => tab.evaluate(() => {
    const main = getComputedStyle(document.querySelector('.kz-page-main'));
    const parts = main.boxShadow === 'none' ? [] : main.boxShadow.split(/,(?![^(]*\))/).map((part) => part.trim()).filter((part) => !/rgba\([^)]*,\s*0\)/.test(part));
    const line = parts.filter((part) => /\b0px 1px 0px 0px$/.test(part.replace(/^rgba?\([^)]*\)\s*/, '')));
    return { shadow: parts.length > line.length, line: line.length > 0 || main.borderBlockEndStyle === 'solid', fit: document.querySelector('.kz-footer').dataset.konziloFit, transition: [main.transitionProperty, main.transitionDuration, main.transitionTimingFunction] };
  });
  for (const width of [1280, 390]) {
    const { tab, loaded, ready, close } = await openFrame(browser, files);
    try {
      await tab.setViewportSize({ width, height: 800 });
      const to = async (left) => {
        const [target, height] = await tab.evaluate((short) => [document.documentElement.scrollHeight - innerHeight - short, innerHeight], left);
        for (let step = 0; step < 40; step++) {
          const gap = target - await tab.evaluate(() => scrollY);
          if (Math.abs(gap) < 1) break;
          // The pointer within the window, however low it is.
          await wheel(tab, Math.sign(gap) * Math.min(400, Math.abs(gap)), { x: width / 2, y: Math.min(400, height / 2) });
        }
        return edge(tab);
      };
      for (const [file, covered, end] of [['shadow', { shadow: true, line: false }, { shadow: false, line: false }], ['dark', { shadow: true, line: true }, { shadow: false, line: false }], ['line', { shadow: false, line: true }, { shadow: false, line: false }], ['same', { shadow: true, line: false }, { shadow: false, line: true }], ['alone', { shadow: true, line: false }, { shadow: false, line: false }]]) {
        const what = `${name} at ${width}px, ${file}`;
        const before = loaded.length;
        await tab.goto(`${ORIGIN}/${file}.html`);
        await ready();
        // Under a header in the flow the footer needs no script for it where the browser has scroll timelines, Firefox's
        // included: the page's edge follows the scrolling by CSS alone.
        if (file === 'alone') {
          const timelines = await tab.evaluate(() => CSS.supports('animation-timeline: scroll()'));
          assert.deepEqual(loaded.slice(before).filter((script) => script.startsWith('scroll-')), timelines ? [] : ['scroll-timeline-polyfill.js'], `${what}: ${loaded.slice(before)}`);
        }
        const ending = await to(120);
        assert.equal(ending.fit, 'true', `${what}: the footer fits`);
        assert.deepEqual({ shadow: ending.shadow, line: ending.line }, covered, `${what}: a little short of the end, the page over the footer, ${JSON.stringify(ending)}`);
        const atEnd = await to(0);
        assert.deepEqual({ shadow: atEnd.shadow, line: atEnd.line }, end, `${what}: at the very end, one plane, ${JSON.stringify(atEnd)} ${await tab.evaluate(() => getComputedStyle(document.querySelector(".kz-page-main")).boxShadow)}`);
        assert.deepEqual({ shadow: (await to(60)).shadow, line: (await edge(tab)).line }, covered, `${what}: back up, over the footer again`);
        // The change is at once, as the header's shadow comes and goes: no transition fades it.
        const [property, duration] = ending.transition;
        assert.ok(!/\b(box-shadow|all)\b/.test(property) || /^0s(, 0s)*$/.test(duration), `${what}: at once, ${ending.transition}`);
      }
      // A page with no room to scroll is at its end: the whole footer shows, and no shadow.
      await tab.goto(`${ORIGIN}/short.html`);
      await ready();
      assert.deepEqual(await edge(tab).then(({ shadow, line }) => ({ shadow, line })), { shadow: false, line: false }, `${name} at ${width}px: a short page`);
      // A footer taller than the window follows the page: the page's shadow at its edge whatever the scroll.
      await tab.setViewportSize({ width, height: 200 });
      await tab.goto(`${ORIGIN}/shadow.html`);
      await ready();
      const flow = await to(0);
      assert.deepEqual([flow.fit, flow.shadow], ['false', true], `${name} at ${width}px: a footer that does not fit`);
    } finally { await close(); }
  }
});

test('on a phone the upper band stacks column by column and the lower band row by row, in document order, and the wide footer lies as with its cells in the order of its columns', { timeout: 240000 }, async () => {
  // Every combination of cells under both fills, each on the page twice: as the footer writes it, and with its cells put
  // in the order of the columns. Wide, the two must lie alike to the pixel; narrow, the lower band stacks row by row.
  const words = { a1: '12 Example Street, 123 45 Sampleton', b1: 'Registration no. 000000-0000. Registered office: Sampleton, a little longer.', a2: 'Cookie policy and privacy policy', b2: 'Change privacy settings, revoke consents' };
  const combos = [];
  for (let bits = 1; bits < 16; bits++) for (const fill of ['column', 'row']) combos.push({ names: FOOTER_CELLS.filter((_, i) => bits & (1 << i)), fill });
  const footers = combos.map(({ names, fill }, i) => {
    const band = (upper) => ({ surface: upper ? 'brand' : 'inverse', cells: Object.fromEntries(names.map((name) => [name, { text: `${upper ? 'Upper' : 'Lower'} ${name}: ${words[name]}` }])) });
    const props = { upper: band(true), lower: band(false), fill, horizontalRules: true, verticalRule: true };
    return `<section data-combo="${i}"><div data-written="now">${footerHtml(props)}</div><div data-written="before">${footerHtml(props)}</div></section>`;
  });
  const files = { '/stacking.html': documentOf(footers.join('')) };
  const read = (tab) => tab.evaluate(() => [...document.querySelectorAll('section[data-combo]')].map((section) => Object.fromEntries(['now', 'before'].map((written) => {
    const footer = section.querySelector(`[data-written="${written}"] .kz-footer`);
    const top = footer.getBoundingClientRect().top;
    return [written, [...footer.querySelectorAll('.kz-footer-band')].map((band) => ({
      band: band.dataset.konziloBand,
      written: [...band.querySelectorAll('.kz-footer-cell')].map((cell) => cell.dataset.konziloCell),
      seen: [...band.querySelectorAll('.kz-footer-cell')].sort((one, other) => one.getBoundingClientRect().top - other.getBoundingClientRect().top).map((cell) => cell.dataset.konziloCell),
      boxes: Object.fromEntries([...band.querySelectorAll('.kz-footer-cell, .kz-footer-rule, .kz-footer-vertical-rule')].map((node, j) => {
        const box = node.getBoundingClientRect();
        return [node.dataset.konziloCell ?? `line-${j}`, [box.left, box.top - top, box.width, box.height].map((value) => Math.round(value * 100) / 100)];
      })),
    }))];
  }))));
  const seen = {};
  for (const [name, browser] of browsers) {
    const { tab, close } = await openFrame(browser, files);
    try {
      await tab.goto(`${ORIGIN}/stacking.html`);
      await tab.evaluate((order) => {
        for (const band of document.querySelectorAll('[data-written="before"] .kz-footer-band')) band.append(...order.map((cell) => band.querySelector(`[data-konzilo-cell="${cell}"]`)).filter(Boolean));
      }, FOOTER_CELLS);
      for (const width of [1280, 820]) {
        await tab.setViewportSize({ width, height: 800 });
        await settle(tab);
        (await read(tab)).forEach(({ now, before }, i) => {
          const what = `${name} at ${width}px, [${combos[i].names.join(' ')}] ${combos[i].fill}`;
          assert.deepEqual(now.map((band) => Object.entries(band.boxes).filter(([key]) => !key.startsWith('line')).sort()), before.map((band) => Object.entries(band.boxes).filter(([key]) => !key.startsWith('line')).sort()), `${what}: each cell where it was`);
          assert.deepEqual(now.map((band) => Object.entries(band.boxes).filter(([key]) => key.startsWith('line')).map(([, box]) => box).sort()), before.map((band) => Object.entries(band.boxes).filter(([key]) => key.startsWith('line')).map(([, box]) => box).sort()), `${what}: each line where it was`);
        });
      }
      await tab.setViewportSize({ width: 390, height: 800 });
      await settle(tab);
      (await read(tab)).forEach(({ now }, i) => {
        const { names, fill } = combos[i];
        const what = `${name} at 390px, [${names.join(' ')}] ${fill}`;
        const [upper, lower] = now;
        assert.deepEqual(upper.seen, ['a1', 'a2', 'b1', 'b2'].filter((cell) => names.includes(cell)), `${what}: the upper band column by column`);
        assert.deepEqual(lower.seen, ['a1', 'b1', 'a2', 'b2'].filter((cell) => names.includes(cell)), `${what}: the lower band row by row`);
        for (const band of now) assert.deepEqual(band.written, band.seen, `${what}: written as it stacks`);
      });
      seen[name] = await read(tab);
    } finally { await close(); }
  }
  const orders = (all) => all.map(({ now }) => now.map((band) => band.seen));
  const [first, ...rest] = Object.values(seen);
  for (const other of rest) assert.deepEqual(orders(other), orders(first), 'every engine stacks alike');
});

test('column B\'s text stands at the end where the design says so, its rows of links wrapping from the end with no separator at a line\'s end, and at the start on a phone', { timeout: 240000 }, async () => {
  // The consent links in a slot of column B follow the cell's links.
  const links = ['Products', 'Services and support', 'Markets', 'Knowledge', 'About us', 'Careers', 'Contact', 'Press'].map((label, i) => ({ label, href: `#l${i}` }));
  const consent = '<div class="kz-consent-controls"><div class="kz-consent-buttons"><button type="button" class="kz-consent-secondary">Change privacy settings</button><button type="button" class="kz-consent-secondary">Withdraw consent</button></div></div>';
  const props = (bAlign) => ({
    upper: { surface: 'brand', cells: { a1: { text: 'A brand' }, a2: { text: 'A statement of what the brand stands for.' }, b2: { links } } },
    lower: { surface: 'inverse', cells: { a1: { text: 'Street 1' }, b1: { content: '<p class="kz-footer-muted">Registered office: Sampleton<br>A made-up company.<br>A third line, a little longer than the others.</p>' }, b2: { content: consent } } },
    bAlign,
  });
  const page = (bAlign, dir) => documentOf(footerHtml(props(bAlign)), { dir });
  const files = { '/end.html': page('end'), '/start.html': page('start'), '/end-rtl.html': page('end', 'rtl') };
  // Each line of the lower band's B1 and of each row in column B: where it starts and ends, against its box.
  const read = (tab) => tab.evaluate(() => {
    const lines = (node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const byTop = new Map();
      for (const box of range.getClientRects()) if (box.width > 0) { const key = Math.round(box.top); const [l, r] = byTop.get(key) ?? [Infinity, -Infinity]; byTop.set(key, [Math.min(l, box.left), Math.max(r, box.right)]); }
      return [...byTop.values()];
    };
    const cell = (band, name) => document.querySelector(`[data-konzilo-band="${band}"] [data-konzilo-cell="${name}"]`);
    const box = (band, name) => cell(band, name).querySelector('.kz-footer-box').getBoundingClientRect();
    // A row's items by line, each line's outermost items, and the separator's width.
    const row = (list) => {
      const items = [...list.children].map((item) => item.getBoundingClientRect());
      const byTop = new Map();
      for (const item of items) { const key = Math.round(item.top); const [l, r] = byTop.get(key) ?? [Infinity, -Infinity]; byTop.set(key, [Math.min(l, item.left), Math.max(r, item.right)]); }
      return { lines: [...byTop.values()], separator: parseFloat(getComputedStyle(list).getPropertyValue('--kz-footer-separator')) * parseFloat(getComputedStyle(list).fontSize) || null, clip: getComputedStyle(list).clipPath };
    };
    return {
      align: getComputedStyle(cell('lower', 'b1').querySelector('.kz-footer-box')).textAlign,
      text: { box: [box('lower', 'b1').left, box('lower', 'b1').right], cell: [cell('lower', 'b1').getBoundingClientRect().left, cell('lower', 'b1').getBoundingClientRect().right], lines: lines(cell('lower', 'b1').querySelector('p')) },
      links: { box: [box('upper', 'b2').left, box('upper', 'b2').right], ...row(cell('upper', 'b2').querySelector('.kz-footer-links')) },
      consent: { box: [box('lower', 'b2').left, box('lower', 'b2').right], ...row(cell('lower', 'b2').querySelector('.kz-consent-buttons')) },
    };
  });
  for (const [name, browser] of browsers) {
    const { tab, close } = await openFrame(browser, files);
    try {
      for (const width of [820, 1280]) {
        await tab.setViewportSize({ width, height: 800 });
        await tab.goto(`${ORIGIN}/end.html`);
        const found = await read(tab);
        const what = `${name} at ${width}px`;
        assert.equal(found.align, 'end', what);
        assert.ok(Math.abs(found.text.box[1] - found.text.cell[1]) < 1, `${what}: the box at the column's end`);
        assert.ok(found.text.lines.length === 3 && found.text.lines.every(([, right]) => Math.abs(right - found.text.box[1]) < 1), `${what}: every line ends at the box's end, ${JSON.stringify(found.text)}`);
        assert.ok(new Set(found.text.lines.map(([left]) => Math.round(left))).size > 1, `${what}: and starts where it must`);
        for (const part of ['links', 'consent']) {
          const { box, lines, clip } = found[part];
          // Each line's last item, its separator after it, overhangs the box's end by one separator, which is clipped.
          assert.ok(lines.every(([, right]) => right > box[1] + 4 && right < box[1] + 40), `${what}, ${part}: every line ends at the box's end, its separator past it, ${JSON.stringify(found[part])}`);
          assert.ok(lines.every(([left]) => left >= box[0] - 1), `${what}, ${part}: no line starts before the box`);
          assert.match(clip, /^inset\(/, `${what}, ${part}`);
        }
        if (width === 820) assert.ok(found.links.lines.length > 1, `${what}: the row of links wraps`);
      }
      // The default keeps the text at the start, and a phone, where every box stands at the start, too.
      await tab.setViewportSize({ width: 1280, height: 800 });
      await tab.goto(`${ORIGIN}/start.html`);
      assert.equal((await read(tab)).align, 'start', `${name}: start by default`);
      await tab.setViewportSize({ width: 390, height: 800 });
      await tab.goto(`${ORIGIN}/end.html`);
      const phone = await read(tab);
      assert.equal(phone.align, 'start', `${name} on a phone`);
      assert.ok(phone.text.lines.every(([left]) => Math.abs(left - phone.text.box[0]) < 1), `${name} on a phone: every line starts at the box's start`);
      // Right to left, the end is the left.
      await tab.setViewportSize({ width: 1280, height: 800 });
      await tab.goto(`${ORIGIN}/end-rtl.html`);
      const rtl = await read(tab);
      assert.ok(rtl.text.lines.every(([left]) => Math.abs(left - rtl.text.box[0]) < 1), `${name}, right to left: every line ends at the box's left`);
      assert.ok(rtl.links.lines.every(([left]) => left < rtl.links.box[0] - 4), `${name}, right to left: the separators past the box's end`);
    } finally { await close(); }
  }
});

test('a row of links, or of the consent\'s buttons, that its cell has room for stands on one line whatever its labels, at the start and at the end', { timeout: 240000 }, async () => {
  const links = ['One', 'Two', 'Three'].map((label, i) => ({ label, href: `#l${i}` }));
  const consent = `<div class="kz-consent-controls"><div class="kz-consent-buttons">${links.map(({ label }) => `<button type="button" class="kz-consent-secondary">${label}</button>`).join('')}</div></div>`;
  const page = (bAlign, dir) => documentOf(footerHtml({ upper: { surface: 'brand', cells: { b1: { links }, b2: { text: 'x' } } }, lower: { surface: 'inverse', cells: { b1: { text: 'x' }, b2: { content: consent } } }, bAlign }), { dir });
  const files = { '/start.html': page('start'), '/end.html': page('end'), '/end-rtl.html': page('end', 'rtl') };
  for (const [name, browser] of browsers) {
    const { tab, close } = await openFrame(browser, files);
    try {
      for (const file of Object.keys(files)) {
        await tab.goto(`${ORIGIN}${file}`);
        // Labels of many widths, since a row broken by a part of a pixel is broken only at some.
        const broken = await tab.evaluate(() => {
          const found = [];
          for (const [part, items] of Object.entries({ links: document.querySelectorAll('.kz-footer-links li'), consent: document.querySelectorAll('.kz-consent-buttons > *') })) {
            for (const from of [0, 7, 23]) for (let length = 3; length < 24; length += 1) {
              const label = 'Change privacy settings and withdraw what you have said'.slice(from, from + length).trim();
              for (const item of items) (item.querySelector('a') ?? item).textContent = label;
              if (new Set([...items].map((item) => Math.round(item.getBoundingClientRect().top))).size > 1) found.push(`${part}: ${label}`);
            }
          }
          return found;
        });
        assert.deepEqual(broken, [], `${name}, ${file}: no row breaks`);
      }
    } finally { await close(); }
  }
});

test('the buttons that open the consent again have room in the footer: at the page\'s end each is whole, within its band and covered by nothing, on a phone and in a wide window', { timeout: 240000 }, async () => {
  const consent = `<div class="kz-consent-controls"><ul class="kz-consent-policies"><li><a href="#privacy">Privacy policy</a></li><li><a href="#cookies">Cookie policy</a></li></ul><div class="kz-consent-buttons">${['Change privacy settings', 'Withdraw consent'].map((label) => `<button type="button" class="kz-consent-secondary">${label}</button>`).join('')}</div></div>`;
  const lower = { surface: 'inverse', cells: { a1: { text: 'Street 1' }, b1: { text: 'All rights reserved' }, b2: { content: consent } } };
  const files = Object.fromEntries(['flow', 'reveal'].map((attachment) => [`/${attachment}.html`, framePage({ attachment: 'sticky' }, { lower, attachment })]));
  for (const [name, browser] of browsers) for (const width of [320, 1280]) {
    const { tab, ready, close } = await openFrame(browser, files, { viewport: { width, height: 700 } });
    try {
      for (const file of Object.keys(files)) {
        await tab.goto(`${ORIGIN}${file}`);
        await ready();
        await tab.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await settle(tab);
        const controls = await tab.evaluate(() => [...document.querySelectorAll('.kz-consent-controls :is(a, button)')].map((control) => {
          // Its words: a button's own box holds the separator before it too, which is clipped at the start of a line.
          const words = document.createRange();
          words.selectNodeContents(control);
          const box = words.getBoundingClientRect();
          const band = control.closest('.kz-footer-band').getBoundingClientRect();
          const inside = (rect) => box.left >= rect.left && box.right <= rect.right && box.top >= rect.top && box.bottom <= rect.bottom;
          const hits = [[0.5, 0.5], [0.02, 0.5], [0.98, 0.5], [0.5, 0.1], [0.5, 0.9]].map(([x, y]) => document.elementFromPoint(box.left + x * box.width, box.top + y * box.height));
          return { words: control.textContent, whole: control.scrollWidth <= control.clientWidth + 1 || control.localName === 'a', inBand: inside(band), inWindow: inside({ left: 0, top: 0, right: innerWidth, bottom: innerHeight }), clear: hits.every((hit) => hit === control) };
        }));
        assert.deepEqual(controls, ['Privacy policy', 'Cookie policy', 'Change privacy settings', 'Withdraw consent'].map((words) => ({ words, whole: true, inBand: true, inWindow: true, clear: true })), `${name}, ${width} px, ${file}`);
      }
    } finally { await close(); }
  }
});

test('a link in a line of the footer\'s text is underlined without the pointer, on every Surface a band may take, while its rows of links are not', { timeout: 240000 }, async () => {
  // A link in the text colour beside muted words may be about 2:1 from them, where a link told apart by colour alone
  // needs 3:1 and a further cue. So a link in running text is underlined at rest, its line thicker under the pointer, as
  // in body text; a row of links holds nothing else and needs none.
  const surfaces = ['page', 'raised', 'tint', 'brand', 'inverse'];
  const text = '<p class="kz-footer-muted">Registered office: Sampleton<br>Made with <a href="#k" data-running>a made-up product</a>.</p>';
  const props = (surface) => ({
    upper: { surface, cells: { a1: { content: text }, b2: { links: [{ label: 'About', href: '#about' }] } } },
    lower: { surface, cells: { a1: { text: 'Street 1' }, b1: { content: `<address>Street 1, <a href="mailto:a@example.com" data-running>a@example.com</a></address>` }, a2: { links: [{ label: 'Privacy', href: '#privacy' }] } } },
  });
  const files = {};
  for (const surface of surfaces) for (const mode of ['light', 'dark']) files[`/${surface}-${mode}.html`] = documentOf(footerHtml(props(surface)), { mode, attributes: ' data-konzilo-surface="page"' });
  const read = (tab) => tab.evaluate(() => {
    const luminance = (colour) => { const [r, g, b] = colour.match(/[\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const contrast = (one, other) => { const [a, b] = [luminance(one), luminance(other)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05); };
    const look = (link) => {
      const style = getComputedStyle(link);
      const ground = getComputedStyle(link.closest('.kz-footer-band')).backgroundColor;
      return { line: style.textDecorationLine, colour: style.color, under: style.textDecorationColor, thickness: style.textDecorationThickness, contrast: contrast(style.color, ground) };
    };
    return { running: [...document.querySelectorAll('[data-running]')].map(look), rows: [...document.querySelectorAll('.kz-footer-links a')].map(look) };
  });
  for (const [name, browser] of browsers) {
    const { tab, close } = await openFrame(browser, files);
    try {
      for (const surface of surfaces) for (const mode of ['light', 'dark']) {
        const what = `${name}, a footer on ${surface}, ${mode}`;
        await tab.goto(`${ORIGIN}/${surface}-${mode}.html`);
        const found = await read(tab);
        assert.equal(found.running.length, 2, what);
        for (const link of found.running) {
          assert.ok(link.line.includes('underline') && link.under === link.colour, `${what}: a link in running text is underlined in its own colour at rest, ${JSON.stringify(link)}`);
          assert.ok(link.contrast >= 4.5, `${what}: and its colour, and so its line, stands from the band, ${JSON.stringify(link)}`);
        }
        for (const link of found.rows) assert.equal(link.under, 'rgba(0, 0, 0, 0)', `${what}: a row of links keeps its line for the pointer`);
        // Under the pointer the line grows thicker, a further cue.
        const rest = found.running[0].thickness;
        await tab.hover('[data-running] >> nth=0');
        await settle(tab);
        const hover = (await read(tab)).running[0].thickness;
        assert.ok(parseFloat(hover) > parseFloat(rest), `${what}: thicker under the pointer, ${rest} to ${hover}`);
        await tab.mouse.move(0, 0);
      }
    } finally { await close(); }
  }
});
