// The body field's round trip, in a real browser and with no Compose, so that it stays
// fast (ADR 0014). For every fixture and every example of content-format.md: opening it in
// the field changes nothing, and after an edit and an undo the intake makes of it what it
// makes of the source. Expected bytes are written by hand. Keys are 20 ms apart at the least,
// since Milkdown's issues 2501 and 2506 misplace text typed faster.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { handsFor } from '../src/cms/body/check.js';
import { cmsConfig } from '../src/cms/config.js';
import { demoSource } from '../src/demo-source.js';
import { checkBody } from '../src/format/body.js';
import { formulaReason } from '../src/format/mathml.js';
import { reader } from '../src/intake/reader.js';
import { british } from '../src/refusals.js';
import { readSiteDescription, siteDescription } from '../src/site-description.js';
import konzilo from '../src/astro/index.js';
import { fieldBodyStyles } from '../src/field-body-styles.js';
import { contentFormat, exampleFile, markedExamples } from '../tests/lib/content-format.js';
import { everyElement, pageFile, pagePath, pageSource, run, written } from '../tests/lib/intake.js';
import { ENGINES } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';
import { drawn } from './lib/waits.js';
import { sharp } from '../tests/lib/images.js';
import { JSDOM } from 'jsdom';
import { markdownToHtml } from 'satteri';
import { blockMarks } from '../src/astro/block-marks.js';
import { directiveReader, registryOf } from '../src/astro/directives.js';
import { formulaPlugins, markdownFeatures, markdownHastPlugins } from '../src/astro/reader.js';

const fixturesRoot = fileURLToPath(new URL('../tests/fixtures/', import.meta.url));
const core = fileURLToPath(new URL('../', import.meta.url));
const KEY_DELAY = 20;
const FORMS = ['contact', 'newsletter'];

// A real click in `cell`, a table's cell on `page`, once the editor's state holds the selection
// there, which it takes a moment after the click: the keys that follow then go into the cell, and
// the table's own controls stand, or not, for it.
async function intoCell(page, cell) {
  await cell.click();
  await page.waitForFunction((element) => globalThis.fieldPage.selectionIn(element), await cell.elementHandle());
}

// The block at the top of the body an element stands in, as a locator below it finds it.
const TOP_BLOCK = 'xpath=ancestor-or-self::*[parent::*[contains(concat(" ", @class, " "), " ProseMirror ")]]';

// The block handle glides from the block it stood beside to the next, so it is read once it
// stands still beside `block`, the block of the body it goes to: no transition running, and its
// top nearer that block's top than any other block's of the body. It is taller than a line, so
// beside the block above it reaches this one too.
async function handleStill(page, block) {
  const element = await block.elementHandle();
  try {
    await page.waitForFunction((one) => {
      const shown = document.querySelector('.milkdown-block-handle[data-show="true"]');
      if (!shown || shown.getAnimations().length > 0) return false;
      const { top } = shown.getBoundingClientRect();
      const away = (other) => Math.abs(other.getBoundingClientRect().top - top);
      return [...(one.closest('.ProseMirror')?.children ?? [])].every((other) => away(one) <= away(other));
    }, element);
  } finally {
    await element.dispose();
  }
}

// What a post list may name, as the configuration gives the field (cms/config.js), in British
// English and in Swedish, and the terms of each taxonomy's folder.
const LISTS = {
  types: {
    article: {
      label: 'Article',
      plural: 'Articles',
      taxonomies: [{ name: 'category', label: 'Category', plural: 'Categories', folder: 'categories' }, { name: 'topics', label: 'Topic', plural: 'Topics', folder: 'topics' }],
      fields: { date: { type: 'date', label: 'Date' }, modified: { type: 'date', label: 'Last modified' }, price: { type: 'number', label: 'Price' } },
    },
    page: { label: 'Page', plural: 'Pages', taxonomies: [], fields: { date: { type: 'date', label: 'Date' } } },
  },
  presentations: {
    list: { label: 'List', options: [{ name: 'date', type: 'boolean', required: false, label: 'Date' }, { name: 'excerpt', type: 'boolean', required: false, label: 'Excerpt' }] },
    cards: { label: 'Cards', options: [{ name: 'columns', type: 'string', options: ['2', '3', '4'], required: false, label: 'Columns' }] },
  },
};
const SWEDISH_LISTS = {
  types: { ...LISTS.types, article: { ...LISTS.types.article, label: 'Artikel', plural: 'Artiklar' } },
  presentations: { ...LISTS.presentations, cards: { label: 'Kort', options: [{ ...LISTS.presentations.cards.options[0], label: 'Kolumner' }] } },
};
const TERMS = {
  categories: [{ id: 'n1ews', name: 'News' }, { id: 'sp0rt', name: 'Sport' }, { id: 'cu1t', name: 'Culture' }],
  topics: [{ id: 't0pic', name: 'Harbours' }],
};

