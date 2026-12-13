// The structure field's Markdown view, in a real browser of each engine and with no Compose: the
// line down the side of each directive, placed by where the text's lines begin, which each engine
// wraps its own way; the switch that wraps long lines; the field's size, which is its pane's; and
// the place kept between the field's two views.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cmsConfig } from '../src/cms/config.js';
import { siteDescription } from '../src/site-description.js';
import { ENGINES } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// A body of the exact form, with directives three levels deep, lines far longer than any pane is
// wide, among them the line a directive opens on, and so many long lines above the last directive
// that a row counted wrong anywhere shows at its line: lines of words, which break between them,
// and lines of one word each, a letter longer than the one before, which break at the very letter
// that no longer fits, so that one of them ends where a row does.
const words = (n, word = 'harbour') => Array.from({ length: n }, (_, at) => `${word}${at}`).join(' ');
const LONG = [...Array.from({ length: 12 }, (_, at) => words(18 + at, 'quay')), ...Array.from({ length: 28 }, (_, at) => 'm'.repeat(96 + at))];
const LINES = [
  `:::::section{surface="raised" note="${words(30, 'note')}"}`,
  '',
  '## Every day',
  '',
  words(60),
  '',
  '::::columns',
  '',
  ':::column',
  '',
  `The first column, ${words(40, 'first')}`,
  '',
  '- One',
  `- Two, ${words(40, 'two')}`,
  '',
  ':::',
  '',
  ':::column',
  '',
  '```',
  `const quay = "${'x'.repeat(320)}";`,
  '',
  '```',
  '',
  ':::',
  '',
  '::::',
  '',
  ':::::',
  '',
  ...LONG.flatMap((line) => [line, '']),
  ':::section',
  '',
  'The last paragraph',
  '',
  ':::',
];
const BODY = LINES.join('\n');
// Each directive by its path in the tree, with the lines it opens and closes on.
const DIRECTIVES = new Map([['0', [0, 28]], ['0.2', [6, 26]], ['0.2.0', [8, 15]], ['0.2.1', [17, 24]], ['41', [110, 114]]]);

const BLUE = 'rgb(21, 101, 192)';

// Where each line of the Markdown's text begins and how high a row is, as the engine itself lays
// the text out in a textarea of the field's own, alike in every way but its height: a textarea
// that holds the lines above a line scrolls as far as that line's top.
const linesOf = (page) => page.evaluate(() => {
  const source = document.querySelector('.konzilo-tree-source');
  const probe = source.cloneNode();
  probe.removeAttribute('aria-label');
  probe.style.cssText = 'position: absolute; top: 0; left: 0; flex: none; height: 0; min-height: 0; visibility: hidden;';
  source.parentElement.append(probe);
  probe.style.width = `${source.offsetWidth}px`;
  probe.style.width = `${source.offsetWidth + source.clientWidth - probe.clientWidth}px`;
  const heightOf = (text) => {
    probe.value = text;
    return probe.scrollHeight;
  };
  const lines = source.value.split('\n');
  const row = heightOf('x\nx') - heightOf('x');
  const around = heightOf('x') - row;
  const tops = lines.map((_, at) => (at === 0 ? 0 : heightOf(lines.slice(0, at).join('\n')) - around));
  tops.push(heightOf(source.value) - around);
  const same = probe.clientWidth === source.clientWidth;
  probe.remove();
  return { tops, row, same, padding: parseFloat(getComputedStyle(source).paddingTop) };
});

