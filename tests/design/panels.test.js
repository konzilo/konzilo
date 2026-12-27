// Accordion, tabs, choice, a table of contents, an article's following menu and a fact box, as the stylesheets lay out the
// markup in fixtures/panels.html, with script and without: none of them runs one but the following menu's polyfill, where
// a browser lacks CSS scroll markers, which following-menu.test.js holds.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { designStyles } from '../../src/design/draw.js';
import { testDesign } from '../lib/design.js';
import { inEngines } from './lib/engines.js';
import { decodePng } from './lib/ink.js';

const browsers = inEngines();
// The line across the tabs under them, and above them.
const styles = designStyles(testDesign({ tabs: { 'rule-place': 'below' } }));
const above = designStyles(testDesign({ tabs: { 'rule-place': 'above' } }));
let fixture;
before(async () => {
  fixture = await readFile(new URL('fixtures/panels.html', import.meta.url), 'utf8');
}, { timeout: 120000 });

async function open(browser, { width = 1280, height = 800, text = 16, script = true, dir = 'ltr', css = styles, mode = 'light' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, javaScriptEnabled: script });
  const tab = await context.newPage();
  await tab.setContent(`<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="${mode}" style="font-size: ${text}px"><head><style>${css}</style></head><body data-konzilo-surface="page">${fixture}<div style="block-size: 100vh"></div></body></html>`);
  return { tab, close: () => context.close() };
}
const shown = (tab, selector) => tab.$$eval(selector, (elements) => elements.map((element) => element.checkVisibility()));
const opened = (tab, selector) => tab.$$eval(selector, (items) => items.map((item) => item.open));
const tabs = '#plans .kz-tabs-item', answers = '#start .kz-choice-item';

test('tabs and a choice need no script: the first tab open and no answer, and the page is the same without script', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const pages = [];
    for (const script of [true, false]) {
      const { tab, close } = await open(browser, { script });
      pages.push(await tab.evaluate(() => ({
        tabs: [...document.querySelectorAll('.kz-tabs-panel')].map((panel) => panel.checkVisibility()),
        answers: [...document.querySelectorAll('.kz-choice-panel')].map((panel) => panel.checkVisibility()),
        below: document.querySelector('#guide').getBoundingClientRect().top + scrollY,
      })));
      await close();
    }
    assert.deepEqual(pages[0], { ...pages[0], tabs: [true, false, false], answers: [false, false] }, name);
    assert.deepEqual(pages[1], pages[0], `${name}: nothing moves without script`);
  }
});

test('tabs stand in a row over the open panel; a click or Enter opens one and closes the others, and a click on the open tab keeps it', { timeout: 120000 }, async () => {
  const geometry = (tab) => tab.evaluate(() => {
    const summaries = [...document.querySelectorAll('#plans .kz-tabs-tab')].map((summary) => summary.getBoundingClientRect());
    const panel = [...document.querySelectorAll('#plans .kz-tabs-panel')].find((element) => element.checkVisibility()).getBoundingClientRect();
    return { row: summaries.every((box) => Math.abs(box.top - summaries[0].top) < 1), below: summaries.every((box) => box.bottom <= panel.top + 0.5), order: summaries.map((box) => Math.round(box.left)) };
  });
  for (const [name, browser] of browsers) for (const script of [true, false]) {
    const label = `${name}${script ? '' : ' without script'}`;
    const { tab, close } = await open(browser, { script });
    let found = await geometry(tab);
    assert.equal(found.row && found.below, true, `${label}: ${JSON.stringify(found)}`);
    assert.ok(found.order[0] < found.order[1] && found.order[1] < found.order[2], label);
    await tab.click('#plans .kz-tabs-tab >> nth=1');
    assert.deepEqual(await opened(tab, tabs), [false, true, false], label);
    assert.deepEqual(await shown(tab, '#plans .kz-tabs-panel'), [false, true, false], label);
    assert.equal((await geometry(tab)).below, true, label);
    await tab.click('#plans .kz-tabs-tab >> nth=1', { force: true });
    assert.deepEqual(await opened(tab, tabs), [false, true, false], `${label}: a click on the open tab keeps it`);
    await tab.focus('#plans .kz-tabs-tab >> nth=2');
    await tab.keyboard.press('Enter');
    assert.deepEqual(await opened(tab, tabs), [false, false, true], `${label}: Enter`);
    await close();
  }
  for (const [name, browser] of browsers) {
    const { tab, close } = await open(browser, { dir: 'rtl' });
    const { order } = await geometry(tab);
    assert.ok(order[0] > order[1] && order[1] > order[2], `${name}: in right-to-left the row runs from the right`);
    await close();
  }
});