const fixtures = readdirSync(fixturesRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap(({ name: element }) => readdirSync(join(fixturesRoot, element))
    .filter((file) => file.endsWith('.md'))
    .map((file) => ({ name: `${element}/${file.slice(0, -'.md'.length)}`, body: readFileSync(join(fixturesRoot, element, file), 'utf8').replace(/\n$/, '') })));

const bodyOf = (contents) => contents.replace(/^---\n[\s\S]*?\n---\n\n?/, '').replace(/\n$/, '');
// The examples of the document's own site, which the field is set up for here; another
// site's, such as one with components of its own, are that site's.
const examples = markedExamples(contentFormat()).checked
  .filter((example) => ['markdown', 'md'].includes(example.language) && !example.attributes['site-description'] && !example.attributes.site)
  .map((example) => ({ name: `content-format.md line ${example.line}`, body: bodyOf(exampleFile(example).contents) }))
  .filter(({ body }) => body !== '');

const description = readSiteDescription(join(core, 'site-template/files/site-description.json'));
const demoBodies = demoSource(description, join(core, 'site-template/demo-content'))
  .filter(({ path }) => path.endsWith('.md'))
  .map(({ path, content }) => ({ name: `demo content ${path}`, body: bodyOf(content) }))
  .filter(({ body }) => body !== '');

// Source files other tools may have written, which the intake evens out and the field need
// not be the one to hold in any form but the meaning.
const OTHER_FORMS = [
  ['other bullets', '* One\n* Two', '- One\n- Two'],
  ['a plus', '+ One', '- One'],
  ['numbers as typed', '1. One\n1. Two\n1. Three', '1. One\n2. Two\n3. Three'],
  ['a setext heading', 'A heading\n---', '## A heading'],
  ['a closed heading', '## A heading ##', '## A heading'],
  ['other markers', '*Italic* and __bold__, ~one~', '_Italic_ and **bold**, ~~one~~'],
  ['raw marks that need none', '<strong>Bold</strong>, <em>italic</em> and <del>gone</del>', '**Bold**, _italic_ and ~~gone~~'],
  ['spaces in bold', 'A<strong> bold </strong>word', 'A **bold** word'],
  ['a non-breaking space by name', 'Ten&nbsp;kg', 'Ten\u00a0kg'],
  ['a character by name', 'Caf&eacute; &amp; b&#228;r', 'Café & bär'],
  ['a line break by spaces', 'One line  \nthe next', 'One line\\\nthe next'],
  ['a padded table', '| A    | B |\n|:----|---:|\n|  1   |  2 |', '| A | B |\n| :--- | ---: |\n| 1 | 2 |'],
  ['a table without its outer pipes', 'A | B\n--- | ---\n1 | 2', '| A | B |\n| --- | --- |\n| 1 | 2 |'],
  ['a tilde fence', '~~~\ncode\n~~~', '```\ncode\n```'],
  ['an indented code block', '    code', '```\ncode\n```'],
  ['a bare address in a sentence', 'See https://example.com today', 'See [https://example.com](https://example.com) today'],
  ['a colon typed bare', 'At 10:30 and :smile:', 'At 10\\:30 and :smile:'],
  ['a bare leaf that is no directive', '::note', '\\::note'],
  ['footnotes by name, out of order', 'One[^b] two[^a].\n\n[^a]: A.\n\n[^b]: B.', 'One[^1] two[^2].\n\n[^1]: B.\n\n[^2]: A.'],
  ['a citation with spaces', '> Words.\n>\n> <cite> Someone </cite>', '> Words.\n>\n> <cite>Someone</cite>'],
  ['an empty citation', '> Words.\n>\n> <cite></cite>', '> Words.'],
];

// What the writer cannot keep, which the field opens as Markdown, unchanged: a space at the
// edge of a link's or a strikethrough's run, which Milkdown moves out of the mark.
const OPENS_AS_MARKDOWN = new Set(['inline/link-spaces', 'strikethrough/space-at-the-edge']);

// Where marks wrap one text, the editor holds them in one order, which means the same on the
// page, so the intake's bytes differ from the fixture's by that alone.
const IN_ANOTHER_ORDER = new Map([
  ['inline/bold-and-italic', '**_Both_** and **_both_**'],
  ['internal-link/formats-in-link', 'Read [**the** _guide_](/a-guide/), or [**this one**](/a-guide/).'],
]);

// The intake, on one page's body: the page it writes, or why it refuses, without the lines
// a refusal names, which depend on how a body is spaced.
function intake(body) {
  const result = run({ [pagePath]: pageSource(body) }, everyElement);
  return result.refusals.length > 0 ? result.refusals.map((one) => one.message.replace(/, line \d+:/, ':')).join('\n') : written(result)['pages/hello-world.md'];
}

// Each block of a body as the live preview marks it, with the start of its text as the page's
// script takes it (src/astro/preview-link.js): those at the top of the body, or, `within`, each
// block within another too, by its path, `2.1`, on the site `site` describes.
const NOT_WRITTEN = '[data-footnote-ref], [data-footnote-backref], .sr-only, .kz-embed, dialog, math, [data-konzilo-print]';
function previewMarks(body, { within = false, site = null } = {}) {
  const { html } = markdownToHtml(body, { features: markdownFeatures, mdastPlugins: [...formulaPlugins, directiveReader(() => {}, site ? { known: registryOf(site) } : {})], hastPlugins: [...markdownHastPlugins, blockMarks] });
  const { document, NodeFilter } = new JSDOM(`<body>${html}</body>`).window;
  // A block within another, a list's item or a container's block, is found by its path.
  return [...document.querySelectorAll('[data-konzilo-block]')].filter((element) => within || !element.dataset.konziloBlock.includes('.')).map((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let text = '';
    for (let node = walker.nextNode(); node; node = walker.nextNode()) if (!node.parentElement.closest(NOT_WRITTEN)) text += node.data;
    const path = element.dataset.konziloBlock;
    return { block: Number(path.split('.')[0]), path, count: 0, text: text.replace(/\s+/g, '').slice(0, 200) };
  });
}

describe('the body field, alone', () => {
  let site;
  let page;
  let seen;

  const call = (name, ...args) => page.evaluate(([method, values]) => globalThis.fieldPage[method](...values), [name, args]);

  const typeAtTheEnd = async (text) => {
    await call('focusEnd');
    await page.keyboard.type(text, { delay: KEY_DELAY });
    await call('flush');
  };

  // A new paragraph at the end, which leaves every block before it alone.
  const typeNewParagraph = async (mode, text) => {
    await call('focusEnd');
    if (mode === 'markdown' || !(await call('atEmptyBlock'))) await page.keyboard.press('Enter');
    if (mode === 'markdown') await page.keyboard.press('Enter');
    await page.keyboard.type(text, { delay: KEY_DELAY });
    await call('flush');
  };

  before(async () => {
    site = await openFieldPage();
    ({ page, seen } = await site.newPage());
  }, { timeout: 120_000 });

  after(() => site?.close());

  // Each test answers for the page errors it raises, not one test for all.
  afterEach(() => {
    assert.deepEqual(seen?.errors.splice(0) ?? [], []);
  });

  describe('a click in the preview', () => {
    test('leads each block the preview marks to that block, in every fixture and example', async () => {
      const missed = [];
      for (const { name, body } of [...fixtures, ...examples, ...demoBodies]) {
        if ((await call('open', body)) !== 'editor') continue;
        for (const mark of previewMarks(body)) {
          const index = await call('placeIndex', mark);
          if (index !== mark.block) missed.push(`${name}: block ${mark.block} led to ${index}, ${mark.text.slice(0, 30)}`);
        }
      }
      assert.deepEqual(missed, []);
    });

    test('frames the block, and leaves the cursor and the focus where they were', async () => {
      await call('open', 'One two\n\nThree four five');
      await call('focusParagraphEnd', 0);
      const before = await call('selection');
      await call('blur');
      assert.deepEqual(await call('place', { block: 1, path: '1', text: 'Threefourfive' }), { text: 'Three four five', inSight: true });
      assert.deepEqual(await call('selection'), before);
      assert.equal(await call('focused'), false);
      await page.keyboard.type('X', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), 'One two\n\nThree four five', 'a key goes nowhere into the text');
    });

    test('scrolls the field to a block out of sight', async () => {
      const body = Array.from({ length: 60 }, (_, at) => `Paragraph ${at}`).join('\n\n');
      await call('open', body);
      await page.evaluate(() => window.scrollTo(0, 0));
      assert.deepEqual(await call('place', { block: 55, path: '55', text: 'Paragraph55' }), { text: 'Paragraph 55', inSight: true });
    });

    test('finds a block that has moved since the page was made, by its text', async () => {
      await call('open', 'New\n\nOne two\n\nThree four five');
      assert.equal((await call('place', { block: 1, path: '1', text: 'Threefourfive' }))?.text, 'Three four five');
    });

    test('does nothing with a block it does not hold', async () => {
      await call('open', 'One two');
      assert.equal(await call('place', { block: 0, path: '0', text: 'Somethingelse' }), null);
      assert.equal((await call('place', { block: 5, path: '5', text: 'Onetwo' }))?.text, 'One two', 'but finds its text where it stands');
    });

    test('frames an embed, a list\'s item, a table and an image with its caption', async () => {
      const body = 'One\n\nhttps://vimeo.com/76979871\n\n- First\n- Second item\n\n| A | B |\n| --- | --- |\n| Cell | Other |\n\n![A barn](/media/barn.webp)\\\nThe barn';
      await call('open', body);
      for (const [place, framed] of [
        [{ block: 1, path: '1', text: '' }, /vimeo\.com\/76979871/],
        [{ block: 2, path: '2.1', text: 'Seconditem' }, /^\W*Second item\W*$/],
        [{ block: 3, path: '3', text: 'ABCellOther' }, /A.*B.*Cell.*Other/],
        [{ block: 4, path: '4', text: 'Thebarn' }, /The barn/],
      ]) {
        const shown = await call('place', place);
        assert.match(shown?.text ?? '', framed, JSON.stringify(place));
      }
      assert.equal(await call('focused'), false);
    });
  });

  describe('every fixture and example', () => {
    for (const { name, body } of [...fixtures, ...examples, ...demoBodies]) {
      test(name, async () => {
        const inBrowser = await call('check', body, FORMS);
        const onServer = checkBody(body, handsFor(reader, { elements: everyElement.types.page.elements, forms: FORMS, formula: formulaReason }));
        assert.deepEqual(inBrowser, { written: onServer.body, reasons: onServer.problems.map(({ reason }) => british(reason)) }, 'the browser\'s check gives the intake\'s verdict');

        const mode = await call('open', body);
        assert.equal(mode, OPENS_AS_MARKDOWN.has(name) ? 'markdown' : 'editor', (await call('notes')).join(' '));

        // Focus, a click and a blur are no edits.
        await call('poke');
        assert.deepEqual(await call('changes'), [], 'opening and clicking change nothing');
        assert.equal(await call('value'), body);

        const reordered = IN_ANOTHER_ORDER.get(name);
        if (mode === 'editor') assert.equal(intake(await call('written')), reordered ? pageFile(reordered) : intake(body), 'the field writes what the source means');

        await typeNewParagraph(mode, 'zq');
        assert.equal(intake(await call('value')), intake(`${reordered ?? body}\n\nzq`), 'an edit keeps the rest of the body');

        await call('undoAll');
        assert.equal(await call('value'), body, 'an undo gives the bytes back');
      });
    }

  });

  describe('other forms of a source file open with their meaning', () => {
    for (const [name, body, exact] of OTHER_FORMS) {
      test(name, async () => {
        assert.equal(await call('open', body), 'editor', (await call('notes')).join(' '));
        await call('poke');
        assert.deepEqual(await call('changes'), []);
        assert.equal(await call('value'), body);
        assert.equal(intake(await call('written')), pageFile(exact));
      });
    }
  });

  // What an editor types that reads as syntax is text, in the file and on the page.
  describe('typed text that reads as syntax stays text', () => {
    for (const [typed, exact] of [
      ['::x', '\\::x'],
      [':::', '\\:::'],
      [':::note', '\\:::note'],
      ['# not a heading', '\\# not a heading'],
      ['#', '\\#'],
      ['1.', '1\\.'],
      ['| a | b |', '| a | b |'],
      ['---', '\\---'],
      ['At 10:30 and a:b', 'At 10\\:30 and a\\:b'],
      ['<b>not bold</b>', '\\<b>not bold\\</b>'],
      ['![an image](a.png)', '\\!\\[an image\\](a.png)'],
      ['[^1]: no footnote', '\\[^1\\]: no footnote'],
    ]) {
      test(typed, async () => {
        assert.equal(await call('open', ''), 'editor');
        await typeAtTheEnd(typed);
        assert.equal(intake(await call('value')), pageFile(exact));
      });
    }

    test('a colon right after a footnote\'s mark at a line start', async () => {
      await call('open', '[^1] x\n\n[^1]: The note.');
      await call('selectText', ' x');
      await page.keyboard.type(': two', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(intake(await call('value')), pageFile('[^1]\\: two\n\n[^1]: The note.'));
    });
  });

  describe('what is on offer', () => {
    test('## makes a heading, and # none', async () => {
      await call('open', '');
      await typeAtTheEnd('## Two');
      assert.equal(await call('value'), '## Two');
      await page.keyboard.press('Enter');
      await page.keyboard.type('### Three', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), '## Two\n\n### Three');
    });

    test('neither a key nor a line break makes what a heading cannot hold', async () => {
      await call('open', '## Two');
      await call('focusEnd');
      await page.keyboard.press('ControlOrMeta+Alt+1');
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type('x', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), '## Twox');
      await page.keyboard.press('ControlOrMeta+Alt+3');
      await call('flush');
      assert.equal(await call('value'), '### Twox');
    });

    test('backspace takes a heading to a paragraph, never to level 1', async () => {
      await call('open', '## Two');
      await call('focusParagraphStart', 0);
      await page.keyboard.press('Backspace');
      await call('flush');
      assert.equal(await call('value'), 'Two');
    });

    test('the block menu offers levels 2 to 6 and no separator, and a type\'s elements decide', async () => {
      await call('open', '');
      await typeAtTheEnd('/');
      await page.getByText('Heading 2').waitFor();
      const every = await page.locator('.milkdown-slash-menu li').allTextContents();
      assert.ok(every.some((label) => label.includes('Heading 2')), every.join());
      assert.ok(every.some((label) => label.includes('Heading 6')), every.join());
      assert.ok(every.some((label) => label.includes('Table')), every.join());
      assert.ok(!every.some((label) => /Heading 1|Divider|Image|Math|Task/.test(label)), every.join());
      await call('open', '', { elements: ['paragraph', 'list'] });
      await typeAtTheEnd('/');
      await page.getByText('Bulleted list').waitFor();
      const few = await page.locator('.milkdown-slash-menu li').allTextContents();
      assert.ok(few.some((label) => label.includes('Bulleted list')), few.join());
      assert.ok(!few.some((label) => /Heading|Quote|Code|Table/.test(label)), few.join());
    });

    test('a type that does not take an element keeps it as source, and offers no way to make one', async () => {
      const body = 'One\n\n## A heading\n\n> A quote\n\n| A |\n| --- |\n| 1 |';
      assert.equal(await call('open', body, { elements: ['paragraph'] }), 'editor');
      assert.equal(await page.locator('.kz-kept').count(), 3);
      await call('focusEnd');
      await page.keyboard.type('## x', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await page.locator('.ProseMirror h2').count(), 0);
      assert.match(await call('value'), /\\#\\# x|## x/);
      assert.equal((await call('value')).split('## A heading').length, 2);
    });

    test('text and a formatted run reach the file as the format has them', async () => {
      await call('open', '');
      await typeAtTheEnd('Plain bold plain');
      await call('selectText', 'bold');
      await page.keyboard.press('ControlOrMeta+b');
      await call('flush');
      assert.equal(intake(await call('value')), pageFile('Plain **bold** plain'));
    });

    test('superscript, subscript and a non-breaking space', async () => {
      await call('open', '');
      await typeAtTheEnd('x2 H2O');
      await call('selectText', '2');
      await call('runMark', 'konzilo_superscript');
      await call('selectText', '2', 1);
      await call('runMark', 'konzilo_subscript');
      await call('flush');
      assert.equal(intake(await call('value')), pageFile('x<sup>2</sup> H<sub>2</sub>O'));
      await call('open', 'Ten kg');
      await call('focusEnd');
      await page.keyboard.press('Control+Shift+Space');
      await page.keyboard.press('Meta+Shift+Space');
      await page.keyboard.type('x', { delay: KEY_DELAY });
      await call('flush');
      assert.match(await call('value'), /Ten kg +x/);
    });

    test('a list is tight, a quote takes a citation, and a code block has no language', async () => {
      await call('open', '');
      await typeAtTheEnd('- one');
      await page.keyboard.press('Enter');
      await page.keyboard.type('two', { delay: KEY_DELAY });
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => globalThis.fieldPage.atEmptyBlock());
      await page.keyboard.type('> Words', { delay: KEY_DELAY });
      await page.keyboard.press('Enter');
      await page.keyboard.type('Someone', { delay: KEY_DELAY });
      await call('runCommand', 'KonziloToggleCitation');
      await page.keyboard.press('Enter');
      await page.keyboard.type('After', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(intake(await call('value')), pageFile('- one\n- two\n\n> Words\n>\n> <cite>Someone</cite>\n\nAfter'));
    });

    test('a heading takes an anchor through its badge', async () => {
      await call('open', '## The start');
      await page.locator('.kz-anchor-badge').click();
      const anchor = page.locator('.kz-anchor-input');
      assert.notEqual(await anchor.evaluate((input) => getComputedStyle(input).caretColor), 'rgba(0, 0, 0, 0)', 'with a caret to write at');
      await anchor.fill('The Start');
      await anchor.press('Enter');
      assert.equal(await anchor.isVisible(), true, 'an anchor the format cannot hold is not taken');
      await anchor.fill('the-start');
      await anchor.press('Enter');
      await call('flush');
      assert.equal(intake(await call('value')), pageFile('## <a id="the-start"></a>The start'));
    });

    test('a selection brings the toolbar, with the format\'s own marks', async () => {
      await call('open', 'Some text');
      await call('selectText', 'text');
      const superscript = page.locator('.milkdown-toolbar [aria-label="Superscript"]');
      await superscript.waitFor();
      await superscript.click();
      await call('flush');
      assert.equal(await call('value'), 'Some <sup>text</sup>');
      assert.equal(await page.locator('.milkdown-toolbar [aria-label="Footnote"]').count(), 1);
      await call('open', 'Some text', { elements: ['paragraph'] });
      await call('selectText', 'text');
      await page.locator('.milkdown-toolbar [aria-label="Bold"]').waitFor();
      assert.equal(await page.locator('.milkdown-toolbar [aria-label="Footnote"]').count(), 0);
    });

    test('a table takes text through a real click, and writes it unpadded', async () => {
      await call('open', '| A | B |\n| --- | --- |\n| 1 | 2 |');
      await intoCell(page, page.locator('.ProseMirror td').last());
      await page.keyboard.type('3', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(intake(await call('value')), pageFile('| A | B |\n| --- | --- |\n| 1 | 23 |'));
    });

    test('text at a mark\'s edge keeps plain spaces, and a line break is a backslash', async () => {
      await call('open', '');
      await call('focusEnd');
      await page.keyboard.type('One ', { delay: KEY_DELAY });
      await page.keyboard.press('ControlOrMeta+b');
      await page.keyboard.type('two', { delay: KEY_DELAY });
      await page.keyboard.press('ControlOrMeta+b');
      await page.keyboard.type(' three', { delay: KEY_DELAY });
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type('four', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), 'One **two** three\\\nfour');
    });

    test('a space at a block\'s edge or beside a line break stays out of the file', async () => {
      for (const [open, keys, exact] of [
        ['', ['word '], 'word'],
        ['', [' word'], 'word'],
        ['## Head', [' '], '## Head'],
        ['', ['a ', 'Shift+Enter', ' b'], 'a \\\nb'],
        ['', ['a ', 'ControlOrMeta+b', 'b '], 'a **b**'],
      ]) {
        await call('open', open);
        await call('focusEnd');
        for (const key of keys) {
          if (/\+/.test(key)) await page.keyboard.press(key);
          else await page.keyboard.type(key, { delay: KEY_DELAY });
        }
        await call('flush');
        assert.equal(await call('value'), exact);
      }
      await call('open', '');
      await call('focusEnd');
      await page.keyboard.type('word ', { delay: KEY_DELAY });
      await call('flush');
      await page.keyboard.type('more', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), 'word more', 'and typing goes on past the space');
    });

    test('backspace takes a citation to a paragraph in its quote, in no other form', async () => {
      await call('open', '> Words\n>\n> <cite>Someone</cite>');
      await call('focusParagraphStart', 1);
      await page.keyboard.press('Backspace');
      await call('flush');
      assert.equal(await call('value'), '> Words\n>\n> Someone');
    });

    test('text typed right after Enter lands where it is typed', async () => {
      await call('open', '');
      await call('focusEnd');
      await page.keyboard.type('- one', { delay: KEY_DELAY });
      for (const word of ['two', 'three', 'four']) {
        await page.keyboard.press('Enter');
        await page.keyboard.type(word);
      }
      await call('flush');
      assert.equal(await call('value'), '- one\n- two\n- three\n- four');
    });

    test('a footnote goes in as a mark and a text, and they leave together', async () => {
      await call('open', 'One');
      await call('focusEnd');
      await call('runCommand', 'KonziloInsertFootnote');
      await page.keyboard.type('The note', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(intake(await call('value')), pageFile('One[^1]\n\n[^1]: The note'));
      await call('focusParagraphEnd', 0);
      await page.keyboard.press('Backspace');
      await call('flush');
      assert.equal(await call('value'), 'One');
    });
  });

  describe('the text box and its block handle', () => {
    // The body styles of a site in the default design, as konzilo-cms builds them for the field.
    const BODY_STYLES = { stylesheet: 'site-body.css', bodyClass: 'kz-body-text' };
    const BLOCKS = [['A paragraph', 'p'], ['## A heading', 'h2'], ['- An item', 'li'], ['> A quote', 'blockquote'], ['| A |\n| --- |\n| 1 |', 'td']];

    before(async () => {
      const { css, bodyClass } = await fieldBodyStyles(core, { name: 'astro.config.mjs', config: {}, drawn: konzilo().drawn(core) });
      assert.equal(bodyClass, BODY_STYLES.bodyClass);
      await page.route('**/site-body.css', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: css }));
    });

    // The box, its text's padding, the line of its first paragraph, and whether it scrolls within.
    const box = (within = 'body') => page.evaluate((root) => {
      const visual = document.querySelector(`${root} .kz-body-visual`);
      const text = visual.querySelector('.ProseMirror');
      const style = getComputedStyle(text);
      const { x, y, width, height } = visual.getBoundingClientRect();
      const line = Number.parseFloat(getComputedStyle(text.querySelector('p')).lineHeight);
      return { x, y, width, height, line, padding: [style.paddingLeft, style.paddingRight], scrolls: [visual, visual.firstElementChild, text].some((one) => ['auto', 'scroll'].includes(getComputedStyle(one).overflowY) && one.scrollHeight > one.clientHeight + 1) };
    }, within);

    // The handle while it shows, once it stands still beside `block`.
    const shownHandle = async (block) => {
      const handle = page.locator('.milkdown-block-handle[data-show="true"]');
      await handle.waitFor();
      await handleStill(page, block);
      return handle.boundingBox();
    };

    const level = (handle, block, name) => {
      assert.ok(handle.y < block.y + block.height && handle.y + handle.height > block.y, `${name}: the handle at ${handle.y}, its block from ${block.y} to ${block.y + block.height}`);
      assert.ok(Math.abs(handle.y - block.y) <= 16, `${name}: the handle ${handle.y - block.y} px from its block's top`);
    };

    test('holds no band for the handle, and starts at about three lines of its text, with the site\'s body styles and without', async () => {
      for (const bodyStyles of [null, BODY_STYLES]) {
        await call('open', 'A paragraph', { bodyStyles });
        const { padding, height, line, scrolls } = await box();
        assert.equal(padding[0], padding[1], `the same padding at either side, ${bodyStyles?.bodyClass}`);
        assert.ok(height >= 3 * line + 32 && height <= 4 * line + 34, `${height} px for a line of ${line} px, ${bodyStyles?.bodyClass}`);
        assert.equal(scrolls, false);
      }
    });

    test('in the structure field\'s paragraph, a box as small, with no band', async () => {
      await page.evaluate(([value, options]) => globalThis.structurePage.open(value, options), ['A paragraph', { bodyStyles: BODY_STYLES }]);
      try {
        await page.locator('.kz-tree-name', { hasText: 'A paragraph' }).click();
        await page.locator('.kz-tree-body .ProseMirror.kz-body-text').waitFor();
        const { padding, height, line } = await box('.kz-tree-body');
        assert.equal(padding[0], padding[1]);
        assert.ok(height <= 4 * line + 34, `${height} px for a line of ${line} px`);
      } finally {
        await page.evaluate(() => globalThis.structurePage.close());
      }
    });

    // A handle over a control takes the click meant for it. The column's handle may come where the
    // table's top was before the caption's control pushed the table down, and goes to where it is
    // now as the pointer moves on to another column.
    test('the controls that add a table\'s caption and its note stand clear of its column\'s handle, with the site\'s body styles and without', async () => {
      const column = page.locator('.milkdown-table-block [data-role="col-drag-handle"][data-show="true"]');
      const clear = async (when) => {
        const handle = await column.boundingBox();
        for (const name of ['Add a caption', 'Add a note']) {
          const control = await page.getByRole('button', { name }).boundingBox();
          assert.ok(control.y + control.height <= handle.y || control.y >= handle.y + handle.height, `${name}, ${when}: from ${control.y} to ${control.y + control.height}, the handle from ${handle.y} to ${handle.y + handle.height}`);
        }
      };
      for (const bodyStyles of [null, BODY_STYLES]) {
        await call('open', '| Item | Price |\n| --- | ---: |\n| Tent | 120 |', { bodyStyles });
        const cell = page.locator('.ProseMirror td').first();
        await intoCell(page, cell);
        await column.waitFor();
        await page.getByRole('button', { name: 'Add a caption' }).waitFor();
        await clear(`as it comes, ${bodyStyles?.bodyClass}`);
        await cell.hover();
        await page.locator('.ProseMirror td').last().hover();
        await drawn(page);
        await clear(`once the pointer has moved, ${bodyStyles?.bodyClass}`);
      }
    });

    test('grows with a long body rather than scrolling within it', async () => {
      const body = Array.from({ length: 40 }, (_, index) => `Paragraph ${index + 1}`).join('\n\n');
      await call('open', body, { bodyStyles: BODY_STYLES });
      const { height, line, scrolls } = await box();
      assert.ok(height > 40 * line, `${height} px for 40 lines of ${line} px`);
      assert.equal(scrolls, false);
    });

    test('the handle stands before the text, covering no letter, its top level with the block under the pointer', async () => {
      for (const [body, block] of BLOCKS) {
        await call('open', `Before\n\n${body}`);
        const target = page.locator(`.ProseMirror ${block}`).first();
        await target.hover();
        // The block at the top of the body it stands in, which for a table is Crepe's frame round it.
        const top = target.locator(TOP_BLOCK);
        const handle = await shownHandle(top);
        const place = await top.boundingBox();
        const letters = await target.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return range.getBoundingClientRect().left;
        });
        assert.ok(handle.x + handle.width <= letters, `${body}: the handle ends ${letters - handle.x - handle.width} px before the text`);
        assert.ok(handle.x >= 0, `${body}: the handle starts at ${handle.x}`);
        assert.ok(Math.abs(handle.y - place.y) <= 2, `${body}: the handle's top ${handle.y - place.y} px from its block's`);
      }
    });

    test('the handle shows for the block the cursor is in, with no pointer over the field, and goes when neither is', async () => {
      await page.mouse.move(1, 1);
      await call('open', 'One\n\nTwo\n\nThree');
      const paragraphs = page.locator('.ProseMirror > p');
      await call('focusParagraphEnd', 1);
      level(await shownHandle(paragraphs.nth(1)), await paragraphs.nth(1).boundingBox(), 'the cursor in Two');
      await page.keyboard.press('ArrowDown');
      level(await shownHandle(paragraphs.nth(2)), await paragraphs.nth(2).boundingBox(), 'the cursor in Three');
      // A key that moves nothing keeps it.
      await page.keyboard.press('Shift');
      level(await shownHandle(paragraphs.nth(2)), await paragraphs.nth(2).boundingBox(), 'after Shift');
      await page.keyboard.type('s', { delay: KEY_DELAY });
      level(await shownHandle(paragraphs.nth(2)), await paragraphs.nth(2).boundingBox(), 'after a letter typed');
      await page.evaluate(() => document.activeElement.blur());
      await page.locator('.milkdown-block-handle[data-show="false"]').waitFor();
    });

    test('a block is added from the handle the cursor brought', async () => {
      await page.mouse.move(1, 1);
      await call('open', 'One\n\nTwo');
      await call('focusParagraphEnd', 0);
      await shownHandle(page.locator('.ProseMirror > p').first());
      const add = page.locator('.milkdown-block-handle[data-show="true"] .operation-item').first();
      const { x, y, width, height } = await add.boundingBox();
      await page.mouse.click(x + width / 2, y + height / 2);
      await page.locator('.milkdown-slash-menu[data-show="true"]').waitFor({ timeout: 2000 });
      await page.keyboard.press('Escape');
      assert.deepEqual(await page.locator('.ProseMirror > p').allTextContents(), ['One', '', 'Two']);
    });

    test('a block is moved from the handle the cursor brought', async () => {
      await page.mouse.move(1, 1);
      await call('open', 'One\n\nTwo\n\nThree');
      await call('focusParagraphEnd', 0);
      await shownHandle(page.locator('.ProseMirror > p').first());
      const drag = page.locator('.milkdown-block-handle[data-show="true"] .operation-item').last();
      const from = await drag.boundingBox();
      const to = await page.locator('.ProseMirror > p', { hasText: 'Three' }).boundingBox();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + 40, to.y + to.height / 2, { steps: 8 });
      await page.mouse.move(to.x + 40, to.y + to.height, { steps: 4 });
      await page.mouse.up();
      await call('flush');
      assert.equal(await call('value'), 'Two\n\nThree\n\nOne');
      // A drag's last events come a moment after, and a person is not gone that soon.
      await page.waitForTimeout(100);
    });
  });

  describe('a link', () => {
    const editor = () => page.locator('.ProseMirror');
    const editing = () => page.locator('.milkdown-link-edit[data-show="true"]');
    const box = (name) => editing().getByRole('checkbox', { name, exact: true });

    // The tooltip of the link the text `text` is in, through its preview, as an editor opens it:
    // the preview shows while the editor has the focus.
    const editLink = async (text) => {
      await call('selectText', text);
      await editor().locator('a', { hasText: text }).first().hover();
      const preview = page.locator('.milkdown-link-preview[data-show="true"]');
      await preview.waitFor();
      await preview.locator('.link-edit-button').click();
      await editing().waitFor();
    };

    test('with a target or rel, reads as a link to edit as any other, and changes nothing', async () => {
      const body = 'Read <a href="https://example.com/guide" target="_blank" rel="noopener">the **guide**</a> first.';
      assert.equal(await call('open', body), 'editor');
      assert.equal(await editor().locator('[data-type="html"]').count(), 0, 'no tag shown as source');
      assert.equal(await editor().locator('a[href="https://example.com/guide"]').first().textContent(), 'the ');
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      await call('selectText', 'guide');
      await page.keyboard.type('book', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), 'Read <a href="https://example.com/guide" target="_blank" rel="noopener">the **book**</a> first.');
      await call('undoAll');
      assert.equal(await call('value'), body, 'an undo gives the bytes back');
    });

    test('opens in a new tab when its box is ticked, and is a Markdown link again when it is not', async () => {
      await call('open', 'Read the guide first.');
      await call('selectText', 'the guide');
      await page.locator('.milkdown-toolbar [aria-label="Link"]').click();
      await editing().locator('input.input-area').fill('https://example.com/guide');
      await box('Open in new tab').check();
      await editing().locator('.confirm').click();
      await editing().waitFor({ state: 'hidden' });
      await call('flush');
      assert.equal(await call('value'), 'Read <a href="https://example.com/guide" target="_blank">the guide</a> first.');

      await editLink('the guide');
      assert.equal(await box('Open in new tab').isChecked(), true);
      await box('Open in new tab').uncheck();
      await call('flush');
      assert.equal(await call('value'), 'Read [the guide](https://example.com/guide) first.');
    });

    test('carries nofollow, sponsored and user-generated, each once, in the format\'s order', async () => {
      await call('open', 'An [advertiser](https://example.com/).');
      await editLink('advertiser');
      await box('User-generated').check();
      await call('flush');
      assert.equal(await call('value'), 'An <a href="https://example.com/" rel="ugc">advertiser</a>.');
      await box('Sponsored').check();
      await box('Nofollow').check();
      await call('flush');
      assert.equal(await call('value'), 'An <a href="https://example.com/" rel="nofollow sponsored ugc">advertiser</a>.');
      await box('User-generated').uncheck();
      await box('Sponsored').uncheck();
      await box('Nofollow').uncheck();
      await call('flush');
      assert.equal(await call('value'), 'An [advertiser](https://example.com/).');
      assert.equal(await editing().getByRole('checkbox', { name: /noopener|noreferrer/i }).count(), 0, 'and offers neither noopener nor noreferrer');
    });

    test('keeps noopener and noreferrer when its address or its other boxes change', async () => {
      await call('open', 'A <a href="https://example.com/" target="_blank" rel="noopener noreferrer">shop</a>.');
      await editLink('shop');
      await box('Nofollow').check();
      await call('flush');
      assert.equal(await call('value'), 'A <a href="https://example.com/" target="_blank" rel="noreferrer noopener nofollow">shop</a>.');
      await editing().locator('input.input-area').fill('https://example.org/');
      await editing().locator('input.input-area').press('Enter');
      await editing().waitFor({ state: 'hidden' });
      await call('flush');
      assert.equal(await call('value'), 'A <a href="https://example.org/" target="_blank" rel="noreferrer noopener nofollow">shop</a>.');
      await editLink('shop');
      await box('Open in new tab').uncheck();
      await box('Nofollow').uncheck();
      await call('flush');
      assert.equal(await call('value'), 'A <a href="https://example.org/" rel="noreferrer noopener">shop</a>.');
    });

    test('is refused by the early check as the intake refuses it', async () => {
      for (const body of ['A <a href="https://example.com/" target="_self">shop</a>.', 'A <a href="https://example.com/" rel="external nofollow">shop</a>.', 'A <a href="https://example.com/" rel="ugc ugc">shop</a>.']) {
        const onServer = checkBody(body, handsFor(reader, { elements: everyElement.types.page.elements, forms: FORMS, formula: formulaReason }));
        assert.ok(onServer.problems.length > 0, body);
        assert.deepEqual(await call('check', body, FORMS), { written: onServer.body, reasons: onServer.problems.map(({ reason }) => british(reason)) }, body);
      }
    });

    test('from outside comes in a paste as a plain link, and copied within the field whole', async () => {
      await call('open', '');
      await call('focusEnd');
      await call('paste', { html: '<p>A <a href="https://example.com/" target="_blank" rel="noopener sponsored">shop</a>.</p>' });
      await call('flush');
      assert.equal(await call('value'), 'A [shop](https://example.com/).');
      await call('open', '');
      await call('focusEnd');
      await call('paste', { html: '<p data-pm-slice="1 1 []">A <a href="https://example.com/" target="_blank" rel="noopener sponsored">shop</a>.</p>' });
      await call('flush');
      assert.equal(await call('value'), 'A <a href="https://example.com/" target="_blank" rel="noopener sponsored">shop</a>.');
    });
  });

  describe('pasting', () => {
    test('HTML with a script, an image and an h1 is reduced', async () => {
      await call('open', '');
      await call('paste', { html: '<h1>A title</h1><p>Some <strong>bold</strong><img src="x.png" alt="y"> text<script>globalThis.pwned = true</script></p><hr><div onclick="pwned = true">More</div>' });
      await call('flush');
      assert.equal(await page.evaluate(() => globalThis.pwned), undefined);
      assert.equal(intake(await call('value')), pageFile('## A title\n\nSome **bold** text\n\nMore'));
      // The handler is only read, in a document of its own, and the policy says so.
      assert.match(seen.refused.splice(0).join(), /inline event handler/);
    });

    test('Markdown as plain text is reduced too, and nothing becomes a kept block', async () => {
      await call('open', '');
      await call('paste', { text: '# A title\n\n---\n\n![a](b.png)\n\n<div>raw</div>\n\nA paragraph' });
      await call('flush');
      assert.equal(intake(await call('value')), pageFile('## A title\n\nA paragraph'));
      assert.equal(await page.locator('.kz-kept').count(), 0);
    });

    test('a block copied within the field comes through whole', async () => {
      await call('open', 'One');
      await call('focusEnd');
      await call('paste', { html: '<div data-pm-slice="0 0 []"><div data-konzilo-kept="" data-kind="image" data-value="![a](/media/a.webp)"><pre>![a](/media/a.webp)</pre></div></div>' });
      await call('flush');
      assert.equal(await call('value'), 'One\n\n![a](/media/a.webp)');
      await call('open', 'One');
      await call('focusEnd');
      await call('paste', { html: '<div data-konzilo-kept="" data-kind="html" data-value="<div>raw</div>"><pre>raw</pre></div>' });
      await call('flush');
      assert.deepEqual(await call('changes'), [], 'from anywhere else, it is no kept block');
    });

    test('in a table\'s cell, what is pasted is one line, and the table stays as it was', async () => {
      const table = '| A | B |\n| --- | --- |\n| 1 | 2 |';
      for (const [what, exact] of [
        [{ text: 'First para\n\nSecond para' }, '2First para Second para'],
        [{ html: '<p>First <strong>bold</strong></p><p>Second</p>' }, '2First **bold** Second'],
        [{ html: '<ul><li>a</li><li>b</li></ul>' }, '2a b'],
        [{ text: 'One\\\ntwo' }, '2One two'],
        [{ text: 'word' }, '2word'],
        [{ html: '<table><tr><th>X</th><th>Y</th></tr><tr><td>Z</td><td>W</td></tr></table>' }, '2X Y Z W'],
      ]) {
        await call('open', table);
        await intoCell(page, page.locator('.ProseMirror td').last());
        await call('paste', what);
        await call('flush');
        assert.equal(intake(await call('value')), pageFile(`| A | B |\n| --- | --- |\n| 1 | ${exact} |`));
        assert.deepEqual(await call('tablesAndCells'), [1, 4]);
      }
    });

    test('a pasted numbered list starts at 1, which is all the site can publish', async () => {
      await call('open', '');
      await call('paste', { html: '<ol start="5"><li>Five</li><li>Six</li></ol>' });
      await call('flush');
      assert.equal(await call('value'), '1. Five\n2. Six');
    });

    test('what a type does not take comes as its text', async () => {
      await call('open', '', { elements: ['paragraph'] });
      await call('paste', { text: '## A title\n\n> A quote\n\n- An item' });
      await call('flush');
      assert.equal(intake(await call('value')), pageFile('A title\n\nA quote\n\nAn item'));
    });
  });

  describe('nothing writes but a real edit', () => {
    test('an empty body stays empty, also through empty paragraphs', async () => {
      await call('open', '');
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await call('flush');
      assert.deepEqual(await call('changes'), []);
    });

    test('CRLF and trailing spaces in a source file open and stay', async () => {
      const body = 'One line\\\r\nthe next  \r\n\r\n## A heading   \r\n\r\n- One  \r\n- Two\r\n';
      assert.equal(await call('open', body), 'editor');
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('value'), body);
      await typeAtTheEnd('zq');
      assert.equal(intake(await call('value')), pageFile('One line\\\nthe next\n\n## A heading\n\n- One\n- Two\n\nzq'));
    });

    test('a remount changes nothing and keeps the undo', async () => {
      const body = 'One **two**\n\n> Three';
      await call('open', body);
      await typeAtTheEnd('zq');
      await call('remount');
      assert.equal(await call('mode'), 'editor');
      assert.match(await call('value'), /zq$/);
      await call('undoAll');
      assert.equal(await call('value'), body);
      await call('remount');
      assert.deepEqual((await call('changes')).at(-1), body);
    });

    test('what it wrote itself, coming back after the next key, leaves the editor alone', async () => {
      await call('open', '', { answering: true });
      await call('focusEnd');
      await call('sameEditorAs', true);
      await page.keyboard.type('a', { delay: KEY_DELAY });
      await call('flush');
      await page.keyboard.type('b', { delay: KEY_DELAY });
      await call('answer');
      assert.equal(await call('sameEditorAs'), true, 'the editor was not opened anew');
      await page.keyboard.type('c', { delay: KEY_DELAY });
      await call('flush');
      await call('answer');
      assert.equal(await call('value'), 'abc');
      assert.equal(await call('sameEditorAs'), true);
    });

    test('what it wrote itself, coming back after the next key, leaves the Markdown alone', async () => {
      await call('open', 'x', { answering: true });
      await page.getByRole('button', { name: 'Show Markdown' }).click();
      const source = page.locator('.kz-body-source');
      await source.press('End');
      await page.keyboard.type('ab', { delay: KEY_DELAY });
      await call('answer');
      await page.keyboard.type('c', { delay: KEY_DELAY });
      assert.equal(await source.inputValue(), 'xabc');
      await call('answer');
      assert.equal(await source.inputValue(), 'xabc');
      assert.equal(await call('value'), 'xabc');
    });

    test('a value from outside, while its own are on their way back, still opens anew', async () => {
      await call('open', '', { answering: true });
      await call('focusEnd');
      await page.keyboard.type('a', { delay: KEY_DELAY });
      await call('flush');
      await call('setValue', 'From outside');
      await call('settled');
      assert.equal(await call('written'), 'From outside');
      assert.equal(await call('value'), 'From outside');
    });

    test('a value from outside opens anew, and writes nothing', async () => {
      await call('open', 'One');
      await call('setValue', 'Two');
      await call('settled');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('written'), 'Two');
    });
  });

  describe('an internal link', () => {
    // The list of titles as the service gives it (ADR 0035), on a site whose public host is
    // www.example.com (field-page/page.js).
    const GUIDE = { id: 'aaaaaaaaaaaa', type: 'article', title: 'The harbour guide', status: 'published', published: true, address: '/the-harbour-guide/', anchors: [{ anchor: 'the-quay', text: 'The quay' }, { anchor: 'the-lock', text: 'The lock' }] };
    const DRAFT = { id: 'bbbbbbbbbbbb', type: 'article', title: 'The lighthouse', status: 'draft', published: false, address: null, anchors: [] };
    const TOPIC = { id: 'dddddddddddd', taxonomy: 'topics', title: 'Harbours', published: true, address: '/topics/harbours/' };
    const TITLES = [GUIDE, DRAFT, TOPIC];

    const editor = () => page.locator('.ProseMirror');
    const editing = () => page.locator('.milkdown-link-edit[data-show="true"]');
    const address = () => editing().locator('input.input-area');
    const about = () => editing().locator('.kz-link-about');

    // The tooltip for a new link on the text `text`, from the toolbar.
    const newLink = async (text) => {
      await call('selectText', text);
      await page.locator('.milkdown-toolbar [aria-label="Link"]').click();
      await editing().waitFor();
    };
    // The tooltip of the link the text `text` is in, through its preview, as an editor opens it.
    const preview = async (text) => {
      await call('selectText', text);
      await editor().locator('a', { hasText: text }).first().hover();
      const shown = page.locator('.milkdown-link-preview[data-show="true"]');
      await shown.waitFor();
      return shown;
    };
    const editLink = async (text) => {
      await (await preview(text)).locator('.link-edit-button').click();
      await editing().waitFor();
    };
    const done = async () => {
      await address().press('Enter');
      await editing().waitFor({ state: 'hidden' });
      await call('flush');
    };

    test('is chosen by typing part of a title, a draft among them, and written by its ID', async () => {
      const body = 'Read the guide first.';
      await call('open', body, { titles: TITLES });
      await newLink('the guide');
      await address().pressSequentially('light', { delay: KEY_DELAY });
      const option = editing().getByRole('option', { name: /The lighthouse/ });
      await option.waitFor();
      assert.equal(await option.locator('.kz-link-kind').textContent(), 'Article · draft');
      await address().fill('harbour');
      assert.deepEqual(await editing().getByRole('option').locator('.kz-link-match-title').allTextContents(), ['Harbours', 'The harbour guide'], 'a term\'s page too, one whose title starts so first');
      await address().press('ArrowDown');
      await address().press('Enter');
      assert.equal(await address().inputValue(), 'konzilo:aaaaaaaaaaaa');
      assert.match(await about().textContent(), /The harbour guide.*Article · published/);
      await done();
      assert.equal(await call('value'), 'Read [the guide](konzilo:aaaaaaaaaaaa) first.');

      await editLink('the guide');
      await address().fill('lighthouse');
      await editing().getByRole('option', { name: /The lighthouse/ }).click();
      assert.match(await about().textContent(), /The lighthouse.*Until it is published, the site shows the link’s text without the link\./);
      await editing().locator('.confirm').click();
      await editing().waitFor({ state: 'hidden' });
      await call('flush');
      assert.equal(await call('value'), 'Read [the guide](konzilo:bbbbbbbbbbbb) first.');
      await call('undoAll');
      assert.equal(await call('value'), body, 'an undo gives the bytes back');
    });

    test('to a document is chosen by its title, marked as a document, with no heading, and written by its ID', async () => {
      const REPORT = { id: 'd0c000000001', kind: 'document', title: 'Annual report 2026', address: '/documents/annual-report-2026.pdf' };
      await call('open', 'Read the report first.', { titles: [...TITLES, REPORT] });
      await newLink('the report');
      await address().pressSequentially('annual', { delay: KEY_DELAY });
      const option = editing().getByRole('option', { name: /Annual report 2026/ });
      await option.waitFor();
      assert.equal(await option.locator('.kz-link-kind').textContent(), 'Document');
      await address().press('Enter');
      assert.equal(await address().inputValue(), 'konzilo:d0c000000001');
      assert.match(await about().textContent(), /^Annual report 2026Document$/, 'no state, as the post that links to it publishes it');
      assert.equal(await editing().getByRole('combobox', { name: 'Heading' }).isVisible(), false);
      await done();
      assert.equal(await call('value'), 'Read [the report](konzilo:d0c000000001) first.');
    });

    test('leads to one of the target\'s headings where one is chosen, none by default', async () => {
      await call('open', 'Read the guide first.', { titles: TITLES });
      await newLink('the guide');
      await address().fill('guide');
      await address().press('Enter');
      const heading = editing().getByRole('combobox', { name: 'Heading' });
      assert.equal(await heading.inputValue(), '', 'none by default');
      assert.deepEqual(await heading.locator('option').allTextContents(), ['None', 'The quay', 'The lock']);
      await heading.selectOption({ label: 'The lock' });
      assert.equal(await address().inputValue(), 'konzilo:aaaaaaaaaaaa#the-lock');
      await done();
      assert.equal(await call('value'), 'Read [the guide](konzilo:aaaaaaaaaaaa#the-lock) first.');

      await editLink('the guide');
      assert.equal(await heading.inputValue(), 'the-lock');
      await heading.selectOption({ label: 'None' });
      await done();
      assert.equal(await call('value'), 'Read [the guide](konzilo:aaaaaaaaaaaa) first.');
    });

    test('is what an address of the site\'s own becomes, typed, with its target\'s title shown; another site\'s stays as typed', async () => {
      await call('open', 'Read the guide first, and the other.', { titles: TITLES });
      await newLink('the guide');
      await address().fill('https://www.example.com/the-harbour-guide/#the-quay');
      assert.match(await about().textContent(), /The harbour guide/);
      await done();
      assert.equal(await call('value'), 'Read [the guide](konzilo:aaaaaaaaaaaa#the-quay) first, and the other.');
      await newLink('the other');
      await address().fill('https://example.org/the-harbour-guide/');
      assert.equal(await about().isVisible(), false);
      await done();
      assert.equal(await call('value'), 'Read [the guide](konzilo:aaaaaaaaaaaa#the-quay) first, and [the other](https://example.org/the-harbour-guide/).');
    });

    test('is what each address of the site\'s own in a pasted passage becomes, and another site\'s stays', async () => {
      await call('open', '', { titles: TITLES });
      await call('focusEnd');
      await call('paste', { text: 'See [one](/the-harbour-guide/), [two](https://www.example.com/topics/harbours/) and [three](https://example.org/the-harbour-guide/).' });
      await call('flush');
      assert.equal(await call('value'), 'See [one](konzilo:aaaaaaaaaaaa), [two](konzilo:dddddddddddd) and [three](https://example.org/the-harbour-guide/).');
      await call('open', '', { titles: TITLES });
      await call('focusEnd');
      await call('paste', { html: '<p>See <a href="https://www.example.com/the-harbour-guide/#the-lock">one</a> and <a href="/somewhere/">two</a>.</p>' });
      await call('flush');
      assert.equal(await call('value'), 'See [one](konzilo:aaaaaaaaaaaa#the-lock) and [two](/somewhere/).');
    });

    test('opens unchanged, and its preview says what it leads to, whether that is published, and when it is gone', async () => {
      const body = 'A [guide](konzilo:aaaaaaaaaaaa#the-quay), a [draft](konzilo:bbbbbbbbbbbb) and a [ghost](konzilo:999999999999).';
      assert.equal(await call('open', body, { titles: TITLES }), 'editor');
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      // Once the preview shows the link's own address.
      const told = async (text, href) => {
        const shown = await preview(text);
        await shown.locator('.link-display', { hasText: href }).waitFor();
        return shown.locator('.kz-link-about').textContent();
      };
      assert.match(await told('guide', 'konzilo:aaaaaaaaaaaa#the-quay'), /^The harbour guideArticle · published$/);
      assert.match(await told('draft', 'konzilo:bbbbbbbbbbbb'), /^The lighthouseArticle · draftUntil it is published, the site shows the link’s text without the link\.$/);
      assert.match(await told('ghost', 'konzilo:999999999999'), /999999999999, which is no longer there/);
      await editLink('ghost');
      assert.match(await about().textContent(), /999999999999, which is no longer there/);
    });

    test('copied within the field keeps its internal address', async () => {
      await call('open', 'A [guide](konzilo:aaaaaaaaaaaa).', { titles: TITLES });
      await call('selectText', 'guide');
      const { html } = await call('copy');
      assert.match(html, /href="konzilo:aaaaaaaaaaaa"/);
      await call('open', '', { titles: TITLES });
      await call('focusEnd');
      await call('paste', { html });
      await call('flush');
      assert.equal(await call('value'), '[guide](konzilo:aaaaaaaaaaaa)');
    });

    test('opens in a new tab when its box is ticked, as any link does', async () => {
      await call('open', 'Read the guide first.', { titles: TITLES });
      await newLink('the guide');
      await address().pressSequentially('harbour guide', { delay: KEY_DELAY });
      await editing().getByRole('option', { name: /The harbour guide/ }).click();
      await editing().getByRole('checkbox', { name: 'Open in new tab', exact: true }).check();
      await done();
      assert.equal(await call('value'), 'Read <a href="konzilo:aaaaaaaaaaaa" target="_blank">the guide</a> first.');

      await editLink('the guide');
      assert.match(await about().textContent(), /The harbour guide/);
      await editing().getByRole('checkbox', { name: 'Nofollow', exact: true }).check();
      await editing().getByRole('checkbox', { name: 'Open in new tab', exact: true }).uncheck();
      await call('flush');
      assert.equal(await call('value'), 'Read <a href="konzilo:aaaaaaaaaaaa" rel="nofollow">the guide</a> first.');
    });

    test('searches with words that hold a colon or a dot, and takes one confirmed with no title chosen as an address', async () => {
      const titles = [...TITLES, { ...GUIDE, id: 'cccccccccccc', title: 'Sveltia: a guide to Node.js', address: '/sveltia/', anchors: [] }];
      await call('open', 'Read the guide first.', { titles });
      await newLink('the guide');
      for (const words of ['Sveltia: a', 'Node.js']) {
        await address().fill(words);
        await editing().getByRole('option', { name: /Sveltia: a guide to Node\.js/ }).waitFor();
      }
      await address().fill('example.com');
      await editing().getByText('No post, term page or document is called that.').waitFor();
      await done();
      assert.equal(await call('value'), 'Read [the guide](example.com) first.');
    });

    test('takes Escape a step at a time: the titles found, then the tooltip, and from a box back to the address', async () => {
      await call('open', 'Read the guide first.', { titles: TITLES });
      await newLink('the guide');
      await address().pressSequentially('harbour', { delay: KEY_DELAY });
      const matches = editing().getByRole('listbox');
      await matches.waitFor();
      await address().press('Escape');
      await matches.waitFor({ state: 'hidden' });
      assert.equal(await editing().isVisible(), true, 'the tooltip stays');
      const box = editing().getByRole('checkbox', { name: 'Nofollow', exact: true });
      await box.focus();
      await page.keyboard.press('Escape');
      assert.equal(await address().evaluate((input) => input === document.activeElement), true, 'back to the address');
      assert.equal(await editing().isVisible(), true);
      await page.keyboard.press('Escape');
      await editing().waitFor({ state: 'hidden' });
      await call('flush');
      assert.equal(await call('value'), 'Read the guide first.');
    });

    test('says so where the list of titles cannot be fetched, and an address can still be typed', async () => {
      await call('open', 'Read the guide first.', { titles: false });
      await newLink('the guide');
      await address().fill('harbour');
      await editing().getByText('The list of titles could not be fetched, so a link can only be typed as an address.').waitFor();
      await address().fill('https://example.com/guide');
      await done();
      assert.equal(await call('value'), 'Read [the guide](https://example.com/guide) first.');
    });
  });

  describe('the way out', () => {
    test('a toggle shows the Markdown, which an edit there changes, and goes back', async () => {
      await call('open', 'One **two**');
      await page.getByRole('button', { name: 'Show Markdown' }).click();
      const source = page.locator('.kz-body-source');
      assert.equal(await source.inputValue(), 'One **two**');
      assert.deepEqual(await call('changes'), []);
      await source.press('End');
      await page.keyboard.type(' three', { delay: KEY_DELAY });
      assert.equal(await call('value'), 'One **two** three');
      await page.getByRole('button', { name: 'Show the editor' }).click();
      await call('settled');
      assert.equal(await call('mode'), 'editor');
      assert.equal(await page.locator('.ProseMirror strong').textContent(), 'two');
      assert.equal((await call('changes')).at(-1), 'One **two** three');
    });

    test('a value the writer would change opens as Markdown and says why', async () => {
      const body = 'The<del> struck</del> space';
      assert.equal(await call('open', body), 'markdown');
      assert.equal(await page.locator('.kz-body-source').inputValue(), body);
      assert.match((await call('notes')).join(), /would change a paragraph \(block 1\)/);
      assert.deepEqual(await call('changes'), []);
    });

    test('says so in the interface language, in Swedish in an English browser, and in English in a Swedish one', async () => {
      const body = 'The<del> struck</del> space';
      const opened = async (browser, language) => {
        const { page: one, context } = await site.newPage({ language: browser });
        try {
          assert.equal(await one.evaluate(([value, options]) => globalThis.fieldPage.open(value, options), [body, { language }]), 'markdown');
          return { notes: (await one.evaluate(() => globalThis.fieldPage.notes())).join(), toggle: await one.locator('.kz-body-toggle').textContent() };
        } finally {
          await context.close();
        }
      };
      const swedish = await opened('en-GB', 'sv');
      assert.match(swedish.notes, /skulle ändra ett stycke \(block 1\)/);
      assert.equal(swedish.toggle, 'Visa redigeraren');
      const english = await opened('sv-SE', 'en');
      assert.match(english.notes, /would change a paragraph \(block 1\)/);
      assert.equal(english.toggle, 'Show the editor');
    });

    test('later elements stay as they are, as kept blocks, around an edit', async () => {
      const body = 'First\n\n![One](/media/a.webp)\n![Two](/media/b.webp)\n\nhttps://vimeo.com/76979871\n\n::form{name="contact"}\n\n::consent-objection\n\n<table>\n<caption>A caption</caption>\n<thead>\n<tr><th>A</th></tr>\n</thead>\n</table>\n\n:::unknown\nInside\n\nmore\n:::\n\nLast';
      assert.equal(await call('open', body), 'editor');
      assert.equal(await page.locator('.kz-kept').count(), 2, 'the structured table and the unknown container');
      await typeAtTheEnd(' zq');
      assert.equal(await call('value'), `${body} zq`);
    });

    test('a container without a closing fence stays source to the end, as the reader reads it', async () => {
      const body = 'First\n\n:::note\nNever closed\n\nThe rest';
      assert.equal(await call('open', body), 'editor', (await call('notes')).join(' '));
      assert.equal(await page.locator('.kz-kept').count(), 1);
      await call('poke');
      assert.deepEqual(await call('changes'), []);
    });

    test('a later element inside another opens as Markdown, unchanged', async () => {
      const body = '- An item with ![an image](/media/a.webp) in it';
      await call('open', body);
      assert.equal(await call('value'), body);
      assert.deepEqual(await call('changes'), []);
    });
  });

  describe('an image', () => {
    const BARN = '![A red barn](/media/barn.webp)';
    const LIBRARY = { entries: [{ src: '/media/lantern.webp', alt: 'A lantern at dusk', caption: 'The quay' }, { src: '/media/no-picture.webp', alt: 'A lake', caption: '' }] };
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==', 'base64');
    const chooser = () => page.getByRole('dialog', { name: 'Choose an image' });
    const editing = () => page.getByRole('dialog', { name: 'Edit the image' });
    const altField = () => editing().getByRole('textbox', { name: 'Alt text' });
    const startEditing = async (index = 0) => {
      await page.getByRole('button', { name: 'Edit the image' }).nth(index).click();
      await editing().waitFor();
    };
    const done = async () => {
      await editing().getByRole('button', { name: 'Done' }).click();
      await editing().waitFor({ state: 'detached' });
    };
    const setAlt = async (alt, index = 0) => {
      await startEditing(index);
      await altField().fill(alt);
      await done();
    };
    const altIs = async (index = 0) => (await call('images'))[index].alt;
    const TRANSPARENT = 'rgba(0, 0, 0, 0)';
    const openMenu = async () => {
      await call('focusEnd');
      if (!(await call('atEmptyBlock'))) await page.keyboard.press('Enter');
      await page.keyboard.type('/image', { delay: KEY_DELAY });
      // The menu narrows a moment after the keys, and Enter takes the row it marks.
      await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Image' }).waitFor();
      await page.keyboard.press('Enter');
      await chooser().waitFor();
    };

    test('opens as a picture with its texts, and changes nothing', async () => {
      const body = `${BARN}\\\nThe barn _in 1920_`;
      assert.equal(await call('open', body, { library: LIBRARY }), 'editor', (await call('notes')).join(' '));
      assert.deepEqual(await call('images'), [{ src: '/media/barn.webp', alt: 'A red barn', caption: 'The barn in 1920' }]);
      assert.equal(await page.locator('.kz-kept').count(), 0);
      assert.equal(await page.locator('.kz-image input').count(), 0, 'no field stands in the flow');
      assert.equal(await page.locator('.kz-image-picture img').getAttribute('alt'), 'A red barn');
      assert.equal(await page.locator('.kz-image-caption em').textContent(), 'in 1920');
      await page.locator('.kz-image-picture[data-state="shown"] img').waitFor();
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('value'), body);
    });

    test('shows that it has no picture to show, and goes on', async () => {
      assert.equal(await call('open', '![A lake](/media/no-picture.webp)', { library: LIBRARY }), 'editor');
      await page.locator('.kz-image-picture[data-state="none"]').waitFor();
      assert.equal(await page.locator('.kz-image-words').textContent(), 'A lake', 'and says what it would have shown');
      assert.equal(await call('open', BARN), 'editor', 'and with no library at all');
      await page.locator('.kz-image-picture[data-state="none"]').waitFor();
      assert.equal(await page.locator('.kz-image-words').textContent(), 'A red barn');
    });

    test('has its alt text in a dialog from a button on the picture, with a caret to write at', async () => {
      await call('open', BARN, { library: LIBRARY });
      await page.locator('.kz-image-picture[data-state="shown"] img').waitFor();
      await startEditing();
      assert.equal(await editing().locator('img').evaluate((image) => image.decode().then(() => image.naturalWidth > 0)), true, 'with the picture to describe');
      assert.equal(await altField().inputValue(), 'A red barn');
      assert.equal(await altField().evaluate((input) => document.activeElement === input), true);
      assert.notEqual(await altField().evaluate((input) => getComputedStyle(input).caretColor), TRANSPARENT);
      await page.keyboard.press('End');
      await page.keyboard.type(' at dusk', { delay: KEY_DELAY });
      assert.equal(await altIs(), 'A red barn', 'nothing changes before it is done');
      await done();
      await call('flush');
      assert.equal(await call('value'), '![A red barn at dusk](/media/barn.webp)');
      assert.equal(await page.locator('.kz-image-picture img').getAttribute('alt'), 'A red barn at dusk');
    });

    test('takes Enter in the dialog as done, and the whole change as one undo', async () => {
      await call('open', BARN);
      await startEditing();
      await altField().fill('  A barn in the snow ');
      await altField().press('Enter');
      await editing().waitFor({ state: 'detached' });
      await call('flush');
      assert.equal(await call('value'), '![A barn in the snow](/media/barn.webp)', 'without the spaces at its edges');
      await call('undoAll');
      assert.equal(await call('value'), BARN);
    });

    test('changes nothing when the dialog is left, whichever way', async () => {
      await call('open', BARN);
      for (const leave of [() => page.keyboard.press('Escape'), () => editing().getByRole('button', { name: 'Cancel' }).click()]) {
        await startEditing();
        await altField().fill('Something else');
        await leave();
        await editing().waitFor({ state: 'detached' });
        assert.equal(await altIs(), 'A red barn');
      }
      await startEditing();
      await done();
      await call('poke');
      assert.deepEqual(await call('changes'), [], 'and done with nothing changed is no change');
      assert.equal(await call('value'), BARN);
    });

    test('goes back to writing where the cursor was when the dialog closes', async () => {
      await call('open', `Before\n\n${BARN}`);
      await call('focusEnd');
      await page.keyboard.type('Written', { delay: KEY_DELAY });
      await setAlt('Another barn');
      await page.keyboard.type(' on', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), 'Before\n\n![Another barn](/media/barn.webp)\n\nWritten on');
    });

    test('in the dialog, takes no blank alt text', async () => {
      await call('open', BARN);
      await startEditing();
      await altField().fill('   ');
      await editing().getByRole('button', { name: 'Done' }).click();
      await editing().getByRole('alert').waitFor();
      assert.match(await editing().getByRole('alert').textContent(), /Describe the image/);
      assert.equal(await altField().getAttribute('aria-invalid'), 'true');
      assert.equal(await altField().evaluate((input) => document.activeElement === input), true);
      await altField().fill('A barn');
      await done();
      assert.equal(await altIs(), 'A barn');
    });

    test('comes out only when asked twice, and back with undo', async () => {
      const body = `One\n\n${BARN}\n\nTwo`;
      await call('open', body);
      await startEditing();
      await altField().fill('Typed before thinking again');
      await editing().getByRole('button', { name: 'Remove the image' }).click();
      const keep = editing().getByRole('button', { name: 'Keep the image' });
      await keep.waitFor();
      assert.match(await editing().textContent(), /Remove this image from the text\?/);
      assert.match(await editing().textContent(), /image library stays as it is/);
      assert.equal(await keep.evaluate((element) => document.activeElement === element), true, 'with the safe answer in hand');
      assert.equal((await call('images')).length, 1, 'still there');

      await keep.click();
      assert.equal(await altField().inputValue(), 'Typed before thinking again', 'back with what was typed');
      await editing().getByRole('button', { name: 'Remove the image' }).click();
      await page.keyboard.press('Escape');
      await altField().waitFor();
      assert.equal(await editing().isVisible(), true, 'Escape takes one step back');
      assert.equal(await altField().inputValue(), 'Typed before thinking again');

      await editing().getByRole('button', { name: 'Remove the image' }).click();
      await editing().getByRole('button', { name: 'Remove', exact: true }).click();
      await editing().waitFor({ state: 'detached' });
      await call('flush');
      assert.equal(await call('value'), 'One\n\nTwo');
      await call('undoAll');
      assert.equal(await call('value'), body);
    });

    test('takes a change to its caption, with what a caption may hold', async () => {
      await call('open', BARN);
      await call('focusCaption');
      await page.keyboard.type('The barn', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), `${BARN}\\\nThe barn`);
      await call('selectText', 'barn');
      for (const mark of ['strong', 'emphasis', 'inlineCode', 'konzilo_superscript', 'konzilo_subscript']) {
        await call('runMark', mark);
        await call('runMark', mark);
      }
      await call('runMark', 'emphasis');
      await call('flush');
      assert.equal(await call('value'), `${BARN}\\\nThe _barn_`);
      assert.deepEqual((await call('check', await call('value'), FORMS)).reasons, []);
    });

    test('has one line of caption: Enter leaves it, and a line break is none of its', async () => {
      await call('open', `${BARN}\\\nOne`);
      await call('focusCaption');
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type('X', { delay: KEY_DELAY });
      await page.keyboard.press('Enter');
      await page.keyboard.type('After', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), `${BARN}\\\nOneX\n\nAfter`);
    });

    test('stays an image whatever is typed or pressed in its caption', async () => {
      for (const typed of ['## ', '- ', '> ', '1. ', '``` ', '| a |']) {
        await call('open', BARN);
        await call('focusCaption');
        await page.keyboard.type(typed, { delay: KEY_DELAY });
        assert.deepEqual((await call('topBlocks')).slice(0, 1), ['konzilo_image'], typed);
      }
      for (const key of ['Control+Alt+2', 'Control+Alt+0', 'Control+Alt+c', 'Meta+Alt+2', 'Meta+Alt+0', 'Meta+Alt+c']) {
        await call('open', BARN);
        await call('focusCaption');
        await page.keyboard.press(key);
        assert.deepEqual((await call('topBlocks')).slice(0, 1), ['konzilo_image'], key);
      }
    });

    test('stays an image when a selection that takes it in is made a heading', async () => {
      const body = `One\n\n${BARN}\\\nIts caption\n\nTwo`;
      await call('open', body);
      await call('selectAll');
      for (const key of ['Control+Alt+2', 'Meta+Alt+2', 'Control+Alt+c', 'Meta+Alt+c']) await page.keyboard.press(key);
      await call('flush');
      assert.ok((await call('topBlocks')).includes('konzilo_image'));
      assert.equal((await call('images'))[0].caption, 'Its caption');
    });

    test('opens no block menu in its caption', async () => {
      await call('open', BARN, { library: LIBRARY });
      await call('focusCaption');
      await page.keyboard.type('/im', { delay: KEY_DELAY });
      await page.waitForFunction(() => globalThis.fieldPage.images()[0]?.caption === '/im');
      // The block menu looks at what was typed 20 ms after the last change, by a timer of its own
      // that the page tells nothing of: a menu that would open has opened five times over by then.
      await page.waitForTimeout(100);
      assert.equal(await page.locator('.milkdown-slash-menu[data-show="true"]').count(), 0);
    });

    test('writes what would read as something else so that it reads back the same', async () => {
      for (const alt of ['A *starred* [boxed] barn_ish & `ticks` \\ <b>x</b> &copy; 1 ~ 2 ~~old~~', 'At 10:30 :smile: ::x', 'www.example.com or https://example.com', '![inner](x)']) {
        await call('open', BARN);
        await setAlt(alt);
        await call('flush');
        const value = await call('value');
        const read = await call('check', value, FORMS);
        assert.deepEqual(read.reasons, [], `${alt}: ${value}`);
        await call('open', value);
        assert.equal(await altIs(), alt, value);
      }
      for (const caption of ['# not a heading', '- not an item', '> not a quote', '2024. A year', '![not](an-image.webp)', 'www.example.com, https://example.com and a@example.com', '10:30', '2 * 3 _ 4 ` 5', '::x', '<b>x</b>', '[a](b)']) {
        await call('open', BARN);
        await call('focusCaption');
        await page.keyboard.type(caption, { delay: 5 });
        await call('flush');
        const value = await call('value');
        const read = await call('check', value, FORMS);
        assert.deepEqual(read.reasons, [], `${caption}: ${value}`);
        assert.equal(await call('open', value), 'editor', `${caption}: ${value}`);
        assert.deepEqual(await call('images'), [{ src: '/media/barn.webp', alt: 'A red barn', caption }], value);
      }
    });

    test('has a caption of spaces as no caption', async () => {
      await call('open', BARN);
      await call('focusCaption');
      await page.keyboard.type('   ', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('written'), BARN);
    });

    test('without alt text, says so on the picture, and is refused at Save by the field and the intake alike', async () => {
      const bare = '![](/media/barn.webp)';
      assert.equal(await call('open', bare), 'editor');
      const missing = page.locator('.kz-image-words[data-missing]');
      assert.equal(await missing.textContent(), 'No alt text yet');
      assert.equal(await call('value'), bare);
      assert.match((await call('check', bare, FORMS)).reasons.join(), /without alt text/);
      await setAlt('A red barn');
      assert.equal(await missing.count(), 0);
      await call('flush');
      assert.equal(await call('value'), BARN);
    });

    test('keeps what is no image the field can hold as source, for the check to speak of', async () => {
      for (const [body, why] of [['![A](/media/a.webp "A title")', /title/], ['![A](/media/a.webp)\\\nWith [a link](/x/)', /./], ['![A](/media/a.webp)\nOn the next line', /./], ['Text with ![A](/media/a.webp) in it', /alone/], ['![A](/media/a.webp)\\\nOne\\\nTwo', /./]]) {
        assert.equal(await call('open', body), 'editor', body);
        assert.equal(await page.locator('.kz-kept').count(), 1, body);
        assert.deepEqual(await call('images'), [], body);
        assert.equal(await call('value'), body);
        assert.match((await call('check', body, FORMS)).reasons.join(), why, body);
      }
    });

    test('where a type does not take images, stays source and is not on offer', async () => {
      assert.equal(await call('open', `One\n\n${BARN}`, { elements: ['paragraph', 'code'], library: LIBRARY }), 'editor');
      assert.equal(await page.locator('.kz-kept').count(), 1);
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li').first().waitFor();
      const offered = await page.locator('.milkdown-slash-menu li').allTextContents();
      assert.ok(!offered.some((label) => label.includes('Image')), offered.join());
    });

    test('is not on offer without a library', async () => {
      await call('open', 'One');
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li').first().waitFor();
      const offered = await page.locator('.milkdown-slash-menu li').allTextContents();
      assert.ok(!offered.some((label) => label.includes('Image')), offered.join());
    });

    test('moves with the block handle, whole', async () => {
      await call('open', `${BARN}\\\nIts caption\n\nThe paragraph`);
      await page.locator('.kz-image-picture').hover();
      const handle = page.locator('.milkdown-block-handle[data-show="true"] .operation-item').last();
      await handle.waitFor();
      const from = await handle.boundingBox();
      const to = await page.locator('.ProseMirror p', { hasText: 'The paragraph' }).boundingBox();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + 40, to.y + to.height / 2, { steps: 8 });
      await page.mouse.move(to.x + 40, to.y + to.height, { steps: 4 });
      await page.mouse.up();
      await call('flush');
      assert.equal(await call('value'), `The paragraph\n\n${BARN}\\\nIts caption`);
      // A drag's last events come a moment after, and a person is not gone that soon.
      await page.waitForTimeout(100);
    });

    test('from outside does not come along in a paste, and in its own field it does', async () => {
      await call('open', 'One');
      await call('focusEnd');
      await call('paste', { html: '<figure data-konzilo-image data-src="https://elsewhere.example/a.png" data-alt="Forged"><figcaption>Forged</figcaption></figure>' });
      assert.deepEqual(await call('images'), []);
      await call('open', 'One');
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await call('paste', { html: '<div data-pm-slice="0 0 []"><figure data-konzilo-image data-src="/media/a.webp" data-alt="Mine"><figcaption>Its text</figcaption></figure></div>' });
      assert.deepEqual(await call('images'), [{ src: '/media/a.webp', alt: 'Mine', caption: 'Its text' }]);
    });

    test('keeps its caption to one line of what it takes when something is pasted there', async () => {
      await call('open', BARN);
      await call('focusCaption');
      await call('paste', { text: '# Head\n\nA [link](/x/) and **bold**\n\n- item' });
      await call('flush');
      assert.deepEqual(await call('topBlocks').then((blocks) => blocks.slice(0, 1)), ['konzilo_image']);
      assert.equal(await page.locator('.kz-image-caption a').count(), 0);
      assert.equal(await page.locator('.kz-image-caption strong').textContent(), 'bold');
      assert.equal((await call('check', await call('value'), FORMS)).reasons.length, 0);
      await call('open', BARN);
      await call('focusCaption');
      await call('paste', { html: '<p>Some <a href="https://example.com/">linked</a> <em>text</em></p><p>And more</p>' });
      assert.equal(await page.locator('.kz-image-caption a').count(), 0);
      assert.equal((await call('images'))[0].caption, 'Some linked text And more');
    });

    describe('from the library, with /image', () => {
      test('lists it, and copies the choice\'s texts in, in place of what was typed', async () => {
        const held = LIBRARY.entries.map((entry) => ({ ...entry }));
        await call('open', 'One', { library: { entries: held } });
        await openMenu();
        const items = chooser().locator('.kz-chooser-item');
        await items.first().waitFor();
        assert.deepEqual(await items.allTextContents(), ['A lantern at dusk', 'A lake']);
        await chooser().getByRole('button', { name: 'A lantern at dusk' }).click();
        await chooser().waitFor({ state: 'detached' });
        assert.deepEqual(await call('images'), [{ src: '/media/lantern.webp', alt: 'A lantern at dusk', caption: 'The quay' }]);
        await page.keyboard.type('Then more', { delay: KEY_DELAY });
        await call('flush');
        assert.equal(await call('value'), 'One\n\n![A lantern at dusk](/media/lantern.webp)\\\nThe quay\n\nThen more');
      });

      test('leaves the choice\'s texts free to change in the post', async () => {
        await call('open', '', { library: LIBRARY });
        await openMenu();
        await chooser().getByRole('button', { name: 'A lantern at dusk' }).click();
        await setAlt('The lantern, closer');
        await call('flush');
        assert.equal(await call('value'), '![The lantern, closer](/media/lantern.webp)\\\nThe quay');
      });

      test('finds by alt text and caption, and says when nothing matches', async () => {
        await call('open', '', { library: LIBRARY });
        await openMenu();
        const search = chooser().getByRole('searchbox');
        const visible = () => chooser().locator('.kz-chooser-item:visible span').allTextContents();
        await chooser().locator('.kz-chooser-item').first().waitFor();
        await search.fill('QUAY');
        assert.deepEqual(await visible(), ['A lantern at dusk']);
        await search.fill('lake');
        assert.deepEqual(await visible(), ['A lake']);
        await search.fill('nothing like it');
        assert.deepEqual(await visible(), []);
        await chooser().getByText('No image in the library matches.').waitFor();
        await page.keyboard.press('Escape');
      });

      test('says of an image too large to show that it is, in the picture\'s place, and lets it be chosen', async () => {
        const entries = [...LIBRARY.entries, { src: '/media/too-large.png', alt: 'A map of the coast', caption: '' }];
        await call('open', '', { library: { entries } });
        await openMenu();
        const map = chooser().locator('.kz-chooser-item', { hasText: 'A map of the coast' });
        await map.getByText('Too large to show here').waitFor();
        assert.equal(await map.locator('img').count(), 0);
        assert.equal(await chooser().getByText('Too large to show here').count(), 1, 'and of no other, one without a picture among them');
        const [sign, picture] = [await map.locator('span').first().boundingBox(), await chooser().getByRole('button', { name: 'A lantern at dusk' }).locator('img').boundingBox()];
        assert.deepEqual([sign.width, sign.height], [picture.width, picture.height], 'as large as a picture');
        await map.click();
        await chooser().waitFor({ state: 'detached' });
        assert.deepEqual(await call('images'), [{ src: '/media/too-large.png', alt: 'A map of the coast', caption: '' }]);
      });

      test('at Escape, or Close, puts nothing in, and the field writes nothing', async () => {
        await call('open', 'One', { library: LIBRARY });
        await openMenu();
        await page.keyboard.press('Escape');
        await chooser().waitFor({ state: 'detached' });
        await openMenu();
        await chooser().getByRole('button', { name: 'Close' }).click();
        await chooser().waitFor({ state: 'detached' });
        await call('flush');
        assert.deepEqual(await call('images'), []);
        assert.equal(await call('value'), 'One');
      });

      test('says so when the library is empty, or cannot be read, and can try again', async () => {
        await call('open', '', { library: { entries: [] } });
        await openMenu();
        await chooser().getByText('The library holds no images yet.').waitFor();
        await page.keyboard.press('Escape');
        await call('open', '', { library: { entries: LIBRARY.entries, throwing: { list: true } } });
        await openMenu();
        await chooser().getByText('The library could not be read just now.').waitFor();
        await call('stopThrowing');
        await chooser().getByRole('button', { name: 'Try again' }).click();
        await chooser().getByRole('button', { name: 'A lake' }).waitFor();
        await page.keyboard.press('Escape');
      });

      test('after a block with something in it, goes after that block', async () => {
        await call('open', '> A quote', { library: LIBRARY });
        await call('focusEnd');
        await page.keyboard.press('Enter');
        await page.keyboard.type('/image', { delay: KEY_DELAY });
        await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Image' }).waitFor();
        await page.keyboard.press('Enter');
        await chooser().getByRole('button', { name: 'A lake' }).click();
        await call('flush');
        const value = await call('value');
        assert.equal((await call('check', value, FORMS)).reasons.length, 0, value);
        assert.ok(value.includes('![A lake](/media/no-picture.webp)'), value);
        assert.deepEqual(await call('topBlocks').then((blocks) => blocks.includes('konzilo_image')), true);
      });
    });

    describe('with a display width', () => {
      const FLOW = '![A flow](/media/flow.webp "width=632")\\\nThe flow\n\n![One](/media/one.webp "width=300")\n![Two](/media/two.webp)';

      test('keeps it, alone and in a gallery, through an edit', async () => {
        await call('open', FLOW);
        assert.deepEqual(await call('images'), [
          { src: '/media/flow.webp', alt: 'A flow', caption: 'The flow', width: 632 },
          { src: '/media/one.webp', alt: 'One', caption: '', width: 300 },
          { src: '/media/two.webp', alt: 'Two', caption: '' },
        ]);
        await setAlt('A flow of work');
        await call('flush');
        assert.equal(await call('value'), FLOW.replace('[A flow]', '[A flow of work]'));
      });

      test('copies it from the library with the image', async () => {
        await call('open', '', { library: { entries: [{ src: '/media/flow.webp', alt: 'A flow', caption: '', displayWidth: 632 }] } });
        await openMenu();
        await chooser().getByRole('button', { name: 'A flow' }).click();
        await chooser().waitFor({ state: 'detached' });
        await call('flush');
        assert.equal(await call('value'), '![A flow](/media/flow.webp "width=632")');
      });

      test('keeps what is no display width as source, for the check to speak of', async () => {
        await call('open', '![A flow](/media/flow.webp "width=wide")');
        assert.deepEqual(await call('images'), []);
        assert.equal(await call('value'), '![A flow](/media/flow.webp "width=wide")');
      });
    });

    describe('uploaded in the chooser', () => {
      const upload = async (file = { name: 'A new one.png', mimeType: 'image/png', buffer: PNG }) => {
        await chooser().getByRole('button', { name: 'Upload a new image' }).click();
        await chooser().locator('input[type=file]').setInputFiles(file);
      };

      test('joins the library and becomes the choice, with the texts given', async () => {
        await call('open', '', { library: LIBRARY });
        await openMenu();
        await upload();
        await chooser().getByRole('textbox', { name: 'Alt text' }).fill(' A new one ');
        await chooser().getByRole('textbox', { name: 'Caption' }).fill(' Its caption ');
        await chooser().getByRole('button', { name: 'Upload and use' }).click();
        await chooser().waitFor({ state: 'detached' });
        // Converted before it is sent, a PNG losslessly unless the editor says otherwise.
        assert.deepEqual(await call('added'), [{ name: 'A new one.webp', type: 'image/webp', alt: ' A new one ', caption: ' Its caption ', lossless: true }]);
        assert.deepEqual(await call('images'), [{ src: '/media/A new one.webp', alt: 'A new one', caption: 'Its caption' }]);
      });

      test('fills in the display width of a file named @2x, which the keyboard changes, and uploads the image with it', async () => {
        const figure = await sharp({ create: { width: 1264, height: 800, channels: 3, background: '#fafafa' } }).png().toBuffer();
        const width = () => chooser().getByRole('group', { name: 'Display width' });
        const pixels = () => width().getByRole('spinbutton', { name: 'Display width in pixels' });
        await call('open', '', { library: LIBRARY });
        await openMenu();
        await upload({ name: 'figure@2x.png', mimeType: 'image/png', buffer: figure });
        await page.waitForFunction(() => document.querySelector('.kz-display-width-pixels')?.value === '632');
        assert.equal(await width().getByRole('radio', { name: 'At most' }).isChecked(), true);
        assert.match(await pixels().getAttribute('aria-describedby'), /./, 'with what it does, for a screen reader');
        await pixels().focus();
        await page.keyboard.press('ArrowUp');
        assert.equal(await pixels().inputValue(), '633');
        await chooser().getByRole('textbox', { name: 'Alt text' }).fill('A flow');
        await chooser().getByRole('button', { name: 'Upload and use' }).click();
        await chooser().waitFor({ state: 'detached', timeout: 60_000 });
        assert.deepEqual((await call('added')).map(({ name, displayWidth }) => [name, displayWidth]), [['figure@2x.webp', 633]]);
        assert.deepEqual(await call('images'), [{ src: '/media/figure@2x.webp', alt: 'A flow', caption: '', width: 633 }]);
      });

      test('fills the column for a file named otherwise, and back again by the keyboard', async () => {
        const figure = await sharp({ create: { width: 1264, height: 800, channels: 3, background: '#fafafa' } }).png().toBuffer();
        const width = () => chooser().getByRole('group', { name: 'Display width' });
        await call('open', '', { library: LIBRARY });
        await openMenu();
        await upload({ name: 'figure@2x.png', mimeType: 'image/png', buffer: figure });
        await page.waitForFunction(() => document.querySelector('.kz-display-width-pixels')?.value === '632');
        await chooser().locator('input[type=file]').setInputFiles({ name: 'figure.png', mimeType: 'image/png', buffer: figure });
        await page.waitForFunction(() => document.querySelector('.kz-display-width input[type=radio]')?.checked);
        assert.equal(await width().getByRole('radio', { name: 'Fill the column' }).isChecked(), true);
        assert.equal(await width().getByRole('spinbutton').isDisabled(), true);
        await width().getByRole('radio', { name: 'Fill the column' }).focus();
        await page.keyboard.press('ArrowDown');
        assert.equal(await width().getByRole('radio', { name: 'At most' }).isChecked(), true);
        await page.keyboard.press('Tab');
        await page.keyboard.press('ArrowDown');
        assert.equal(await width().getByRole('spinbutton').inputValue(), '631', 'the width it had, and one less');
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('ArrowUp');
        assert.equal(await width().getByRole('radio', { name: 'Fill the column' }).isChecked(), true);
        assert.equal(await width().getByRole('spinbutton').isDisabled(), true);
        await chooser().getByRole('textbox', { name: 'Alt text' }).fill('A photo');
        await chooser().getByRole('button', { name: 'Upload and use' }).click();
        await chooser().waitFor({ state: 'detached', timeout: 60_000 });
        assert.deepEqual((await call('added')).map(({ displayWidth }) => displayWidth), [undefined]);
        assert.deepEqual(await call('images'), [{ src: '/media/figure.webp', alt: 'A photo', caption: '' }]);
      });

      test('takes no display width that is no whole number of pixels, and says why', async () => {
        const width = () => chooser().getByRole('group', { name: 'Display width' });
        await call('open', '', { library: LIBRARY });
        await openMenu();
        await upload();
        await width().getByRole('radio', { name: 'At most' }).check();
        await chooser().getByRole('textbox', { name: 'Alt text' }).fill('A dot');
        await chooser().getByRole('button', { name: 'Upload and use' }).click();
        await width().getByRole('alert').filter({ hasText: 'Give a whole number of pixels from 1 to 16383.' }).waitFor();
        assert.equal(await width().getByRole('spinbutton').getAttribute('aria-invalid'), 'true');
        assert.deepEqual(await call('added'), []);
        await page.keyboard.press('Escape');
      });

      test('needs a file and an alt text, and adds nothing until it has them', async () => {
        await call('open', '', { library: LIBRARY });
        await openMenu();
        await chooser().getByRole('button', { name: 'Upload a new image' }).click();
        await chooser().getByRole('button', { name: 'Upload and use' }).click();
        await chooser().getByText('Choose a file first.').waitFor();
        await chooser().locator('input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
        await chooser().getByRole('button', { name: 'Upload and use' }).click();
        await chooser().getByText('Describe the image for those who cannot see it.').waitFor();
        assert.deepEqual(await call('added'), []);
        await page.keyboard.press('Escape');
      });

      test('turns away what the site would, in the site\'s words, whatever the file is called', async () => {
        const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
        const cases = [
          [{ name: 'moving.png', mimeType: 'image/png', buffer: gif }, /cannot use a GIF/],
          [{ name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('just some words') }, /cannot use this file/],
          [{ name: 'small.png', mimeType: 'image/png', buffer: PNG }, /1 pixels wide.*none narrower than 400/],
        ];
        await call('open', '', { library: LIBRARY, smallestWidth: 400 });
        await openMenu();
        await chooser().getByRole('button', { name: 'Upload a new image' }).click();
        for (const [file, words] of cases) {
          await chooser().locator('input[type=file]').setInputFiles(file);
          await chooser().getByRole('textbox', { name: 'Alt text' }).fill('Something');
          await chooser().getByRole('button', { name: 'Upload and use' }).click();
          await chooser().getByRole('alert').filter({ hasText: words }).waitFor();
        }
        assert.deepEqual(await call('added'), []);
        await page.keyboard.press('Escape');
      });

      test('keeps what was filled in when the upload fails, and can be tried again', async () => {
        await call('open', '', { library: { entries: [], throwing: { add: true } } });
        await openMenu();
        await upload();
        const alt = chooser().getByRole('textbox', { name: 'Alt text' });
        await alt.fill('Kept');
        await chooser().getByRole('button', { name: 'Upload and use' }).click();
        await chooser().getByText('The image could not be uploaded just now.').waitFor();
        assert.equal(await alt.inputValue(), 'Kept');
        await call('stopThrowing');
        await chooser().getByRole('button', { name: 'Upload and use' }).click();
        await chooser().waitFor({ state: 'detached' });
        assert.equal((await call('images'))[0].alt, 'Kept');
      });

      test('can go back to the library', async () => {
        await call('open', '', { library: LIBRARY });
        await openMenu();
        await upload();
        await chooser().getByRole('button', { name: 'Back to the library' }).click();
        await chooser().getByRole('button', { name: 'A lake' }).click();
        assert.equal((await call('images'))[0].alt, 'A lake');
      });
    });
  });

  describe('a gallery', () => {
    const BARN = '![A red barn](/media/barn.webp)';
    const LAKE = '![A lake](/media/lake.webp)';
    const RYE = '![A field of rye](/media/rye.webp)';
    const TWO = `${BARN}\n${LAKE}`;
    const FULL = `${BARN}\n${LAKE}\\\nAt dawn\nA farm in summer`;
    const LIBRARY = { entries: [{ src: '/media/lantern.webp', alt: 'A lantern at dusk', caption: 'The quay' }, { src: '/media/lake.webp', alt: 'A lake', caption: '' }, { src: '/media/rye.webp', alt: 'A field of rye', caption: '' }] };
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==', 'base64');
    const picking = () => page.getByRole('dialog', { name: 'Choose images' });
    const editing = () => page.getByRole('dialog', { name: 'Edit the gallery' });
    const startEditing = async () => {
      await page.getByRole('button', { name: 'Edit the gallery' }).click();
      await editing().waitFor();
    };
    const row = (index) => editing().locator('.kz-gallery-row').nth(index);
    const done = async () => {
      await editing().getByRole('button', { name: 'Done' }).click();
      await editing().waitFor({ state: 'detached' });
    };
    const altsAre = async () => (await call('galleries'))[0].images.map(({ alt }) => alt);
    const openMenu = async () => {
      await call('focusEnd');
      if (!(await call('atEmptyBlock'))) await page.keyboard.press('Enter');
      await page.keyboard.type('/gallery', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Gallery' }).waitFor();
      await page.keyboard.press('Enter');
      await picking().waitFor();
    };
    const removeInDialog = async (index) => {
      await startEditing();
      await row(index).getByRole('button', { name: 'Remove the image' }).click();
      await done();
    };

    test('opens as its images, their captions and its own, and changes nothing', async () => {
      assert.equal(await call('open', FULL, { library: LIBRARY }), 'editor', (await call('notes')).join(' '));
      assert.deepEqual(await call('galleries'), [{ images: [{ src: '/media/barn.webp', alt: 'A red barn', caption: '' }, { src: '/media/lake.webp', alt: 'A lake', caption: 'At dawn' }], caption: 'A farm in summer' }]);
      assert.equal(await page.locator('.kz-kept').count(), 0);
      await page.locator('.kz-gallery-images .kz-image').nth(1).locator('.kz-image-picture[data-state="shown"] img').waitFor();
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('value'), FULL);
    });

    test('keeps a line it cannot read as a gallery as source, for the check to speak of', async () => {
      for (const body of [`${BARN}\n${LAKE} and more`, `${BARN}\nA line\n${LAKE}`, `${BARN}\n${LAKE}\nOne\nTwo`, `${BARN}\n![A](/media/a.webp "A title")`, `${BARN}\n${LAKE}\nWith [a link](/x/)`]) {
        assert.equal(await call('open', body), 'editor', body);
        assert.deepEqual(await call('galleries'), [], body);
        assert.equal(await page.locator('.kz-kept').count(), 1, body);
        assert.equal(await call('value'), body);
      }
    });

    test('takes a change to each image\'s caption and its own, with what a caption may hold', async () => {
      await call('open', TWO);
      await call('focusCaption', 1);
      await page.keyboard.type('At dawn', { delay: KEY_DELAY });
      await call('focusGalleryCaption');
      await page.keyboard.type('A farm in summer', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), FULL);
      assert.deepEqual((await call('check', await call('value'), FORMS)).reasons, []);
      await call('selectText', 'summer');
      await call('runMark', 'emphasis');
      await call('flush');
      assert.equal(await call('value'), `${BARN}\n${LAKE}\\\nAt dawn\nA farm in _summer_`);
    });

    test('moves on with Enter: from a caption to the next, and out of the gallery from its own', async () => {
      await call('open', TWO);
      await call('focusCaption', 0);
      await page.keyboard.type('One', { delay: KEY_DELAY });
      await page.keyboard.press('Enter');
      await page.keyboard.type('Two', { delay: KEY_DELAY });
      await page.keyboard.press('Enter');
      await page.keyboard.type('Own', { delay: KEY_DELAY });
      await page.keyboard.press('Enter');
      await page.keyboard.type('After', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), `${BARN}\\\nOne\n${LAKE}\\\nTwo\nOwn\n\nAfter`);
    });

    test('stays a gallery whatever is typed or pressed in a caption', async () => {
      for (const focus of [() => call('focusCaption', 0), () => call('focusGalleryCaption')]) {
        for (const typed of ['## ', '- ', '> ', '1. ', '``` ', '| a |']) {
          await call('open', TWO);
          await focus();
          await page.keyboard.type(typed, { delay: KEY_DELAY });
          assert.deepEqual((await call('topBlocks')).slice(0, 1), ['konzilo_gallery'], typed);
        }
        for (const key of ['Control+Alt+2', 'Control+Alt+0', 'Control+Alt+c', 'Meta+Alt+2', 'Meta+Alt+0', 'Meta+Alt+c', 'Shift+Enter']) {
          await call('open', TWO);
          await focus();
          await page.keyboard.press(key);
          assert.deepEqual((await call('topBlocks')).slice(0, 1), ['konzilo_gallery'], key);
          assert.equal((await call('galleries'))[0].images.length, 2, key);
        }
      }
      await call('open', `One\n\n${TWO}\n\nTwo`);
      await call('selectAll');
      for (const key of ['Control+Alt+2', 'Meta+Alt+2', 'Control+Alt+c', 'Meta+Alt+c']) await page.keyboard.press(key);
      await call('flush');
      assert.ok((await call('topBlocks')).includes('konzilo_gallery'));
    });

    test('writes what would read as something else so that it reads back the same', async () => {
      for (const caption of ['# not a heading', '- not an item', '> not a quote', '2024. A year', '![not](an-image.webp)', 'www.example.com, https://example.com and a@example.com', '10:30', '2 * 3 _ 4 ` 5', '::x', '<b>x</b>', '[a](b)']) {
        for (const [focus, read] of [[() => call('focusCaption', 1), (one) => one.images[1].caption], [() => call('focusGalleryCaption'), (one) => one.caption]]) {
          await call('open', TWO);
          await focus();
          await page.keyboard.type(caption, { delay: 5 });
          await call('flush');
          const value = await call('value');
          assert.deepEqual((await call('check', value, FORMS)).reasons, [], `${caption}: ${value}`);
          assert.equal(await call('open', value), 'editor', `${caption}: ${value}`);
          assert.equal(read((await call('galleries'))[0]), caption, value);
        }
      }
    });

    test('has a caption of spaces as no caption', async () => {
      await call('open', TWO);
      await call('focusCaption', 0);
      await page.keyboard.type('   ', { delay: KEY_DELAY });
      await call('focusGalleryCaption');
      await page.keyboard.type('   ', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('written'), TWO);
    });

    test('has one pen in the flow and no other control, and its captions in place', async () => {
      await call('open', FULL, { library: LIBRARY });
      await page.locator('.kz-gallery-images .kz-image-picture[data-state="shown"]').first().waitFor();
      assert.equal(await page.locator('.kz-gallery-field button').count(), 1);
      assert.equal(await page.getByRole('button', { name: 'Edit the gallery' }).count(), 1);
      assert.equal(await page.locator('.kz-gallery-images .kz-image-picture').first().getAttribute('draggable'), null, 'nothing to drag there');
    });

    test('has every image\'s alt text in a dialog from its pen, with a caret, in the gallery\'s order', async () => {
      await call('open', FULL, { library: LIBRARY });
      await startEditing();
      const fields = editing().getByRole('textbox', { name: 'Alt text' });
      assert.deepEqual(await fields.evaluateAll((inputs) => inputs.map(({ value }) => value)), ['A red barn', 'A lake']);
      assert.equal(await fields.first().evaluate((input) => document.activeElement === input), true);
      assert.notEqual(await fields.first().evaluate((input) => getComputedStyle(input).caretColor), 'rgba(0, 0, 0, 0)');
      await row(0).locator('img').evaluate((image) => image.decode());
      assert.equal(await fields.last().evaluate((input) => input.closest('dialog').querySelector('figcaption')), null, 'the captions stay in the flow');
      await fields.last().fill('  A lake at dawn ');
      assert.equal((await call('galleries'))[0].images[1].alt, 'A lake', 'nothing changes before it is done');
      await done();
      await call('flush');
      assert.equal(await call('value'), `${BARN}\n![A lake at dawn](/media/lake.webp)\\\nAt dawn\nA farm in summer`);
    });

    test('takes Enter in the dialog as done, and the whole change as one undo', async () => {
      await call('open', `${BARN}\n${LAKE}\n${RYE}`);
      await startEditing();
      await row(0).getByRole('button', { name: 'Move later' }).click();
      await row(1).getByRole('button', { name: 'Remove the image' }).click();
      await row(0).getByRole('textbox').fill('The lake');
      await row(0).getByRole('textbox').press('Enter');
      await editing().waitFor({ state: 'detached' });
      await call('flush');
      assert.equal(await call('value'), `![The lake](/media/lake.webp)\n${RYE}`);
      await call('undoAll');
      assert.equal(await call('value'), `${BARN}\n${LAKE}\n${RYE}`);
    });

    test('changes nothing when the dialog is left, whichever way', async () => {
      await call('open', FULL);
      for (const leave of [() => page.keyboard.press('Escape'), () => editing().getByRole('button', { name: 'Cancel' }).click()]) {
        await startEditing();
        await row(0).getByRole('button', { name: 'Move later' }).click();
        await row(0).getByRole('textbox').fill('Something else');
        await row(1).getByRole('button', { name: 'Remove the image' }).click();
        await leave();
        await editing().waitFor({ state: 'detached' });
        await call('flush');
        assert.equal(await call('value'), FULL);
      }
      await startEditing();
      await done();
      await call('poke');
      assert.deepEqual(await call('changes'), [], 'and done with nothing changed is no change');
    });

    test('takes no blank alt text, and says so on the picture where it has none', async () => {
      const bare = `![](/media/barn.webp)\n${LAKE}`;
      await call('open', bare);
      assert.equal(await page.locator('.kz-image-words[data-missing]').textContent(), 'No alt text yet');
      await startEditing();
      await editing().getByRole('button', { name: 'Done' }).click();
      await editing().getByRole('alert').waitFor();
      assert.match(await editing().getByRole('alert').textContent(), /Describe the image/);
      assert.equal(await row(0).getByRole('textbox').getAttribute('aria-invalid'), 'true');
      await row(0).getByRole('textbox').fill('A red barn');
      assert.equal(await row(0).getByRole('textbox').getAttribute('aria-invalid'), null);
      await done();
      assert.equal(await page.locator('.kz-image-words[data-missing]').count(), 0);
      await call('flush');
      assert.equal(await call('value'), TWO);
    });

    test('becomes the image left when one of two is removed, keeping a caption, and back with undo', async () => {
      await call('open', FULL);
      await removeInDialog(1);
      await call('flush');
      assert.deepEqual(await call('galleries'), []);
      assert.equal(await call('value'), `${BARN}\\\nA farm in summer`, 'its own caption is the image\'s, which had none');
      await call('undoAll');
      assert.equal(await call('value'), FULL);

      await removeInDialog(0);
      await call('flush');
      assert.equal(await call('value'), `${LAKE}\\\nAt dawn`, 'an image\'s own caption stands');
      await call('undoAll');
      assert.equal(await call('value'), FULL);

      await call('open', `${BARN}\n${LAKE}\n${RYE}`);
      await removeInDialog(1);
      await call('flush');
      assert.equal(await call('value'), `${BARN}\n${RYE}`, 'and of three it stays a gallery');
    });

    test('with every image removed in the dialog, is gone', async () => {
      await call('open', `One\n\n${TWO}\n\nTwo`);
      await startEditing();
      await row(0).getByRole('button', { name: 'Remove the image' }).click();
      await row(0).getByRole('button', { name: 'Remove the image' }).click();
      await done();
      await call('flush');
      assert.equal(await call('value'), 'One\n\nTwo');
    });

    test('changes its order with a button on each row, none past its ends, keeping their captions', async () => {
      await call('open', `${BARN}\\\nOne\n${LAKE}\\\nTwo\n${RYE}\\\nThree`);
      await startEditing();
      const earlier = (index) => row(index).getByRole('button', { name: 'Move earlier' });
      const later = (index) => row(index).getByRole('button', { name: 'Move later' });
      assert.equal(await earlier(0).isVisible(), false);
      assert.equal(await later(0).isVisible(), true);
      assert.equal(await later(2).isVisible(), false);
      await later(0).click();
      await earlier(2).click();
      await done();
      assert.deepEqual(await altsAre(), ['A lake', 'A field of rye', 'A red barn']);
      await call('flush');
      assert.equal(await call('value'), `${LAKE}\\\nTwo\n${RYE}\\\nThree\n${BARN}\\\nOne`);
      assert.deepEqual((await call('check', await call('value'), FORMS)).reasons, []);
    });

    test('keeps the keyboard on the button when it moves a row', async () => {
      await call('open', `${BARN}\n${LAKE}\n${RYE}`);
      await startEditing();
      await row(0).getByRole('button', { name: 'Move later' }).focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      assert.deepEqual(await editing().getByRole('textbox').evaluateAll((inputs) => inputs.map(({ value }) => value)), ['A lake', 'A field of rye', 'A red barn']);
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Move earlier', 'at the end, on the way back');
      assert.equal(await editing().isVisible(), true, 'and the dialog stays');
      await editing().getByRole('button', { name: 'Cancel' }).click();
    });

    test('changes its order by dragging a row by its handle, to either side of another', async () => {
      await call('open', `${BARN}\n${LAKE}\n${RYE}`);
      await startEditing();
      const order = () => editing().getByRole('textbox').evaluateAll((inputs) => inputs.map(({ value }) => value));
      const drag = async (from, to, side) => {
        const start = await row(from).locator('.kz-gallery-handle').boundingBox();
        const end = await row(to).boundingBox();
        const y = side === 'before' ? end.y + 6 : end.y + end.height - 6;
        await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
        await page.mouse.down();
        await page.mouse.move(start.x + start.width / 2 + 4, start.y + start.height / 2 + 8, { steps: 3 });
        await page.mouse.move(start.x + start.width / 2, y, { steps: 6 });
        assert.equal(await editing().locator('[data-drop]').count(), 1, 'with a mark where it would land');
        await page.mouse.up();
        await editing().locator('[data-drop]').waitFor({ state: 'detached' });
      };
      await drag(0, 2, 'after');
      assert.deepEqual(await order(), ['A lake', 'A field of rye', 'A red barn']);
      await drag(2, 0, 'before');
      assert.deepEqual(await order(), ['A red barn', 'A lake', 'A field of rye']);
      await drag(0, 1, 'after');
      assert.deepEqual(await order(), ['A lake', 'A red barn', 'A field of rye']);
      await done();
      assert.deepEqual(await altsAre(), ['A lake', 'A red barn', 'A field of rye']);
    });

    test('moves whole with the block handle, which stands for the gallery and not an image in it', async () => {
      await call('open', `${TWO}\n\nThe paragraph`);
      await page.locator('.kz-gallery-images .kz-image').nth(1).locator('.kz-image-caption').hover();
      const handle = page.locator('.milkdown-block-handle[data-show="true"] .operation-item');
      await handle.first().waitFor();
      await handleStill(page, page.locator('.kz-gallery-images').locator(TOP_BLOCK));
      assert.ok((await handle.first().boundingBox()).x < (await page.locator('.kz-gallery-images .kz-image').first().boundingBox()).x, 'beside the gallery, not over an image in it');
      assert.equal(await page.getByRole('button', { name: 'Edit the gallery' }).evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      }), true);
      const { x, y, width, height } = await handle.first().boundingBox();
      await page.mouse.move(x + width / 2, y + height / 2);
      await page.mouse.down();
      await page.mouse.up();
      await page.locator('.milkdown-slash-menu[data-show="true"]').waitFor();
      assert.deepEqual((await call('topBlocks')).slice(0, 3), ['konzilo_gallery', 'paragraph', 'paragraph'], 'the plus puts a block after the gallery');
      await page.keyboard.press('Backspace');
    });

    test('from `/gallery`, takes the images in the order they are picked', async () => {
      await call('open', 'One', { library: LIBRARY });
      await openMenu();
      const items = picking().locator('.kz-chooser-item');
      await items.first().waitFor();
      const add = picking().locator('.kz-chooser-foot button');
      assert.equal(await add.isDisabled(), true, 'nothing to add yet');
      await picking().getByRole('button', { name: 'A lantern at dusk' }).click();
      assert.equal(await add.textContent(), 'Add 1 image');
      await picking().getByRole('button', { name: 'A field of rye' }).click();
      await picking().getByRole('button', { name: 'A lake' }).click();
      assert.equal(await add.textContent(), 'Add 3 images');
      await picking().getByRole('button', { name: 'A field of rye' }).click();
      assert.equal(await add.textContent(), 'Add 2 images', 'a second click takes one back');
      await picking().getByRole('button', { name: 'A field of rye' }).click();
      assert.equal(await picking().getByRole('button', { name: 'A field of rye' }).getAttribute('aria-pressed'), 'true');
      assert.equal(await picking().getByRole('button', { name: 'A field of rye' }).locator('.kz-chooser-order').textContent(), '3');
      await add.click();
      await picking().waitFor({ state: 'detached' });
      assert.deepEqual((await call('galleries'))[0].images, [
        { src: '/media/lantern.webp', alt: 'A lantern at dusk', caption: 'The quay' },
        { src: '/media/lake.webp', alt: 'A lake', caption: '' },
        { src: '/media/rye.webp', alt: 'A field of rye', caption: '' },
      ]);
      await page.keyboard.type('Writing goes on', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), 'One\n\n![A lantern at dusk](/media/lantern.webp)\\\nThe quay\n![A lake](/media/lake.webp)\n![A field of rye](/media/rye.webp)\n\nWriting goes on');
    });

    test('from `/gallery`, with one image picked, is that image, and with none is nothing', async () => {
      await call('open', '', { library: LIBRARY });
      await openMenu();
      await picking().getByRole('button', { name: 'A lake' }).click();
      await picking().locator('.kz-chooser-foot button').click();
      await picking().waitFor({ state: 'detached' });
      await call('flush');
      assert.deepEqual(await call('galleries'), []);
      assert.equal(await call('value'), LAKE);

      await call('open', 'One', { library: LIBRARY });
      await openMenu();
      await page.keyboard.press('Escape');
      await picking().waitFor({ state: 'detached' });
      await call('flush');
      assert.equal((await call('value')).trim(), 'One');
    });

    test('from `/gallery`, an upload joins what is picked, and the list stays open', async () => {
      await call('open', '', { library: LIBRARY });
      await openMenu();
      await picking().getByRole('button', { name: 'A lake' }).click();
      await picking().getByRole('button', { name: 'Upload a new image' }).click();
      await picking().locator('input[type=file]').setInputFiles({ name: 'barn.png', mimeType: 'image/png', buffer: PNG });
      await picking().getByRole('textbox', { name: 'Alt text' }).fill('A red barn');
      await picking().getByRole('button', { name: 'Upload and use' }).click();
      await picking().locator('.kz-chooser-item').first().waitFor();
      assert.equal(await picking().locator('.kz-chooser-foot button').textContent(), 'Add 2 images');
      assert.equal(await picking().getByRole('button', { name: 'A red barn' }).getAttribute('aria-pressed'), 'true');
      await picking().locator('.kz-chooser-foot button').click();
      await picking().waitFor({ state: 'detached' });
      assert.deepEqual(await altsAre(), ['A lake', 'A red barn']);
    });

    test('takes more images in the dialog, in the order picked, before its own caption', async () => {
      await call('open', FULL, { library: LIBRARY });
      await startEditing();
      await editing().getByRole('button', { name: 'Add images' }).click();
      await picking().getByRole('button', { name: 'A field of rye' }).click();
      await picking().getByRole('button', { name: 'A lantern at dusk' }).click();
      await picking().locator('.kz-chooser-foot button').click();
      await picking().waitFor({ state: 'detached' });
      assert.equal(await editing().locator('.kz-gallery-row').count(), 4);
      assert.equal(await page.evaluate(() => document.activeElement?.closest('dialog')?.getAttribute('aria-label')), 'Edit the gallery', 'back in the dialog');
      await done();
      await call('flush');
      assert.equal(await call('value'), `${BARN}\n${LAKE}\\\nAt dawn\n${RYE}\n![A lantern at dusk](/media/lantern.webp)\\\nThe quay\nA farm in summer`);
      assert.deepEqual((await call('check', await call('value'), FORMS)).reasons, []);

      await startEditing();
      await editing().getByRole('button', { name: 'Add images' }).click();
      await page.keyboard.press('Escape');
      await picking().waitFor({ state: 'detached' });
      assert.equal(await editing().isVisible(), true, 'and a change of mind leaves the dialog open');
      assert.equal(await editing().locator('.kz-gallery-row').count(), 4);
      await editing().getByRole('button', { name: 'Cancel' }).click();
    });

    test('comes out whole only when asked twice, and back with undo', async () => {
      const body = `One\n\n${FULL}\n\nTwo`;
      await call('open', body);
      await startEditing();
      await row(0).getByRole('textbox').fill('Typed before thinking again');
      await editing().getByRole('button', { name: 'Remove the gallery' }).click();
      assert.match(await editing().textContent(), /Remove this gallery from the text\?/);
      assert.match(await editing().textContent(), /image library stays as it is/);
      const keep = editing().getByRole('button', { name: 'Keep the gallery' });
      assert.equal(await keep.evaluate((element) => document.activeElement === element), true, 'with the safe answer in hand');
      await keep.click();
      assert.equal(await row(0).getByRole('textbox').inputValue(), 'Typed before thinking again', 'back with what was typed');

      await editing().getByRole('button', { name: 'Remove the gallery' }).click();
      await page.keyboard.press('Escape');
      await row(0).waitFor();
      assert.equal(await editing().isVisible(), true, 'Escape takes one step back');

      await editing().getByRole('button', { name: 'Remove the gallery' }).click();
      await editing().getByRole('button', { name: 'Remove', exact: true }).click();
      await editing().waitFor({ state: 'detached' });
      await call('flush');
      assert.equal(await call('value'), 'One\n\nTwo');
      await call('undoAll');
      assert.equal(await call('value'), body);
    });

    test('where a type does not take galleries, stays source and is not on offer', async () => {
      assert.equal(await call('open', `One\n\n${TWO}`, { elements: ['paragraph', 'image'], library: LIBRARY }), 'editor');
      assert.equal(await page.locator('.kz-kept').count(), 1);
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li').first().waitFor();
      const offered = await page.locator('.milkdown-slash-menu li').allTextContents();
      assert.ok(offered.some((label) => label.includes('Image')), offered.join());
      assert.ok(!offered.some((label) => label.includes('Gallery')), offered.join());
    });

    test('where a type takes galleries but not images, stays source', async () => {
      assert.equal(await call('open', TWO, { elements: ['paragraph', 'gallery'], library: LIBRARY }), 'editor');
      assert.equal(await page.locator('.kz-kept').count(), 1);
    });

    test('without a library, holds what it has and offers no more', async () => {
      await call('open', TWO);
      assert.equal((await call('galleries')).length, 1);
      await startEditing();
      assert.equal(await editing().getByRole('button', { name: 'Add images' }).count(), 0);
      await editing().getByRole('button', { name: 'Cancel' }).click();
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li').first().waitFor();
      const offered = await page.locator('.milkdown-slash-menu li').allTextContents();
      assert.ok(!offered.some((label) => label.includes('Gallery')), offered.join());
    });

    test('from outside does not come along in a paste', async () => {
      await call('open', 'One');
      await call('focusEnd');
      await call('paste', { html: '<figure data-konzilo-gallery><figure data-konzilo-image data-src="https://elsewhere.example/a.png" data-alt="Forged"><figcaption>Forged</figcaption></figure><figure data-konzilo-image data-src="https://elsewhere.example/b.png" data-alt="Forged"><figcaption></figcaption></figure><figcaption data-konzilo-gallery-caption>Forged</figcaption></figure>' });
      assert.deepEqual(await call('galleries'), []);
      assert.deepEqual(await call('images'), []);
    });
  });

  describe('an embed', () => {
    const VIDEO = 'https://www.youtube.com/watch?v=Kz3pQ8vXw1A';
    const OTHER = 'https://vimeo.com/76979871';
    const editing = () => page.getByRole('dialog', { name: 'Edit the embed' });
    const adding = () => page.getByRole('dialog', { name: 'Add an embed' });
    const address = (dialog) => dialog.getByRole('textbox', { name: 'The address' });
    const startEditing = async () => {
      await page.getByRole('button', { name: 'Edit the embed' }).click();
      await editing().waitFor();
    };
    const done = async (dialog) => {
      await dialog.getByRole('button', { name: 'Done' }).click();
      await dialog.waitFor({ state: 'detached' });
    };
    const openMenu = async () => {
      await call('focusEnd');
      if (!(await call('atEmptyBlock'))) await page.keyboard.press('Enter');
      await page.keyboard.type('/embed', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Embed' }).waitFor();
      await page.keyboard.press('Enter');
      await adding().waitFor();
    };

    test('opens as a panel naming its service, and changes nothing', async () => {
      const body = `One\n\n${VIDEO}\n\nTwo`;
      assert.equal(await call('open', body), 'editor', (await call('notes')).join(' '));
      assert.deepEqual(await call('embeds'), [VIDEO]);
      assert.equal(await page.locator('.kz-kept').count(), 0);
      const panel = page.locator('.kz-embed-field');
      assert.match(await panel.textContent(), /YouTube/);
      assert.match(await panel.textContent(), /watch\?v=Kz3pQ8vXw1A/);
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('value'), body);
    });

    test('in angle brackets, stays as it was written', async () => {
      const body = `<${VIDEO}>`;
      assert.equal(await call('open', body), 'editor');
      assert.deepEqual(await call('embeds'), [VIDEO]);
      await call('poke');
      assert.equal(await call('value'), body);
      await typeAfter('One');
      assert.equal(await call('value'), `${body}\n\nOne`);
    });

    const typeAfter = async (text) => {
      await call('focusEnd');
      if (!(await call('atEmptyBlock'))) await page.keyboard.press('Enter');
      await page.keyboard.type(text, { delay: KEY_DELAY });
      await call('flush');
    };

    test('of no service the site takes, stays source, for the check to speak of', async () => {
      for (const [body, why] of [['https://example.com/a', /cannot embed content from example.com/], ['https://www.youtube.com/playlist', /YouTube/]]) {
        assert.equal(await call('open', body), 'editor', body);
        assert.deepEqual(await call('embeds'), [], body);
        assert.equal(await page.locator('.kz-kept').count(), 1, body);
        assert.match((await call('check', body, FORMS)).reasons.join(), why, body);
      }
    });

    test('a link to such an address stays the link it says it is', async () => {
      const body = `[${VIDEO}](${VIDEO})`;
      assert.equal(await call('open', body), 'editor');
      assert.deepEqual(await call('embeds'), []);
      assert.equal(await page.locator('.kz-kept').count(), 0);
    });

    test('where a type does not take embeds, stays source and is not on offer', async () => {
      assert.equal(await call('open', `One\n\n${VIDEO}`, { elements: ['paragraph', 'image'] }), 'editor');
      assert.deepEqual(await call('embeds'), []);
      assert.equal(await page.locator('.kz-kept').count(), 1);
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li').first().waitFor();
      const offered = await page.locator('.milkdown-slash-menu li').allTextContents();
      assert.ok(!offered.some((label) => label.includes('Embed')), offered.join());
      await page.keyboard.press('Backspace');
      await call('selectAll');
      await call('paste', { text: VIDEO });
      assert.deepEqual(await call('embeds'), [], 'and an address pasted is no embed there');
    });

    test('in the dialog, shows its address with a caret, and takes another service\'s', async () => {
      await call('open', `One\n\n${VIDEO}\n\nTwo`);
      await startEditing();
      assert.equal(await address(editing()).inputValue(), VIDEO);
      assert.equal(await address(editing()).evaluate((input) => document.activeElement === input), true);
      assert.notEqual(await address(editing()).evaluate((input) => getComputedStyle(input).caretColor), 'rgba(0, 0, 0, 0)');
      await address(editing()).fill(`  ${OTHER} `);
      assert.deepEqual(await call('embeds'), [VIDEO], 'nothing changes before it is done');
      await done(editing());
      await call('flush');
      assert.equal(await call('value'), `One\n\n${OTHER}\n\nTwo`);
      assert.match(await page.locator('.kz-embed-field').textContent(), /Vimeo/);
      assert.deepEqual((await call('check', await call('value'), FORMS)).reasons, []);
    });

    test('takes Enter in the dialog as done, and the change as one undo', async () => {
      await call('open', VIDEO);
      await startEditing();
      await address(editing()).fill(OTHER);
      await address(editing()).press('Enter');
      await editing().waitFor({ state: 'detached' });
      await call('flush');
      assert.equal(await call('value'), OTHER);
      await call('undoAll');
      assert.equal(await call('value'), VIDEO);
    });

    test('changes nothing when the dialog is left, whichever way, or done unchanged', async () => {
      const body = `<${VIDEO}>`;
      await call('open', body);
      for (const leave of [() => page.keyboard.press('Escape'), () => editing().getByRole('button', { name: 'Cancel' }).click()]) {
        await startEditing();
        await address(editing()).fill(OTHER);
        await leave();
        await editing().waitFor({ state: 'detached' });
        await call('flush');
        assert.equal(await call('value'), body);
      }
      await startEditing();
      await done(editing());
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('value'), body, 'in the form it had');
    });

    test('takes no address the site cannot embed, in the site\'s words', async () => {
      await call('open', VIDEO);
      await startEditing();
      for (const [written, why] of [['https://example.com/a', /cannot embed content from example.com/], ['https://www.youtube.com/playlist', /YouTube/], ['', /Paste the address/], ['not an address', /cannot embed/]]) {
        await address(editing()).fill(written);
        await editing().getByRole('button', { name: 'Done' }).click();
        await editing().getByRole('alert').waitFor();
        assert.match(await editing().getByRole('alert').textContent(), why, written);
        assert.equal(await address(editing()).getAttribute('aria-invalid'), 'true');
      }
      await address(editing()).fill(OTHER);
      assert.equal(await address(editing()).getAttribute('aria-invalid'), null);
      await editing().getByRole('button', { name: 'Cancel' }).click();
      assert.deepEqual(await call('embeds'), [VIDEO]);
    });

    test('comes out only when asked twice, and back with undo', async () => {
      const body = `One\n\n${VIDEO}\n\nTwo`;
      await call('open', body);
      await startEditing();
      await address(editing()).fill(OTHER);
      await editing().getByRole('button', { name: 'Remove the embed' }).click();
      assert.match(await editing().textContent(), /Remove this embed from the text\?/);
      const keep = editing().getByRole('button', { name: 'Keep the embed' });
      assert.equal(await keep.evaluate((element) => document.activeElement === element), true);
      await keep.click();
      assert.equal(await address(editing()).inputValue(), OTHER, 'back with what was typed');
      await editing().getByRole('button', { name: 'Remove the embed' }).click();
      await page.keyboard.press('Escape');
      await address(editing()).waitFor();
      await editing().getByRole('button', { name: 'Remove the embed' }).click();
      await editing().getByRole('button', { name: 'Remove', exact: true }).click();
      await editing().waitFor({ state: 'detached' });
      await call('flush');
      assert.equal(await call('value'), 'One\n\nTwo');
      await call('undoAll');
      assert.equal(await call('value'), body);
    });

    test('from `/embed`, lands where the block was, with writing to go on after', async () => {
      await call('open', 'One');
      await openMenu();
      assert.match(await adding().textContent(), /YouTube.*Vimeo/s, 'saying what it takes');
      assert.equal(await adding().getByRole('button', { name: 'Remove the embed' }).count(), 0);
      await address(adding()).fill(VIDEO);
      await done(adding());
      await page.keyboard.type('After', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), `One\n\n${VIDEO}\n\nAfter`);
      assert.deepEqual((await call('check', await call('value'), FORMS)).reasons, []);
    });

    test('from `/embed`, writes an address that would not read back whole in angle brackets', async () => {
      const ending = 'https://www.linkedin.com/feed/update/urn:li:activity:7123456789012345678';
      await call('open', '');
      await openMenu();
      await address(adding()).fill(ending);
      await done(adding());
      await call('flush');
      const value = await call('value');
      assert.equal(await call('open', value), 'editor', value);
      assert.deepEqual(await call('embeds'), [ending], value);
      assert.deepEqual((await call('check', value, FORMS)).reasons, [], value);
    });

    test('from `/embed`, left, puts nothing in', async () => {
      await call('open', 'One');
      await openMenu();
      await page.keyboard.press('Escape');
      await adding().waitFor({ state: 'detached' });
      await call('flush');
      assert.equal((await call('value')).trim(), 'One');
      assert.deepEqual(await call('embeds'), []);
    });

    test('becomes one when its address is pasted on an empty line', async () => {
      await call('open', 'One');
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await call('paste', { text: `  ${VIDEO}\n` });
      assert.deepEqual(await call('embeds'), [VIDEO]);
      await page.keyboard.type('After', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), `One\n\n${VIDEO}\n\nAfter`);
    });

    test('does not when pasted in text, or when the site takes no such address', async () => {
      await call('open', 'One');
      await call('focusEnd');
      await call('paste', { text: VIDEO });
      assert.deepEqual(await call('embeds'), [], 'in text');
      await call('open', 'One');
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await call('paste', { text: 'https://example.com/a' });
      assert.deepEqual(await call('embeds'), [], 'of no service');
      await call('open', '- One');
      await call('selectText', 'One');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await call('paste', { text: VIDEO });
      assert.deepEqual(await call('embeds'), [], 'in a list');
    });

    test('from outside does not come along in a paste', async () => {
      await call('open', 'One');
      await call('focusEnd');
      await call('paste', { html: `<div data-konzilo-embed data-address="${VIDEO}" data-value="${VIDEO}"></div>` });
      assert.deepEqual(await call('embeds'), []);
    });

    test('moves whole with the block handle, whose plus comes after it', async () => {
      await call('open', `${VIDEO}\n\nThe paragraph`);
      await page.locator('.kz-embed-field').hover();
      const handle = page.locator('.milkdown-block-handle[data-show="true"] .operation-item');
      await handle.first().waitFor();
      await handleStill(page, page.locator('.kz-embed-field').locator(TOP_BLOCK));
      const { x, y, width, height } = await handle.first().boundingBox();
      await page.mouse.move(x + width / 2, y + height / 2);
      await page.mouse.down();
      await page.mouse.up();
      await page.locator('.milkdown-slash-menu[data-show="true"]').waitFor();
      assert.deepEqual((await call('topBlocks')).slice(0, 2), ['konzilo_embed', 'paragraph']);
      await page.keyboard.press('Backspace');
    });
  });

  describe('a form', () => {
    const EDITABLE = { forms: { contact: ['button'], newsletter: [] } };
    const editing = () => page.getByRole('dialog', { name: 'Edit the form' });
    const adding = () => page.getByRole('dialog', { name: 'Add a form' });
    const which = (dialog) => dialog.getByRole('combobox', { name: 'The form' });
    const buttonText = (dialog) => dialog.getByRole('textbox', { name: 'The button’s text' });
    const startEditing = async (index = 0) => {
      await page.getByRole('button', { name: 'Edit the form' }).nth(index).click();
      await editing().waitFor();
    };
    const done = async (dialog) => {
      await dialog.getByRole('button', { name: 'Done' }).click();
      await dialog.waitFor({ state: 'detached' });
    };
    const openMenu = async () => {
      await call('focusEnd');
      if (!(await call('atEmptyBlock'))) await page.keyboard.press('Enter');
      await page.keyboard.type('/form', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Form' }).waitFor();
      await page.keyboard.press('Enter');
      await adding().waitFor();
    };
    const offered = async () => {
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li').first().waitFor();
      const labels = await page.locator('.milkdown-slash-menu li').allTextContents();
      await page.keyboard.press('Backspace');
      return labels;
    };

    test('opens as a panel with the form\'s label and its button\'s text, and changes nothing', async () => {
      const body = 'One\n\n::form{name="contact" button="Fish &amp; chips, &quot;now&quot;"}\n\n::form{name="newsletter"}\n\nTwo';
      assert.equal(await call('open', body), 'editor', (await call('notes')).join(' '));
      assert.deepEqual(await call('forms'), [{ name: 'contact', button: 'Fish & chips, "now"' }, { name: 'newsletter', button: null }]);
      assert.equal(await page.locator('.kz-kept').count(), 0);
      const panels = page.locator('.kz-form-field');
      assert.match(await panels.nth(0).textContent(), /Contact us.*Fish & chips, "now"/s);
      assert.match(await panels.nth(1).textContent(), /The newsletter/);
      assert.doesNotMatch(await panels.nth(1).textContent(), /‘/, 'and no text of its own for a button that has none');
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('value'), body);
      await typeAfter('Three');
      assert.equal(await call('value'), `${body}\n\nThree`);
    });

    const typeAfter = async (text) => {
      await call('focusEnd');
      if (!(await call('atEmptyBlock'))) await page.keyboard.press('Enter');
      await page.keyboard.type(text, { delay: KEY_DELAY });
      await call('flush');
    };

    test('that the site no longer declares, or with a text its form does not allow, stays source and is refused at Save', async () => {
      for (const [body, why] of [['::form{name="booking"}', /booking/], ['::form{name="newsletter" button="Join"}', /newsletter/]]) {
        assert.equal(await call('open', `One\n\n${body}`), 'editor', body);
        assert.deepEqual(await call('forms'), [], body);
        assert.equal(await page.locator('.kz-kept').count(), 1, body);
        await call('poke');
        assert.deepEqual(await call('changes'), [], body);
        assert.match((await call('check', body, FORMS, EDITABLE)).reasons.join(), why, body);
      }
    });

    test('from `/form`, is chosen by its label, with its button\'s text where the form allows one', async () => {
      await call('open', 'One');
      await openMenu();
      assert.deepEqual(await which(adding()).locator('option').allTextContents(), ['Contact us', 'The newsletter']);
      await which(adding()).selectOption({ label: 'The newsletter' });
      assert.equal(await buttonText(adding()).isVisible(), false, 'the newsletter takes no text of its own');
      await which(adding()).selectOption({ label: 'Contact us' });
      assert.equal(await buttonText(adding()).inputValue(), '', 'empty for the form\'s own');
      await buttonText(adding()).fill('  Book the call ');
      assert.equal(await adding().getByRole('button', { name: 'Remove the form' }).count(), 0);
      await done(adding());
      await page.keyboard.type('After', { delay: KEY_DELAY });
      await call('flush');
      const value = await call('value');
      assert.equal(value, 'One\n\n::form{name="contact" button="Book the call"}\n\nAfter');
      assert.deepEqual((await call('check', value, FORMS, EDITABLE)).reasons, []);
    });

    test('from `/form`, without a text for the button, has the form\'s own', async () => {
      await call('open', '');
      await openMenu();
      await which(adding()).selectOption({ label: 'Contact us' });
      await buttonText(adding()).fill('   ');
      await done(adding());
      await call('flush');
      assert.equal(await call('value'), '::form{name="contact"}');
    });

    test('in its dialog, drops the button\'s text when a form that allows none is chosen, as one undo', async () => {
      const body = 'One\n\n::form{name="contact" button="Book"}\n\nTwo';
      await call('open', body);
      await startEditing();
      assert.equal(await which(editing()).inputValue(), 'contact');
      assert.equal(await buttonText(editing()).inputValue(), 'Book');
      await which(editing()).selectOption({ label: 'The newsletter' });
      assert.equal(await buttonText(editing()).isVisible(), false);
      await which(editing()).selectOption({ label: 'Contact us' });
      assert.equal(await buttonText(editing()).inputValue(), '', 'the text it had is gone with the choice');
      await which(editing()).selectOption({ label: 'The newsletter' });
      await done(editing());
      await call('flush');
      assert.equal(await call('value'), 'One\n\n::form{name="newsletter"}\n\nTwo');
      assert.match(await page.locator('.kz-form-field').textContent(), /The newsletter/);
      await call('undoAll');
      assert.equal(await call('value'), body);
    });

    test('changes nothing when its dialog is left, whichever way, or done unchanged', async () => {
      const body = '::form{name="contact" button="Book"}';
      await call('open', body);
      for (const leave of [() => page.keyboard.press('Escape'), () => editing().getByRole('button', { name: 'Cancel' }).click()]) {
        await startEditing();
        await buttonText(editing()).fill('Other');
        await leave();
        await editing().waitFor({ state: 'detached' });
        await call('flush');
        assert.equal(await call('value'), body);
      }
      await startEditing();
      await done(editing());
      await call('poke');
      assert.deepEqual(await call('changes'), []);
    });

    test('comes out only when asked twice, and back with undo', async () => {
      const body = 'One\n\n::form{name="newsletter"}\n\nTwo';
      await call('open', body);
      await startEditing();
      await editing().getByRole('button', { name: 'Remove the form' }).click();
      assert.match(await editing().textContent(), /Remove this form from the text\?/);
      await editing().getByRole('button', { name: 'Keep the form' }).click();
      await editing().getByRole('button', { name: 'Remove the form' }).click();
      await editing().getByRole('button', { name: 'Remove', exact: true }).click();
      await editing().waitFor({ state: 'detached' });
      await call('flush');
      assert.equal(await call('value'), 'One\n\nTwo');
      await call('undoAll');
      assert.equal(await call('value'), body);
    });

    test('is not on offer where the site declares no form or the type takes none, and stays source where the type takes none', async () => {
      assert.equal(await call('open', 'One', { forms: [], formLabels: {}, editable: {} }), 'editor');
      assert.ok(!(await offered()).some((label) => label.includes('Form')));
      const body = 'One\n\n::form{name="contact"}';
      assert.equal(await call('open', body, { elements: ['paragraph'] }), 'editor');
      assert.deepEqual(await call('forms'), []);
      assert.equal(await page.locator('.kz-kept').count(), 1);
      assert.ok(!(await offered()).some((label) => label.includes('Form')));
    });
  });

  describe('the right to object', () => {
    const OBJECTION = '::consent-objection';
    const offered = async () => {
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li').first().waitFor();
      const labels = await page.locator('.milkdown-slash-menu li').allTextContents();
      await page.keyboard.press('Backspace');
      return labels;
    };

    test('opens as a panel saying what visitors see there, and changes nothing', async () => {
      const body = `We count the visits.\n\n${OBJECTION}\n\nTwo`;
      assert.equal(await call('open', body), 'editor');
      assert.equal(await call('objections'), 1);
      assert.equal(await page.locator('.kz-kept').count(), 0);
      assert.match(await page.locator('.kz-objection-field').textContent(), /Right to object.*object to the counting/s);
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('value'), body);
    });

    test('from `/`, is placed where the site counts visits without storage', async () => {
      await call('open', 'One');
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/right', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Right to object' }).waitFor();
      await page.keyboard.press('Enter');
      await page.keyboard.type('After', { delay: KEY_DELAY });
      await call('flush');
      const value = await call('value');
      assert.equal(value, `One\n\n${OBJECTION}\n\nAfter`);
      assert.deepEqual((await call('check', value, FORMS)).reasons, []);
    });

    test('is not on offer where the site counts no visits so, yet opens as itself there', async () => {
      assert.equal(await call('open', `One\n\n${OBJECTION}`, { countsWithoutStorage: false }), 'editor');
      assert.equal(await call('objections'), 1);
      assert.ok(!(await offered()).some((label) => label.includes('Right to object')));
    });

    test('where the type does not take it, stays source and is not on offer', async () => {
      assert.equal(await call('open', `One\n\n${OBJECTION}`, { elements: ['paragraph'] }), 'editor');
      assert.equal(await call('objections'), 0);
      assert.equal(await page.locator('.kz-kept').count(), 1);
      assert.ok(!(await offered()).some((label) => label.includes('Right to object')));
    });
  });

  describe('a table\'s caption', () => {
    const SIMPLE = '| Item | Price |\n| --- | ---: |\n| Tent | 120 |';
    const structured = (caption, cell = 'Tent') => `<table>\n<caption>${caption}</caption>\n<thead>\n<tr><th>Item</th><th style="text-align: right">Price</th></tr>\n</thead>\n<tbody>\n<tr><td>${cell}</td><td style="text-align: right">120</td></tr>\n</tbody>\n</table>`;
    const CAPTIONED = structured('What we packed');
    // What the field wrote reads through the browser's check and the intake alike, as it stands.
    const takenAsWritten = async (value) => {
      assert.deepEqual((await call('check', value, FORMS)).reasons, [], value);
      assert.equal(intake(value), pageFile(value), value);
    };

    test('opens as a caption above an editable table, and changes nothing', async () => {
      assert.equal(await call('open', CAPTIONED), 'editor', (await call('notes')).join(' '));
      assert.deepEqual(await call('topBlocks'), ['table_caption', 'table']);
      assert.deepEqual(await call('tableCaptions'), ['What we packed']);
      assert.equal(await page.locator('.kz-kept').count(), 0);
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('value'), CAPTIONED);
    });

    test('takes text in the caption and in a cell, in the structured form, escaped as the format says', async () => {
      await call('open', CAPTIONED);
      await call('focusTableCaption');
      await page.keyboard.type(' & <more>', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), structured('What we packed &amp; &lt;more>'));
      await intoCell(page, page.locator('.ProseMirror td').first());
      await page.keyboard.press('End');
      await page.keyboard.type(' & <pegs>', { delay: KEY_DELAY });
      await call('flush');
      const value = await call('value');
      assert.equal(value, structured('What we packed &amp; &lt;more>', 'Tent &amp; &lt;pegs>'));
      await takenAsWritten(value);
      await call('undoAll');
      assert.equal(await call('value'), CAPTIONED, 'an undo gives the bytes back');
    });

    test('writes marks and links in the caption and in a cell as the format\'s HTML', async () => {
      await call('open', structured('What we packed', 'A tent'));
      await call('selectText', 'packed');
      await call('runMark', 'strong');
      await call('selectText', 'What');
      await call('runMark', 'link', { href: 'https://example.com/?a=1&b=2' });
      await call('selectText', 'tent');
      await call('runMark', 'emphasis');
      await call('flush');
      const value = await call('value');
      assert.equal(value, structured('<a href="https://example.com/?a=1&amp;b=2">What</a> we <strong>packed</strong>', 'A <em>tent</em>'));
      await takenAsWritten(value);
    });

    test('is added to a simple table by the table\'s own control, which makes it structured', async () => {
      await call('open', `Before\n\n${SIMPLE}`);
      await call('focusParagraphEnd', 0);
      assert.equal(await page.getByRole('button', { name: 'Add a caption' }).count(), 0, 'no control until the cursor is in a table');
      await intoCell(page, page.locator('.ProseMirror td').first());
      await page.getByRole('button', { name: 'Add a caption' }).click();
      assert.equal(await call('blockName'), 'table_caption');
      assert.equal(await page.getByRole('button', { name: 'Add a caption' }).count(), 0, 'none for a table with a caption');
      await page.keyboard.type('Source: us', { delay: KEY_DELAY });
      await call('flush');
      const value = await call('value');
      assert.equal(value, `Before\n\n${structured('Source: us')}`);
      await takenAsWritten(value);
      // Enter goes on to the table's first cell.
      await page.keyboard.press('Enter');
      await page.keyboard.type('An ', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), `Before\n\n${structured('Source: us').replace('<th>Item', '<th>An Item')}`);
      assert.deepEqual(await call('tableCaptions'), ['Source: us']);
      await call('undoAll');
      assert.equal(await call('value'), `Before\n\n${SIMPLE}`);
    });

    test('cleared, gives a pipe table back, and has a hint while it is empty', async () => {
      await call('open', CAPTIONED);
      await call('focusTableCaption');
      for (let left = 'What we packed'.length; left > 0; left -= 1) await page.keyboard.press('Backspace');
      await call('flush');
      assert.equal(intake(await call('value')), pageFile(SIMPLE));
      assert.match(await call('value'), /^\| Item \| Price \|\n/);
      assert.equal(await page.locator('.kz-table-caption.is-empty').getAttribute('data-hint'), 'The table’s title');
      await page.keyboard.type('  ', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(intake(await call('value')), pageFile(SIMPLE), 'a caption of spaces is none');
      await call('undoAll');
      assert.equal(await call('value'), CAPTIONED);
    });

    test('is one line, and stays a caption whatever is typed in it', async () => {
      for (const typed of ['# not a heading', '## not a heading', '- not an item', '1. not a list', '> not a quote', '::x', ':::note', '<b>x</b>', '[a](b)', '10:30', '2 * 3 _ 4 ` 5', 'www.example.com', '| a |']) {
        await call('open', structured('x'));
        await call('focusTableCaption');
        await page.keyboard.press('Backspace');
        await page.keyboard.type(typed, { delay: 5 });
        await page.keyboard.press('Shift+Enter');
        await call('flush');
        const value = await call('value');
        assert.deepEqual(await call('tableCaptions'), [typed], value);
        assert.deepEqual((await call('check', value, FORMS)).reasons, [], `${typed}: ${value}`);
        assert.equal(await call('open', value), 'editor', `${typed}: ${value}`);
        assert.deepEqual(await call('tableCaptions'), [typed], value);
      }
    });

    test('left without a table under it, is a paragraph', async () => {
      await call('open', `${CAPTIONED}\n\nAfter`);
      await call('removeBlock', 1);
      assert.deepEqual(await call('topBlocks'), ['paragraph', 'paragraph']);
      assert.equal(await call('value'), 'What we packed\n\nAfter');
    });

    test('takes the click of a cell in the preview to its table, and its own click to the table\'s block', async () => {
      await call('open', `One\n\n${CAPTIONED}\n\nTwo`);
      assert.match((await call('place', { block: 1, path: '1', text: 'WhatwepackedItemPriceTent120' }))?.text ?? '', /Item.*Price.*Tent/);
      assert.equal((await call('place', { block: 2, path: '2', text: 'Two' }))?.text, 'Two');
    });

    test('is not offered for a table with a footer section or merged cells, which stay source to the byte', async () => {
      for (const name of ['structured-table/footer-section', 'structured-table/merged-rows', 'structured-table/header-row-and-caption']) {
        const { body } = fixtures.find((one) => one.name === name);
        assert.equal(await call('open', `${body}\n\nAfter`), 'editor', name);
        assert.equal(await page.locator('.kz-kept').count(), 1, name);
        assert.deepEqual(await call('tableCaptions'), [], name);
        await typeAtTheEnd(' zq');
        assert.equal(await call('value'), `${body}\n\nAfter zq`, name);
      }
    });

    test('opens with a link that opens in a new tab and carries `rel`, which a cell keeps through an edit', async () => {
      const { body } = fixtures.find((one) => one.name === 'structured-table/caption-link-in-a-new-tab');
      assert.equal(await call('open', body), 'editor');
      assert.deepEqual(await call('topBlocks'), ['table_caption', 'table']);
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      await intoCell(page, page.locator('.ProseMirror td').first());
      await page.keyboard.press('End');
      await page.keyboard.type('s', { delay: KEY_DELAY });
      await call('flush');
      const value = await call('value');
      assert.equal(value, body.replace('<td>Tent</td>', '<td>Tents</td>'));
      await takenAsWritten(value);
      await call('undoAll');
      assert.equal(await call('value'), body);
    });

    test('writes a link given *Open in new tab* and a mark, in the caption and in a cell, as its raw tag', async () => {
      await call('open', CAPTIONED);
      await call('selectText', 'packed');
      await call('runMark', 'link', { href: '/kit/', target: '_blank', rel: 'nofollow' });
      await call('selectText', 'Tent');
      await call('runMark', 'link', { href: '/tents/', target: null, rel: 'sponsored' });
      await call('flush');
      const value = await call('value');
      assert.equal(value, structured('What we <a href="/kit/" target="_blank" rel="nofollow">packed</a>', '<a href="/tents/" rel="sponsored">Tent</a>'));
      await takenAsWritten(value);
      assert.equal(await call('open', value), 'editor');
      assert.deepEqual(await call('topBlocks'), ['table_caption', 'table']);
    });

    test('is offered for a table whose link opens in a new tab', async () => {
      await call('open', '| Item |\n| --- |\n| <a href="/tents/" target="_blank">Tent</a> |');
      await intoCell(page, page.locator('.ProseMirror td').first());
      await page.getByRole('button', { name: 'Add a caption' }).click();
      await page.keyboard.type('Kit', { delay: KEY_DELAY });
      await call('flush');
      const value = await call('value');
      assert.equal(value, '<table>\n<caption>Kit</caption>\n<thead>\n<tr><th>Item</th></tr>\n</thead>\n<tbody>\n<tr><td><a href="/tents/" target="_blank">Tent</a></td></tr>\n</tbody>\n</table>');
      await takenAsWritten(value);
    });

    test('takes no formula in its table, typed, from the toolbar or pasted, and stays structured', async () => {
      await call('open', CAPTIONED);
      await intoCell(page, page.locator('.ProseMirror td').first());
      await page.keyboard.press('End');
      await page.keyboard.type(' $x$', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), structured('What we packed', 'Tent $x$'), 'typed, it stays text');
      await call('selectText', 'Tent');
      assert.equal(await call('runCommand', 'KonziloInsertFormula'), false, 'the toolbar\'s formula is not on offer');
      assert.equal(await page.locator('dialog.kz-dialog[open]').count(), 0);
      await call('paste', { text: '$y$' });
      await call('flush');
      assert.equal(await call('value'), structured('What we packed', 'Tent $x$'), 'pasted, it is not taken');
      await takenAsWritten(await call('value'));
    });

    test('is not offered where a table holds a formula, which the structured form cannot write', async () => {
      await call('open', '| A |\n| --- |\n| $x$ |');
      await intoCell(page, page.locator('.ProseMirror td').first());
      assert.equal(await page.getByRole('button', { name: 'Add a caption' }).count(), 0);
      assert.equal(await call('runCommand', 'KonziloAddTableCaption'), false);
    });
  });

  describe('a table\'s note', () => {
    const SIMPLE = '| Item | Price |\n| --- | ---: |\n| Tent | 120 |';
    const TABLE = (caption = null, cell = 'Tent') => ['<table>', ...(caption === null ? [] : [`<caption>${caption}</caption>`]), '<thead>', '<tr><th>Item</th><th style="text-align: right">Price</th></tr>', '</thead>', '<tbody>', `<tr><td>${cell}</td><td style="text-align: right">120</td></tr>`, '</tbody>', '</table>'].join('\n');
    const noted = (note, caption = null, cell = 'Tent') => `<figure>\n${TABLE(caption, cell)}\n<figcaption>${note}</figcaption>\n</figure>`;
    const NOTED = noted('Source: the packing list');
    const takenAsWritten = async (value) => {
      assert.deepEqual((await call('check', value, FORMS)).reasons, [], value);
      assert.equal(intake(value), pageFile(value), value);
    };

    test('opens as a note under an editable table, with a caption above it or not, and changes nothing', async () => {
      for (const body of [NOTED, noted('Source: <a href="https://example.com/list">the <em>list</em></a>', 'What we packed')]) {
        assert.equal(await call('open', body), 'editor', (await call('notes')).join(' '));
        assert.deepEqual(await call('topBlocks'), body.includes('<caption>') ? ['table_caption', 'table', 'table_note'] : ['table', 'table_note']);
        assert.equal(await page.locator('.kz-kept').count(), 0);
        await call('poke');
        assert.deepEqual(await call('changes'), [], body);
        assert.equal(await call('value'), body);
      }
      assert.deepEqual(await call('tableNotes'), ['Source: the list']);
    });

    test('is added by the table\'s own control under it, typed, formatted, and undone to the byte', async () => {
      await call('open', `Before\n\n${SIMPLE}`);
      assert.equal(await page.getByRole('button', { name: 'Add a note' }).count(), 0, 'no control until the cursor is in a table');
      await intoCell(page, page.locator('.ProseMirror td').first());
      await page.getByRole('button', { name: 'Add a note' }).click();
      assert.equal(await call('blockName'), 'table_note');
      assert.equal(await page.getByRole('button', { name: 'Add a note' }).count(), 0, 'none for a table with a note');
      await page.keyboard.type('Source: us & <them>', { delay: KEY_DELAY });
      await call('selectText', 'us');
      await call('runMark', 'emphasis');
      await call('flush');
      const value = await call('value');
      assert.equal(value, `Before\n\n${noted('Source: <em>us</em> &amp; &lt;them>')}`);
      await takenAsWritten(value);
      assert.deepEqual(await call('tableNotes'), ['Source: us & <them>']);
      await call('undoAll');
      assert.equal(await call('value'), `Before\n\n${SIMPLE}`, 'an undo gives the bytes back');
    });

    test('stands with a caption, each written in its place', async () => {
      await call('open', SIMPLE);
      await intoCell(page, page.locator('.ProseMirror td').first());
      await page.getByRole('button', { name: 'Add a caption' }).click();
      await page.keyboard.type('What we packed', { delay: KEY_DELAY });
      await intoCell(page, page.locator('.ProseMirror td').first());
      await page.getByRole('button', { name: 'Add a note' }).click();
      await page.keyboard.type('Source: us', { delay: KEY_DELAY });
      await call('flush');
      const value = await call('value');
      assert.equal(value, noted('Source: us', 'What we packed'));
      await takenAsWritten(value);
      assert.deepEqual((await call('topBlocks')).slice(0, 3), ['table_caption', 'table', 'table_note']);
    });

    test('cleared, takes its figure with it, and gives a pipe table back where nothing else holds the table structured', async () => {
      await call('open', NOTED);
      await call('focusTableNote');
      for (let left = 'Source: the packing list'.length; left > 0; left -= 1) await page.keyboard.press('Backspace');
      await call('flush');
      assert.equal(intake(await call('value')), pageFile(SIMPLE));
      assert.match(await call('value'), /^\| Item \| Price \|\n/);
      assert.equal(await page.locator('.kz-table-note.is-empty').getAttribute('data-hint'), 'A note, such as the source of its figures');
      await page.keyboard.type('  ', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(intake(await call('value')), pageFile(SIMPLE), 'a note of spaces is none');
      await call('undoAll');
      assert.equal(await call('value'), NOTED);
      const captioned = noted('Source: us', 'What we packed');
      await call('open', captioned);
      await call('focusTableNote');
      for (let left = 'Source: us'.length; left > 0; left -= 1) await page.keyboard.press('Backspace');
      await call('flush');
      assert.equal(await call('value'), TABLE('What we packed'), 'a caption keeps it structured');
    });

    test('is one line, stays a note whatever is typed in it, and Enter leaves it for a paragraph under it', async () => {
      for (const typed of ['# not a heading', '- not an item', '> not a quote', ':::note', '<b>x</b>', '| a |']) {
        await call('open', noted('x'));
        await call('focusTableNote');
        await page.keyboard.press('Backspace');
        await page.keyboard.type(typed, { delay: 5 });
        await page.keyboard.press('Shift+Enter');
        await call('flush');
        const value = await call('value');
        assert.deepEqual(await call('tableNotes'), [typed], value);
        assert.deepEqual((await call('check', value, FORMS)).reasons, [], `${typed}: ${value}`);
        assert.equal(await call('open', value), 'editor', `${typed}: ${value}`);
        assert.deepEqual(await call('tableNotes'), [typed], value);
      }
      await call('open', NOTED);
      await call('focusTableNote');
      await page.keyboard.press('Enter');
      await page.keyboard.type('After', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), `${NOTED}\n\nAfter`);
      assert.deepEqual((await call('topBlocks')).slice(0, 3), ['table', 'table_note', 'paragraph']);
    });

    test('left without a table above it, is a paragraph', async () => {
      await call('open', `Before\n\n${NOTED}\n\nAfter`);
      await call('removeBlock', 1);
      assert.deepEqual(await call('topBlocks'), ['paragraph', 'paragraph', 'paragraph']);
      assert.equal(await call('value'), 'Before\n\nSource: the packing list\n\nAfter');
    });

    test('takes the click of the note in the preview to its table, and the next block\'s to that block', async () => {
      await call('open', `One\n\n${noted('Source: us', 'What we packed')}\n\nTwo`);
      assert.match((await call('place', { block: 1, path: '1', text: 'WhatwepackedItemPriceTent120Source:us' }))?.text ?? '', /Item.*Price.*Tent/);
      assert.equal((await call('place', { block: 2, path: '2', text: 'Two' }))?.text, 'Two');
    });

    test('is not offered for a table with a footer section, which stays source to the byte with its note', async () => {
      const { body } = fixtures.find((one) => one.name === 'structured-table/note-and-footer');
      assert.equal(await call('open', `${body}\n\nAfter`), 'editor');
      assert.equal(await page.locator('.kz-kept').count(), 1);
      assert.deepEqual(await call('tableNotes'), []);
      await typeAtTheEnd(' zq');
      assert.equal(await call('value'), `${body}\n\nAfter zq`);
    });

    test('takes no formula in its table, and is not offered where a table holds one', async () => {
      await call('open', NOTED);
      await intoCell(page, page.locator('.ProseMirror td').first());
      await page.keyboard.press('End');
      await page.keyboard.type(' $x$', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), noted('Source: the packing list', null, 'Tent $x$'), 'typed, it stays text');
      await call('open', '| A |\n| --- |\n| $x$ |');
      await intoCell(page, page.locator('.ProseMirror td').first());
      assert.equal(await page.getByRole('button', { name: 'Add a note' }).count(), 0);
      assert.equal(await call('runCommand', 'KonziloAddTableNote'), false);
    });
  });

  test('has asked nothing outside, and broken no policy', () => {
    assert.deepEqual(seen.outside, []);
    assert.deepEqual(seen.refused, []);
  });

  describe('a formula', () => {
    const dialogNamed = (name) => page.getByRole('dialog', { name });
    const latex = (dialog) => dialog.getByRole('textbox', { name: 'LaTeX' });
    const done = async (dialog) => {
      await dialog.getByRole('button', { name: 'Done' }).click();
      await dialog.waitFor({ state: 'detached' });
      await call('flush');
    };

    test('opens as Temml draws it, in the text and as a block, and changes nothing', async () => {
      const body = 'The area is $\\pi r^2$.\n\n$$\n\\int_0^1 x \\, dx\n$$';
      assert.equal(await call('open', body), 'editor', (await call('notes')).join(' '));
      assert.equal(await page.locator('.kz-formula math annotation').textContent(), '\\pi r^2');
      assert.equal(await page.locator('.kz-formula-field math[display="block"] annotation').textContent(), '\\int_0^1 x \\, dx');
      assert.equal(await page.locator('.kz-kept').count(), 0);
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('value'), body);
    });

    test('is typed between two $ by Pandoc\'s rule, and a price stays text', async () => {
      await call('open', '');
      await typeAtTheEnd('A $x^2$ b');
      assert.equal(await page.locator('.kz-formula').count(), 1);
      await page.keyboard.press('Enter');
      await page.keyboard.type('It costs $5 and $10', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await page.locator('.kz-formula').count(), 1, 'no formula of a price');
      assert.equal(intake(await call('value')), pageFile('A $x^2$ b\n\nIt costs $5 and $10'));
    });

    test('is made of the text selected from the toolbar', async () => {
      await call('open', 'A x^2 b');
      await call('selectText', 'x^2');
      await page.locator('.milkdown-toolbar [aria-label="Formula"]').click();
      const adding = dialogNamed('Add a formula');
      await adding.waitFor();
      assert.equal(await latex(adding).inputValue(), 'x^2');
      await done(adding);
      assert.equal(await call('value'), 'A $x^2$ b');
    });

    test('opens in its dialog by a click, drawn as it is typed, which takes no formula Temml cannot read', async () => {
      await call('open', 'A $x$ b');
      await page.locator('.kz-formula').click();
      const editing = dialogNamed('Edit the formula');
      await editing.waitFor();
      assert.equal(await latex(editing).inputValue(), 'x');
      await latex(editing).fill('\\foo');
      await editing.getByRole('button', { name: 'Done' }).click();
      assert.match(await editing.getByRole('alert').textContent(), /cannot read ‘\\foo’ in it; correct its LaTeX \(Temml says: Unsupported function name: \\foo\)/);
      await latex(editing).fill('y^2');
      assert.equal(await editing.locator('.kz-formula-preview math annotation').textContent(), 'y^2');
      await latex(editing).fill('a $ b');
      await editing.getByRole('button', { name: 'Done' }).click();
      assert.match(await editing.getByRole('alert').textContent(), /cannot hold a \$/);
      await latex(editing).fill('y^2');
      await done(editing);
      assert.equal(await call('value'), 'A $y^2$ b');
    });

    test('as a block, comes from the block menu, and its pen edits and removes it', async () => {
      await call('open', 'One');
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/formula', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Block formula' }).waitFor();
      await page.keyboard.press('Enter');
      const adding = dialogNamed('Add a block formula');
      await adding.waitFor();
      await latex(adding).fill('a^2 + b^2\n= c^2');
      await done(adding);
      assert.equal(await call('value'), 'One\n\n$$\na^2 + b^2\n= c^2\n$$');
      assert.deepEqual((await call('check', await call('value'), FORMS)).reasons, []);
      await page.getByRole('button', { name: 'Edit the block formula' }).click();
      const editing = dialogNamed('Edit the block formula');
      await editing.getByRole('button', { name: 'Remove the formula' }).click();
      await editing.getByRole('button', { name: 'Remove' }).click();
      await editing.waitFor({ state: 'detached' });
      await call('flush');
      assert.equal(await call('value'), 'One');
    });

    test('where a type takes none, a $ is text, and nothing offers one', async () => {
      assert.equal(await call('open', 'A $x$ b', { elements: ['paragraph', 'heading'] }), 'editor');
      assert.equal(await page.locator('.kz-formula').count(), 0);
      await typeAtTheEnd(' and $y$');
      assert.equal(await page.locator('.kz-formula').count(), 0);
      assert.equal(await call('value'), 'A $x$ b and $y$');
      await call('selectText', 'b');
      await page.locator('.milkdown-toolbar [aria-label="Bold"]').waitFor();
      assert.equal(await page.locator('.milkdown-toolbar [aria-label="Formula"]').count(), 0);
    });

    test('the early check refuses what the intake refuses', async () => {
      const body = 'A $\\foo$ b';
      assert.equal(await call('open', body), 'editor');
      assert.match((await call('check', body, FORMS)).reasons.join(), /cannot read ‘\\foo’ in it; correct its LaTeX \(Temml says: Unsupported function name: \\foo\)/);
    });
  });

  describe('a post list', () => {
    const adding = () => page.getByRole('dialog', { name: 'Add a post list' });
    const editing = () => page.getByRole('dialog', { name: 'Edit the post list' });
    const sentence = () => page.locator('.kz-post-list-sentence');
    const LIST = '::post-list{type="article" include="category:n1ews" exclude="category:sp0rt" order="title" offset="1" presentation="cards" columns="3"}';
    const opened = (body, options = {}) => call('open', body, { lists: LISTS, terms: TERMS, ...options });
    const done = async (dialog) => {
      await dialog.getByRole('button', { name: 'Done' }).click();
      await dialog.waitFor({ state: 'detached' });
      await call('flush');
    };
    const openMenu = async () => {
      await call('focusEnd');
      if (!(await call('atEmptyBlock'))) await page.keyboard.press('Enter');
      await page.keyboard.type('/post', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Post list' }).waitFor();
      await page.keyboard.press('Enter');
      await adding().waitFor();
    };

    test('opens as a sentence of what it shows, and changes nothing', async () => {
      const body = `One\n\n${LIST}\n\n::post-list{presentation="list" type="page"}\n\nTwo`;
      assert.equal(await opened(body), 'editor', (await call('notes')).join(' '));
      assert.equal(await page.locator('.kz-kept').count(), 0);
      assert.deepEqual(await call('postLists'), [LIST, '::post-list{presentation="list" type="page"}']);
      await page.locator('.kz-post-list-sentence', { hasText: 'News' }).waitFor();
      assert.deepEqual(await sentence().allTextContents(), ['10 articles in News and not in Sport, by title, from the 2nd, as Cards (Columns: 3).', '10 pages, as List.']);
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('value'), body);
    });

    test('reads in the interface language', async () => {
      await opened(LIST, { language: 'sv', lists: SWEDISH_LISTS, terms: { categories: [{ id: 'n1ews', name: 'Nyheter' }, { id: 'sp0rt', name: 'Sport' }] } });
      await page.locator('.kz-post-list-sentence', { hasText: 'Nyheter' }).waitFor();
      assert.equal(await sentence().textContent(), '10 artiklar i Nyheter och inte i Sport, efter titel, från den 2:a, som Kort (Kolumner: 3).');
    });

    test('from `/post-list`, writes each setting of its dialog in its exact form, and undo takes it out', async () => {
      await opened('One');
      await openMenu();
      const dialog = adding();
      assert.equal(await dialog.getByRole('spinbutton', { name: 'Number of posts' }).inputValue(), '10', 'each with its default');
      assert.equal(await dialog.getByRole('spinbutton', { name: 'Posts to skip first' }).inputValue(), '0');
      assert.equal(await dialog.getByRole('checkbox', { name: 'Leave out this post' }).isChecked(), true);
      assert.equal(await dialog.getByRole('checkbox', { name: 'Leave out posts shown above' }).isChecked(), true);
      assert.equal(await dialog.getByRole('button', { name: 'Remove the post list' }).count(), 0);
      await dialog.getByRole('combobox', { name: 'Posts of the type' }).selectOption('article');
      await dialog.getByRole('combobox', { name: 'Shown as' }).selectOption('cards');
      const include = dialog.getByLabel('Include posts in a term of Categories');
      await include.waitFor();
      await page.waitForFunction(() => !document.querySelector('.kz-post-list-term').disabled);
      await include.fill('news');
      await include.press('Enter');
      await include.fill('Cult');
      await include.press('Enter');
      const exclude = dialog.getByLabel('Leave out posts in a term of Categories');
      await exclude.fill('Sport');
      await exclude.press('Enter');
      assert.deepEqual(await dialog.locator('.kz-post-list-chip > span').allTextContents(), ['News', 'Culture', 'Sport']);
      await dialog.getByRole('button', { name: 'Add a condition' }).click();
      await dialog.getByRole('combobox', { name: 'Field' }).selectOption('price');
      await dialog.getByRole('combobox', { name: 'Comparison' }).selectOption('<');
      await dialog.getByRole('spinbutton', { name: 'Value' }).fill('10');
      await dialog.getByRole('combobox', { name: 'Order' }).selectOption('price');
      await dialog.getByRole('combobox', { name: 'Direction' }).selectOption('descending');
      await dialog.getByRole('spinbutton', { name: 'Number of posts' }).fill('3');
      await dialog.getByRole('spinbutton', { name: 'Posts to skip first' }).fill('2');
      await dialog.getByRole('checkbox', { name: 'Leave out this post' }).uncheck();
      await dialog.getByRole('checkbox', { name: 'Pages of its own' }).check();
      assert.equal(await dialog.getByRole('checkbox', { name: 'On the first page alone' }).isDisabled(), true, 'which the list with pages does not take');
      await dialog.getByRole('combobox', { name: 'Columns' }).selectOption('3');
      await dialog.getByRole('textbox', { name: 'Text when no post matches' }).fill('Nothing "yet"');
      assert.equal(await call('value'), 'One', 'nothing changes before it is done');
      await done(dialog);
      const line = '::post-list{type="article" include="category:n1ews,cu1t" exclude="category:sp0rt" where="price<10" order="price" direction="descending" offset="2" number="3" leaveOutThis="false" pages="true" presentation="cards" empty="Nothing &quot;yet&quot;" columns="3"}';
      assert.equal(await call('value'), `One\n\n${line}`);
      assert.equal(await sentence().textContent(), '3 articles in News or Culture and not in Sport where price < 10, by price, descending, from the 3rd, this post among them, with pages of its own, as Cards (Columns: 3).');
      assert.deepEqual((await call('check', await call('value'), FORMS)).reasons, []);
      await call('undoAll');
      assert.equal(await call('value'), 'One');
    });

    test('leaves out every setting at its default', async () => {
      await opened('');
      await openMenu();
      await adding().getByRole('combobox', { name: 'Posts of the type' }).selectOption('article');
      await adding().getByRole('combobox', { name: 'Shown as' }).selectOption('list');
      await done(adding());
      assert.equal(await call('value'), '::post-list{type="article" presentation="list"}');
    });

    test('needs a type and a presentation, and takes no list the site would refuse', async () => {
      await opened('');
      await openMenu();
      const dialog = adding();
      const alert = dialog.getByRole('alert');
      await dialog.getByRole('button', { name: 'Done' }).click();
      assert.match(await alert.textContent(), /Choose the type/);
      await dialog.getByRole('combobox', { name: 'Posts of the type' }).selectOption('article');
      await dialog.getByRole('button', { name: 'Done' }).click();
      assert.match(await alert.textContent(), /Choose how the list is shown/);
      await dialog.getByRole('combobox', { name: 'Shown as' }).selectOption('list');
      await dialog.getByRole('spinbutton', { name: 'Number of posts' }).fill('101');
      await dialog.getByRole('button', { name: 'Done' }).click();
      assert.match(await alert.textContent(), /from 1 to 100/);
      await dialog.getByRole('spinbutton', { name: 'Number of posts' }).fill('5');
      await dialog.getByRole('button', { name: 'Add a condition' }).click();
      await dialog.getByRole('combobox', { name: 'Field' }).selectOption('price');
      await dialog.getByRole('button', { name: 'Done' }).click();
      assert.match(await alert.textContent(), /price/, 'a condition without its value, in the words of the list\'s own check');
      await dialog.getByRole('button', { name: 'Remove the condition' }).click();
      const include = dialog.getByLabel('Include posts in a term of Categories');
      await page.waitForFunction(() => !document.querySelector('.kz-post-list-term').disabled);
      await include.fill('Nowhere');
      await include.press('Enter');
      assert.match(await alert.textContent(), /No term of Categories is called Nowhere/);
      await done(dialog);
      assert.equal(await call('value'), '::post-list{type="article" number="5" presentation="list"}');
    });

    test('opens its dialog again by a click and by Enter, and changes nothing when left or done unchanged', async () => {
      const body = `One\n\n${LIST}`;
      await opened(body);
      await page.locator('.kz-post-list-sentence', { hasText: 'News' }).waitFor();
      await sentence().click();
      await editing().waitFor();
      assert.equal(await editing().getByRole('combobox', { name: 'Posts of the type' }).inputValue(), 'article');
      assert.equal(await editing().getByRole('combobox', { name: 'Order' }).inputValue(), 'title');
      assert.equal(await editing().getByRole('spinbutton', { name: 'Posts to skip first' }).inputValue(), '1');
      assert.equal(await editing().getByRole('combobox', { name: 'Columns' }).inputValue(), '3');
      assert.deepEqual(await editing().locator('.kz-post-list-chip > span').allTextContents(), ['News', 'Sport']);
      await editing().getByRole('spinbutton', { name: 'Number of posts' }).fill('4');
      await page.keyboard.press('Escape');
      await editing().waitFor({ state: 'detached' });
      await sentence().click();
      await editing().getByRole('button', { name: 'Cancel' }).click();
      await editing().waitFor({ state: 'detached' });
      await call('chooseBlock', 1);
      await page.keyboard.press('Enter');
      await editing().waitFor();
      await done(editing());
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('value'), body);
      await sentence().click();
      await editing().getByRole('spinbutton', { name: 'Number of posts' }).fill('4');
      await editing().getByRole('spinbutton', { name: 'Number of posts' }).press('Enter');
      await editing().waitFor({ state: 'detached' });
      await call('flush');
      assert.equal(await call('value'), 'One\n\n::post-list{type="article" include="category:n1ews" exclude="category:sp0rt" order="title" offset="1" number="4" presentation="cards" columns="3"}');
      await call('undoAll');
      assert.equal(await call('value'), body);
    });

    test('leaves out a term no longer there with a warning, and a group left without terms with it', async () => {
      const body = '::post-list{type="article" include="category:n1ews,g0ne topics:a1so" presentation="list"}';
      await opened(body);
      await page.locator('.kz-post-list-warnings li').first().waitFor();
      assert.deepEqual(await page.locator('.kz-post-list-warnings li').allTextContents(), [
        'A term of Categories is no longer there (g0ne), so it is left out of the list.',
        'A term of Topics is no longer there (a1so), so it is left out of the list.',
      ]);
      assert.equal(await sentence().textContent(), '10 articles in News, as List.');
      await call('poke');
      assert.equal(await call('value'), body, 'and opening it changes nothing');
      await sentence().click();
      assert.match(await editing().locator('.kz-post-list-gone').textContent(), /no longer there \(g0ne\).*no longer there \(a1so\)/s);
      await done(editing());
      assert.equal(await call('value'), '::post-list{type="article" include="category:n1ews" presentation="list"}');
    });

    test('comes out only when asked twice, and back with undo', async () => {
      const body = `One\n\n${LIST}\n\nTwo`;
      await opened(body);
      await sentence().click();
      await editing().getByRole('button', { name: 'Remove the post list' }).click();
      assert.match(await editing().textContent(), /Remove this post list from the text\?/);
      await editing().getByRole('button', { name: 'Keep the post list' }).click();
      await editing().getByRole('button', { name: 'Remove the post list' }).click();
      await editing().getByRole('button', { name: 'Remove', exact: true }).click();
      await editing().waitFor({ state: 'detached' });
      await call('flush');
      assert.equal(await call('value'), 'One\n\nTwo');
      await call('undoAll');
      assert.equal(await call('value'), body);
    });

    test('stays source where its dialog could not hold it, or the type takes none, and is not on offer there', async () => {
      for (const kept of ['::post-list{type="article" include="category"}', '::post-list{#top type="article"}']) {
        assert.equal(await opened(kept), 'editor', kept);
        assert.equal(await page.locator('.kz-kept').count(), 1, kept);
        assert.deepEqual(await call('postLists'), [], kept);
      }
      assert.equal(await opened(`One\n\n${LIST}`, { elements: ['paragraph', 'heading'] }), 'editor');
      assert.equal(await page.locator('.kz-kept').count(), 1);
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li').first().waitFor();
      assert.ok(!(await page.locator('.milkdown-slash-menu li').allTextContents()).some((label) => label.includes('Post list')));
    });

    test('stands as one block, dragged whole', async () => {
      await opened(`One\n\n${LIST}\n\nTwo`);
      await call('chooseBlock', 1);
      assert.deepEqual(await call('topBlocks'), ['paragraph', 'konzilo_post_list', 'paragraph']);
      assert.equal(await page.locator('.kz-post-list-field').getAttribute('draggable'), 'true', 'as a whole');
    });
  });

  describe('a component of the site\'s own', () => {
    // A site with a leaf of each kind and a container of its own, and its components as the editor's
    // configuration gives them.
    const declared = {
      ...everyElement,
      components: {
        'site-banner': {
          label: 'Banner',
          form: 'leaf',
          body: 'none',
          attributes: {
            tone: { type: 'string', label: 'Tone', values: ['calm', 'loud'], default: 'calm' },
            anchor: { type: 'string', label: 'Anchor', pattern: '^[a-z-]*$', default: '', refusal: '"{value}" is no anchor; write lowercase letters and hyphens' },
            width: { type: 'integer', label: 'Width', default: 1 },
            wide: { type: 'boolean', label: 'Wide', default: false },
          },
        },
        'site-eyebrow': { label: 'Eyebrow', form: 'leaf', body: 'text' },
        'site-list': { label: 'Series', form: 'container', body: 'blocks' },
      },
      types: { page: { ...everyElement.types.page, elements: [...everyElement.types.page.elements, 'site-banner', 'site-eyebrow', 'site-list'] } },
    };
    const { components } = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' }).konzilo;
    const elements = declared.types.page.elements;
    const opened = (body, options = {}) => call('open', body, { components, elements, ...options });
    const intakeOf = (body) => {
      const result = run({ [pagePath]: pageSource(body) }, declared);
      return { refusals: result.refusals.map((one) => one.message), body: bodyOf(written(result)['pages/hello-world.md'] ?? '') };
    };
    const frame = (name) => page.locator(`.kz-component[data-component="${name}"]`);
    const control = (name, label) => frame(name).getByLabel(label, { exact: true });
    const place = async (label) => {
      await call('focusEnd');
      if (!(await call('atEmptyBlock'))) await page.keyboard.press('Enter');
      await page.keyboard.type(`/${label}`, { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu li.hover', { hasText: label }).waitFor();
      await page.keyboard.press('Enter');
    };

    test('opens in a frame that names it, with its form and its label in place, and changes nothing', async () => {
      const body = 'One\n\n::site-banner{tone="loud" anchor="the-start" width="3" wide="true"}\n\n::site-eyebrow[Opening _hours_ with **all** `of` [it](/a-guide/)]\n\nTwo';
      assert.equal(intakeOf(body).body, body, 'the exact form');
      assert.equal(await opened(body), 'editor');
      assert.deepEqual(await call('components'), [
        { name: 'site-banner', attributes: { tone: 'loud', anchor: 'the-start', width: '3', wide: 'true' }, text: '' },
        { name: 'site-eyebrow', attributes: {}, text: 'Opening hours with all of it' },
      ]);
      assert.equal(await frame('site-banner').locator('.kz-component-label').textContent(), 'Banner');
      assert.equal(await frame('site-eyebrow').locator('.kz-component-label').textContent(), 'Eyebrow');
      assert.equal(await control('site-banner', 'Tone').inputValue(), 'loud');
      assert.equal(await control('site-banner', 'Anchor').inputValue(), 'the-start');
      assert.equal(await control('site-banner', 'Width').inputValue(), '3');
      assert.equal(await control('site-banner', 'Wide').isChecked(), true);
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('written'), body);
    });

    test('keeps a leaf written otherwise than the exact form as a kept block, as a form is kept, and writes nothing', async () => {
      const otherwise = ["::site-banner{wide=true tone='loud'}", '::site-banner{width="3" tone="loud"}', '::site-banner{tone="calm"}', '::site-eyebrow'];
      const body = [...otherwise, '::site-eyebrow[]'].join('\n\n');
      assert.equal(await opened(body), 'editor');
      assert.deepEqual(await call('topBlocks'), ['konzilo_kept', 'konzilo_kept', 'konzilo_kept', 'konzilo_kept', 'konzilo_labelled_leaf']);
      assert.deepEqual((await call('check', body, FORMS, {}, elements)).reasons, [], 'which the intake takes, and evens out');
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      await call('focusLabel');
      await page.keyboard.type('Hi', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), `${otherwise.join('\n\n')}\n\n::site-eyebrow[Hi]`);
    });

    test('from the block menu, a leaf with no body and one with a label, written in the exact form', async () => {
      await opened('One');
      await place('Banner');
      await call('flush');
      assert.equal(await call('value'), 'One\n\n::site-banner');
      await place('Eyebrow');
      await page.keyboard.type('Every day', { delay: KEY_DELAY });
      await page.keyboard.press('Enter');
      await page.keyboard.type('After', { delay: KEY_DELAY });
      await call('flush');
      const value = await call('value');
      assert.equal(value, 'One\n\n::site-banner\n\n::site-eyebrow[Every day]\n\nAfter');
      assert.deepEqual(intakeOf(value), { refusals: [], body: value });
      assert.deepEqual((await call('check', value, FORMS, {}, elements)).reasons, []);
    });

    test('offers only the components the type takes, by their labels', async () => {
      await opened('One', { elements: [...everyElement.types.page.elements, 'site-eyebrow'] });
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/', { delay: KEY_DELAY });
      await page.locator('.milkdown-slash-menu[data-show="true"]').waitFor();
      const offered = await page.locator('.milkdown-slash-menu li').allTextContents();
      assert.ok(offered.some((label) => /Eyebrow/.test(label)), offered.join());
      assert.ok(!offered.some((label) => /Banner|Series/.test(label)), offered.join());
      await page.keyboard.press('Escape');
    });

    test('sets each attribute through its control, leaves one at its default out, and writes the declared order', async () => {
      await opened('::site-banner');
      await control('site-banner', 'Wide').check();
      await control('site-banner', 'Width').fill('3');
      await control('site-banner', 'Tone').selectOption('loud');
      await control('site-banner', 'Anchor').fill('the-start');
      await call('flush');
      assert.equal(await call('value'), '::site-banner{tone="loud" anchor="the-start" width="3" wide="true"}');
      await control('site-banner', 'Tone').selectOption('calm');
      await control('site-banner', 'Width').fill('1');
      await control('site-banner', 'Wide').uncheck();
      await call('flush');
      assert.equal(await call('value'), '::site-banner{anchor="the-start"}');
      await control('site-banner', 'Anchor').fill('');
      await call('flush');
      assert.equal(await call('value'), '::site-banner');
      assert.match(await frame('site-banner').textContent(), /calm \(default\)/);
      assert.equal(await control('site-banner', 'Width').getAttribute('placeholder'), '1');
      assert.match(await frame('site-banner').textContent(), /Default: off/);
    });

    test('takes a change of an attribute as one undo', async () => {
      await opened('::site-banner\n\nOne');
      await control('site-banner', 'Tone').selectOption('loud');
      await call('flush');
      assert.equal(await call('value'), '::site-banner{tone="loud"}\n\nOne');
      await call('undoAll');
      assert.equal(await call('value'), '::site-banner\n\nOne');
      assert.equal(await control('site-banner', 'Tone').inputValue(), 'calm');
    });

    test('refuses a value it does not take in the site\'s own words, on its frame and at Save', async () => {
      await opened('::site-banner');
      await control('site-banner', 'Anchor').fill('Not One');
      await call('flush');
      const value = await call('value');
      assert.equal(value, '::site-banner{anchor="Not One"}');
      const words = '"Not One" is no anchor; write lowercase letters and hyphens';
      assert.equal(await frame('site-banner').locator('.kz-component-refusal:visible').textContent(), words);
      assert.ok((await call('check', value, FORMS, {}, elements)).reasons.some((reason) => reason.includes(words)));
      assert.ok(intakeOf(value).refusals.some((reason) => reason.includes(words)));
      await control('site-banner', 'Anchor').fill('the-end');
      assert.equal(await frame('site-banner').locator('.kz-component-refusal:visible').count(), 0);
    });

    test('shows a value from the source that it does not take, and refuses it', async () => {
      assert.equal(await opened('::site-banner{tone="shrill"}'), 'editor');
      assert.equal(await control('site-banner', 'Tone').inputValue(), 'shrill');
      assert.match(await frame('site-banner').locator('.kz-component-refusal:visible').textContent(), /shrill/);
    });

    test('writes a label\'s inline formats as the format gives them', async () => {
      await opened('::site-eyebrow[Opening]');
      await call('focusLabel');
      await page.keyboard.type(' hours now [1] x^2 a:b', { delay: KEY_DELAY });
      await call('selectText', 'hours');
      await call('runMark', 'emphasis');
      await call('selectText', 'now');
      await call('runMark', 'strong');
      await call('flush');
      const value = await call('value');
      assert.equal(value, '::site-eyebrow[Opening _hours_ **now** \\[1\\] x^2 a\\:b]');
      assert.deepEqual(intakeOf(value).refusals, []);
      assert.equal(await opened(value), 'editor');
      assert.deepEqual((await call('components'))[0].text, 'Opening hours now [1] x^2 a:b');
    });

    test('has one line of label: a line break is none of its, and Enter leaves it', async () => {
      await opened('::site-eyebrow[Opening]');
      await call('focusLabel');
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Next', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), '::site-eyebrow[Opening]\n\nNext');
    });

    test('is removed as a whole: chosen by its handle, or emptied of its label', async () => {
      await opened('One\n\n::site-banner{tone="loud"}\n\nTwo');
      await frame('site-banner').locator('.kz-component-label').hover();
      const handle = page.locator('.milkdown-block-handle[data-show="true"] .operation-item');
      await handle.nth(1).waitFor();
      await handleStill(page, frame('site-banner'));
      const { x, y, width, height } = await handle.nth(1).boundingBox();
      await page.mouse.move(x + width / 2, y + height / 2);
      await page.mouse.down();
      await page.mouse.up();
      // The handle gives the focus back to the text a frame later.
      await page.waitForFunction(() => document.activeElement?.classList.contains('ProseMirror'));
      assert.equal(await call('selectionIsNode'), 'konzilo_leaf');
      await page.keyboard.press('Backspace');
      await call('flush');
      assert.equal(await call('value'), 'One\n\nTwo');
      await opened('One\n\n::site-eyebrow[Hi]');
      await call('focusLabel');
      for (let left = 3; left > 0; left -= 1) await page.keyboard.press('Backspace');
      await page.keyboard.type('Plain', { delay: KEY_DELAY });
      await call('flush');
      assert.equal(await call('value'), 'One\n\nPlain');
    });

    test('moves by its handle, whole', async () => {
      await opened('::site-eyebrow[Opening _hours_]\n\nOne\n\nTwo');
      await frame('site-eyebrow').locator('.kz-component-label').hover();
      const handle = page.locator('.milkdown-block-handle[data-show="true"] .operation-item');
      await handle.nth(1).waitFor();
      await handleStill(page, frame('site-eyebrow'));
      const from = await handle.nth(1).boundingBox();
      const to = await page.locator('.milkdown .ProseMirror > p').last().boundingBox();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + 20, to.y + to.height - 2, { steps: 12 });
      await page.mouse.up();
      // The drop indicator hides itself 30 ms after the drop, by a timer of its own, and the
      // browser's dragend comes after that; neither shows on the value read next.
      await page.waitForTimeout(300);
      await call('flush');
      assert.equal(await call('value'), 'One\n\nTwo\n\n::site-eyebrow[Opening _hours_]');
    });

    test('one the type does not take, or the site no longer declares, stays a kept block and is refused at Save', async () => {
      const body = '::site-banner{tone="loud"}\n\n::site-eyebrow[Hello]';
      const without = everyElement.types.page.elements;
      assert.equal(await opened(body, { elements: without }), 'editor');
      assert.deepEqual(await call('topBlocks'), ['konzilo_kept', 'konzilo_kept']);
      assert.equal((await call('check', body, FORMS, {}, without)).reasons.length, 2);
      assert.equal(await opened(body, { components: {} }), 'editor');
      assert.deepEqual(await call('topBlocks'), ['konzilo_kept', 'konzilo_kept']);
      assert.equal((await call('check', body, FORMS, {}, elements)).reasons.length, 2);
      await call('poke');
      assert.deepEqual(await call('changes'), []);
    });

    test('one the field cannot hold stays a kept block, for the check to speak of', async () => {
      for (const body of ['::site-banner{colour="red"}', '::site-banner[A label]', '::site-eyebrow[Hi]{#an-id}', '::site-banner{tone="loud"} after']) {
        assert.equal(await opened(body), 'editor', body);
        assert.deepEqual(await call('topBlocks'), ['konzilo_kept'], body);
      }
    });

    test('is not on offer, nor a form or the right to object, in the body field of the structure field\'s paragraph', async () => {
      await page.evaluate(([value, options]) => globalThis.structurePage.open(value, options), ['A paragraph', { components, elements }]);
      try {
        await page.locator('.kz-tree-name', { hasText: 'A paragraph' }).click();
        const text = page.locator('.kz-tree-body .ProseMirror');
        await text.waitFor();
        await text.click();
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await page.keyboard.type('/', { delay: KEY_DELAY });
        await page.locator('.milkdown-slash-menu[data-show="true"]').waitFor();
        const offered = await page.locator('.milkdown-slash-menu[data-show="true"] li').allTextContents();
        assert.ok(offered.some((label) => label.includes('Heading 2')), offered.join());
        for (const label of ['Banner', 'Eyebrow', 'Series', 'Form', 'Right to object']) assert.ok(!offered.some((one) => one.includes(label)), `${label} in ${offered.join()}`);
        await page.keyboard.press('Escape');
      } finally {
        await page.evaluate(() => globalThis.structurePage.close());
      }
    });

    test('opens the examples of content-format.md\'s site with components, Konzilo\'s and its own, and changes nothing', async () => {
      const document = markedExamples(contentFormat());
      const site = document.checked.filter((example) => example.attributes.site === 'components');
      assert.ok(site.length > 1);
      const described = document.sites.components;
      const given = { components: cmsConfig(siteDescription(described), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' }).konzilo.components, elements: described.types.page.elements };
      for (const example of site) {
        const body = bodyOf(exampleFile(example).contents);
        assert.equal(await opened(body, given), 'editor', body);
        await call('poke');
        assert.deepEqual(await call('changes'), [], body);
      }
    });
  });

  describe('Konzilo\'s callout and sidenote', () => {
    // A site that declares no component, whose page takes the two.
    const declared = { ...everyElement, types: { page: { ...everyElement.types.page, elements: [...everyElement.types.page.elements, 'callout', 'sidenote'] } } };
    const { components } = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' }).konzilo;
    const elements = declared.types.page.elements;
    const opened = (body) => call('open', body, { components, elements });
    const intakeOf = (body) => {
      const result = run({ [pagePath]: pageSource(body) }, declared);
      return { refusals: result.refusals.map((one) => one.message), body: bodyOf(written(result)['pages/hello-world.md'] ?? '') };
    };
    const frame = (name) => page.locator(`.kz-component[data-component="${name}"]`);
    const typed = (text) => page.keyboard.type(text, { delay: KEY_DELAY });
    const fromMenu = async (label) => {
      await typed(`/${label}`);
      await page.locator('.milkdown-slash-menu li.hover', { hasText: label }).waitFor();
      await page.keyboard.press('Enter');
    };
    const BODY = 'One\n\n:::callout{status="warning" style="outlined"}\n\n### Save _first_\n\nAn import replaces [every value](/a-guide/).\n\n- One thing\n- Another\n\n:::\n\n:::sidenote\n\n### Hardening off\n\nA week **outdoors** by day.\n\n:::\n\nTwo';

    test('open in frames that name them, with the settings and the blocks in place, and change nothing; a setting and a text changed are written in the exact form and undone to the bytes', async () => {
      assert.deepEqual(intakeOf(BODY), { refusals: [], body: BODY }, 'the exact form');
      assert.equal(await opened(BODY), 'editor');
      assert.deepEqual(await call('containers'), [
        { name: 'callout', attributes: { status: 'warning', style: 'outlined' }, blocks: ['heading', 'paragraph', 'bullet_list'] },
        { name: 'sidenote', attributes: {}, blocks: ['heading', 'paragraph'] },
      ]);
      const label = (name) => frame(name).locator('.kz-component-label').textContent();
      assert.deepEqual([await label('callout'), await label('sidenote')], ['Callout', 'Sidenote']);
      const status = frame('callout').getByLabel('Status', { exact: true });
      assert.deepEqual([await status.inputValue(), await status.locator('option').evaluateAll((options) => options.map((option) => [option.value, option.textContent]))], ['warning', [['info', 'Information (default)'], ['success', 'Success'], ['warning', 'Warning'], ['error', 'Error']]]);
      assert.equal(await frame('callout').getByLabel('Style', { exact: true }).inputValue(), 'outlined');
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('written'), BODY);

      // The default of a setting is left out, and so are the braces where nothing is left in them.
      await status.selectOption('info');
      await call('flush');
      assert.equal(await call('value'), BODY.replace('{status="warning" style="outlined"}', '{style="outlined"}'));
      await call('caretAt', ' by day.', { end: true });
      await typed(' In again at night.');
      await call('flush');
      const value = await call('value');
      assert.equal(value, BODY.replace('{status="warning" style="outlined"}', '{style="outlined"}').replace('by day.', 'by day. In again at night.'));
      assert.deepEqual(intakeOf(value), { refusals: [], body: value });
      await call('undoAll');
      assert.equal(await call('value'), BODY);
    });

    test('from the block menu, with blocks written inside and left by Enter, in the exact form', async () => {
      await opened('One');
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await fromMenu('Callout');
      await typed('### Save first');
      await page.keyboard.press('Enter');
      await typed('Words.');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await fromMenu('Sidenote');
      await typed('A week outdoors.');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await typed('After');
      await call('flush');
      const value = await call('value');
      assert.equal(value, 'One\n\n:::callout\n\n### Save first\n\nWords.\n\n:::\n\n:::sidenote\n\nA week outdoors.\n\n:::\n\nAfter');
      assert.deepEqual(intakeOf(value), { refusals: [], body: value });
      assert.deepEqual((await call('check', value, FORMS, {}, elements)).reasons, []);
    });
  });

  describe('a container of the site\'s own', () => {
    // A site with containers of its own, one of which its page does not take, and its components as
    // the editor's configuration gives them.
    const declared = {
      ...everyElement,
      components: {
        'site-section': { label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' } } },
        'site-eyebrow': { label: 'Eyebrow', form: 'leaf', body: 'text' },
        'site-list': { label: 'Series', form: 'container', body: 'blocks' },
        'site-aside': { label: 'Aside', form: 'container', body: 'blocks' },
      },
      types: { page: { ...everyElement.types.page, elements: [...everyElement.types.page.elements, 'site-section', 'site-eyebrow', 'site-list'] } },
    };
    const described = siteDescription(declared);
    const { components } = cmsConfig(described, { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' }).konzilo;
    const elements = declared.types.page.elements;
    const opened = (body, options = {}) => call('open', body, { components, elements, ...options });
    const intakeOf = (body) => {
      const result = run({ [pagePath]: pageSource(body) }, declared);
      return { refusals: result.refusals.map((one) => one.message), body: bodyOf(written(result)['pages/hello-world.md'] ?? '') };
    };
    const frame = (name) => page.locator(`.kz-component[data-component="${name}"]`);
    const typed = (text) => page.keyboard.type(text, { delay: KEY_DELAY });
    const fromMenu = async (label) => {
      await typed(`/${label}`);
      await page.locator('.milkdown-slash-menu li.hover', { hasText: label }).waitFor();
      await page.keyboard.press('Enter');
    };
    const NESTED = 'One\n\n::::site-section{surface="raised"}\n\n::site-eyebrow[Opening _hours_]\n\n## Every day\n\n:::site-list\n\n- From 10 to 18\n- Closed on midsummer\'s eve\n\n:::\n\n::::\n\nTwo';

    test('opens in a frame with its blocks in place, nested ones too, and changes nothing; an edit inside undoes to the bytes', async () => {
      assert.deepEqual(intakeOf(NESTED), { refusals: [], body: NESTED }, 'the exact form');
      assert.equal(await opened(NESTED), 'editor');
      assert.deepEqual(await call('containers'), [
        { name: 'site-section', attributes: { surface: 'raised' }, blocks: ['konzilo_labelled_leaf', 'heading', 'konzilo_container'] },
        { name: 'site-list', attributes: {}, blocks: ['bullet_list'] },
      ]);
      assert.deepEqual(await call('topBlocks'), ['paragraph', 'konzilo_container', 'paragraph']);
      assert.equal(await frame('site-section').locator('.kz-component-label').first().textContent(), 'Section');
      assert.equal(await frame('site-section').getByLabel('Surface', { exact: true }).inputValue(), 'raised');
      assert.equal(await frame('site-list').locator('.kz-component-label').textContent(), 'Series');
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.equal(await call('written'), NESTED);
      await call('caretAt', 'Every day', { end: true });
      await typed(' and night');
      await call('caretAt', 'midsummer\'s eve', { end: true });
      await page.keyboard.press('Enter');
      await typed('Open late');
      await call('flush');
      const value = await call('value');
      assert.equal(value, NESTED.replace('## Every day', '## Every day and night').replace('eve\n', 'eve\n- Open late\n'));
      assert.deepEqual(intakeOf(value), { refusals: [], body: value });
      await call('undoAll');
      assert.equal(await call('value'), NESTED);
    });

    test('keeps a block inside it that the field cannot hold as a kept block of its own, byte for byte', async () => {
      const footer = '<table>\n<thead>\n<tr><th>Item</th><th>Price</th></tr>\n</thead>\n<tbody>\n<tr><td>Tent</td><td>120</td></tr>\n</tbody>\n<tfoot>\n<tr><td>Total</td><td>120</td></tr>\n</tfoot>\n</table>';
      const body = `:::::site-section\n\nBefore\n\n${footer}\n\n::::site-aside\n\n:::site-list\n\nDeep\n\n:::\n\n::::\n\nAfter\n\n:::::`;
      assert.equal(await opened(body), 'editor');
      assert.deepEqual(await call('containers'), [{ name: 'site-section', attributes: {}, blocks: ['paragraph', 'konzilo_kept', 'konzilo_kept', 'paragraph'] }]);
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      await call('caretAt', 'After', { end: true });
      await typed(' all');
      await call('flush');
      assert.equal(await call('value'), body.replace('After', 'After all'));
      await call('undoAll');
      assert.equal(await call('value'), body);
    });

    test('holds a table with its caption inside it, written and found from the preview as at the top', async () => {
      const table = '<table>\n<caption>What to bring</caption>\n<thead>\n<tr><th>Item</th></tr>\n</thead>\n<tbody>\n<tr><td>Tent</td></tr>\n</tbody>\n</table>';
      const body = `:::site-section\n\nBefore\n\n${table}\n\nAfter\n\n:::`;
      assert.equal(await opened(body), 'editor');
      assert.deepEqual(await call('containers'), [{ name: 'site-section', attributes: {}, blocks: ['paragraph', 'table_caption', 'table', 'paragraph'] }]);
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      assert.deepEqual(await call('placeFound', { block: 0, path: '0.2', text: 'After' }), { kind: 'paragraph', text: 'After' });
      assert.equal((await call('placeFound', { block: 0, path: '0.1', text: 'WhattobringItemTent' }))?.kind, 'table');
      assert.equal(await call('told', 'What to bring'), '0.1');
      await call('caretAt', 'What to bring', { end: true });
      await typed(' along');
      await call('flush');
      assert.equal(await call('value'), body.replace('What to bring', 'What to bring along'));
      await call('caretAt', 'What to bring along', { end: true });
      for (let left = 'What to bring along'.length; left > 0; left -= 1) await page.keyboard.press('Backspace');
      await call('flush');
      assert.deepEqual(intakeOf(await call('value')), { refusals: [], body: ':::site-section\n\nBefore\n\n| Item |\n| --- |\n| Tent |\n\nAfter\n\n:::' }, 'a simple table again');
    });

    test('from the block menu, with blocks written inside, a container inside it among them, and left by Enter, in the exact form', async () => {
      await opened('One');
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await fromMenu('Section');
      await typed('Inside');
      await page.keyboard.press('Enter');
      await fromMenu('Series');
      await typed('Deep');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await fromMenu('Eyebrow');
      await typed('Kicker');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await typed('After');
      await call('flush');
      const value = await call('value');
      assert.equal(value, 'One\n\n::::site-section\n\nInside\n\n:::site-list\n\nDeep\n\n:::\n\n::site-eyebrow[Kicker]\n\n::::\n\nAfter');
      assert.deepEqual(intakeOf(value), { refusals: [], body: value });
      assert.deepEqual((await call('check', value, FORMS, {}, elements)).reasons, []);
    });

    test('offers inside it only the elements the type takes', async () => {
      await opened(':::site-section\n\nInside\n\n:::', { elements: ['paragraph', 'heading', 'site-section', 'site-eyebrow'] });
      await call('caretAt', 'Inside', { end: true });
      await page.keyboard.press('Enter');
      await typed('/');
      await page.locator('.milkdown-slash-menu[data-show="true"]').waitFor();
      const offered = await page.locator('.milkdown-slash-menu li').allTextContents();
      for (const label of ['Heading 2', 'Section', 'Eyebrow']) assert.ok(offered.some((one) => one.includes(label)), `${label} in ${offered.join()}`);
      for (const label of ['Series', 'Quote', 'Bullet list', 'Table', 'Image']) assert.ok(!offered.some((one) => one.includes(label)), `${label} in ${offered.join()}`);
      await page.keyboard.press('Escape');
    });

    test('placed or left empty, is written as its two fences, and opens again as a frame', async () => {
      await opened('One');
      await call('focusEnd');
      await page.keyboard.press('Enter');
      await fromMenu('Section');
      await call('flush');
      const placed = await call('value');
      assert.equal(placed, 'One\n\n:::site-section\n:::');
      assert.deepEqual(intakeOf(placed), { refusals: [], body: placed });
      for (const [body, containers] of [
        [placed, [{ name: 'site-section', attributes: {}, blocks: ['paragraph'] }]],
        [':::site-section{surface="raised"}\n:::\n\nTwo', [{ name: 'site-section', attributes: { surface: 'raised' }, blocks: ['paragraph'] }]],
        ['::::site-section\n\n:::site-list\n:::\n\n::::', [{ name: 'site-section', attributes: {}, blocks: ['konzilo_container'] }, { name: 'site-list', attributes: {}, blocks: ['paragraph'] }]],
      ]) {
        assert.deepEqual(intakeOf(body), { refusals: [], body }, body);
        assert.equal(await opened(body), 'editor', body);
        assert.deepEqual(await call('containers'), containers, body);
        await call('poke');
        assert.deepEqual(await call('changes'), [], body);
        assert.equal(await call('written'), body, body);
      }
      await opened(':::site-section\n\nInside\n\n:::');
      await call('caretAt', 'Inside', { end: true });
      for (let left = 'Inside'.length; left > 0; left -= 1) await page.keyboard.press('Backspace');
      await call('flush');
      const emptied = await call('value');
      assert.equal(emptied, ':::site-section\n:::');
      assert.equal(await opened(emptied), 'editor');
      assert.deepEqual(await call('containers'), [{ name: 'site-section', attributes: {}, blocks: ['paragraph'] }]);
    });

    test('makes an embed of an address the site embeds, pasted alone on an empty line inside it', async () => {
      await opened(':::site-section\n\nInside\n\n:::');
      await call('caretAt', 'Inside', { end: true });
      await page.keyboard.press('Enter');
      await call('paste', { text: 'https://vimeo.com/76979871' });
      await call('flush');
      assert.deepEqual(await call('containers'), [{ name: 'site-section', attributes: {}, blocks: ['paragraph', 'konzilo_embed'] }]);
      assert.equal(await call('value'), ':::site-section\n\nInside\n\nhttps://vimeo.com/76979871\n\n:::');
    });

    test('sets its attributes in the form on its frame, as one undo each', async () => {
      await opened(':::site-section\n\nInside\n\n:::');
      await frame('site-section').getByLabel('Surface', { exact: true }).selectOption('raised');
      await call('flush');
      assert.equal(await call('value'), ':::site-section{surface="raised"}\n\nInside\n\n:::');
      await call('undoAll');
      assert.equal(await call('value'), ':::site-section\n\nInside\n\n:::');
    });

    test('is not merged upward by Backspace at the start of its first block, and goes as a whole when empty', async () => {
      const body = 'One\n\n:::site-section\n\nInside\n\n:::';
      await opened(body);
      await call('caretAt', 'Inside');
      await page.keyboard.press('Backspace');
      await call('flush');
      assert.equal(await call('value'), body);
      await call('caretAt', 'Inside', { end: true });
      for (let left = 'Inside'.length; left > 0; left -= 1) await page.keyboard.press('Backspace');
      await page.keyboard.press('Backspace');
      await typed('Two');
      await call('flush');
      assert.equal(await call('value'), 'One\n\nTwo');
    });

    test('moves by its handle with all it holds', async () => {
      await opened(':::site-section\n\nInside\n\n## A heading\n\n:::\n\nOne\n\nTwo');
      await frame('site-section').locator('.kz-component-label').hover();
      const handle = page.locator('.milkdown-block-handle[data-show="true"] .operation-item');
      await handle.nth(1).waitFor();
      await handleStill(page, frame('site-section'));
      const from = await handle.nth(1).boundingBox();
      const to = await page.locator('.milkdown .ProseMirror > p').last().boundingBox();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + 20, to.y + to.height - 2, { steps: 12 });
      await page.mouse.up();
      // The drop indicator hides itself 30 ms after the drop, by a timer of its own, and the
      // browser's dragend comes after that; neither shows on the value read next.
      await page.waitForTimeout(300);
      await call('flush');
      assert.equal(await call('value'), 'One\n\nTwo\n\n:::site-section\n\nInside\n\n## A heading\n\n:::');
    });

    test('one the type does not take, the site no longer declares, or the field cannot hold, stays a kept block whole', async () => {
      const body = ':::site-section\n\nInside\n\n:::\n\n::::site-aside\n\n:::site-list\n\nDeep\n\n:::\n\n::::';
      assert.equal(await opened(body, { elements: everyElement.types.page.elements }), 'editor');
      assert.deepEqual(await call('topBlocks'), ['konzilo_kept', 'konzilo_kept']);
      assert.equal((await call('check', body, FORMS, {}, elements)).reasons.length, 1, 'the aside, which the type does not take');
      assert.equal(await opened(body, { components: {} }), 'editor');
      assert.deepEqual(await call('topBlocks'), ['konzilo_kept', 'konzilo_kept']);
      assert.equal((await call('check', body, FORMS, {}, elements)).reasons.length, 2, 'neither of which the site declares');
      await call('poke');
      assert.deepEqual(await call('changes'), []);
      for (const one of [':::site-section{colour="red"}\n\nHi\n\n:::', ':::site-section[A label]\n\nHi\n\n:::', ':::site-section{surface="raised"} after\n\nHi\n\n:::', ':::site-section{surface="page"}\n\nHi\n\n:::', ":::site-section{surface='raised'}\n\nHi\n\n:::", ':::site-section\nmore of its line\n\nHi\n\n:::']) {
        assert.equal(await opened(one), 'editor', one);
        assert.deepEqual(await call('topBlocks'), ['konzilo_kept'], one);
      }
    });

    test('leads each block the preview marks within it to that block, and tells the preview the path of a block within it', async () => {
      assert.equal(await opened(NESTED), 'editor');
      const missed = [];
      for (const mark of previewMarks(NESTED, { within: true, site: described })) {
        const found = await call('placeFound', mark);
        if (!found || !found.text.replace(/\s+/g, '').startsWith(mark.text.slice(0, 40))) missed.push(`${mark.path} ${mark.text.slice(0, 30)}: ${JSON.stringify(found)}`);
      }
      assert.deepEqual(missed, []);
      assert.equal(await call('told', 'Opening'), '1.0');
      assert.equal(await call('told', 'Every day'), '1.1');
      assert.equal(await call('told', 'Closed'), '1.2.0.1');
      assert.equal(await call('told', 'Two'), '2');
    });
  });

  describe('a kept block', () => {
    // The contrast of an element's text against what stands behind it, up to the page.
    const contrastOf = (selector) => page.locator(selector).first().evaluate((element) => {
      const parsed = (text) => {
        const srgb = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(text);
        if (srgb) return { rgb: srgb.slice(1, 4).map((one) => Number(one) * 255), alpha: srgb[4] === undefined ? 1 : Number(srgb[4]) };
        const [r, g, b, alpha = 1] = text.match(/[\d.]+/g).map(Number);
        return { rgb: [r, g, b], alpha };
      };
      const over = (top, under) => top.rgb.map((one, index) => one * top.alpha + under[index] * (1 - top.alpha));
      const layers = [];
      for (let at = element; at; at = at.parentElement) layers.unshift(parsed(getComputedStyle(at).backgroundColor));
      const behind = layers.reduce((under, layer) => over(layer, under), [255, 255, 255]);
      const text = parsed(getComputedStyle(element).color);
      const seen = over({ rgb: text.rgb, alpha: text.alpha * Number(getComputedStyle(element).opacity) }, behind);
      const luminance = (rgb) => {
        const [r, g, b] = rgb.map((one) => {
          const part = one / 255;
          return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const [lighter, darker] = [luminance(seen), luminance(behind)].sort((a, b) => b - a);
      return (lighter + 0.05) / (darker + 0.05);
    });

    for (const colorScheme of ['light', 'dark']) {
      test(`as an embed's panel, reads clearly, chosen or not, on a machine set to ${colorScheme}`, async () => {
        await page.emulateMedia({ colorScheme });
        try {
          assert.equal(await call('open', 'One\n\nhttps://vimeo.com/123456789'), 'editor');
          const panel = page.locator('.kz-embed-field');
          for (const state of ['not chosen', 'chosen']) {
            if (state === 'chosen') {
              await panel.locator('.kz-embed-service').click();
              assert.match(await panel.getAttribute('class'), /ProseMirror-selectednode/);
              assert.notEqual(await panel.evaluate((element) => getComputedStyle(element).outlineStyle), 'none', 'it shows it is chosen');
            }
            for (const part of ['.kz-embed-service', '.kz-embed-address']) {
              const contrast = await contrastOf(part);
              assert.ok(contrast >= 4.5, `${part}, ${state}: contrast ${contrast.toFixed(2)}`);
            }
          }
        } finally {
          await page.emulateMedia({ colorScheme: 'light' });
        }
      });

      test(`as a form's and the right to object's panels, reads clearly on a machine set to ${colorScheme}`, async () => {
        await page.emulateMedia({ colorScheme });
        try {
          assert.equal(await call('open', 'One\n\n::form{name="contact" button="Book"}\n\n::consent-objection'), 'editor');
          for (const part of ['.kz-form-kind', '.kz-form-label', '.kz-form-button', '.kz-objection-label', '.kz-objection-line']) {
            const contrast = await contrastOf(part);
            assert.ok(contrast >= 4.5, `${part}: contrast ${contrast.toFixed(2)}`);
          }
        } finally {
          await page.emulateMedia({ colorScheme: 'light' });
        }
      });

      test(`reads clearly, chosen or not, on a machine set to ${colorScheme}`, async () => {
        await page.emulateMedia({ colorScheme });
        try {
          assert.equal(await call('open', 'One\n\n:::unknown\nInside\n:::'), 'editor');
          const kept = page.locator('.kz-kept');
          assert.equal(await kept.count(), 1);
          for (const state of ['not chosen', 'chosen']) {
            if (state === 'chosen') {
              await kept.click();
              assert.match(await kept.getAttribute('class'), /ProseMirror-selectednode/);
              assert.notEqual(await kept.evaluate((element) => getComputedStyle(element).outlineStyle), 'none', 'it shows it is chosen');
            }
            for (const part of ['.kz-kept-label', '.kz-kept pre']) {
              const contrast = await contrastOf(part);
              assert.ok(contrast >= 4.5, `${part}, ${state}: contrast ${contrast.toFixed(2)}`);
            }
          }
        } finally {
          await page.emulateMedia({ colorScheme: null });
        }
      });
    }
  });

  describe('two fields on one page', () => {
    test('each keeps to its own text', async () => {
      await call('openTwo', 'One', 'Ett');
      await call('focusEndOf', 0);
      await page.keyboard.type(' two', { delay: KEY_DELAY });
      await call('focusEndOf', 1);
      await page.keyboard.type(' två', { delay: KEY_DELAY });
      await call('focusEndOf', 0);
      assert.deepEqual(await call('valuesOfTwo'), ['One two', 'Ett två']);
    });
  });

  describe('when the reader does not load', () => {
    test('the editor is told the early check is off, and can still write', async () => {
      const off = await site.newPage({ block: (url) => url.pathname.endsWith('.wasm') });
      try {
        const callOff = (name, ...args) => off.page.evaluate(([method, values]) => globalThis.fieldPage[method](...values), [name, args]);
        assert.equal(await callOff('open', 'One **two**'), 'editor');
        assert.match((await callOff('notes')).join(), /early check is off/);
        await callOff('focusEnd');
        await off.page.keyboard.type(' three', { delay: KEY_DELAY });
        await callOff('flush');
        assert.equal(await callOff('value'), 'One **two three**');
        assert.equal(await callOff('open', 'One  \ntwo'), 'markdown', 'a value it would rewrite stays as it is, since nothing can prove it safe');
      } finally {
        await off.context.close();
      }
    });
  });
});

// Real Sveltia, on its test repository, on a site in two languages, as Compose has no such site.
describe('the body field in Sveltia, on a site in two languages', () => {
  let site;
  let page;
  let seen;

  const save = () => page.getByRole('button', { name: 'Save', exact: true });
  const editors = () => page.locator('.kz-body-visual .ProseMirror');

  before(async () => {
    const { language: _one, ...declared } = JSON.parse(readFileSync(join(core, 'site-template/files/site-description.json'), 'utf8'));
    declared.languages = ['sv_SE', 'en_GB'];
    // Its editors work in English, which is what these words are in (ADR 0066).
    declared.interfaceLanguage = 'en';
    for (const type of Object.values(declared.types)) {
      if (typeof type.address === 'string') type.address = { sv_SE: type.address, en_GB: type.address.replace(/^\/(?=[a-z]+\/)/, '/en-') };
    }
    const config = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
    site = await openFieldPage({ config: { ...config, backend: { name: 'test-repo' } } });
    ({ page, seen } = await site.newPage({ viewport: { width: 1600, height: 900 } }));
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();
    await page.getByText('Pages', { exact: true }).first().click();
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();
    await page.getByRole('radio', { name: 'English (UK)' }).last().click();
    await editors().nth(1).waitFor();
  }, { timeout: 120_000 });

  after(() => site?.close());

  test('holds a field for each language, each keeping to its own text', async () => {
    await page.getByRole('textbox', { name: 'Title' }).first().fill('En titel');
    await page.getByRole('textbox', { name: 'Title' }).last().fill('A title');
    await editors().first().click();
    await page.keyboard.type('Svensk text', { delay: KEY_DELAY });
    await editors().last().click();
    await page.keyboard.type('English text', { delay: KEY_DELAY });
    assert.deepEqual(await editors().allTextContents(), ['Svensk text', 'English text']);
  });

  // A person's keys come further apart than the field's short wait, so a write and the value
  // coming back from Sveltia fall between them.
  test('typing at a person\'s pace loses no key and keeps the editor', async () => {
    const sentence = 'The quick brown fox jumps over the lazy dog';
    await editors().first().click();
    await page.keyboard.press('End');
    await page.evaluate(() => {
      globalThis.typingIn = document.querySelector('.kz-body-visual .ProseMirror');
    });
    const was = await editors().first().textContent();
    for (const gap of [46, 52, 58, 64]) {
      for (const key of ` ${sentence}`) {
        await page.keyboard.type(key);
        // The keys come at a person's pace, which is what is tried.
        await page.waitForTimeout(gap);
      }
    }
    // The field writes 50 ms after the last key and Sveltia's value comes back after that, neither
    // of which the page tells of: a key the two lost is missing once both are past.
    await page.waitForTimeout(150);
    assert.equal(await editors().first().textContent(), `${was}${` ${sentence}`.repeat(4)}`);
    assert.equal(await page.evaluate(() => globalThis.typingIn === document.querySelector('.kz-body-visual .ProseMirror')), true);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(was, { delay: KEY_DELAY });
  });

  test('crossing the responsive breakpoint changes nothing and keeps the undo', async () => {
    await editors().first().click();
    await page.keyboard.press('End');
    // Past the half second in which Milkdown's undo takes typing as one step.
    await page.waitForTimeout(600);
    await page.keyboard.type(' mer', { delay: KEY_DELAY });
    // The field writes 50 ms after the last key, which the page tells nothing of, and a person
    // crosses the breakpoint with the words written.
    await page.waitForTimeout(150);
    for (const width of [700, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      await drawn(page);
    }
    await editors().nth(1).waitFor();
    assert.deepEqual(await editors().allTextContents(), ['Svensk text mer', 'English text']);
    await editors().first().click();
    await page.keyboard.press('ControlOrMeta+z');
    assert.deepEqual(await editors().allTextContents(), ['Svensk text', 'English text']);
  });

  // Each language has a status of its own, and the count beside Save counts every language's body.
  test('a refusal in one language is counted, stops the Save once that language is published, named by it in the interface language, and a fix saves', async () => {
    await page.getByRole('button', { name: 'Show Markdown' }).last().click();
    const source = page.locator('.kz-body-source').last();
    await source.fill('# A title in the body\n\nEnglish text');
    await page.locator('.kz-refusals-button').filter({ hasText: '1 problem on the page' }).waitFor();
    await page.getByRole('radio', { name: 'Published' }).last().click();
    await save().click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText('The page has 1 problem, so the site cannot publish it, and nothing has been saved').waitFor();
    await dialog.getByText('English (UK): Block 1: the site cannot publish a heading at level 1').waitFor();
    assert.equal(await dialog.getByText('Please try again later').count(), 0);
    await dialog.getByRole('button', { name: 'OK' }).click();
    assert.equal(await source.inputValue(), '# A title in the body\n\nEnglish text');
    await source.fill('## A heading\n\nEnglish text');
    await page.locator('.kz-refusals-button').waitFor({ state: 'hidden' });
    await save().click();
    await page.waitForFunction(() => /\/entries\//.test(window.location.hash));
    assert.deepEqual(seen.outside, []);
    assert.deepEqual(seen.refused, []);
  });

  // A build replaced while an editor has the page open, or a dropped connection.
  test('saves when the check before a save does not load, since the intake is what counts', async () => {
    const off = await site.newPage({ viewport: { width: 1600, height: 900 }, block: (url) => /\/pre-save-[^/]+\.js$/.test(url.pathname) });
    try {
      await off.page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await off.page.getByText('Pages', { exact: true }).first().click();
      await off.page.getByRole('button', { name: 'Create New Entry' }).first().click();
      await off.page.getByRole('radio', { name: 'English (UK)' }).last().click();
      await off.page.locator('.kz-body-visual .ProseMirror').nth(1).waitFor();
      await off.page.getByRole('textbox', { name: 'Title' }).first().fill('En titel');
      await off.page.getByRole('textbox', { name: 'Title' }).last().fill('A title');
      await off.page.getByRole('button', { name: 'Save', exact: true }).click();
      await off.page.waitForFunction(() => /\/entries\//.test(window.location.hash));
    } finally {
      await off.context.close();
    }
  });

  test('says so when the field does not load, and leaves the body as it was', async () => {
    const off = await site.newPage({ viewport: { width: 1600, height: 900 }, block: (url) => /\/field-[^/]+\.js$/.test(url.pathname) });
    try {
      await off.page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await off.page.getByText('Pages', { exact: true }).first().click();
      await off.page.getByRole('button', { name: 'Create New Entry' }).first().click();
      await off.page.getByText('The editor could not load').first().waitFor();
      assert.equal(await off.page.getByRole('button', { name: 'Save', exact: true }).isDisabled(), false);
    } finally {
      await off.context.close();
    }
  });
});

describe('an entry in Sveltia', () => {
  test('has its name and slug, its status and its body first, and stays open at a save', async () => {
    const config = cmsConfig(readSiteDescription(join(core, 'site-template/files/site-description.json')), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
    const site = await openFieldPage({ config: { ...config, backend: { name: 'test-repo' } } });
    try {
      const { page } = await site.newPage({ viewport: { width: 1600, height: 900 } });
      await page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await page.getByText('Pages', { exact: true }).first().click();
      await page.getByRole('button', { name: 'Create New Entry' }).first().click();
      const editor = page.locator('.kz-body-visual .ProseMirror');
      await editor.waitFor();
      const title = page.getByRole('textbox', { name: 'Title', exact: true });
      assert.ok((await title.boundingBox()).y < (await editor.boundingBox()).y, 'the title above the body');
      // The slug with the title, in their field group (ADR 0071).
      assert.ok((await page.getByRole('textbox', { name: 'Slug', exact: true }).boundingBox()).y < (await editor.boundingBox()).y, 'the slug above the body');
      assert.ok((await editor.boundingBox()).y < 900, 'and the body in sight as it opens');
      await title.fill('Stays open');
      await editor.click();
      await page.keyboard.type('Some words', { delay: KEY_DELAY });
      // A person presses Save after the field has written the last keys, 50 ms after them, which
      // the page tells nothing of.
      await page.waitForTimeout(400);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.waitForFunction(() => /\/entries\//.test(window.location.hash));
      // Sveltia says the entry is saved once it has done what it does after a save.
      await page.getByText('Entry saved.').first().waitFor();
      await drawn(page);
      assert.equal(await editor.textContent(), 'Some words', 'with the body still in hand');
      assert.equal(await page.getByRole('button', { name: 'Create New Entry' }).count(), 0, 'and no list in its place');
    } finally {
      await site.close();
    }
  });
});

// Sveltia lifts whatever has focus above what stands beside it, and a block's handle stands beside
// its text, so this takes Sveltia's own styles, in every engine, with the cursor in the text.
describe('a block\'s handle in Sveltia', () => {
  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`takes a click with the cursor in the text, in ${name}`, async () => {
      const config = cmsConfig(readSiteDescription(join(core, 'site-template/files/site-description.json')), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
      const site = await openFieldPage({ engine, config: { ...config, backend: { name: 'test-repo' } } });
      try {
        const { page } = await site.newPage({ viewport: { width: 1600, height: 900 } });
        await page.getByRole('button', { name: 'Work with Test Repository' }).click();
        await page.getByText('Pages', { exact: true }).first().click();
        await page.getByRole('button', { name: 'Create New Entry' }).first().click();
        const editor = page.locator('.kz-body-visual .ProseMirror');
        await editor.waitFor();
        await editor.click();
        await page.keyboard.type('One', { delay: KEY_DELAY });
        await page.keyboard.press('Enter');
        await page.keyboard.type('Two', { delay: KEY_DELAY });
        assert.equal(await editor.evaluate((element) => document.activeElement === element), true, 'with the cursor in the text');

        await editor.locator('> p').first().hover();
        const items = page.locator('.milkdown-block-handle[data-show="true"] .operation-item');
        await items.first().waitFor();
        await handleStill(page, editor.locator('> p').first());
        for (const item of await items.all()) {
          assert.equal(await item.evaluate((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
          }), true, 'nothing stands over it');
        }

        const { x, y, width, height } = await items.first().boundingBox();
        await page.mouse.move(x + width / 2, y + height / 2, { steps: 4 });
        await page.mouse.down();
        await page.mouse.up();
        await page.locator('.milkdown-slash-menu[data-show="true"]').waitFor({ timeout: 2000 });
        assert.equal(await editor.locator('> p').count(), 3, 'with a new block to fill');
      } finally {
        await site.close();
      }
    });
  }
});

// The body field lines up with the form's other fields, and its block handle floats in the room
// between the pane's edge and the text, over the form's margin, the field's frame and the text's
// padding (ADR 0030): in each engine and at each size the editor is used at, in a page's form, in
// an article's beside the fields the core draws itself, and in a paragraph of the structure field.
describe('the body field\'s frame and handle in Sveltia\'s form', () => {
  const SIZES = [[1600, 900], [1280, 800], [1024, 768]];

  // Where a frame's left and right edges stand.
  const edges = (locator) => locator.evaluate((element) => {
    const { left, right } = element.getBoundingClientRect();
    return { left, right };
  });
  // The handle beside the block under the pointer, once it stands still there, its buttons and
  // the pane it stands in, with where the text's first letter in the field starts.
  const handleBeside = async (page, block) => {
    await block.hover();
    const items = page.locator('.milkdown-block-handle[data-show="true"] .operation-item');
    await items.nth(1).waitFor();
    await handleStill(page, block);
    return block.evaluate((element) => {
      const rect = (one) => {
        const { left, right, top, bottom, width, height } = one.getBoundingClientRect();
        return { left, right, top, bottom, width, height };
      };
      const handle = document.querySelector('.milkdown-block-handle[data-show="true"]');
      const words = document.createRange();
      words.selectNodeContents(element);
      const covered = [...handle.querySelectorAll('.operation-item')].every((item) => {
        const { x, y, width, height } = item.getBoundingClientRect();
        return item.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      });
      return {
        handle: rect(handle),
        items: [...handle.querySelectorAll('.operation-item')].map(rect),
        pane: rect(element.closest('.content')),
        block: rect(element),
        letters: Math.min(...[...element.closest('.ProseMirror').querySelectorAll('p, h2, li')].map((one) => {
          const range = document.createRange();
          range.selectNodeContents(one);
          return range.getBoundingClientRect().left;
        })),
        covered,
      };
    });
  };
  const holds = (seen, where) => {
    const [add, drag] = seen.items;
    for (const item of seen.items) assert.ok(item.width >= 24 && item.height >= 24, `${where}: a button of ${item.width} × ${item.height} px`);
    assert.ok(add.bottom <= drag.top, `${where}: add, ${add.top}–${add.bottom}, above drag, ${drag.top}–${drag.bottom}`);
    assert.ok(seen.handle.left >= seen.pane.left, `${where}: the handle starts at ${seen.handle.left}, the pane at ${seen.pane.left}`);
    assert.ok(seen.handle.right <= seen.letters, `${where}: the handle ends at ${seen.handle.right}, the text starts at ${seen.letters}`);
    assert.ok(Math.abs(seen.handle.top - seen.block.top) <= 2, `${where}: the handle's top ${seen.handle.top - seen.block.top} px from its block's`);
    assert.ok(seen.covered, `${where}: nothing stands over its buttons`);
  };

  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`lines up with the title, a field of the site's own and an article's fields of the core's own, and its handle stands before the text, in ${name}`, async () => {
      const declared = JSON.parse(readFileSync(join(core, 'site-template/files/site-description.json'), 'utf8'));
      declared.types.page.fields = { note: { label: { en: 'Note', sv: 'Anteckning' }, type: 'string', control: 'textarea' } };
      declared.types.landing = { label: 'Landing', plural: 'Landings', collection: 'landings', address: '/landings/{slug}/', elements: ['paragraph', 'heading', 'list'], editor: 'structure', fields: {} };
      const config = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
      const site = await openFieldPage({ engine, config: { ...config, backend: { name: 'test-repo' } } });
      try {
        for (const [width, height] of SIZES) {
          const where = `${width} × ${height}`;
          const { page, seen } = await site.newPage({ viewport: { width, height } });
          await page.getByRole('button', { name: 'Work with Test Repository' }).click();
          await page.getByText('Pages', { exact: true }).first().click();
          await page.getByRole('button', { name: 'Create New Entry' }).first().click();
          const editor = page.locator('.kz-body-visual .ProseMirror');
          await editor.waitFor();
          await editor.click();
          await page.keyboard.type('One', { delay: KEY_DELAY });
          await page.keyboard.press('Enter');
          await page.keyboard.type('## Two', { delay: KEY_DELAY });
          await page.keyboard.press('Enter');
          await page.keyboard.type('Three', { delay: KEY_DELAY });
          const frame = await edges(page.locator('.kz-body-visual'));
          // Sveltia's own fields, each control's frame where its field holds it.
          const control = (name, kind) => edges(page.getByRole('textbox', { name, exact: true }).locator(`xpath=ancestor::*[contains(concat(" ", @class, " "), " ${kind} ")][1]`));
          assert.deepEqual(frame, await control('Title', 'text-input'), `${where}: the body's frame and the title's`);
          assert.deepEqual(frame, await control('Note', 'text-area'), `${where}: the body's frame and the note's`);

          for (const block of [editor.locator('> p').first(), editor.locator('> h2'), editor.locator('> p').last()]) {
            // In the middle of the pane: at its lower edge the handle rises to stay in sight.
            await block.evaluate((element) => element.scrollIntoView({ block: 'center' }));
            holds(await handleBeside(page, block), `${where}, ${await block.textContent()}`);
          }
          assert.deepEqual(seen.errors, []);
          await page.context().close();

          // An article's form, where the core draws fields of its own: its main headline, its
          // slug's row, its breadcrumb and its authors stand where the body and Sveltia's
          // standfirst do.
          const article = await site.newPage({ viewport: { width, height } });
          await article.page.getByRole('button', { name: 'Work with Test Repository' }).click();
          await article.page.getByText('Articles', { exact: true }).first().click();
          await article.page.getByRole('button', { name: 'Create New Entry' }).first().click();
          await article.page.locator('.kz-body-visual .ProseMirror').waitFor();
          const body = await edges(article.page.locator('.kz-body-visual'));
          const own = (label) => edges(article.page.getByRole('textbox', { name: label, exact: true }));
          assert.deepEqual(await own('Main headline'), body, `${where}: an article's main headline and its body`);
          assert.deepEqual(await own('Breadcrumb'), body, `${where}: an article's breadcrumb and its body`);
          const slug = article.page.locator('.kz-part-slug');
          assert.deepEqual({ left: (await own('Slug')).left, right: (await edges(slug)).right }, body, `${where}: an article's slug, from its field to its last button, and its body`);
          assert.deepEqual(await edges(article.page.locator('.kz-authors-input').locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " kz-chips-box ")][1]')), body, `${where}: an article's authors and its body`);
          assert.deepEqual(await edges(article.page.locator('section.field[data-key-path="standfirst"] .text-area')), body, `${where}: an article's standfirst and its body`);
          assert.deepEqual(article.seen.errors, []);
          await article.page.context().close();
        }

        // A paragraph of the structure field, beside a heading's field in the same tree.
        const { page, seen } = await site.newPage({ viewport: { width: 1280, height: 800 } });
        await page.getByRole('button', { name: 'Work with Test Repository' }).click();
        await page.getByText('Landings', { exact: true }).first().click();
        await page.getByRole('button', { name: 'Create New Entry' }).first().click();
        const add = page.locator('.kz-tree > div > .kz-tree-add select');
        await add.selectOption('heading');
        await add.selectOption('paragraph');
        await page.locator('.kz-tree-leaf[data-kind="heading"] .kz-tree-name').click();
        const heading = await edges(page.locator('.kz-tree-form textarea'));
        await page.locator('.kz-tree-leaf[data-kind="paragraph"] .kz-tree-name').click();
        const text = page.locator('.kz-tree-body .kz-body-visual .ProseMirror > p').first();
        await text.waitFor();
        assert.deepEqual(await edges(page.locator('.kz-tree-body .kz-body-visual')), heading, 'the paragraph\'s frame and the heading\'s field');
        assert.equal(await page.locator('.kz-tree-body .kz-body').evaluate((element) => getComputedStyle(element).borderLeftWidth), '0px', 'one frame, the field\'s own');
        holds(await handleBeside(page, text), 'a paragraph in the structure field');
        assert.deepEqual(seen.errors, []);
      } finally {
        await site.close();
      }
    });
  }
});

// The structure field's form (ADR 0065), by each engine's own menus and clicks: a setting's menu
// emptied, a heading's level changed, and a selected block folded to its row.
describe('the structure field\'s form, in every engine', () => {
  const declared = {
    ...everyElement,
    components: {
      'site-section': {
        label: 'Section',
        form: 'container',
        body: 'blocks',
        attributes: {
          surface: { type: 'string', label: 'Surface', values: ['page', 'raised'] },
          tone: { type: 'string', label: 'Tone', values: ['calm', 'loud'], required: true },
          width: { type: 'string', label: 'Width', values: ['narrow', 'wide'], default: 'narrow' },
        },
      },
    },
    types: { page: { ...everyElement.types.page, elements: [...everyElement.types.page.elements, 'site-section'] } },
  };
  const { components } = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' }).konzilo;
  const elements = declared.types.page.elements;

  for (const [name, engine] of Object.entries(ENGINES)) {
    describe(`in ${name}`, () => {
      // Chromium alone where a test proves the field's markup, not the browser (ADR 0014).
      const inChromium = name === 'chromium' ? test : () => {};
      let site;
      let page;
      let seen;

      const open = (value, options = {}) => page.evaluate(([one, given]) => globalThis.structurePage.open(one, given), [value, { components, elements, ...options }]);
      const value = () => page.evaluate(() => globalThis.structurePage.value());
      const section = () => page.locator('.kz-tree-tree > li[data-kind="container"]');
      const nameOf = (item) => item.locator('> .kz-tree-row .kz-tree-name');
      // A setting's menu in a block's form, by its label.
      const menu = (item, label) => item.locator('> .kz-tree-form label', { hasText: label }).locator('select');
      const choices = (select) => select.locator('option').evaluateAll((options) => options.map((option) => [option.value, option.textContent, option.disabled]));

      before(async () => {
        site = await openFieldPage({ engine });
        ({ page, seen } = await site.newPage());
      }, { timeout: 120_000 });

      after(() => site?.close());

      afterEach(async () => {
        await page.evaluate(() => globalThis.structurePage.close());
        assert.deepEqual(seen?.errors.splice(0) ?? [], []);
      });

      test('empties the menu of a setting that need not be set, which leaves the directive without it, and offers no empty choice of one that must be', async () => {
        await open(':::site-section{surface="raised" tone="loud"}\n\nA paragraph\n\n:::');
        await nameOf(section()).click();
        const surface = menu(section(), 'Surface');
        assert.deepEqual(await choices(surface), [['', '(none)', false], ['page', 'page', false], ['raised', 'raised', false]]);
        assert.equal(await surface.inputValue(), 'raised');
        await surface.selectOption('');
        assert.equal(await value(), ':::site-section{tone="loud"}\n\nA paragraph\n\n:::');
        await surface.selectOption('page');
        // The tree writes the settings in the order they were given, and the intake in the declared.
        assert.equal(await value(), ':::site-section{tone="loud" surface="page"}\n\nA paragraph\n\n:::', 'and takes a value again');

        // One that must be set, and one with a value by default, which stands for none given.
        assert.deepEqual(await choices(menu(section(), 'Tone')), [['calm', 'calm', false], ['loud', 'loud', false]]);
        assert.deepEqual([await menu(section(), 'Tone').evaluate((select) => select.required), await surface.evaluate((select) => select.required)], [true, false]);
        const width = menu(section(), 'Width');
        assert.deepEqual(await choices(width), [['narrow', 'narrow', false], ['wide', 'wide', false]]);
        await width.selectOption('wide');
        assert.equal(await value(), ':::site-section{tone="loud" surface="page" width="wide"}\n\nA paragraph\n\n:::');
        await width.selectOption('narrow');
        assert.equal(await value(), ':::site-section{tone="loud" surface="page"}\n\nA paragraph\n\n:::');

        // One that must be set and is not yet says so, as no choice to make.
        await open(':::site-section\n\nA paragraph\n\n:::');
        await nameOf(section()).click();
        assert.deepEqual(await choices(menu(section(), 'Tone')), [['', 'Choose…', true], ['calm', 'calm', false], ['loud', 'loud', false]]);
        assert.equal(await menu(section(), 'Tone').inputValue(), '');
        assert.equal(await menu(section(), 'Surface').inputValue(), '');
        assert.equal(await menu(section(), 'Width').inputValue(), 'narrow');
      });

      test('changes a heading\'s level in its form, among the levels a heading takes, and makes a new heading on the third', async () => {
        await open(':::site-section{tone="loud"}\n\n## A heading\n\nA paragraph\n\n:::');
        await nameOf(section()).click();
        const heading = () => section().locator('li[data-kind="heading"]');
        await nameOf(heading()).click();
        const level = menu(heading(), 'Level');
        assert.deepEqual(await choices(level), [['2', '2', false], ['3', '3', false], ['4', '4', false], ['5', '5', false], ['6', '6', false]], 'the levels of the rule data, and no first');
        assert.equal(await level.inputValue(), '2');
        await level.selectOption('4');
        assert.equal(await value(), ':::site-section{tone="loud"}\n\n#### A heading\n\nA paragraph\n\n:::');
        assert.equal(await heading().locator('> .kz-tree-form textarea').inputValue(), 'A heading', 'with its text as it was');

        await page.locator('.kz-tree > div > .kz-tree-add select').selectOption('heading');
        assert.equal(await value(), ':::site-section{tone="loud"}\n\n#### A heading\n\nA paragraph\n\n:::\n\n### New heading');
        assert.equal(await menu(page.locator('.kz-tree-tree > li[data-kind="heading"]'), 'Level').inputValue(), '3');
      });

      test('folds a selected block to its row alone, and opens it again with its form', async () => {
        await open(':::site-section{tone="loud"}\n\n## A heading\n\nA paragraph\n\n:::\n\nAfter');
        await nameOf(section()).click();
        const caret = () => section().locator('> .kz-tree-row .kz-tree-caret');
        // What the block shows: its row, its form, what it holds, and where to add to it.
        const parts = () => section().evaluate((item) => [...item.children].map((part) => part.className));
        const whole = ['kz-tree-row', 'kz-tree-form', 'kz-tree-kids', 'kz-tree-add'];
        assert.deepEqual(await parts(), whole);

        await caret().click();
        assert.deepEqual(await parts(), ['kz-tree-row']);
        assert.equal(await section().getAttribute('data-selected'), 'true', 'selected still');
        assert.equal(await caret().getAttribute('aria-expanded'), 'false');
        assert.equal(await page.locator('.kz-tree-form').count(), 0);
        // The focus stays on the caret, so that the key that folded it opens it again.
        assert.equal(await caret().evaluate((button) => document.activeElement === button), true);

        await page.keyboard.press('Enter');
        assert.deepEqual(await parts(), whole);
        assert.equal(await caret().evaluate((button) => document.activeElement === button), true);
        assert.equal(await menu(section(), 'Tone').inputValue(), 'loud');

        // Its name opens it as its caret does.
        await caret().click();
        assert.deepEqual(await parts(), ['kz-tree-row']);
        await nameOf(section()).click();
        assert.deepEqual(await parts(), whole);
        assert.equal(await value(), null, 'and none of it writes');

        // Moved while folded, it stays folded.
        await caret().click();
        await section().locator('> .kz-tree-row').getByRole('button', { name: 'Move down', exact: true }).click();
        assert.equal(await value(), 'After\n\n:::site-section{tone="loud"}\n\n## A heading\n\nA paragraph\n\n:::');
        assert.deepEqual(await parts(), ['kz-tree-row']);
        assert.equal(await section().getAttribute('data-selected'), 'true');
      });

      // What the site refuses, marked in the tree and told in the block's form, the refusals the
      // early check's of the body as it stands.
      const markOf = (item) => item.locator('> .kz-tree-row > .kz-tree-mark');
      const lineOf = (item) => item.evaluate((one) => [one.dataset.refused ?? null, getComputedStyle(one).outlineStyle, getComputedStyle(one).outlineColor]);
      // Each refusal a form tells, in its order: where it stands, by the label before it or `top`,
      // its parts and its buttons.
      const toldIn = (item) => item.locator('> .kz-tree-form > .kz-tree-refusals').evaluateAll((boxes) => boxes.flatMap((box) => [...box.children].map((told) => ({
        at: box.previousElementSibling?.dataset.setting ?? (box.previousElementSibling?.dataset.level === undefined ? 'top' : 'level'),
        parts: [...told.children].filter((part) => !part.matches('.kz-refusal-acts')).map((part) => part.textContent),
        buttons: [...told.querySelectorAll('.kz-refusal-acts button')].map((button) => button.textContent),
      }))));
      const act = (item, words) => item.locator('> .kz-tree-form > .kz-tree-refusals').getByRole('button', { name: words, exact: true });
      const RED = 'rgb(197, 48, 48)';

      test('marks a refused block where it stands, inwards as its levels are opened, tells each refusal at its setting with its buttons, and a button puts it right', async () => {
        await open('::::site-section{tone="loud"}\n\n## A heading\n\n:::site-section{tone="odd" colour="red"}\n\nA paragraph\n\n:::\n\n::::\n\nAfter', { checked: true });
        const outer = section();
        const inner = outer.locator('li[data-kind="container"]');
        // Folded away, the line and the mark stand on the level that is in sight.
        await markOf(outer).waitFor();
        assert.equal(await markOf(outer).textContent(), '2 problems');
        assert.deepEqual(await lineOf(outer), ['dashed', 'dashed', RED]);
        assert.equal(await page.locator('.kz-tree-mark').count(), 1);

        // Opened, they go inwards: the refused block has them, and the level round it none.
        await outer.locator('> .kz-tree-row .kz-tree-caret').click();
        assert.deepEqual((await lineOf(outer)).slice(0, 2), [null, 'none']);
        assert.equal(await markOf(outer).count(), 0);
        assert.deepEqual(await lineOf(inner), ['dashed', 'dashed', RED]);
        assert.equal(await markOf(inner).textContent(), '2 problems');
        assert.equal(await markOf(inner).locator('[aria-hidden="true"] svg').count(), 1, 'beside a sign that says nothing');
        // The row's name is described by its mark, so that going from name to name tells of it.
        const describedBy = (item) => nameOf(item).evaluate((button) => (button.hasAttribute('aria-describedby') ? document.getElementById(button.getAttribute('aria-describedby'))?.textContent ?? '' : null));
        assert.deepEqual([await describedBy(inner), await describedBy(outer)], ['2 problems', null]);

        // Selected, its line is whole, in place of the blue, and a block with no refusal keeps the blue.
        await nameOf(outer).click();
        assert.equal(await outer.evaluate((one) => getComputedStyle(one).borderTopColor), 'rgb(21, 101, 192)');
        assert.deepEqual(await lineOf(inner), ['dashed', 'dashed', RED]);
        await nameOf(inner).click();
        assert.deepEqual(await lineOf(inner), ['whole', 'solid', RED]);
        assert.notEqual(await inner.evaluate((one) => getComputedStyle(one).borderTopColor), 'rgb(21, 101, 192)');

        // Its form tells each refusal: the one about a setting it has no control for at its top,
        // and the one about its tone under that setting's label, whose menu stays.
        assert.deepEqual(await toldIn(inner), [
          { at: 'top', parts: ['No setting ‘colour’', 'The directive site-section takes no setting ‘colour’.', 'What to do: Take the setting out.'], buttons: ['Remove the setting colour'] },
          { at: 'tone', parts: ['The setting ‘tone’ cannot be ‘odd’', 'The site cannot publish the setting ‘tone’ with the value ‘odd’.', 'What to do: Choose another value for the setting.'], buttons: ['Change Tone to calm', 'Change Tone to loud'] },
        ]);
        const tone = menu(inner, 'Tone');
        assert.equal(await tone.inputValue(), 'odd');
        assert.equal(await tone.getAttribute('aria-invalid'), 'true');
        assert.equal(await tone.evaluate((select) => document.getElementById(select.getAttribute('aria-describedby')).textContent.includes('cannot be ‘odd’')), true, 'the menu says by what it is not right');
        assert.equal(await menu(inner, 'Surface').getAttribute('aria-invalid'), null);

        // A button does its act: the body is written as the tree writes it, the refusals are asked
        // for anew, the mark says what is left, and the focus, whose button is gone, is on the
        // control that stood next after it in the form.
        const asked = await page.evaluate(() => globalThis.structurePage.asked());
        await act(inner, 'Change Tone to calm').click();
        assert.equal(await value(), '::::site-section{tone="loud"}\n\n## A heading\n\n:::site-section{tone="calm" colour="red"}\n\nA paragraph\n\n:::\n\n::::\n\nAfter');
        assert.equal(await page.evaluate(() => globalThis.structurePage.asked()), asked + 1);
        await markOf(inner).filter({ hasText: 'No setting ‘colour’' }).waitFor();
        assert.equal(await markOf(inner).getAttribute('title'), 'No setting ‘colour’');
        assert.equal(await tone.inputValue(), 'calm');
        assert.equal(await tone.getAttribute('aria-invalid'), null);
        assert.equal(await menu(inner, 'Width').evaluate((select) => document.activeElement === select), true);
        assert.equal(await describedBy(inner), 'No setting ‘colour’');
        assert.deepEqual((await toldIn(inner)).map((told) => [told.at, told.buttons]), [['top', ['Remove the setting colour']]]);

        // The last one put right, the mark and the line go, and the selected block has its blue.
        await act(inner, 'Remove the setting colour').click();
        assert.equal(await value(), '::::site-section{tone="loud"}\n\n## A heading\n\n:::site-section{tone="calm"}\n\nA paragraph\n\n:::\n\n::::\n\nAfter');
        await markOf(inner).waitFor({ state: 'detached' });
        assert.deepEqual((await lineOf(inner)).slice(0, 2), [null, 'none']);
        assert.equal(await inner.evaluate((one) => getComputedStyle(one).borderTopColor), 'rgb(21, 101, 192)');
        assert.deepEqual(await toldIn(inner), []);
        assert.equal(await menu(inner, 'Surface').evaluate((select) => document.activeElement === select), true, 'the focus is on the control after where the button stood');
        assert.equal(await page.locator('.kz-tree-mark').count(), 0);
        assert.equal(await describedBy(inner), null);
      });

      inChromium('gives each box of refusals and each mark an id of its own in a document that holds two structure fields', async () => {
        await open(':::site-section{tone="odd"}\n\nA paragraph\n\n:::', { checked: true, beside: true });
        const fields = page.locator('.kz-tree');
        assert.equal(await fields.count(), 2);
        for (const at of [0, 1]) {
          await fields.nth(at).locator('.kz-tree-mark').waitFor();
          await fields.nth(at).locator('.kz-tree-name').first().click();
          await fields.nth(at).locator('.kz-tree-form > .kz-tree-refusals').waitFor();
        }
        const found = await page.evaluate(() => {
          const ids = [...document.querySelectorAll('.kz-tree [id]')].map((one) => one.id);
          // Whatever is described by an id is described by an element of its own field.
          const own = [...document.querySelectorAll('.kz-tree [aria-describedby]')].map((one) => one.closest('.kz-tree').contains(document.getElementById(one.getAttribute('aria-describedby'))));
          return { ids: ids.length, different: new Set(ids).size, own };
        });
        assert.equal(found.ids, 4, 'a box and a mark in each field');
        assert.equal(found.different, 4);
        assert.deepEqual(found.own, [true, true, true, true], 'each name by its own row\'s mark, and each menu by its own form\'s box');
      });

      test('marks a heading within a component and the component, with no level between, and puts the heading on a level by its button', async () => {
        await open('::::site-section{tone="loud"}\n\n:::site-section{tone="calm"}\n\n# A title\n\nA paragraph\n\n:::\n\n::::', { checked: true });
        const outer = section();
        await markOf(outer).waitFor();
        await outer.locator('> .kz-tree-row .kz-tree-caret').click();
        const inner = outer.locator('li[data-kind="container"]');
        await inner.locator('> .kz-tree-row .kz-tree-caret').click();
        const title = inner.locator('> .kz-tree-kids > li').first();
        // The block the refusal is about has the line and the mark; the component it stands in,
        // which the page marks, has the line; and the level round that none.
        assert.equal(await markOf(title).textContent(), 'Heading on level 1');
        assert.deepEqual([(await lineOf(outer))[0], (await lineOf(inner))[0], (await lineOf(title))[0]], [null, 'dashed', 'dashed']);
        assert.equal(await page.locator('.kz-tree-mark').count(), 1);

        await nameOf(title).click();
        assert.deepEqual([(await lineOf(inner))[0], (await lineOf(title))[0]], ['dashed', 'whole']);
        assert.deepEqual((await toldIn(title)).map((told) => [told.at, told.parts[0], told.buttons]), [['top', 'Heading on level 1', ['Put the heading on level 2']]]);
        await act(title, 'Put the heading on level 2').click();
        assert.equal(await value(), '::::site-section{tone="loud"}\n\n:::site-section{tone="calm"}\n\n## A title\n\nA paragraph\n\n:::\n\n::::');
        await page.locator('.kz-tree-mark').waitFor({ state: 'detached' });
        assert.equal(await title.getAttribute('data-kind'), 'heading');
        assert.equal(await title.getAttribute('data-selected'), 'true', 'the block stays selected');
        assert.equal(await menu(title, 'Level').inputValue(), '2');
        assert.equal(await page.locator('li[data-refused]').count(), 0);
      });

      test('tells what a live preview answers, a site\'s reason by name in the interface language and one given as a text as written, on the component the page marks, and adds a block and takes a mark out by their buttons', async () => {
        await open('::::site-section{tone="loud"}\n\n:::site-section{tone="calm"}\n\nA **bold** paragraph\n\n:::\n\n::::', { checked: true, language: 'sv' });
        const texts = (short, what, how) => ({ short: { en: short[0], sv: short[1] }, what: { en: what[0], sv: what[1] }, how: { en: how } });
        await page.evaluate((given) => globalThis.structurePage.answer(given), {
          refusals: [
            { field: null, block: { path: '1.1', name: 'site-section' }, line: 3, reason: 'A section of ours wants a list.' },
            { field: null, block: { path: '1.1', name: 'site-section' }, line: 3, acts: [{ act: 'add', path: '1.1', block: 'list', at: 'start' }], name: 'no-list', values: { n: 1 }, texts: texts(['No list', 'Ingen lista'], ['The section holds {n} block and no list.', 'Sektionen har {n} block och ingen lista.'], 'Add a list.'), reason: 'The section holds 1 block and no list. Add a list.' },
            { field: null, block: { path: '1.1.1', name: 'paragraph' }, line: 5, acts: [{ act: 'unmark', path: '1.1.1', mark: 'strong' }], name: 'bold-here', values: {}, texts: texts(['Bold in a section', 'Fetstil i en sektion'], ['Bold is not drawn here.', 'Fetstil ritas inte här.'], 'Take it out.'), reason: 'Bold is not drawn here. Take it out.' },
          ],
          // The page marks the outer section, as where the site refuses what stands in for the inner.
          marked: [{ path: '1', count: 3, before: true }],
        });
        const outer = section();
        await markOf(outer).waitFor();
        assert.equal(await markOf(outer).textContent(), '3 problem');
        await outer.locator('> .kz-tree-row .kz-tree-caret').click();
        const inner = outer.locator('li[data-kind="container"]');
        await inner.locator('> .kz-tree-row .kz-tree-caret').click();
        const words = inner.locator('> .kz-tree-kids > li').first();
        // The component the page marks has the line, and so has each refused block, with its mark.
        assert.deepEqual([(await lineOf(outer))[0], (await lineOf(inner))[0], (await lineOf(words))[0]], ['dashed', 'dashed', 'dashed']);
        assert.deepEqual([await markOf(outer).count(), await markOf(inner).textContent(), await markOf(words).textContent()], [0, '2 problem', 'Fetstil i en sektion']);

        await nameOf(inner).click();
        assert.deepEqual(await toldIn(inner), [
          { at: 'top', parts: ['A section of ours wants a list.'], buttons: [] },
          { at: 'top', parts: ['Ingen lista', 'Sektionen har 1 block och ingen lista.', 'Gör så här: Add a list.'], buttons: ['Lägg till en lista'] },
        ]);
        await act(inner, 'Lägg till en lista').click();
        const added = '::::site-section{tone="loud"}\n\n:::site-section{tone="calm"}\n\n- Ny punkt\n\nA **bold** paragraph\n\n:::\n\n::::';
        assert.equal(await value(), added);
        assert.equal(await inner.getAttribute('data-selected'), 'true', 'the block stays selected');
        // The act is done once: until the preview has answered the body as it now stands, the
        // button, still told, does nothing, and says so, with the focus on it.
        const waiting = () => act(inner, 'Lägg till en lista').evaluate((button) => [button.getAttribute('aria-disabled'), button.disabled, document.activeElement === button]);
        assert.deepEqual(await waiting(), ['true', false, true]);
        await page.keyboard.press('Enter');
        assert.equal(await value(), added, 'no second list');
        assert.deepEqual(await waiting(), ['true', false, true]);

        // The preview answers the body as it now stands, and the paragraph is the second block.
        await page.evaluate((given) => globalThis.structurePage.answer(given), {
          refusals: [{ field: null, block: { path: '1.1.2', name: 'paragraph' }, line: 7, acts: [{ act: 'unmark', path: '1.1.2', mark: 'strong' }], name: 'bold-here', values: {}, texts: texts(['Bold in a section', 'Fetstil i en sektion'], ['Bold is not drawn here.', 'Fetstil ritas inte här.'], 'Take it out.'), reason: 'Bold is not drawn here. Take it out.' }],
          marked: [{ path: '1.1', count: 1, before: true }],
        });
        const bold = inner.locator('> .kz-tree-kids > li').nth(1);
        await markOf(bold).waitFor();
        assert.deepEqual([(await lineOf(outer))[0], (await lineOf(inner))[0], (await lineOf(bold))[0]], [null, 'whole', 'dashed']);
        await nameOf(bold).click();
        assert.deepEqual((await toldIn(bold)).map((told) => told.buttons), [['Ta bort fetstilen']]);
        await act(bold, 'Ta bort fetstilen').click();
        assert.equal(await value(), '::::site-section{tone="loud"}\n\n:::site-section{tone="calm"}\n\n- Ny punkt\n\nA bold paragraph\n\n:::\n\n::::');
      });
    });
  }
});

// The structure field's top, its search, its choice of view and the line that says where one is,
// stays in sight while Sveltia's form is scrolled: at the very top of what scrolls, so that no row
// shows above it, and over the rows that pass under it.
describe('the structure field\'s top in Sveltia\'s form', () => {
  const BODY = Array.from({ length: 60 }, (_, at) => (at % 5 === 0 ? `## Heading ${at}` : `Paragraph ${at}`)).join('\n\n');

  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`stays at the top of what scrolls, with no gap above it for a row to show in, in ${name}`, async () => {
      const declared = JSON.parse(readFileSync(join(core, 'site-template/files/site-description.json'), 'utf8'));
      declared.types.landing = { label: 'Landing', plural: 'Landings', collection: 'landings', address: '/landings/{slug}/', elements: ['paragraph', 'heading', 'list'], editor: 'structure', fields: {} };
      const config = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
      const site = await openFieldPage({ engine, config: { ...config, backend: { name: 'test-repo' } } });
      try {
        for (const [width, height] of [[1600, 900], [1024, 768]]) {
          const { page, seen } = await site.newPage({ viewport: { width, height } });
          await page.getByRole('button', { name: 'Work with Test Repository' }).click();
          await page.getByText('Landings', { exact: true }).first().click();
          await page.getByRole('button', { name: 'Create New Entry' }).first().click();
          const tree = page.locator('.kz-tree-host').first();
          await tree.locator('.kz-tree-modes button').nth(1).click();
          await tree.locator('.kz-tree-source').fill(BODY);
          await tree.locator('.kz-tree-modes button').nth(0).click();
          await tree.locator('.kz-tree-tree > li').nth(59).waitFor();
          const stands = await page.evaluate(async () => {
            const top = document.querySelector('.kz-tree-top');
            const scrolls = (one) => /auto|scroll/.test(getComputedStyle(one).overflowY) && one.scrollHeight > one.clientHeight;
            let scroller = top.parentElement;
            while (scroller && !scrolls(scroller)) scroller = scroller.parentElement;
            const rows = [...document.querySelectorAll('.kz-tree-tree > li')];
            rows[30].scrollIntoView({ block: 'center' });
            await new Promise((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(resolve));
            });
            const { top: at, bottom, left, width: wide } = top.getBoundingClientRect();
            return {
              scrolled: scroller.scrollTop,
              gap: at - (scroller.getBoundingClientRect().top + scroller.clientTop),
              under: rows.filter((row) => row.getBoundingClientRect().top < bottom && row.getBoundingClientRect().bottom > at).length,
              over: top.contains(document.elementFromPoint(left + wide / 2, at + 2)),
              background: getComputedStyle(top).backgroundColor,
            };
          });
          const where = `${width} × ${height}`;
          assert.ok(stands.scrolled > 0, `${where}: the form is scrolled`);
          assert.ok(Math.abs(stands.gap) < 1, `${where}: ${stands.gap} px between the top of what scrolls and the field's top`);
          assert.ok(stands.under > 0, `${where}: rows pass under it`);
          assert.ok(stands.over, `${where}: and it stands over them`);
          assert.doesNotMatch(stands.background, /transparent|, 0\)$/, `${where}: with a ground that hides them`);
          assert.deepEqual(seen.errors, []);
          await page.context().close();
        }
      } finally {
        await site.close();
      }
    });
  }
});

// A drag is the browser's own doing, and each has its own idea of it.
describe('an image in a gallery', () => {
  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`moves by dragging its row in the dialog, and Escape takes one dialog at a time, in ${name}`, async () => {
      const site = await openFieldPage({ engine });
      try {
        const { page, seen } = await site.newPage();
        const call = (method, ...args) => page.evaluate(([one, values]) => globalThis.fieldPage[one](...values), [method, args]);
        await call('open', '![A](/media/a.webp)\\\nOne\n![B](/media/b.webp)\n![C](/media/c.webp)\nOwn', { library: { entries: [] } });
        await page.getByRole('button', { name: 'Edit the gallery' }).click();
        const editing = page.getByRole('dialog', { name: 'Edit the gallery' });
        const rows = editing.locator('.kz-gallery-row');

        // Escape in the chooser opened from the dialog closes that alone.
        await editing.getByRole('button', { name: 'Add images' }).click();
        const picking = page.getByRole('dialog', { name: 'Choose images' });
        await picking.waitFor();
        await page.keyboard.press('Escape');
        await picking.waitFor({ state: 'detached' });
        await drawn(page);
        assert.equal(await editing.isVisible(), true);

        const from = await rows.nth(0).locator('.kz-gallery-handle').boundingBox();
        const to = await rows.nth(2).boundingBox();
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(from.x + from.width / 2 + 4, from.y + from.height / 2 + 8, { steps: 3 });
        await page.mouse.move(from.x + from.width / 2, to.y + to.height - 6, { steps: 6 });
        await editing.locator('[data-drop="after"]').waitFor();
        await page.mouse.up();
        await editing.locator('[data-drop]').waitFor({ state: 'detached' });
        await editing.getByRole('button', { name: 'Done' }).click();
        await editing.waitFor({ state: 'detached' });
        await call('flush');
        assert.equal(await call('value'), '![B](/media/b.webp)\n![C](/media/c.webp)\n![A](/media/a.webp)\\\nOne\nOwn');
        // An alt text's field takes the mouse too, in the row a drag starts from.
        await page.getByRole('button', { name: 'Edit the gallery' }).click();
        const field = rows.nth(0).getByRole('textbox');
        await field.click();
        await page.keyboard.press('End');
        await page.keyboard.type('!', { delay: 20 });
        assert.equal(await field.inputValue(), 'B!');
        await editing.getByRole('button', { name: 'Cancel' }).click();
        await editing.waitFor({ state: 'detached' });
        await drawn(page);
        assert.deepEqual(seen.errors, []);
      } finally {
        await site.close();
      }
    });
  }
});

