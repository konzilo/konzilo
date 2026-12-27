// The reading area in CSS alone: the window from which two columns fit, in every engine against the browser's own
// arithmetic, and the two-column layout of aside blocks, sidenotes and breakouts, with script and without.
import test from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { inEngines, openBrowser } from './lib/engines.js';
import { READING_AREAS, readingDesign, roomAt, windowsOf } from './lib/reading-areas.js';

const browsers = inEngines();

const words = 'We followed the path past the old bridge and stopped where the trees opened onto a meadow. Each person noticed something different, and back at the table these small observations became sketches.';
const picture = '<svg viewBox="0 0 40 20" role="img" aria-label="Hills"><rect width="40" height="20" fill="#8a8"/></svg>';
const figure = (width, caption = 'A caption at the reading line.') => `<figure class="kz-figure" data-konzilo-width="${width}"><div class="kz-figure-media">${picture}</div><figcaption class="kz-figure-caption" data-konzilo-type="small">${caption}</figcaption></figure>`;
const note = (text) => `<aside class="kz-sidenote" data-konzilo-type="small"><p>${text}</p></aside>`;
const block = (sticky = false, length = 1) => `<aside class="kz-aside-block"${sticky ? ' data-konzilo-sticky="true"' : ''} data-konzilo-surface="tint"><h3 data-konzilo-type="heading-6">In this notebook</h3>${`<p>${words}</p>`.repeat(length)}</aside>`;
// The areas the cases need: notes and Breakouts with the Aside at the end and at the start, blocks after the flow,
// a plain one and a sticky one.
const AREAS = `
<section class="kz-band" id="notes"><div class="kz-band-content"><div class="kz-reading-area" data-konzilo-side="end" data-konzilo-stack="before">
  <div class="kz-reading-area-aside">${block()}</div>
  <div class="kz-reading-area-flow kz-body-text"><h3 id="first">A first heading</h3><p id="anchor-1">${words}</p>${note('A first note, longer than its one sentence of anchor, to stand beside the text that follows it.')}<p id="anchor-2">A short one.</p>${note('A second note, close after the first.')}${figure('wide')}<p>${words}</p><p>${words}</p><p>${words}</p><p>${words}</p><p>${words}</p>${figure('wide')}${figure('full')}<p id="anchor-3">${words}</p>${note('The last note, which may hang below the flow.<br>It has two lines at least.<br>And a third.<br>And a fourth.')}</div>
</div></div></section>
<section class="kz-band" id="start"><div class="kz-band-content"><div class="kz-reading-area" data-konzilo-side="start" data-konzilo-stack="before">
  <div class="kz-reading-area-aside">${block()}</div>
  <div class="kz-reading-area-flow kz-body-text"><p>${words}</p>${note('A note at the start side.')}<p>${words}</p>${figure('bleed-start')}<p>${words}</p><p>${words}</p><p>${words}</p><p>${words}</p>${figure('wide')}<p>${words}</p></div>
</div></div></section>
<section class="kz-band" id="after"><div class="kz-band-content"><div class="kz-reading-area" data-konzilo-side="end" data-konzilo-stack="after">
  <div class="kz-reading-area-flow kz-body-text"><p>${words}</p>${note('A note.')}<p>${words}</p></div>
  <div class="kz-reading-area-aside">${block()}</div>
</div></div></section>
<section class="kz-band" id="plain"><div class="kz-band-content"><div class="kz-reading-area" data-konzilo-side="end" data-konzilo-stack="before">
  <div class="kz-reading-area-aside">${block()}</div>
  <div class="kz-reading-area-flow kz-body-text">${`<p>${words}</p>`.repeat(3)}</div>
</div></div></section>
<section class="kz-band" id="sticky"><div class="kz-band-content"><div class="kz-reading-area" data-konzilo-side="end" data-konzilo-stack="before">
  <div class="kz-reading-area-aside">${block(true, 3)}</div>
  <div class="kz-reading-area-flow kz-body-text">${`<p>${words}</p>`.repeat(30)}</div>
</div></div></section>
<section class="kz-band" id="next"><div class="kz-band-content"><p>The next band.</p></div></section>`;

