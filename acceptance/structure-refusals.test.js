// What the site refuses of a body, marked in the structure field's tree and told in the block's
// form, in a site in Compose with the live preview, in each browser engine (ADR 0065): a refusal
// about a setting is told under that setting's label with a button for each act, a button puts
// it right, the row's mark goes and the count beside Save falls; the page's mark comes and goes
// with the refusal though the page shows what it showed (ADR 0032); the marks of the field add
// up to the count; the tree's line and the page's are whole on the same selected block and dashed
// on the others; a press on the count brings the refused block into sight on the page; a refusal
// about a heading within a component marks the heading's row, and the component the page marks;
// a reason the site's own check gives by name is told in the interface language, and one it
// gives as a text as written; and in the field's Markdown the refused directive has the red line
// down its side, its refusals are told under the text while the caret is in it, and a button
// there puts one right with the caret left in the block. The component, its check and its texts
// are this test's own. And a callout and a sidenote of Konzilo's, on the same page: a click on each
// leads to its block in the tree, what they do not take is told on them, and the body comes back as
// it was written.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { ENGINES, openNew, reported } from './lib/editor.js';
import { askedOfPage, readOfPage, showing } from './lib/pane-page.js';
import { makeSite, openEditor, signIn } from './lib/site.js';
import { drawItself } from '../tests/lib/own-directives.js';

const ON_THE_PAGE = 60_000;
const RED = 'rgb(197, 48, 48)';