// The chooser opens before the library has answered, and its entries come in a moment later,
// which may be while an editor presses one of its buttons: a press is the pointer's down and
// up, and the browser clicks only what both were on.
describe('the image chooser, as the library\'s entries come in', () => {
  const LIBRARY = { entries: [{ src: '/media/lantern.webp', alt: 'A lantern at dusk', caption: 'The quay' }, { src: '/media/barn.webp', alt: 'A red barn', caption: '' }], held: true };
  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`keeps Upload a new image where it stands, so that a press begun before they come opens the upload form, in ${name}`, async () => {
      const site = await openFieldPage({ engine });
      try {
        const { page, seen } = await site.newPage();
        const call = (method, ...args) => page.evaluate(([one, values]) => globalThis.fieldPage[one](...values), [method, args]);
        await call('open', '', { library: LIBRARY });
        await call('focusEnd');
        await page.keyboard.type('/image', { delay: KEY_DELAY });
        await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Image' }).waitFor();
        await page.keyboard.press('Enter');
        const chooser = page.getByRole('dialog', { name: 'Choose an image' });
        const box = await chooser.getByRole('button', { name: 'Upload a new image' }).boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await call('letTheListGo');
        await chooser.getByRole('button', { name: 'A lantern at dusk' }).waitFor();
        await page.mouse.up();
        await chooser.locator('input[type=file]').waitFor();
        assert.deepEqual(seen.errors, []);
      } finally {
        await site.close();
      }
    });
  }
});