// What the view draws, each from the top of the text as the textarea scrolls it: every directive's
// line by its path, and the bands, once the text lies still, which an engine that brings the caret
// into sight by itself takes a few frames to.
const drawnIn = (page) => page.evaluate(async () => {
  const source = document.querySelector('.konzilo-tree-source');
  await new Promise((resolve) => {
    let last = source.scrollTop;
    let still = 0;
    const look = () => {
      still = source.scrollTop === last ? still + 1 : 0;
      last = source.scrollTop;
      if (still >= 3) resolve();
      else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const origin = source.getBoundingClientRect().top + source.clientTop - source.scrollTop;
  const box = (element) => {
    const { top, bottom } = element.getBoundingClientRect();
    const styles = getComputedStyle(element);
    return { path: element.dataset.path, now: element.hasAttribute('data-now'), top: top - origin, bottom: bottom - origin, line: styles.borderLeftStyle, colour: styles.borderLeftColor, ground: styles.backgroundColor };
  };
  return {
    rules: [...document.querySelectorAll('.konzilo-tree-rule')].map(box),
    bands: [...document.querySelectorAll('.konzilo-tree-band')].map(box),
  };
});

const near = (actual, expected, what) => assert.ok(Math.abs(actual - expected) <= 1.5, `${what}: ${actual}, not ${expected}`);

// Each directive's line stands from the middle of the first row of the line it opens on to the
// middle of the first row of the line it closes on.
async function linesStand(page, where) {
  const { tops, row, same, padding } = await linesOf(page);
  assert.ok(same, `${where}: the text is measured at the width it is shown at`);
  const { rules } = await drawnIn(page);
  assert.deepEqual(rules.map(({ path }) => path), [...DIRECTIVES.keys()], `${where}: a line for each directive`);
  for (const { path, top, bottom } of rules) {
    const [opens, closes] = DIRECTIVES.get(path);
    near(top, padding + tops[opens] + row / 2 - 1, `${where}: the line of ${path} begins on the line it opens on`);
    near(bottom, padding + tops[closes] + row / 2 + 1, `${where}: the line of ${path} ends on the line it closes on`);
  }
  return { tops, row, padding };
}

// The caret's line: its middle from the top of what the textarea shows, with whether the textarea
// is in sight in its pane, the element round it that `pane` finds.
async function sightOf(page, pane) {
  const { tops, row, padding } = await linesOf(page);
  return page.evaluate(([lineTops, rowHeight, around, selector]) => {
    const source = document.querySelector('.konzilo-tree-source');
    const line = source.value.slice(0, source.selectionStart).split('\n').length - 1;
    const holder = source.closest(selector).getBoundingClientRect();
    const { top, bottom } = source.getBoundingClientRect();
    return { line, middle: around + lineTops[line] + rowHeight / 2 - source.scrollTop, height: source.clientHeight, row: rowHeight, focused: document.activeElement === source, collapsed: source.selectionStart === source.selectionEnd, within: top >= holder.top - 1 && bottom <= holder.bottom + 1 };
  }, [tops, row, padding, pane]);
}

const toMarkdown = (page) => page.locator('.konzilo-tree-modes button').nth(1).click();
const toTree = (page) => page.locator('.konzilo-tree-modes button').nth(0).click();
const wrapSwitch = (page) => page.getByRole('switch');

// The caret at the start of a line of the text, moved there as an editor's keys move it.
async function caretOn(page, line) {
  await page.locator('.konzilo-tree-source').evaluate((source, at) => {
    const offset = source.value.split('\n').slice(0, at).reduce((sum, one) => sum + one.length + 1, 0);
    source.focus();
    source.setSelectionRange(offset + 1, offset + 1);
  }, line);
  await page.keyboard.press('ArrowLeft');
}

const caretLine = (page) => page.locator('.konzilo-tree-source').evaluate((source) => source.value.slice(0, source.selectionStart).split('\n').length - 1);

const open = (page, value, options) => page.evaluate(([body, given]) => globalThis.structurePage.open(body, given), [value, options]);

describe('the structure field\'s Markdown', () => {
  for (const [name, engine] of Object.entries(ENGINES)) {
    describe(`in ${name}`, () => {
      const withPage = async (run) => {
        const site = await openFieldPage({ engine });
        try {
          const { page, seen } = await site.newPage({ viewport: { width: 1200, height: 900 } });
          await run(page);
          assert.deepEqual(seen.errors, [], 'the page reports nothing');
          assert.deepEqual(seen.refused, [], 'and the policy refuses nothing');
        } finally {
          await site.close();
        }
      };

      test('draws each directive\'s line from the line it opens on to the line it closes on, wrapped and not, in a pane of any width', async () => {
        await withPage(async (page) => {
          assert.deepEqual([...DIRECTIVES.values()].map(([opens, closes]) => [LINES[opens].replace(/[a-z].*$/, ''), LINES[closes]]), [[':::::', ':::::'], ['::::', '::::'], [':::', ':::'], [':::', ':::'], [':::', ':::']]);
          await open(page, BODY, { pane: { width: 900, height: 600 } });
          await toMarkdown(page);
          const source = page.locator('.konzilo-tree-source');
          assert.equal(await source.inputValue(), BODY);
          assert.equal(await page.locator('.konzilo-tree-problem').count(), 0, 'the body is of the exact form');

          const wide = await linesStand(page, 'wrapped');
          assert.ok(wide.tops[1] - wide.tops[0] >= 2 * wide.row, 'the line the outermost directive opens on is wrapped');
          assert.ok(wide.tops.filter((top, at) => at > 0 && top - wide.tops[at - 1] > wide.row).length >= 20, 'and so are many others');
          assert.equal(await source.evaluate((element) => element.scrollWidth <= element.clientWidth), true, 'no line goes on past the edge');

          // A level's line stands one step in from the one round it.
          const lefts = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.konzilo-tree-rule')].map((rule) => [rule.dataset.path, rule.getBoundingClientRect().left])));
          const step = lefts['0.2'] - lefts['0'];
          assert.ok(step >= 6, `a step in: ${step}`);
          assert.equal(lefts['0.2.0'] - lefts['0.2'], step);
          assert.equal(lefts['0.2.1'], lefts['0.2.0']);
          assert.equal(lefts['41'], lefts['0']);

          // A pane a pixel narrower at a time, for as far as a letter is wide: what a row holds
          // changes at one of them, and the lines still stand.
          for (let width = 899; width > 890; width -= 1) {
            const before = await source.evaluate((element) => element.clientWidth);
            await page.evaluate((to) => globalThis.structurePage.resizePane({ width: to, height: 600 }), width);
            await page.waitForFunction((was) => {
              const now = document.querySelector('.konzilo-tree-source').clientWidth;
              return now < was && document.querySelector('.konzilo-tree-ruler').style.width === `${now}px`;
            }, before);
            await linesStand(page, `wrapped, in a pane ${width} wide`);
          }

          // The lines follow the text as it is scrolled.
          await source.evaluate((element) => {
            element.scrollTop = element.scrollHeight;
          });
          await linesStand(page, 'wrapped, scrolled to the end');

          await page.evaluate(() => globalThis.structurePage.resizePane({ width: 520, height: 600 }));
          await page.waitForFunction((width) => document.querySelector('.konzilo-tree-source').clientWidth < width, 520);
          const narrow = await linesStand(page, 'wrapped, in a narrower pane');
          assert.ok(narrow.tops.at(-1) >= wide.tops.at(-1) + 20 * wide.row, 'the narrower pane wraps to more rows');

          await wrapSwitch(page).click();
          const straight = await linesStand(page, 'not wrapped, in the narrower pane');
          assert.deepEqual(straight.tops, LINES.map((_, at) => at * straight.row).concat(LINES.length * straight.row), 'each line is one row');
          await page.evaluate(() => globalThis.structurePage.resizePane({ width: 900, height: 600 }));
          await page.waitForFunction((width) => document.querySelector('.konzilo-tree-source').clientWidth > width, 520);
          await linesStand(page, 'not wrapped, in the wider pane');

          // What is written changes where the lines stand, as it is written.
          await caretOn(page, 0);
          await page.keyboard.type('A new paragraph on a line of its own, and long enough to be wrapped where lines are, which they are not');
          await page.keyboard.press('Enter');
          await page.keyboard.press('Enter');
          const { rules } = await drawnIn(page);
          near(rules.find(({ path }) => path === '1').top, straight.padding + 2 * straight.row + straight.row / 2 - 1, 'the outermost directive\'s line, two lines down');
          assert.equal(await page.evaluate(() => globalThis.structurePage.value().split('\n')[2].slice(0, 12)), ':::::section', 'and the field\'s owner is told what is written');
          await wrapSwitch(page).click();
        });
      });

      test('gives the directive the caret is in a whole blue line, and a band behind the lines it opens and closes on', async () => {
        await withPage(async (page) => {
          await open(page, BODY, { pane: { width: 900, height: 600 } });
          await toMarkdown(page);
          const { tops, padding } = await linesStand(page, 'before the caret moves');

          // In a paragraph of the first column: the column is the innermost directive round it.
          await caretOn(page, 10);
          let drawn = await drawnIn(page);
          assert.deepEqual(drawn.rules.filter(({ now }) => now).map(({ path }) => path), ['0.2.0']);
          for (const { path, now, line, colour } of drawn.rules) {
            assert.equal(line, 'solid', `the line of ${path} is whole`);
            assert.equal(colour === BLUE, now, `the line of ${path} is blue where the caret is in it alone`);
          }
          assert.deepEqual(drawn.bands.map(({ path, now }) => [path, now]), [['0.2.0', true], ['0.2.0', true]]);
          const [opens, closes] = drawn.bands;
          near(opens.top, padding + tops[8], 'the band behind the line it opens on begins with it');
          near(opens.bottom, padding + tops[9], 'and ends with it');
          near(closes.top, padding + tops[15], 'the band behind the line it closes on begins with it');
          near(closes.bottom, padding + tops[16], 'and ends with it');
          assert.match(opens.ground, /^rgba\(21, 101, 192, 0\.\d+\)$/, 'a band of the line\'s colour, which the text reads through');

          // On the line a directive opens on, that directive, with a band as high as its rows.
          await caretOn(page, 0);
          drawn = await drawnIn(page);
          assert.deepEqual(drawn.rules.filter(({ now }) => now).map(({ path }) => path), ['0']);
          near(drawn.bands[0].bottom - drawn.bands[0].top, tops[1] - tops[0], 'the band behind a wrapped line is as high as its rows');

          // Between the page's outermost blocks, none.
          await caretOn(page, 30);
          drawn = await drawnIn(page);
          assert.deepEqual(drawn.rules.filter(({ now }) => now), []);
          assert.deepEqual(drawn.bands, []);

          // What is drawn says nothing to a screen reader, which reads the text.
          assert.equal(await page.locator('.konzilo-tree-gutter').getAttribute('aria-hidden'), 'true');
          assert.equal(await page.locator('.konzilo-tree-bands').getAttribute('aria-hidden'), 'true');
          assert.equal(await page.locator('.konzilo-tree-ruler').getAttribute('aria-hidden'), 'true');
          assert.equal(await page.locator('.konzilo-tree-ruler').evaluate((ruler) => ruler.getBoundingClientRect().height === 0 && getComputedStyle(ruler).visibility === 'hidden'), true, 'the copy of the text is never seen');
        });
      });

      test('wraps long lines until its switch is turned off, and keeps the choice over a reload', async () => {
        await withPage(async (page) => {
          const wraps = () => page.locator('.konzilo-tree-source').evaluate((element) => ({ space: getComputedStyle(element).whiteSpace, wider: element.scrollWidth > element.clientWidth }));
          await open(page, BODY, { pane: { width: 900, height: 600 } });
          assert.equal(await wrapSwitch(page).count(), 0, 'the tree has no switch for it');
          await toMarkdown(page);
          const control = page.getByRole('switch', { name: 'Line wrapping' });
          assert.equal(await control.getAttribute('aria-checked'), 'true', 'on at first');
          assert.deepEqual(await wraps(), { space: 'pre-wrap', wider: false });
          const beside = await page.evaluate(() => {
            const modes = document.querySelector('.konzilo-tree-modes').getBoundingClientRect();
            const choice = document.querySelector('.konzilo-tree-tools [role="switch"]').getBoundingClientRect();
            return choice.left >= modes.right && choice.top < modes.bottom && choice.bottom > modes.top;
          });
          assert.ok(beside, 'the switch stands beside the choice of view');

          // By the keyboard, as a switch is turned.
          await control.focus();
          await page.keyboard.press('Space');
          assert.equal(await control.getAttribute('aria-checked'), 'false');
          assert.deepEqual(await wraps(), { space: 'pre', wider: true });

          await page.reload();
          await page.waitForFunction(() => globalThis.structurePage !== undefined);
          await open(page, BODY, { pane: { width: 900, height: 600 }, language: 'sv' });
          await toMarkdown(page);
          const kept = page.getByRole('switch', { name: 'Radbrytning' });
          assert.equal(await kept.getAttribute('aria-checked'), 'false', 'off after a reload');
          assert.deepEqual(await wraps(), { space: 'pre', wider: true });
          await kept.click();
          assert.equal(await kept.getAttribute('aria-checked'), 'true');
          assert.deepEqual(await wraps(), { space: 'pre-wrap', wider: false });

          await page.reload();
          await page.waitForFunction(() => globalThis.structurePage !== undefined);
          await open(page, BODY, { pane: { width: 900, height: 600 } });
          await toMarkdown(page);
          assert.equal(await wrapSwitch(page).getAttribute('aria-checked'), 'true', 'on after a reload');
        });
      });

      test('fills its pane, and cannot be dragged to another size', async () => {
        await withPage(async (page) => {
          const boxes = () => page.evaluate(() => {
            const box = (selector) => {
              const { top, bottom, left, right } = document.querySelector(selector).getBoundingClientRect();
              return { top, bottom, left, right };
            };
            const pane = document.querySelector('#structure-pane');
            const inner = pane.getBoundingClientRect();
            return {
              pane: { top: inner.top, bottom: inner.top + pane.clientHeight, left: inner.left + 16, right: inner.left + pane.clientWidth - 16 },
              frame: box('.konzilo-tree'),
              top: box('.konzilo-tree-top'),
              view: box('.konzilo-tree-markdown'),
              source: box('.konzilo-tree-source'),
              under: box('.konzilo-tree-under'),
              resize: getComputedStyle(document.querySelector('.konzilo-tree-source')).resize,
            };
          });
          const fills = async (where) => {
            const { pane, frame, top, view, source, under, resize } = await boxes();
            assert.equal(resize, 'none', `${where}: no handle to drag`);
            near(frame.top, pane.top, `${where}: the field begins at its pane's top`);
            near(frame.bottom, pane.bottom, `${where}: and ends at its bottom`);
            near(frame.left, pane.left, `${where}: from its left edge`);
            near(frame.right, pane.right, `${where}: to its right`);
            near(view.left, frame.left, `${where}: the text with its lines begins at the field's left edge`);
            near(view.right, frame.right, `${where}: and ends at its right`);
            assert.ok(view.top >= top.bottom && view.top - top.bottom <= 12, `${where}: the text stands right under the choice of view`);
            assert.ok(under.top >= view.bottom && under.top - view.bottom <= 12 && frame.bottom - under.bottom <= 1, `${where}: only what is told under the text takes room from it`);
            assert.ok(source.bottom - source.top > (pane.bottom - pane.top) / 2, `${where}: the text has most of the pane`);
            assert.ok(source.right - source.left > (pane.right - pane.left) * 0.9, `${where}: in both directions`);
          };

          // A short text fills the pane as a long one does.
          await open(page, 'One paragraph', { pane: { width: 900, height: 600 } });
          await toMarkdown(page);
          await fills('a short text');
          await page.evaluate(() => globalThis.structurePage.resizePane({ width: 640, height: 420 }));
          await page.waitForFunction(() => document.querySelector('.konzilo-tree').getBoundingClientRect().height < 500);
          await page.locator('.konzilo-tree').evaluate((frame) => frame.scrollIntoView({ block: 'start' }));
          await fills('a short text, in a smaller pane');

          await open(page, BODY, { pane: { width: 900, height: 600 } });
          await toMarkdown(page);
          await fills('a long text');
          await wrapSwitch(page).click();
          await fills('a long text, not wrapped');
          await wrapSwitch(page).click();
          await page.evaluate(() => globalThis.structurePage.resizePane({ width: 1100, height: 760 }));
          await page.waitForFunction(() => document.querySelector('.konzilo-tree').getBoundingClientRect().height > 700);
          await page.locator('.konzilo-tree').evaluate((frame) => frame.scrollIntoView({ block: 'start' }));
          await fills('a long text, in a larger pane');

          // The tree keeps the height of what it holds.
          await open(page, 'One paragraph', { pane: { width: 900, height: 600 } });
          await toMarkdown(page);
          await toTree(page);
          assert.ok(await page.locator('.konzilo-tree').evaluate((frame) => frame.getBoundingClientRect().height) < 300, 'the tree is as high as its rows');
        });
      });

      test('puts the caret on the block selected in the tree, in sight, and selects the caret\'s block back in the tree', async () => {
        await withPage(async (page) => {
          const selected = () => page.evaluate(() => {
            const row = document.querySelector('.konzilo-tree-row[data-selected="true"]');
            if (!row) return null;
            const pane = document.querySelector('#structure-pane').getBoundingClientRect();
            const { top, bottom } = row.getBoundingClientRect();
            return { kind: row.parentElement.dataset.kind, text: row.querySelector('.konzilo-tree-text').textContent.slice(0, 12), inSight: top >= pane.top && bottom <= pane.bottom };
          });
          await open(page, BODY, { pane: { width: 900, height: 600 } });
          // The second column, as a click on it in the preview selects it.
          await page.evaluate(() => globalThis.structurePage.pick('0.2.1'));
          assert.deepEqual(await selected(), { kind: 'container', text: 'const quay =', inSight: true });
          await toMarkdown(page);
          let at = await sightOf(page, '#structure-pane');
          assert.equal(at.line, 17, 'the caret is on the line the selected block opens on');
          assert.ok(at.focused && at.collapsed, 'in the text, with nothing selected');
          assert.ok(at.within, 'the text is in sight in its pane');
          near(at.middle, at.height / 2, 'its line is in the middle of what is in sight');
          assert.deepEqual((await drawnIn(page)).rules.filter(({ now }) => now).map(({ path }) => path), ['0.2.1'], 'and its directive is the one marked');

          // Back with the caret where it was put: the same block.
          await toTree(page);
          assert.deepEqual(await selected(), { kind: 'container', text: 'const quay =', inSight: true });

          // The caret moved to a paragraph far down selects it back in the tree.
          await toMarkdown(page);
          await caretOn(page, 44);
          await toTree(page);
          assert.deepEqual(await selected(), { kind: 'paragraph', text: LONG[7].slice(0, 12), inSight: true });

          // A block far down the tree, with wrapping off: still in the middle.
          await toMarkdown(page);
          await wrapSwitch(page).click();
          await toTree(page);
          await page.evaluate(() => globalThis.structurePage.pick('41.0'));
          await toMarkdown(page);
          at = await sightOf(page, '#structure-pane');
          assert.equal(at.line, 112);
          assert.ok(at.middle > at.row && at.middle < at.height - at.row, 'its line is in sight, as near the middle as the end of the text lets it be');
          await wrapSwitch(page).click();

          // A list opens on the line its first item does: put on the list, the caret is in the list,
          // and moved into the second item, in that item.
          await toTree(page);
          await page.evaluate(() => globalThis.structurePage.pick('0.2.0.1'));
          assert.equal((await selected()).kind, 'list');
          await toMarkdown(page);
          assert.equal(await caretLine(page), 12);
          await toTree(page);
          assert.equal((await selected()).kind, 'list');
          await toMarkdown(page);
          await caretOn(page, 13);
          await toTree(page);
          assert.deepEqual(await selected(), { kind: 'item', text: 'Two, two0 tw', inSight: true });

          // On a blank line within a directive, the directive; with nothing selected, the start.
          await toMarkdown(page);
          await caretOn(page, 7);
          await toTree(page);
          assert.equal((await selected()).kind, 'container');
          await page.locator('.konzilo-tree-crumbs button').first().click();
          assert.equal(await selected(), null);
          await toMarkdown(page);
          assert.equal(await caretLine(page), 0);
          await toTree(page);
          assert.equal(await selected(), null, 'nothing is selected by a caret that was never put anywhere');
        });
      });

      test('stays as Markdown, the text and the caret as they were, while a fence is never closed, shows a value written elsewhere, and gives the tree what was written', async () => {
        await withPage(async (page) => {
          await open(page, ':::section\n\nA paragraph\n\n:::', { pane: { width: 900, height: 600 } });
          await toMarkdown(page);
          const source = page.locator('.konzilo-tree-source');
          await source.evaluate((element) => {
            element.focus();
            element.setSelectionRange(element.value.length, element.value.length);
          });
          await page.keyboard.press('Backspace');
          assert.equal(await page.evaluate(() => globalThis.structurePage.value()), ':::section\n\nA paragraph\n\n::');
          assert.deepEqual((await drawnIn(page)).rules, [], 'a fence never closed is no directive yet');
          await toTree(page);
          assert.equal(await source.count(), 1, 'still the Markdown');
          assert.equal(await source.inputValue(), ':::section\n\nA paragraph\n\n::');
          assert.match(await page.locator('.konzilo-tree-problem').textContent(), /cannot be read as a structure/);
          assert.equal(await page.locator('.konzilo-tree-modes button').nth(1).getAttribute('aria-pressed'), 'true');
          assert.equal(await source.evaluate((element) => element.selectionStart), ':::section\n\nA paragraph\n\n::'.length, 'the caret is where it was');
          await source.focus();
          await page.keyboard.type(':');
          assert.deepEqual((await drawnIn(page)).rules.map(({ path }) => path), ['0']);
          await toTree(page);
          assert.equal(await page.locator('.konzilo-tree-problem').count(), 0);
          assert.equal(await page.locator('.konzilo-tree-box[data-kind="container"]').count(), 1);

          // A value from the field's owner, written elsewhere while the Markdown is shown.
          await toMarkdown(page);
          await page.evaluate(() => globalThis.structurePage.setValue('Before\n\n::::section\n\n:::section\n\nA paragraph\n\n:::\n\n::::'));
          assert.equal(await source.inputValue(), 'Before\n\n::::section\n\n:::section\n\nA paragraph\n\n:::\n\n::::');
          assert.deepEqual((await drawnIn(page)).rules.map(({ path }) => path), ['1', '1.0']);

          // A click on the page in the preview leads to the tree, with what was written as Markdown.
          await source.evaluate((element) => {
            element.focus();
            element.setSelectionRange(0, 0);
          });
          await page.keyboard.type('Written ');
          await page.evaluate(() => globalThis.structurePage.pick('0'));
          assert.equal(await source.count(), 0, 'the tree is shown');
          assert.equal(await page.locator('.konzilo-tree-row[data-selected="true"] .konzilo-tree-text').textContent(), 'Written Before');
        });
      });
    });

    // Sveltia's own styles reach a textarea too, and its form's pane is the one the field fills.
    test(`fills the form's pane in Sveltia, its lines at their directives, in ${name}`, async () => {
      const declared = JSON.parse(readFileSync(join(core, 'site-template/files/site-description.json'), 'utf8'));
      declared.types.landing = { label: 'Landing', plural: 'Landings', collection: 'landings', address: '/landings/{slug}/', elements: ['paragraph', 'heading', 'list'], editor: 'structure', fields: {} };
      const config = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
      const site = await openFieldPage({ engine, config: { ...config, backend: { name: 'test-repo' } } });
      try {
        const { page, seen } = await site.newPage({ viewport: { width: 1400, height: 900 } });
        await page.getByRole('button', { name: 'Work with Test Repository' }).click();
        await page.getByText('Landings', { exact: true }).first().click();
        await page.getByRole('button', { name: 'Create New Entry' }).first().click();
        await page.locator('.konzilo-tree-host').first().waitFor();
        await toMarkdown(page);
        const source = page.locator('.konzilo-tree-source');
        await source.fill(BODY);
        await linesStand(page, 'in Sveltia, wrapped');

        const boxes = () => page.evaluate(() => {
          const frame = document.querySelector('.konzilo-tree');
          const pane = frame.closest('#first-pane-body > *, #second-pane-body > *');
          const box = (element) => {
            const { top, bottom, left, right } = element.getBoundingClientRect();
            return { top, bottom, left, right };
          };
          const field = frame.closest('section.field');
          return { pane: { ...box(pane), bottom: pane.getBoundingClientRect().top + pane.clientHeight }, frame: box(frame), source: box(document.querySelector('.konzilo-tree-source')), field: box(field), resize: getComputedStyle(document.querySelector('.konzilo-tree-source')).resize };
        });
        const fills = async (where) => {
          const { pane, frame, source, resize } = await boxes();
          assert.equal(resize, 'none', `${where}: no handle to drag`);
          near(frame.bottom - frame.top, pane.bottom - pane.top, `${where}: the field is as high as its pane`);
          near(frame.top, pane.top, `${where}: and stands at its top`);
          assert.ok(source.bottom - source.top > (pane.bottom - pane.top) / 2, `${where}: the text has most of the pane`);
          assert.ok(source.right - source.left > (pane.right - pane.left) * 0.8, `${where}: in both directions`);
        };

        // Into the Markdown again, as an editor comes to it: the field is brought to fill its pane,
        // and the caret's line is in the middle of the text at once, where Sveltia would have it
        // scrolled there little by little.
        await toTree(page);
        assert.equal(await page.locator('.konzilo-tree-row[data-selected="true"] .konzilo-tree-text').first().textContent(), 'The last paragraph', 'the caret\'s block is selected');
        await page.locator('.konzilo-tree-leaf[data-kind="paragraph"] .konzilo-tree-text', { hasText: /quay24$/ }).click();
        await toMarkdown(page);
        await fills('in Sveltia');
        const at = await sightOf(page, '#first-pane-body > *, #second-pane-body > *');
        assert.equal(at.line, 44, 'the caret is on the line the selected block opens on');
        assert.ok(at.focused && at.within, 'in the text, in sight in its pane');
        near(at.middle, at.height / 2, 'its line is in the middle of what is in sight');
        await page.setViewportSize({ width: 1200, height: 700 });
        await page.waitForFunction(() => document.querySelector('.konzilo-tree[data-mode="markdown"]')?.getBoundingClientRect().height < 700);
        await page.locator('.konzilo-tree').evaluate((frame) => frame.scrollIntoView({ block: 'start' }));
        await fills('in Sveltia, in a smaller window');
        await linesStand(page, 'in Sveltia, wrapped, in a narrower pane');
        await wrapSwitch(page).click();
        await linesStand(page, 'in Sveltia, not wrapped');
        await wrapSwitch(page).click();
        assert.deepEqual(seen.errors, [], 'the page reports nothing');
        assert.deepEqual(seen.refused, [], 'and the policy refuses nothing');
      } finally {
        await site.close();
      }
    });
  }
});