// A section with one setting of two values, and the reasons its check gives by name, with their
// texts in two languages.
const COMPONENTS = {
  'site-section': {
    label: 'Section',
    form: 'container',
    body: 'blocks',
    attributes: { surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' } },
    reasons: {
      'no-heading': {
        short: { en: 'No heading', sv: 'Rubrik saknas' },
        what: { en: 'The section holds no heading, so it would be drawn without its top.', sv: 'Sektionen har ingen rubrik, så den skulle ritas utan sin överdel.' },
        how: { en: 'Add a heading.', sv: 'Lägg till en rubrik.' },
      },
      'deep-heading': {
        short: { en: 'Heading too deep', sv: 'För djup rubrik' },
        what: { en: 'A heading on level {level} is drawn as plain text in a section.', sv: 'En rubrik på nivå {level} ritas som vanlig text i en sektion.' },
        how: { en: 'Put it on level 2.', sv: 'Lägg den på nivå 2.' },
      },
    },
  },
};
const SECTION = '<section class="site-section" data-surface={Astro.props.surface} data-konzilo-block={Astro.props["data-konzilo-block"]}><slot /></section>\n';
// The site's own check of a section: a heading is missing, by name, with the act that adds one; a
// heading is too deep, by name, on the heading, with the act that puts it on level 2; and a list,
// in the site's own words.
const TAKES_NO_LIST = 'A section of this site takes no list.';
const CHECKS = `export function componentProblems(name, attributes, blocks) {
  if (name !== 'site-section') return [];
  const reasons = [];
  if (!blocks.some((block) => block.type === 'heading')) reasons.push({ name: 'no-heading', acts: [{ act: 'add', block: 'heading', at: 1 }] });
  blocks.forEach((block, at) => {
    if (block.type === 'heading' && block.level > 4) reasons.push({ name: 'deep-heading', values: { level: block.level }, block: String(at + 1), acts: [{ act: 'level', path: String(at + 1), level: 2 }] });
    if (block.type === 'list') reasons.push(${JSON.stringify(TAKES_NO_LIST)});
  });
  return reasons;
}
`;

const section = (words, setting = '') => `:::site-section${setting}\n\n${words}\n\n:::`;
const LINES = Array.from({ length: 160 }, (_, at) => `Line ${at + 1}.`);
// A canvas the site takes, whose second section is long enough for the page to scroll; then its
// first section, and then its last, with a setting the site does not take, each written alone and
// so drawn as it last went through, so that the page shows what it showed.
const FIRST = (setting) => section('## The first\n\nFirst words.', setting);
const LAST = (setting) => section('## The last\n\nLast words.', setting);
const TAKEN = [FIRST('{surface="raised"}'), section(['## The long one', ...LINES].join('\n\n')), LAST('')].join('\n\n');
// One whose first section holds a heading the site's check finds too deep.
const DEEP = [section('##### Deep down\n\nWords under it.'), section('## The other\n\nOther words.')].join('\n\n');
// And one whose section holds no heading, and a list.
const BARE = section('Bara ord.\n\n- En punkt');
// The same in English, with a paragraph after the section.
const WRITTEN = `${section('Only words.\n\n- One item')}\n\nAfter.`;
// A callout and a sidenote as the site takes them.
const CALLOUT = ':::callout{status="warning"}\n\n### Save first\n\nAn import replaces every value.\n\n:::';
const SIDENOTE = ':::sidenote\n\n### Hardening off\n\nA week outdoors.\n\n:::';
const NOTED = `${CALLOUT}\n\nWords between.\n\n${SIDENOTE}`;

describe('a refused block in the structure field\'s tree', () => {
  let site;

  before(async () => {
    site = await makeSite({ name: `accept-tree-refusals-${process.pid}` });
    const described = join(site.directory, 'site-description.json');
    const description = JSON.parse(readFileSync(described, 'utf8'));
    description.components = COMPONENTS;
    description.componentChecks = 'component-checks.js';
    description.types.canvas = { ...description.types.canvas, editor: 'structure', elements: [...description.types.canvas.elements, 'site-section'] };
    writeFileSync(described, `${JSON.stringify(description, null, 2)}\n`);
    writeFileSync(join(site.directory, 'component-checks.js'), CHECKS);
    writeFileSync(join(site.directory, 'src/components/Section.astro'), SECTION);
    drawItself(site.directory, { 'site-section': './src/components/Section.astro' });
    site.up('--build');
  }, { timeout: 900_000 });

  after(() => site?.remove());

  const paneOf = (page) => page.frameLocator('iframe.preview');
  const frameOf = (page) => paneOf(page).frameLocator('iframe');
  const until = async (check, within = ON_THE_PAGE) => {
    const deadline = Date.now() + within;
    for (;;) {
      try {
        return await check();
      } catch (error) {
        if (Date.now() > deadline) throw error;
        await new Promise((go) => setTimeout(go, 250));
      }
    }
  };
  // Each mark on the page: the block it stands on, by the block's mark, what its label says, and
  // how its line is drawn.
  const marksOn = (shown) => askedOfPage(shown, () => shown.locator('konzilo-preview-marks .layer').evaluateAll((layers) => layers.map((layer) => [layer.dataset.block, layer.textContent.trim(), getComputedStyle(layer).borderTopStyle])));
  const marked = (shown, expected) => until(async () => assert.deepEqual(await marksOn(shown), expected));

  for (const engine of Object.keys(ENGINES)) {
    describe(`in ${engine}`, () => {
      let session;
      let page;

      before(async () => {
        session = await openEditor(engine, site);
        ({ page } = session);
        // A form left with changes unsaved asks first, and the test leaves it.
        page.on('dialog', (dialog) => dialog.accept());
        await signIn(session, site);
      }, { timeout: 300_000 });

      after(() => session?.browser.close());

      const tree = () => page.locator('.kz-tree-host').first();
      const rows = () => tree().locator('.kz-tree-tree > li');
      const selectedRow = () => tree().locator('li[data-selected="true"]');
      const nameOf = (item) => item.locator('> .kz-tree-row .kz-tree-name');
      // A block folded away, or opened, by its caret, whichever it was.
      const folded = async (item, wanted) => {
        if ((await item.getAttribute('data-open') === 'true') === wanted) await item.locator('> .kz-tree-row .kz-tree-caret').click();
      };
      const markOf = (item) => item.locator('> .kz-tree-row > .kz-tree-mark');
      // How the line round a row is drawn: what the tree says of it, and what the browser draws.
      const lineOf = (item) => item.evaluate((one) => {
        const style = getComputedStyle(one);
        return one.dataset.refused === undefined ? null : [one.dataset.refused, style.outlineStyle, style.outlineColor];
      });
      const DASHED = ['dashed', 'dashed', RED];
      const WHOLE = ['whole', 'solid', RED];
      // Each refusal a form tells, in its order: where it stands, by the setting of the label
      // before it, `level` for a heading's level or `top`, its parts and its buttons.
      const toldIn = (item) => item.locator('> .kz-tree-form > .kz-tree-refusals').evaluateAll((boxes) => boxes.flatMap((box) => [...box.children].map((told) => ({
        at: box.previousElementSibling?.dataset.setting ?? (box.previousElementSibling?.dataset.level === undefined ? 'top' : 'level'),
        parts: [...told.children].filter((part) => !part.matches('.kz-refusal-acts')).map((part) => part.textContent),
        buttons: [...told.querySelectorAll('.kz-refusal-acts button')].map((button) => button.textContent),
      }))));
      const act = (item, words) => item.locator('> .kz-tree-form > .kz-tree-refusals').getByRole('button', { name: words, exact: true });
      const count = () => page.locator('.kz-refusals-button');
      const counts = (words) => count().filter({ hasText: words }).waitFor({ timeout: ON_THE_PAGE });
      const noCount = () => count().waitFor({ state: 'hidden', timeout: ON_THE_PAGE });
      // How many refusals the field's marks stand for, all in all.
      const markedInField = () => tree().locator('.kz-tree-mark').evaluateAll((marks) => marks.reduce((sum, mark) => sum + Number(mark.dataset.count), 0));
      // Every look into the page in the frame, which Playwright's Firefox may have lost: what
      // `reading` makes of the elements `found` locates there, all at once and none waited for
      // (readOfPage()).
      const read = (found, reading, given) => readOfPage(frameOf(page), found, reading, given);
      // Waits until the page shows the words, in one place.
      const shows = (words, within = ON_THE_PAGE) => until(async () => assert.equal(await read(frameOf(page).getByText(words, { exact: true }), showing), 1, `the page shows ${JSON.stringify(words)}`), within);
      // The body written in the field's Markdown, and the tree shown again with nothing selected:
      // back from the Markdown the block the caret was in is, the last one.
      const rewrite = async (change) => {
        await tree().locator('.kz-tree-modes button').nth(1).click();
        const source = tree().locator('.kz-tree-source');
        await source.fill(change(await source.inputValue()));
        await tree().locator('.kz-tree-modes button').nth(0).click();
        await tree().locator('.kz-tree-crumbs button').first().click();
        await selectedRow().waitFor({ state: 'detached' });
      };
      const write = (text) => rewrite(() => text);
      // One part of the body written anew, and the rest left as the field holds it: a block is
      // known again for certain where it alone is changed (ADR 0032).
      const change = (from, to) => rewrite((text) => {
        assert.ok(text.includes(from), `the field holds ${JSON.stringify(from.slice(0, 60))}: ${JSON.stringify(text.slice(0, 200))}`);
        return text.replace(from, to);
      });
      // The body as the field holds it, read in its Markdown.
      const written = async () => {
        await tree().locator('.kz-tree-modes button').nth(1).click();
        const text = await tree().locator('.kz-tree-source').inputValue();
        await tree().locator('.kz-tree-modes button').nth(0).click();
        return text;
      };
      // Where a mark of the page lies in the frame's own window: whether any of it is in sight.
      const inSight = async (block) => {
        const seen = await read(frameOf(page).locator(`konzilo-preview-marks .layer[data-block="${block}"]`), (layers) => layers.map((layer) => {
          const box = layer.getBoundingClientRect();
          return box.top < window.innerHeight && box.bottom > 0;
        }));
        assert.equal(seen.length, 1, `the page has one mark on the block ${block}`);
        return seen[0];
      };

      test('tells a refusal about a setting under that setting\'s label with its buttons, draws the tree\'s line and the page\'s whole on the same selected block, brings the block the count leads to into sight on the page, and puts a refusal right by its button', async () => {
        await openNew(page, 'canvases', '.kz-tree-host');
        await page.getByRole('textbox', { name: 'Title', exact: true }).fill(`A canvas in ${engine}`);
        await write(TAKEN);
        await shows('Last words.', 240_000);
        assert.equal(await tree().locator('.kz-tree-mark, li[data-refused]').count(), 0, 'nothing is marked in a body the site takes');

        await change(FIRST('{surface="raised"}'), FIRST('{surface="loud"}'));
        await counts('1 problem on the page');
        await marked(frameOf(page), [['0', '1 problem', 'dashed']]);
        await change(LAST(''), LAST('{surface="odd"}'));
        await counts('2 problems on the page');
        await marked(frameOf(page), [['0', '1 problem', 'dashed'], ['2', '1 problem', 'dashed']]);
        // Each refused block's row has the line the page has, and a mark with the refusal in short;
        // the marks add up to the count.
        await until(async () => assert.deepEqual([await lineOf(rows().nth(0)), await lineOf(rows().nth(1)), await lineOf(rows().nth(2))], [DASHED, null, DASHED]));
        assert.deepEqual([await markOf(rows().nth(0)).textContent(), await markOf(rows().nth(1)).count(), await markOf(rows().nth(2)).textContent()], ['The setting ‘surface’ cannot be ‘loud’', 0, 'The setting ‘surface’ cannot be ‘odd’']);
        assert.equal(await markedInField(), 2);

        // The count leads to the first refused block, and then to the last, far down the page,
        // which it brings into sight there too; the line is whole on that block in the tree and on
        // the page, and dashed on the other in both.
        await count().click();
        await until(async () => assert.deepEqual([await lineOf(rows().nth(0)), await lineOf(rows().nth(2))], [WHOLE, DASHED]));
        await marked(frameOf(page), [['0', '1 problem', 'solid'], ['2', '1 problem', 'dashed']]);
        assert.equal(await inSight('2'), false, 'the last section is further down the page than is in sight');
        await count().click();
        await until(async () => assert.deepEqual([await lineOf(rows().nth(0)), await lineOf(rows().nth(2))], [DASHED, WHOLE]));
        await marked(frameOf(page), [['0', '1 problem', 'dashed'], ['2', '1 problem', 'solid']]);
        await until(async () => assert.equal(await inSight('2'), true, 'the refused block is in sight on the page'));

        // Its form tells the refusal under the label of the setting it is about, with a button for
        // each act, and the setting's own menu stays.
        const last = rows().nth(2);
        assert.deepEqual(await toldIn(last), [{
          at: 'surface',
          parts: ['The setting ‘surface’ cannot be ‘odd’', 'The site cannot publish the setting ‘surface’ with the value ‘odd’.', 'What to do: Choose another value for the setting.'],
          buttons: ['Change Surface to page', 'Change Surface to raised', 'Remove the setting Surface'],
        }]);
        const surface = last.locator('> .kz-tree-form label[data-setting="surface"] select');
        assert.deepEqual([await surface.inputValue(), await surface.getAttribute('aria-invalid')], ['odd', 'true']);

        // A button puts it right: the row's mark goes, the count falls, and so does the page's
        // mark, though the page shows the section as it did, drawn as it last went through.
        await act(last, 'Remove the setting Surface').click();
        await counts('1 problem on the page');
        await markOf(last).waitFor({ state: 'detached', timeout: ON_THE_PAGE });
        assert.equal(await lineOf(last), null);
        assert.equal(await last.getAttribute('data-selected'), 'true', 'the block stays selected, in its blue');
        assert.equal(await surface.inputValue(), 'page');
        assert.equal(await markedInField(), 1);
        await marked(frameOf(page), [['0', '1 problem', 'dashed']]);

        // The other is put right by one of its setting's values, and the body is written as the
        // tree writes it.
        const first = rows().nth(0);
        await nameOf(first).click();
        await until(async () => assert.deepEqual(await lineOf(first), WHOLE));
        await marked(frameOf(page), [['0', '1 problem', 'solid']]);
        await act(first, 'Change Surface to raised').click();
        await noCount();
        await marked(frameOf(page), []);
        assert.equal(await tree().locator('.kz-tree-mark, li[data-refused]').count(), 0);
        assert.deepEqual(await read(frameOf(page).locator('[data-konzilo-block="0"]'), (blocks) => blocks.map((block) => block.getAttribute('data-surface'))), ['raised']);
        assert.equal(await written(), TAKEN);
        assert.equal(await paneOf(page).getByRole('alert').count(), 0, 'no note above the page');
      }, { timeout: 600_000 });

      test('marks the row of a heading a refusal is about within a component, and the component the page marks, and puts the heading on a level by its button', async () => {
        await write(DEEP);
        await counts('1 problem on the page');
        await marked(frameOf(page), [['0', '1 problem', 'dashed']]);
        // Folded away, the line and the mark stand on the component; opened, the mark stands on
        // the heading's row, and the line on both.
        const component = rows().nth(0);
        await folded(component, true);
        await until(async () => assert.deepEqual(await lineOf(component), DASHED));
        assert.equal(await markOf(component).textContent(), 'Heading too deep');
        await folded(component, false);
        const heading = component.locator('> .kz-tree-kids > li').first();
        assert.equal(await heading.getAttribute('data-kind'), 'heading');
        assert.deepEqual([await lineOf(component), await lineOf(heading)], [DASHED, DASHED]);
        assert.deepEqual([await markOf(component).count(), await markOf(heading).textContent()], [0, 'Heading too deep']);
        assert.equal(await markedInField(), 1);

        // The heading selected: its line is whole in the tree and the component's dashed, and on
        // the page the component's is whole, since the selected block stands in it.
        await nameOf(heading).click();
        await until(async () => assert.deepEqual([await lineOf(component), await lineOf(heading)], [DASHED, WHOLE]));
        await marked(frameOf(page), [['0', '1 problem', 'solid']]);
        // The site's reason by name, in the interface language, under the heading's level.
        assert.deepEqual(await toldIn(heading), [{
          at: 'level',
          parts: ['Heading too deep', 'A heading on level 5 is drawn as plain text in a section.', 'What to do: Put it on level 2.'],
          buttons: ['Put the heading on level 2'],
        }]);
        await act(heading, 'Put the heading on level 2').click();
        await noCount();
        await marked(frameOf(page), []);
        assert.equal(await heading.locator('> .kz-tree-form label[data-level] select').inputValue(), '2');
        assert.equal(await tree().locator('.kz-tree-mark, li[data-refused]').count(), 0);
      }, { timeout: 300_000 });

      test('marks a directive the site\'s own check refuses in the Markdown, tells its refusals under the text while the caret is in it, and puts one right by its button with the caret left in the block', async () => {
        await write(WRITTEN);
        await counts('2 problems on the page');
        await marked(frameOf(page), [['0', '2 problems', 'dashed']]);
        await tree().locator('.kz-tree-modes button').nth(1).click();
        const source = tree().locator('.kz-tree-source');
        // The directive's line: whether it is the caret's, and how the browser draws it. It is
        // read until it is so, since the view draws its lines anew when what stands under the text
        // changes the text's height, and a line read while it is replaced has no look.
        const ruleOf = () => tree().locator('.kz-tree-rule[data-path="0"]').evaluate((rule) => [rule.hasAttribute('data-refused'), rule.hasAttribute('data-now'), getComputedStyle(rule).borderLeftStyle, getComputedStyle(rule).borderLeftColor]);
        const ruled = (expected) => until(async () => assert.deepEqual(await ruleOf(), expected));
        // What stands under the text: where the told block is, each refusal told with its parts and
        // its buttons, and the ways to the blocks of the page that have one.
        const under = () => tree().locator('.kz-tree-under').evaluate((place) => ({
          where: place.querySelector('.kz-tree-told-where')?.textContent ?? null,
          told: [...place.querySelectorAll('.kz-tree-refusals > .kz-refusal')].map((told) => ({
            parts: [...told.children].filter((part) => !part.matches('.kz-refusal-acts')).map((part) => part.textContent),
            buttons: [...told.querySelectorAll('.kz-refusal-acts button')].map((button) => button.textContent),
          })),
          leads: [...place.querySelectorAll('.kz-tree-told-leads button')].map((button) => button.textContent),
        }));
        const caret = () => source.evaluate((text) => [document.activeElement === text, text.value.slice(0, text.selectionStart).split('\n').length - 1]);
        const NO_HEADING = { parts: ['No heading', 'The section holds no heading, so it would be drawn without its top.', 'What to do: Add a heading.'], buttons: ['Add a heading'] };
        const NO_LIST = { parts: [TAKES_NO_LIST], buttons: [] };

        // With nothing selected in the tree the caret is at the start, on the line the section
        // opens on: its line is whole and red, and its refusals stand under the text, the site's
        // reason by name with its button and the one it gives as a text as written.
        assert.deepEqual(await caret(), [true, 0]);
        await until(async () => assert.deepEqual(await under(), { where: 'Line 1, section', told: [NO_HEADING, NO_LIST], leads: [] }));
        await ruled([true, true, 'solid', RED]);

        // In the paragraph after it, a block with no refusal: the line is dashed, and a way to the
        // section stands under the text, which leads back to it.
        await source.evaluate((text) => {
          text.focus();
          text.setSelectionRange(text.value.length, text.value.length);
        });
        await page.keyboard.press('ArrowLeft');
        await until(async () => assert.deepEqual(await under(), { where: null, told: [], leads: ['line 1 (section)'] }));
        await ruled([true, false, 'dashed', RED]);
        await tree().locator('.kz-tree-told-leads button').click();
        assert.deepEqual(await caret(), [true, 0]);
        await until(async () => assert.deepEqual((await under()).told, [NO_HEADING, NO_LIST]));

        // The button adds the heading: the text holds it, the caret is in the section still, the
        // count falls, and what is still wrong with the section goes on being told.
        await tree().locator('.kz-tree-under').getByRole('button', { name: 'Add a heading', exact: true }).click();
        assert.equal(await source.inputValue(), `${section('### New heading\n\nOnly words.\n\n- One item')}\n\nAfter.`);
        assert.deepEqual(await caret(), [true, 0]);
        await counts('1 problem on the page');
        await until(async () => assert.deepEqual(await under(), { where: 'Line 1, section', told: [NO_LIST], leads: [] }));
        await ruled([true, true, 'solid', RED]);
        await marked(frameOf(page), [['0', '1 problem', 'dashed']]);

        // Back in the tree, the block the caret was left in is the selected one.
        await tree().locator('.kz-tree-modes button').nth(0).click();
        assert.equal(await selectedRow().getAttribute('data-kind'), 'container');
        assert.equal(await markOf(rows().nth(0)).textContent(), '1 problem');
      }, { timeout: 300_000 });

      test('leads a click on a callout and on a sidenote to its block, tells on each what it does not take, and writes the body as it was', async () => {
        await openNew(page, 'canvases', '.kz-tree-host');
        await page.getByRole('textbox', { name: 'Title', exact: true }).fill(`A callout in ${engine}`);
        await write(NOTED);
        await shows('A week outdoors.', 240_000);
        await noCount();
        assert.equal(await written(), NOTED);
        const [callout, sidenote] = [rows().nth(0), rows().nth(2)];
        const kidOf = (item, at) => item.locator('> .kz-tree-kids > li').nth(at);
        const selected = (item) => until(async () => assert.equal(await item.getAttribute('data-selected'), 'true'));
        // The words of each, and its own edge, outside the blocks it holds.
        await frameOf(page).getByText('An import replaces every value.', { exact: true }).click();
        await selected(kidOf(callout, 1));
        await frameOf(page).locator('.kz-callout').click({ position: { x: 8, y: 6 } });
        await selected(callout);
        assert.equal(await nameOf(callout).locator('.kz-tree-type').textContent(), 'Callout');
        await frameOf(page).getByText('A week outdoors.', { exact: true }).click();
        await selected(kidOf(sidenote, 1));
        await frameOf(page).locator('.kz-sidenote').click({ position: { x: 8, y: 6 } });
        await selected(sidenote);
        assert.equal(await nameOf(sidenote).locator('.kz-tree-type').textContent(), 'Sidenote');

        // A status it does not take, and a list in a note.
        await change('{status="warning"}', '{status="danger"}');
        await counts('1 problem on the page');
        await change('A week outdoors.', 'A week outdoors.\n\n- One item');
        await counts('2 problems on the page');
        await marked(frameOf(page), [['0', '1 problem', 'dashed'], ['2', '1 problem', 'dashed']]);
        await nameOf(callout).click();
        const [told] = await toldIn(callout);
        assert.equal(told.at, 'status');
        assert.ok(told.parts.some((part) => part.includes('‘danger’')), told.parts.join(' | '));
        // Its values by the words an editor reads, in the menu and on the buttons, the file's own word in the file alone.
        const menu = callout.locator('> .kz-tree-form [data-setting="status"] select');
        assert.deepEqual(await menu.locator('option').evaluateAll((options) => options.map((one) => one.textContent)), ['danger', 'Information', 'Success', 'Warning', 'Error']);
        await act(callout, 'Change Status to Error').click();
        await counts('1 problem on the page');
        await folded(sidenote, false);
        assert.equal(await markOf(kidOf(sidenote, 2)).textContent(), 'More than text in a sidenote');
        await change('\n\n- One item', '');
        await noCount();
        await marked(frameOf(page), []);
        assert.equal(await written(), NOTED.replace('"warning"', '"error"'));
      }, { timeout: 300_000 });

      test('tells a reason the site gives by name in the interface language, and one it gives as a text as written, and adds a block by its button', async () => {
        await page.evaluate(() => localStorage.setItem('sveltia-cms.prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.prefs') ?? '{}'), locale: 'sv' })));
        await page.reload();
        await tree().waitFor({ timeout: ON_THE_PAGE });
        await page.getByRole('textbox', { name: 'Titel', exact: true }).fill(`En arbetsyta i ${engine}`);
        await write(BARE);
        await counts('2 problem på sidan');
        const component = rows().nth(0);
        await until(async () => assert.equal(await markOf(component).textContent(), '2 problem'));
        await nameOf(component).click();
        assert.deepEqual(await toldIn(component), [
          { at: 'top', parts: ['Rubrik saknas', 'Sektionen har ingen rubrik, så den skulle ritas utan sin överdel.', 'Gör så här: Lägg till en rubrik.'], buttons: ['Lägg till en rubrik'] },
          { at: 'top', parts: [TAKES_NO_LIST], buttons: [] },
        ]);

        await act(component, 'Lägg till en rubrik').click();
        await counts('1 problem på sidan');
        // What is left has no short name, so the mark says that it stands for one.
        await until(async () => assert.equal(await markOf(component).textContent(), '1 problem'));
        assert.deepEqual(await component.locator('> .kz-tree-kids > li').evaluateAll((kids) => kids.map((kid) => kid.dataset.kind)), ['heading', 'paragraph', 'list']);
        assert.deepEqual((await toldIn(component)).map((told) => told.parts), [[TAKES_NO_LIST]]);
        assert.equal(await component.getAttribute('data-selected'), 'true');
        assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
      }, { timeout: 300_000 });
    });
  }
});