// The image's dialog shows its picture with the focal point on it, which may come a moment after
// the dialog opens, while an editor presses one of its buttons.
describe('the image\'s dialog, as its picture comes in', () => {
  const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="427"><rect width="640" height="427" fill="#468"/></svg>';
  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`keeps Done where it stands, so that a press begun before the picture comes answers, in ${name}`, async () => {
      const site = await openFieldPage({ engine });
      try {
        const { page, seen } = await site.newPage();
        let letThePictureGo;
        const held = new Promise((resolve) => { letThePictureGo = resolve; });
        await page.route('**/held/*', async (route) => {
          await held;
          await route.fulfill({ contentType: 'image/svg+xml', body: PICTURE });
        });
        const call = (method, ...args) => page.evaluate(([one, values]) => globalThis.fieldPage[one](...values), [method, args]);
        await call('open', '![A red barn](/media/held-barn.webp)', { library: { entries: [] } });
        await page.locator('.kz-image-picture[data-state="shown"]').waitFor();
        await page.getByRole('button', { name: 'Edit the image' }).click();
        const editing = page.getByRole('dialog', { name: 'Edit the image' });
        const box = await editing.getByRole('button', { name: 'Done' }).boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        letThePictureGo();
        await page.waitForFunction(() => document.querySelector('dialog[open] .kz-focal-picture img')?.naturalWidth > 0);
        await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
        await page.mouse.up();
        await editing.waitFor({ state: 'detached', timeout: 5000 });
        assert.equal(await call('value'), '![A red barn](/media/held-barn.webp)');
        assert.deepEqual(seen.errors, []);
      } finally {
        await site.close();
      }
    });
  }
});