// Where the line across the tabs stands is the design's: below the row, over the open panel, or
// above it, between the label and the tabs, the open tab's bar lying on it, centred on the hairline, and the panel with
// no line of its own. The HTML is the same; the core's --kz-tabs-rule-place says which. Each tab draws the line at its
// head across the whole width, from its content box's top, where a box placed absolutely in it starts.
const lineGeometry = (tab) => tab.evaluate(() => {
  const tabs = document.querySelector('#plans .kz-tabs');
  const label = tabs.querySelector('.kz-tabs-label');
  const summaries = [...tabs.querySelectorAll('.kz-tabs-tab')];
  const open = summaries.find((summary) => summary.parentElement.open);
  const rule = getComputedStyle(open, '::before');
  const own = getComputedStyle(open);
  const head = parseFloat(own.borderTopWidth) + parseFloat(own.paddingTop) + parseFloat(rule.marginTop);
  const panel = open.parentElement.querySelector('.kz-tabs-panel');
  const probe = tabs.appendChild(Object.assign(document.createElement('i'), { style: 'display: none; border-top: 1px solid var(--kz-border); color: var(--kz-accent)' }));
  const found = {
    line: rule.content !== 'none' && rule.content !== 'normal' ? { width: rule.borderTopWidth, color: rule.borderTopColor, top: open.getBoundingClientRect().top + head, across: [rule.position, rule.left, rule.right, rule.zIndex] } : null,
    border: getComputedStyle(probe).borderTopColor,
    accent: getComputedStyle(probe).color,
    bar: { top: open.getBoundingClientRect().top, start: getComputedStyle(open).borderTopWidth, startColor: getComputedStyle(open).borderTopColor, end: getComputedStyle(open).borderBottomWidth, endColor: getComputedStyle(open).borderBottomColor },
    tops: summaries.map((summary) => summary.getBoundingClientRect().top),
    bottoms: summaries.map((summary) => summary.getBoundingClientRect().bottom),
    panel: { top: panel.getBoundingClientRect().top, line: getComputedStyle(panel).borderTopWidth },
    label: label.getBoundingClientRect().bottom,
  };
  probe.remove();
  return found;
});