// A true text size where the engine has one for a page: Firefox's preference, Chromium's default font size. Both
// move the media query's rem with the root's, as a reader's setting does.
async function open(name, browser, { width = 1440, height = 900, text = 16, script = true, area = READING_AREAS.default, print = false } = {}) {
  const own = text !== 16 && name === 'firefox' ? await openBrowser('firefox', { firefoxUserPrefs: { 'font.size.variable.x-western': text } }) : null;
  const context = await (own ?? browser).newContext({ viewport: { width, height }, javaScriptEnabled: script });
  const tab = await context.newPage();
  if (text !== 16 && name === 'chromium') {
    const session = await context.newCDPSession(tab);
    await session.send('Page.setFontSizes', { fontSizes: { standard: text, fixed: Math.round(text * 0.8125) } });
  }
  if (print) await tab.emulateMedia({ media: 'print' });
  // No classic scrollbar, so the window the media query reads is the one the content area is cut from.
  await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="light"><head><meta charset="utf-8"><style>${designStyles(readingDesign(area))}:root { scrollbar-width: none; }</style></head><body data-konzilo-surface="page"><main>${AREAS}</main></body></html>`);
  return { tab, close: async () => { await context.close(); await own?.close(); } };
}

// Where each part of an area stands, in px from the window's start edge.
const geometry = (tab, id) => tab.evaluate((id) => {
  const area = document.querySelector(`#${id} .kz-reading-area`);
  const box = (element) => { const r = element.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top + scrollY, bottom: r.bottom + scrollY, width: r.width }; };
  const probe = document.createElement('div');
  probe.style.cssText = 'position: absolute; box-sizing: content-box; inline-size: var(--kz-layout-narrow); padding-inline-start: var(--kz-space-column-gap); block-size: var(--kz-layout-aside-min);';
  area.append(probe);
  const { width: narrowAndGap, height: asideMin } = probe.getBoundingClientRect();
  const narrow = parseFloat(getComputedStyle(probe).inlineSize);
  probe.remove();
  return {
    area: box(area), narrow, gap: narrowAndGap - narrow, asideMin, window: document.documentElement.clientWidth,
    aside: area.querySelector('.kz-reading-area-aside') && box(area.querySelector('.kz-reading-area-aside')),
    flow: box(area.querySelector('.kz-reading-area-flow')),
    text: [...area.querySelectorAll('.kz-reading-area-flow p')].map(box),
    notes: [...area.querySelectorAll('.kz-sidenote')].map((note) => ({ ...box(note), anchor: box(note.previousElementSibling) })),
    figures: [...area.querySelectorAll('.kz-figure')].map((figure) => ({ ...box(figure), media: box(figure.querySelector('.kz-figure-media')), caption: box(figure.querySelector('figcaption')) })),
  };
}, id);
const twoColumns = (g) => Boolean(g.aside) && g.aside.top < g.flow.bottom && g.flow.top < g.aside.bottom && (g.aside.left >= g.text[0].right || g.aside.right <= g.text[0].left);
const near = (a, b, tolerance = 1) => Math.abs(a - b) <= tolerance;

test('the browser switches to two columns at the window that has room for them, in designs at both ends, at two text sizes', { timeout: 300000 }, async () => {
  for (const [name, browser] of browsers) for (const [design, area] of Object.entries(READING_AREAS)) {
    const windows = windowsOf(area);
    const texts = design === 'default' && name !== 'webkit' ? [16, 24] : [16];
    for (const text of texts) {
      const at = (rem) => rem * text;
      const label = `${name}, ${design}, ${text}px text`;
      if (!windows.length) {
        const { tab, close } = await open(name, browser, { width: 2400, area, text });
        assert.equal(twoColumns(await geometry(tab, 'plain')), false, `${label}: one column at any width`);
        await close();
        continue;
      }
      const { from, to } = windows[0];
      const cases = [[Math.floor(at(from)) - 1, false], [Math.ceil(at(from)) + 1, true]];
      if (to !== null) cases.push([Math.floor(at(to)) - 1, true], [Math.ceil(at(to)) + 1, false]);
      for (const [width, two] of cases) {
        const { tab, close } = await open(name, browser, { width, area, text });
        const g = await geometry(tab, 'plain');
        assert.equal(twoColumns(g), two, `${label} at ${width}px`);
        // The Aside is its minimum plus the room the arithmetic finds at this window, as the browser's clamps make it.
        if (two) {
          const expected = g.asideMin + roomAt(area, width * 16 / text) * text / 16;
          assert.ok(near(g.aside.width, expected, 0.75), `${label} at ${width}px: the Aside is ${g.aside.width} for ${expected}`);
        }
        await close();
      }
    }
  }
});

test('Sidenotes stand in the Aside below the blocks and one another, after their anchors, and the area holds the last', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const { tab, close } = await open(name, browser);
    const g = await geometry(tab, 'notes');
    const readingEnd = g.text[0].right;
    assert.ok(near(g.text[0].width, g.narrow), `${name}: the text keeps Narrow`);
    g.notes.forEach((n, i) => {
      assert.ok(n.left >= readingEnd + g.gap - 1 && near(n.right, g.area.right), `${name}: note ${i} in the Aside`);
      assert.ok(n.top >= n.anchor.bottom - 1, `${name}: note ${i} after its anchor`);
      if (i) assert.ok(n.top >= g.notes[i - 1].bottom, `${name}: note ${i} below the one before`);
    });
    assert.ok(g.notes[0].top >= g.aside.bottom, `${name}: below the Aside Block`);
    assert.ok(g.area.bottom >= g.notes.at(-1).bottom - 0.5, `${name}: the area holds the last note`);
    const next = await tab.$eval('#next', (band) => band.getBoundingClientRect().top + scrollY);
    assert.ok(next >= g.notes.at(-1).bottom, `${name}: the next band starts after it`);
    await close();
  }
});