// A post list's dialog reads its taxonomies' terms afresh as it opens, and they come a moment
// after, while an editor presses one of its buttons; a term the list names that is no longer there
// is said above its conditions.
describe('a post list\'s dialog, as the terms come in', () => {
  const GONE = '::post-list{type="article" include="category:n1ews,g0ne topics:a1so" presentation="list"}';
  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`keeps Add a condition where it stands, so that a press begun before they come adds one, in ${name}`, async () => {
      const site = await openFieldPage({ engine });
      try {
        const { page, seen } = await site.newPage();
        const call = (method, ...args) => page.evaluate(([one, values]) => globalThis.fieldPage[one](...values), [method, args]);
        await call('open', `One\n\n${GONE}`, { lists: LISTS, terms: TERMS });
        await page.locator('.kz-post-list-warnings li').first().waitFor();
        await call('holdTheTerms');
        await page.locator('.kz-post-list-sentence').click();
        const editing = page.getByRole('dialog', { name: 'Edit the post list' });
        const box = await editing.getByRole('button', { name: 'Add a condition' }).boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await call('letTheTermsGo');
        await page.evaluate(() => new Promise((resolve) => { setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(resolve)), 0); }));
        await page.mouse.up();
        await editing.locator('.kz-post-list-condition').waitFor({ timeout: 5000 });
        assert.match(await editing.locator('.kz-post-list-gone').textContent(), /no longer there \(g0ne\).*no longer there \(a1so\)/s);
        assert.deepEqual(seen.errors, []);
      } finally {
        await site.close();
      }
    });
  }
});