test('the line across the tabs stands below them by default, and above them where the design says so, the open tab marked on it, in a row that wraps too, in every engine', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    let { tab, close } = await open(browser);
    let found = await lineGeometry(tab);
    assert.equal(found.line, null, `${name}: no line above the tabs by default`);
    assert.equal(found.panel.line, '1px', `${name}: the line over the open panel`);
    assert.ok(found.bar.end !== '0px' && found.bar.endColor === found.accent, `${name}: the open tab's bar at its foot`);
    await close();

    for (const [width, text, mode] of [[1280, 16, 'light'], [320, 24, 'light'], [390, 16, 'dark']]) {
      const label = `${name} at ${width} px, ${text} px text, ${mode}`;
      ({ tab, close } = await open(browser, { css: above, width, text, mode }));
      for (const nth of [0, 2]) {
        // The bar takes its colour over the feedback duration.
        if (nth) { await tab.click(`#plans .kz-tabs-tab >> nth=${nth}`); await tab.waitForTimeout(300); }
        found = await lineGeometry(tab);
        assert.ok(found.line, `${label}: a line above the tabs`);
        assert.deepEqual([found.line.width, found.line.color], ['1px', found.border], `${label}: a hairline in the Surface's border colour`);
        assert.deepEqual(found.line.across, ['absolute', '0px', '0px', '-1'], `${label}: across the whole width, under the tabs`);
        assert.ok(found.line.top >= found.label - 0.5, `${label}: under the label`);
        assert.equal(found.panel.line, '0px', `${label}: no line over the panel`);
        assert.ok(found.panel.top >= Math.max(...found.bottoms) - 0.5, `${label}: the panel under every tab`);
        // The open tab's bar is at its head, and every tab hangs from its line's hairline, which runs through the middle of
        // its bar: at another text size within half a pixel, since the hairline's half is in rem and a browser draws the
        // bar in whole pixels.
        assert.deepEqual([found.bar.end, found.bar.startColor], ['0px', found.accent], `${label}: the open tab's bar at its head, ${JSON.stringify(found)}`);
        const first = Math.min(...found.tops);
        assert.ok(found.tops.every((top) => top >= first - 0.5), label);
        assert.ok(Math.abs(found.bar.top + parseFloat(found.bar.start) / 2 - (found.line.top + 0.5)) < (text === 16 ? 0.3 : 0.6), `${label}: the bar centred on the line, ${JSON.stringify(found)}`);
      }
      if (width === 320) assert.ok(new Set(found.tops.map(Math.round)).size > 1, `${label}: the row wraps`);
      await close();
    }

    // Under the pointer a tab's fill starts at the line's foot and leaves the line whole.
    ({ tab, close } = await open(browser, { css: above }));
    await tab.hover('#plans .kz-tabs-tab >> nth=1');
    await tab.waitForTimeout(300);
    const fill = await tab.evaluate(() => {
      const summary = document.querySelectorAll('#plans .kz-tabs-tab')[1];
      const style = getComputedStyle(summary);
      const foot = parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop) + parseFloat(getComputedStyle(summary, '::before').marginTop) + 1;
      return { image: style.backgroundImage.startsWith('linear-gradient'), origin: style.backgroundOrigin, y: parseFloat(style.backgroundPositionY), foot };
    });
    assert.deepEqual([fill.image, fill.origin], [true, 'border-box'], name);
    assert.ok(fill.y > 0 && Math.abs(fill.y - fill.foot) < 0.3, `${name}: ${JSON.stringify(fill)}`);
    // On paper no line stands above the tabs.
    await tab.emulateMedia({ media: 'print' });
    assert.equal((await lineGeometry(tab)).line, null, `${name}: none on paper`);
    await close();

    // Right to left, the row runs from the right under the line.
    ({ tab, close } = await open(browser, { css: above, dir: 'rtl' }));
    found = await lineGeometry(tab);
    assert.ok(found.line && found.panel.line === '0px', `${name}: right to left`);
    await close();
  }
});

// Two tabs with long labels wrap on a phone. With the line above, a bar at the open tab's own top on the second line would
// stand at the foot of the tab above it, and read as that tab's underline. So every line of tabs hangs from a hairline of its own, across the whole width, and the lines stand apart,
// so a bar lies on its own line, nearer its own label than any other.
test('with the line above, an open tab on a later line of a row that wraps is marked as itself, on a line of its own, in every engine', { timeout: 120000 }, async () => {
  const lines = (tab) => tab.evaluate(() => {
    const tabs = document.querySelector('#plans .kz-tabs');
    const text = (summary) => { const range = document.createRange(); range.selectNodeContents(summary); return range.getBoundingClientRect(); };
    const summaries = [...tabs.querySelectorAll('.kz-tabs-tab')];
    const open = summaries.find((summary) => summary.parentElement.open);
    const box = open.getBoundingClientRect();
    const bar = parseFloat(getComputedStyle(open).borderTopWidth);
    return {
      end: tabs.getBoundingClientRect().right,
      tops: [...new Set(summaries.map((summary) => Math.round(summary.getBoundingClientRect().top)))],
      bar: { top: box.top, bottom: box.top + bar },
      own: text(open).top,
      above: Math.max(-Infinity, ...summaries.filter((summary) => summary.getBoundingClientRect().top < box.top - 1).map((summary) => text(summary).bottom)),
      background: getComputedStyle(document.body).backgroundColor,
    };
  });
  // Is there ink at the row's end, at the height of each line's hairline? The row's end is past every tab but the
  // widest, so what is drawn there is the line.
  const inkAt = async (tab, x, y) => {
    const { width, pixels, channels } = decodePng(await tab.screenshot({ clip: { x: Math.floor(x), y: Math.floor(y) - 3, width: 1, height: 7 } }));
    const ground = await tab.evaluate(() => getComputedStyle(document.body).backgroundColor.match(/\d+/g).slice(0, 3).map(Number));
    let most = 0;
    for (let i = 0; i < pixels.length; i += channels) for (let c = 0; c < 3; c++) most = Math.max(most, Math.abs(pixels[i + c] - ground[c]));
    return width && most;
  };
  for (const [name, browser] of browsers) for (const [width, text, mode] of [[320, 24, 'light'], [390, 16, 'dark']]) {
    const label = `${name} at ${width} px, ${text} px text, ${mode}`;
    const { tab, close } = await open(browser, { css: above, width, text, mode });
    await tab.click('#plans .kz-tabs-tab >> nth=2');
    await tab.mouse.move(0, 0);
    await tab.waitForTimeout(300);
    const found = await lines(tab);
    assert.ok(found.tops.length > 1 && found.above > -Infinity, `${label}: the open tab stands on a later line, ${JSON.stringify(found)}`);
    // The bar is plainly nearer its own label than the label of the tab above it.
    assert.ok(found.bar.top - found.above >= 1.5 * (found.own - found.bar.bottom), `${label}: the bar is the open tab's, ${JSON.stringify(found)}`);
    // Each line of tabs hangs from a hairline across the whole width, the open tab's line too.
    for (const top of found.tops) assert.ok(await inkAt(tab, found.end - 2, top + 1.5) >= 8, `${label}: a line across the row at ${top}, ${JSON.stringify(found)}`);
    await close();
  }
  // With the line below, the open tab's bar is at its foot, an underline: on the first line of a row that wraps it is
  // nearer its own label than the label of the tab under it, so it has no like fault.
  for (const [name, browser] of browsers) for (const [width, text] of [[320, 24], [390, 16]]) {
    const { tab, close } = await open(browser, { width, text });
    const found = await tab.evaluate(() => {
      const text = (summary) => { const range = document.createRange(); range.selectNodeContents(summary); return range.getBoundingClientRect(); };
      const [open, ...others] = document.querySelectorAll('#plans .kz-tabs-tab');
      const box = open.getBoundingClientRect();
      const bar = box.bottom - parseFloat(getComputedStyle(open).borderBottomWidth);
      const under = others.filter((summary) => summary.getBoundingClientRect().top > box.top + 1).map((summary) => text(summary).top);
      return { own: bar - text(open).bottom, other: under.length ? Math.min(...under) - box.bottom : null };
    });
    if (found.other !== null) assert.ok(found.other > found.own + 1, `${name} at ${width} px, ${text} px text, the line below: ${JSON.stringify(found)}`);
    else assert.equal(width, 390, `${name} at ${width} px: the row wraps`);
    await close();
  }
});