test('a Breakout beside a float keeps Narrow, and elsewhere wide takes the content area and full the window, its caption at the reading line', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const { tab, close } = await open(name, browser);
    const g = await geometry(tab, 'notes');
    const [beside, wide, full] = g.figures;
    assert.ok(near(beside.width, g.narrow) && near(beside.left, g.area.left), `${name}: beside the block, ${beside.width} for ${g.narrow}`);
    assert.ok(near(wide.width, g.area.width) && near(wide.left, g.area.left), `${name}: wide, ${wide.width} for ${g.area.width}`);
    assert.ok(near(full.media.left, 0) && near(full.media.width, g.window), `${name}: full reaches both edges`);
    for (const figure of g.figures) assert.ok(near(figure.caption.left, g.area.left) && figure.caption.width <= g.narrow + 1, `${name}: a caption at the reading line`);
    // Mirrored, with the Aside at the start.
    const s = await geometry(tab, 'start');
    const [bleed, wideStart] = s.figures;
    assert.ok(near(s.text[0].right, s.area.right) && near(s.text[0].width, s.narrow), `${name}: the text at the end`);
    assert.ok(s.notes[0].right <= s.text[0].left - s.gap + 1, `${name}: the note at the start`);
    assert.ok(near(wideStart.width, s.area.width), `${name}: wide below the floats`);
    assert.ok(near(bleed.width, s.narrow) || near(bleed.media.left, 0), `${name}: a one-sided Breakout is Narrow beside a float, or reaches its edge`);
    for (const figure of s.figures) assert.ok(near(figure.caption.right, s.area.right, 1.5) || near(figure.caption.left, s.text[0].left, 1.5), `${name}: its caption at the reading line`);
    await close();
  }
});

test('blocks written after a flow with notes stand after it at the reading line, and a plain area puts them beside it', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const { tab, close } = await open(name, browser);
    const g = await geometry(tab, 'after');
    assert.ok(g.aside.top >= Math.max(g.flow.bottom, ...g.notes.map((n) => n.bottom)) - 1 && near(g.aside.left, g.area.left) && near(g.aside.width, g.narrow), `${name}: ${JSON.stringify(g.aside)}`);
    assert.equal(twoColumns(await geometry(tab, 'plain')), true, name);
    await close();
  }
});

test('a sticky Aside Block stays under the header, and one taller than the window scrolls inside itself', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const height of [900, 300]) {
    const { tab, close } = await open(name, browser, { height });
    const found = await tab.evaluate(() => {
      const block = document.querySelector('#sticky .kz-aside-block');
      const flow = document.querySelector('#sticky .kz-reading-area-flow');
      scrollTo(0, flow.getBoundingClientRect().top + scrollY + 300);
      const inset = parseFloat(getComputedStyle(block).insetBlockStart);
      const box = block.getBoundingClientRect();
      return { position: getComputedStyle(block).position, atInset: Math.abs(box.top - inset) < 1.5, inside: box.bottom <= innerHeight + 0.5, scrolls: block.scrollHeight > block.clientHeight + 1 };
    });
    assert.deepEqual(found, { position: 'sticky', atInset: true, inside: true, scrolls: height === 300 }, `${name} at ${height}px high`);
    // Where notes or Breakouts reach into the Aside nothing sticks.
    assert.equal(await tab.$eval('#notes .kz-aside-block', (b) => getComputedStyle(b).position), 'static', name);
    await close();
  }
});

test('the page is laid out at first paint: the same with script and without, and no window scrolls sideways', { timeout: 300000 }, async () => {
  for (const [name, browser] of browsers) {
    for (const width of [390, 768, 1024, 1440]) {
      const seen = [];
      for (const script of [true, false]) {
        const { tab, close } = await open(name, browser, { width, script });
        seen.push(await tab.evaluate(() => [...document.querySelectorAll('.kz-sidenote, .kz-figure, .kz-aside-block, #next')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top + scrollY), Math.round(r.width)]; })));
        await close();
      }
      assert.deepEqual(seen[1], seen[0], `${name} at ${width}`);
    }
    for (const text of name === 'webkit' ? [16] : [16, 24]) for (const width of [390, 768, 1024, 1440]) {
      const { tab, close } = await open(name, browser, { width, text });
      assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${name} at ${width}, ${text}px text`);
      await close();
    }
  }
});

test('on paper a Reading Area is one column in document order', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const { tab, close } = await open(name, browser, { print: true });
    for (const id of ['notes', 'plain']) assert.equal(twoColumns(await geometry(tab, id)), false, `${name}: ${id}`);
    await close();
  }
});