// A form is placed through a dialog of the field's own, and each engine has its own idea of a
// `<select>` and of the focus a dialog gives back.
describe('a form from the block menu', () => {
  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`is chosen by its label and given its button's text, in ${name}`, async () => {
      const site = await openFieldPage({ engine });
      try {
        const { page, seen } = await site.newPage();
        const call = (method, ...args) => page.evaluate(([one, values]) => globalThis.fieldPage[one](...values), [method, args]);
        await call('open', 'One');
        await call('focusEnd');
        await page.keyboard.press('Enter');
        await page.keyboard.type('/form', { delay: 20 });
        await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Form' }).waitFor();
        await page.keyboard.press('Enter');
        const adding = page.getByRole('dialog', { name: 'Add a form' });
        await adding.waitFor();
        await adding.getByRole('combobox', { name: 'The form' }).selectOption({ label: 'Contact us' });
        await adding.getByRole('textbox', { name: 'The button’s text' }).fill('Book the call');
        await page.keyboard.press('Enter');
        await adding.waitFor({ state: 'detached' });
        await page.keyboard.type('After', { delay: 20 });
        await call('flush');
        assert.equal(await call('value'), 'One\n\n::form{name="contact" button="Book the call"}\n\nAfter');
        assert.match(await page.locator('.kz-form-field').textContent(), /Contact us.*Book the call/s);
        assert.deepEqual(seen.errors, []);
      } finally {
        await site.close();
      }
    });
  }
});