test('Tab reaches every tab, each followed by what its open panel holds, and the tabs are buttons that say whether they are open', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const { tab, close } = await open(browser);
    await tab.focus('#plans .kz-tabs-tab >> nth=0');
    const seen = [];
    for (let i = 0; i < 8; i++) {
      seen.push(await tab.evaluate(() => document.activeElement.matches('.kz-tabs-tab') ? `tab ${[...document.querySelectorAll('#plans .kz-tabs-tab')].indexOf(document.activeElement)}` : document.activeElement.closest('.kz-tabs-panel') ? 'panel' : 'after'));
      await tab.keyboard.press('Tab');
    }
    const order = seen.filter((stop, i) => stop !== seen[i - 1]);
    assert.deepEqual(order.slice(0, 4), ['tab 0', 'panel', 'tab 1', 'tab 2'], `${name}: ${seen.join(', ')}`);
    if (name === 'chromium') {
      // What a screen reader is told, from the browser's own accessibility tree.
      const session = await tab.context().newCDPSession(tab);
      const { nodes } = await session.send('Accessibility.getFullAXTree');
      const state = (label) => nodes.filter((node) => node.name?.value === label && !node.ignored).map((node) => [node.role.value, node.properties?.find((property) => property.name === 'expanded')?.value.value]);
      const found = [state('Small'), state('Large'), state('Yes')].map((list) => list.find(([, expanded]) => expanded !== undefined));
      assert.ok(found.every(([role]) => role.startsWith('DisclosureTriangle')), `${name}: ${JSON.stringify(found)}`);
      assert.deepEqual(found.map(([, expanded]) => expanded), [true, false, false], name);
    }
    await close();
  }
});

test('a tab\'s text and its components stand in two columns where both fit, and above one another where not', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const [width, beside] of [[1280, true], [390, false]]) {
    const { tab, close } = await open(browser, { width });
    const found = await tab.evaluate(() => {
      const text = document.querySelector('#plans .kz-tabs-text').getBoundingClientRect(), parts = document.querySelector('#plans .kz-tabs-parts').getBoundingClientRect();
      return text.top < parts.bottom && parts.top < text.bottom && text.right <= parts.left;
    });
    assert.equal(found, beside, `${name} at ${width}`);
    await close();
  }
});