// A caption is added and written by each engine's own keys and clicks.
describe('a table\'s caption, in every engine', () => {
  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`is added by the table's control, written in place, and left by Enter for the first cell, in ${name}`, async () => {
      const site = await openFieldPage({ engine });
      try {
        const { page, seen } = await site.newPage();
        const call = (method, ...args) => page.evaluate(([one, values]) => globalThis.fieldPage[one](...values), [method, args]);
        await call('open', '| Item |\n| --- |\n| Tent |');
        await intoCell(page, page.locator('.ProseMirror td').first());
        await page.getByRole('button', { name: 'Add a caption' }).click();
        await page.keyboard.type('Ours & <yours>', { delay: KEY_DELAY });
        await page.keyboard.press('Enter');
        await page.keyboard.type('An ', { delay: KEY_DELAY });
        await call('flush');
        const value = '<table>\n<caption>Ours &amp; &lt;yours></caption>\n<thead>\n<tr><th>An Item</th></tr>\n</thead>\n<tbody>\n<tr><td>Tent</td></tr>\n</tbody>\n</table>';
        assert.equal(await call('value'), value);
        assert.equal(intake(value), pageFile(value));
        await call('undoAll');
        assert.equal(await call('value'), '| Item |\n| --- |\n| Tent |');
        assert.deepEqual(seen.errors, []);
      } finally {
        await site.close();
      }
    });
  }
});

// A note is added, typed, formatted, cleared and undone by each engine's own keys and clicks.
describe('a table\'s note, in every engine', () => {
  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`is added by the table's control under it, typed, formatted, cleared and undone, and a table opened changes no byte, in ${name}`, async () => {
      const site = await openFieldPage({ engine });
      try {
        const { page, seen } = await site.newPage();
        const call = (method, ...args) => page.evaluate(([one, values]) => globalThis.fieldPage[one](...values), [method, args]);
        const SIMPLE = '| Item |\n| --- |\n| Tent |';
        const NOTED = '<figure>\n<table>\n<caption>Kit</caption>\n<thead>\n<tr><th>Item</th></tr>\n</thead>\n<tbody>\n<tr><td>Tent</td></tr>\n</tbody>\n</table>\n<figcaption>Source: <strong>us</strong></figcaption>\n</figure>';
        assert.equal(await call('open', NOTED), 'editor');
        await call('poke');
        assert.deepEqual(await call('changes'), []);
        assert.equal(await call('value'), NOTED);
        await call('open', SIMPLE);
        await intoCell(page, page.locator('.ProseMirror td').first());
        await page.getByRole('button', { name: 'Add a note' }).click();
        await page.keyboard.type('Ours & <yours>', { delay: KEY_DELAY });
        await call('selectText', 'Ours');
        await call('runMark', 'strong');
        await call('flush');
        const value = '<figure>\n<table>\n<thead>\n<tr><th>Item</th></tr>\n</thead>\n<tbody>\n<tr><td>Tent</td></tr>\n</tbody>\n</table>\n<figcaption><strong>Ours</strong> &amp; &lt;yours></figcaption>\n</figure>';
        assert.equal(await call('value'), value);
        assert.equal(intake(value), pageFile(value));
        await call('focusTableNote');
        for (let left = 'Ours & <yours>'.length; left > 0; left -= 1) await page.keyboard.press('Backspace');
        await call('flush');
        assert.equal(intake(await call('value')), pageFile(SIMPLE), 'cleared, it gives the pipe table back');
        await call('undoAll');
        assert.equal(await call('value'), SIMPLE);
        assert.deepEqual(seen.errors, []);
      } finally {
        await site.close();
      }
    });
  }
});

// A box in the link's tooltip stands outside the editor, where each engine has its own idea of
// focus and of a click.
describe('a link\'s tooltip', () => {
  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`sets a link to open in a new tab, in ${name}`, async () => {
      const site = await openFieldPage({ engine });
      try {
        const { page, seen } = await site.newPage();
        const call = (method, ...args) => page.evaluate(([one, values]) => globalThis.fieldPage[one](...values), [method, args]);
        await call('open', 'Read the guide first.');
        await call('selectText', 'the guide');
        await page.locator('.milkdown-toolbar [aria-label="Link"]').click();
        const editing = page.locator('.milkdown-link-edit[data-show="true"]');
        await editing.locator('input.input-area').fill('https://example.com/guide');
        await editing.getByRole('checkbox', { name: 'Open in new tab', exact: true }).click();
        await editing.locator('input.input-area').press('Enter');
        await editing.waitFor({ state: 'hidden' });
        await call('flush');
        assert.equal(await call('value'), 'Read <a href="https://example.com/guide" target="_blank">the guide</a> first.');
        await call('undoAll');
        assert.equal(await call('value'), 'Read the guide first.');
        assert.deepEqual(seen.errors, []);
      } finally {
        await site.close();
      }
    });
  }
});

// A post list's dialog is a form of the browser's own controls, which each engine draws and
// drives in its own way.
describe('a post list from its dialog', () => {
  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`is set up and read back as a sentence, in ${name}`, async () => {
      const site = await openFieldPage({ engine });
      try {
        const { page, seen } = await site.newPage();
        const call = (method, ...args) => page.evaluate(([one, values]) => globalThis.fieldPage[one](...values), [method, args]);
        await call('open', 'One', { lists: LISTS, terms: TERMS });
        await call('focusEnd');
        await page.keyboard.press('Enter');
        await page.keyboard.type('/post', { delay: KEY_DELAY });
        await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Post list' }).waitFor();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Add a post list' });
        await dialog.getByRole('combobox', { name: 'Posts of the type' }).selectOption('article');
        await dialog.getByRole('combobox', { name: 'Shown as' }).selectOption('cards');
        await page.waitForFunction(() => !document.querySelector('.kz-post-list-term').disabled);
        const include = dialog.getByLabel('Include posts in a term of Categories');
        await include.fill('News');
        await include.press('Enter');
        await dialog.getByRole('spinbutton', { name: 'Number of posts' }).fill('3');
        await dialog.getByRole('combobox', { name: 'Columns' }).selectOption('2');
        await dialog.getByRole('button', { name: 'Done' }).click();
        await dialog.waitFor({ state: 'detached' });
        await call('flush');
        assert.equal(await call('value'), 'One\n\n::post-list{type="article" include="category:n1ews" number="3" presentation="cards" columns="2"}');
        assert.equal(await page.locator('.kz-post-list-sentence').textContent(), '3 articles in News, as Cards (Columns: 2).');
        await page.locator('.kz-post-list-sentence').click();
        const editing = page.getByRole('dialog', { name: 'Edit the post list' });
        assert.equal(await editing.getByRole('spinbutton', { name: 'Number of posts' }).inputValue(), '3');
        await page.keyboard.press('Escape');
        await editing.waitFor({ state: 'detached' });
        assert.deepEqual(seen.errors, []);
      } finally {
        await site.close();
      }
    });
  }
});

// A container is written, moved by its handle and saved in Sveltia, where each engine has its own
// idea of a drag and of the focus, and the block a click inside it is on is what the field tells
// the live preview to show.
describe('a container of the site\'s own in Sveltia', () => {
  for (const [name, engine] of Object.entries(ENGINES)) {
    test(`is written, moved with what it holds and saved, and tells the preview its blocks, in ${name}`, async () => {
      const declared = JSON.parse(readFileSync(join(core, 'site-template/files/site-description.json'), 'utf8'));
      declared.components = { 'site-section': { label: 'Panel', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' } } } };
      declared.types.page.elements = [...declared.types.page.elements, 'site-section'];
      const config = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
      const site = await openFieldPage({ engine, config: { ...config, backend: { name: 'test-repo' } } });
      try {
        const { page, seen } = await site.newPage({ viewport: { width: 1600, height: 900 } });
        const typed = (text) => page.keyboard.type(text, { delay: KEY_DELAY });
        await page.getByRole('button', { name: 'Work with Test Repository' }).click();
        await page.getByText('Pages', { exact: true }).first().click();
        await page.getByRole('button', { name: 'Create New Entry' }).first().click();
        const editor = page.locator('.kz-body-visual .ProseMirror');
        await editor.waitFor();
        await page.getByRole('textbox', { name: 'Title', exact: true }).fill('With a section');
        await editor.click();
        await typed('One');
        await page.keyboard.press('Enter');
        await typed('/Panel');
        await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Panel' }).waitFor();
        await page.keyboard.press('Enter');
        await typed('Inside');
        await page.keyboard.press('Enter');
        await typed('## A heading');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
        await typed('After');
        const frame = page.locator('.kz-component[data-component="site-section"]');
        await frame.getByLabel('Surface', { exact: true }).selectOption('raised');

        // Its handle, by its label, and down below the last block, both in sight, as Firefox
        // drops nothing out of it.
        const last = editor.locator('> p', { hasText: 'After' });
        await page.evaluate(() => document.querySelector('.kz-component[data-component="site-section"]').scrollIntoView({ block: 'center' }));
        await frame.locator('.kz-component-label').hover();
        const handle = page.locator('.milkdown-block-handle[data-show="true"] .operation-item');
        await handle.nth(1).waitFor();
        await handleStill(page, frame);
        const from = await handle.nth(1).boundingBox();
        const to = await last.boundingBox();
        // A drag starts once the mouse has moved a little, and each engine takes its own time over
        // where it would drop.
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(from.x + from.width / 2 + 4, from.y + from.height / 2 + 8, { steps: 3 });
        await page.mouse.move(to.x + 20, to.y + to.height - 2, { steps: 12 });
        // Where it would drop shows by the drop indicator, below the middle of the last block.
        await page.waitForFunction((middle) => (document.querySelector('.milkdown-drop-indicator')?.getBoundingClientRect().top ?? -1) >= middle, to.y + to.height / 2);
        await page.mouse.up();
        await page.waitForFunction(() => /After.*A heading/s.test(document.querySelector('.kz-body-visual .ProseMirror')?.textContent ?? ''));

        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await page.waitForFunction(() => /\/entries\//.test(window.location.hash));
        await page.getByRole('button', { name: 'Show Markdown' }).click();
        assert.equal(await page.locator('.kz-body-source').inputValue(), 'One\n\nAfter\n\n:::site-section{surface="raised"}\n\nInside\n\n## A heading\n\n:::');
        await page.getByRole('button', { name: 'Show the editor' }).click();

        // The page finds a block by its text where a block the field holds and the page does not,
        // an empty paragraph, stands before it.
        await page.evaluate(() => {
          globalThis.shown = [];
          globalThis.addEventListener('konzilo-preview-show', ({ detail }) => globalThis.shown.push(detail));
        });
        await editor.locator('h2', { hasText: 'A heading' }).click();
        const shown = await page.evaluate(() => globalThis.shown);
        assert.equal(shown.length, 1);
        assert.match(shown[0].path, /^[23]\.1$/);
        assert.equal(shown[0].text, 'A heading');
        assert.deepEqual(seen.errors, []);
      } finally {
        await site.close();
      }
    });
  }
});