test('a choice has no answer open beforehand, and a click opens that answer\'s panel under the answers alone and keeps it', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const script of [true, false]) {
    const label = `${name}${script ? '' : ' without script'}`;
    const { tab, close } = await open(browser, { script });
    assert.deepEqual(await opened(tab, answers), [false, false], label);
    await tab.click('#start .kz-choice-answer >> nth=1');
    assert.deepEqual(await shown(tab, '#start .kz-choice-panel'), [false, true], label);
    const placed = await tab.evaluate(() => {
      const [a, b] = [...document.querySelectorAll('#start .kz-choice-answer')].map((answer) => answer.getBoundingClientRect());
      const panel = document.querySelectorAll('#start .kz-choice-panel')[1].getBoundingClientRect();
      return { beside: Math.abs(a.top - b.top) < 1, under: b.bottom <= panel.top + 0.5, across: panel.left <= a.left + 0.5 && panel.right >= b.right - 0.5 };
    });
    assert.deepEqual(placed, { beside: true, under: true, across: true }, label);
    await tab.click('#start .kz-choice-answer >> nth=1', { force: true });
    assert.deepEqual(await opened(tab, answers), [false, true], `${label}: kept`);
    await tab.click('#start .kz-choice-answer >> nth=0');
    assert.deepEqual(await opened(tab, answers), [true, false], label);
    await close();
  }
});

test('a choice\'s answers take their columns from their number: two for two or four, three otherwise, each at least 14rem', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) for (const width of [1280, 768, 390]) for (const n of [2, 3, 4, 5, 6]) {
    const { tab, close } = await open(browser, { width });
    const found = await tab.evaluate((count) => {
      const choice = document.querySelector('#start .kz-choice');
      const items = [...choice.querySelectorAll(':scope > .kz-choice-item')];
      while (items.length < count) items.push(choice.appendChild(items[items.length % 2].cloneNode(true)));
      for (const item of items.slice(count)) item.remove();
      const probe = choice.appendChild(document.createElement('div'));
      probe.style.inlineSize = '14rem';
      const minimum = probe.getBoundingClientRect().width;
      probe.remove();
      const counts = new Map();
      for (const answer of choice.querySelectorAll('.kz-choice-answer')) { const top = Math.round(answer.getBoundingClientRect().top); counts.set(top, (counts.get(top) ?? 0) + 1); }
      return { rows: [...counts.values()].join('+'), inner: choice.clientWidth, gap: Number.parseFloat(getComputedStyle(choice).columnGap), minimum, details: CSS.supports('selector(::details-content)') };
    }, n);
    await close();
    if (!found.details) continue;
    const fit = Math.max(1, Math.floor((found.inner + found.gap) / (found.minimum + found.gap)));
    const c = Math.min(n === 2 || n === 4 ? 2 : 3, fit);
    const expected = [...Array(Math.floor(n / c)).fill(c), ...(n % c ? [n % c] : [])].join('+');
    assert.equal(found.rows, expected, `${n} answers in ${name} at ${width}`);
  }
});

test('a link to something in a closed panel opens it, and a live preview\'s own opening of a <details> shows its panel alone', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const { tab, close } = await open(browser);
    await tab.evaluate(() => { location.hash = '#large-details'; });
    await tab.waitForFunction(() => document.querySelectorAll('#plans .kz-tabs-item')[1].open);
    assert.deepEqual(await opened(tab, tabs), [false, true, false], `${name}: the browser opens what holds a link's target`);
    // The core opens the <details> that holds a selected block itself.
    await tab.evaluate(() => { document.querySelector('#konzilo-form-join').closest('details').open = true; });
    assert.deepEqual(await shown(tab, '#start .kz-choice-panel'), [false, true], name);
    await tab.evaluate(() => { document.querySelector('#start .kz-choice-panel h3').closest('details').open = true; });
    assert.deepEqual(await opened(tab, answers), [true, false], `${name}: the other answer closes`);
    await close();
  }
});

test('on paper every panel shows, each under its tab\'s or its answer\'s name', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const { tab, close } = await open(browser);
    await tab.emulateMedia({ media: 'print' });
    assert.deepEqual(await shown(tab, '.kz-tabs-panel'), [true, true, true], name);
    assert.deepEqual(await shown(tab, '.kz-choice-panel'), [true, true], name);
    const order = await tab.evaluate(() => [...document.querySelectorAll('.kz-tabs-item, .kz-choice-item')].every((item) => item.querySelector('summary').getBoundingClientRect().bottom <= item.querySelector(':scope > div').getBoundingClientRect().top + 0.5));
    assert.equal(order, true, name);
    await close();
  }
});

// The fixture is a page written by hand without the polyfill's loader: only a browser with CSS scroll markers marks
// its menu, and nothing writes `aria-current`. The polyfill, and the mark in every
// engine, are following-menu.test.js's.
test('the following menu has no rule above it and its label stands level with the text; its mark moves no line', { timeout: 120000 }, async () => {
  const marked = (tab) => tab.$$eval('.kz-article-body .kz-toc a', (links) => links.filter((link) => getComputedStyle(link).borderInlineStartColor !== 'rgba(0, 0, 0, 0)').map((link) => link.getAttribute('href')));
  for (const [name, browser] of browsers) {
    // The page's other runtimes run, as on a site; none of them is the menu's.
    const { tab, close } = await open(browser, { width: 1440, height: 900 });
    const box = await tab.$eval('.kz-article-body .kz-toc', (menu) => menu.getBoundingClientRect().height);
    const markers = await tab.evaluate(() => CSS.supports('scroll-target-group: auto'));
    assert.equal(await tab.$eval('.kz-article-body .kz-toc', (menu) => getComputedStyle(menu).scrollTargetGroup ?? 'none'), markers ? 'auto' : 'none', name);
    // No rule above it, and its label level with the text beside it.
    const block = await tab.$eval('.kz-article-body .kz-aside-block', (aside) => ({ line: getComputedStyle(aside).borderBlockStartWidth, top: aside.querySelector('.kz-toc-label').getBoundingClientRect().top, text: aside.closest('.kz-reading-area').querySelector('.kz-reading-area-flow > :first-child').getBoundingClientRect().top }));
    assert.equal(block.line, '0px', `${name}: no rule above the menu`);
    assert.ok(Math.abs(block.top - block.text) < 8, `${name}: the menu's label stands level with the text, ${block.top} and ${block.text}`);
    await tab.click('.kz-article-body .kz-toc a[href="#another-crosshead"]');
    await tab.waitForTimeout(300);
    assert.deepEqual(await marked(tab), markers ? ['#another-crosshead'] : [], `${name}: ${markers ? 'the link clicked, by the browser' : 'no mark, and nothing in its place'}`);
    assert.equal(await tab.$$eval('.kz-toc [aria-current]', (links) => links.length), 0, `${name}: nothing writes aria-current`);
    assert.equal(await tab.$eval('.kz-article-body .kz-toc', (menu) => menu.getBoundingClientRect().height), box, `${name}: the menu keeps its height`);
    await close();
  }
});

test('nothing scrolls sideways or clips, from a phone to a wide window, at the default and a large text size', { timeout: 240000 }, async () => {
  for (const [name, browser] of browsers) for (const text of [16, 24]) for (const width of [390, 768, 1024, 1440]) {
    const { tab, close } = await open(browser, { width, text });
    await tab.click('.kz-choice-answer >> nth=0');
    const fit = await tab.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      clipped: [...document.querySelectorAll('.kz-tabs-tab, .kz-choice-answer, .kz-accordion-label, .kz-toc a, .kz-fact-box > *')].filter((element) => element.scrollWidth > element.clientWidth + 1).map((element) => element.className),
    }));
    assert.deepEqual(fit, { overflow: 0, clipped: [] }, `${name} at ${width} and ${text}px text`);
    await close();
  }
});

test('fine print after a choice is its terms, at the component gap under the answers', { timeout: 120000 }, async () => {
  for (const [name, browser] of browsers) {
    const { tab, close } = await open(browser);
    const [gap, component] = await tab.evaluate(() => {
      const probe = document.createElement('div'); probe.style.inlineSize = 'var(--kz-space-component-gap)'; document.querySelector('#start .kz-section-body').append(probe);
      const size = probe.getBoundingClientRect().width; probe.remove();
      return [document.querySelector('#choice-terms').getBoundingClientRect().top - document.querySelector('#start .kz-choice').getBoundingClientRect().bottom, size];
    });
    assert.ok(Math.abs(gap - component) < 1.5, `${name}: ${gap} for ${component}`);
    await close();
  }
});
