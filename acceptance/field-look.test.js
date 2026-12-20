// The site's body styles in the body field (ADR 0030, The look), in a site made from the site
// template in Compose, in each browser engine: the field loads the body.css konzilo-cms built
// beside the editor's configuration, and the headings, a paragraph and a table's caption and note
// of the demo content's article have the font, size, weight and colour in the field that they have on the
// public page, each heading the size the template gives its level, while the field's frame, its
// menus and a kept block keep their own look, and the editor loads nothing it should not.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { ENGINES, openNew } from './lib/editor.js';
import { makeSite, openEditor, runUnder, signIn } from './lib/site.js';

// Free of the product's ceilings, which are not what this file proves (ADR 0014).
runUnder('free');

const ARTICLE = '/every-element/';
const ARTICLE_TITLE = 'Every element of body text';
const LOOK = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color'];
const HEADINGS = ['h2', 'h3', 'h4', 'h5', 'h6'];
// The size the site template's body styles give a heading of each level, of the body's.
const HEADING_SIZES = { h2: 1.75, h3: 1.4, h4: 1.2, h5: 1.05, h6: 0.95 };

// What an element computes of each property in LOOK.
const lookOf = (locator) => locator.evaluate((element, names) => {
  const style = getComputedStyle(element);
  return Object.fromEntries(names.map((name) => [name, style[name]]));
}, LOOK);

describe('the site\'s body styles in the body field', () => {
  let site;

  before(async () => {
    site = await makeSite({ name: `accept-look-${process.pid}` });
    site.up('--build');
  }, { timeout: 900_000 });

  after(() => site?.remove());

  test('are served beside the editor\'s configuration, which names them with the class a body is wrapped in', async () => {
    const config = await (await fetch(`${site.origin.admin}/config.json`)).json();
    assert.deepEqual(config.konzilo.bodyStyles, { stylesheet: 'body.css', bodyClass: 'body-text' });
    const answer = await fetch(`${site.origin.admin}/body.css`);
    assert.equal(answer.status, 200);
    assert.match(answer.headers.get('content-type'), /^text\/css/);
    assert.match(await answer.text(), /\.konzilo-site-body:not\(#konzilo-lift[^)]*\)\s*\{[^}]*--body-text:/);
  });

  for (const engine of Object.keys(ENGINES)) {
    test(`style a body's text in the field as on the site, and leave the field's own controls alone, in ${engine}`, { timeout: 300_000 }, async () => {
      const session = await openEditor(engine, site);
      const { page, seen } = session;
      // A form left with changes unsaved asks first, and the test leaves it.
      page.on('dialog', (dialog) => dialog.accept());
      try {
        // The public page, as a visitor's browser draws it.
        const visitor = await session.context.newPage();
        await visitor.goto(`${site.origin.site}${ARTICLE}`);
        const onTheSite = {
          paragraph: await lookOf(visitor.locator('.body-text > p').first()),
          caption: await lookOf(visitor.locator('.body-text caption').first()),
          note: await lookOf(visitor.locator('.body-text .konzilo-table-figure > figcaption').first()),
        };
        for (const heading of HEADINGS) onTheSite[heading] = await lookOf(visitor.locator(`.body-text ${heading}`).first());
        await visitor.close();
        for (const heading of HEADINGS) {
          const size = Number.parseFloat(onTheSite[heading].fontSize) / Number.parseFloat(onTheSite.paragraph.fontSize);
          assert.ok(Math.abs(size - HEADING_SIZES[heading]) < 0.01, `a heading ${heading} at the template's size, not ${size}`);
        }

        await signIn(session, site);
        await page.getByText('Articles').first().waitFor({ timeout: 60_000 });
        // As a link within the editor leads there, without loading the page again, which in WebKit
        // would leave a read the editor has under way refused, and the editor saying so.
        await page.evaluate(() => {
          window.location.hash = '#/collections/articles';
        });
        await page.getByText(ARTICLE_TITLE).first().click();
        const text = page.locator('.konzilo-body-visual .ProseMirror.konzilo-site-body.body-text');
        await text.waitFor({ timeout: 60_000 });
        assert.equal(await page.locator('link[data-konzilo-body-styles]').count(), 1, 'the stylesheet, once');

        for (const heading of HEADINGS) assert.deepEqual(await lookOf(text.locator(heading).first()), onTheSite[heading], `a heading ${heading}`);
        assert.deepEqual(await lookOf(text.locator('> p').first()), onTheSite.paragraph, 'a paragraph');

        // A caption added to the article's table, which the site's rules for a caption style.
        await text.locator('td').first().click();
        await page.getByRole('button', { name: 'Add a caption' }).click();
        await page.keyboard.type('What we packed', { delay: 30 });
        assert.deepEqual(await lookOf(text.locator('.konzilo-table-caption')), onTheSite.caption, 'a table\'s caption');
        // Undone, so that the form is left as it opened, with nothing to ask about.
        for (let presses = 0; presses < 40 && await text.locator('.konzilo-table-caption').count() > 0; presses += 1) await page.keyboard.press('ControlOrMeta+z');
        assert.equal(await text.locator('.konzilo-table-caption').count(), 0, 'the caption undone');
        // A note under it, which the site's rules for a figcaption style.
        await text.locator('td').first().click();
        await page.getByRole('button', { name: 'Add a note' }).click();
        await page.keyboard.type('Source: us', { delay: 30 });
        assert.deepEqual(await lookOf(text.locator('.konzilo-table-note')), onTheSite.note, 'a table\'s note');
        for (let presses = 0; presses < 40 && await text.locator('.konzilo-table-note').count() > 0; presses += 1) await page.keyboard.press('ControlOrMeta+z');
        assert.equal(await text.locator('.konzilo-table-note').count(), 0, 'the note undone');

        // The frame keeps its padding, the same at either side, with the block handle outside it,
        // and a kept block its own look.
        assert.deepEqual(await text.evaluate((element) => [getComputedStyle(element).paddingLeft, getComputedStyle(element).paddingRight]), ['20px', '20px']);
        const kept = text.locator('.konzilo-kept pre').first();
        assert.deepEqual(await kept.evaluate((element) => [getComputedStyle(element).fontSize, getComputedStyle(element).fontFamily.split(',')[0]]), ['13px', 'Menlo']);

        // The block menu, which stands beside the text, has Crepe's frame theme.
        await openNew(page, 'articles', '.konzilo-body-visual .ProseMirror.konzilo-site-body');
        await page.locator('.konzilo-body-visual .ProseMirror').click();
        await page.keyboard.type('/', { delay: 30 });
        const menu = page.locator('.milkdown-slash-menu[data-show="true"]');
        await menu.waitFor();
        const menuFont = await menu.evaluate((element) => getComputedStyle(element).fontFamily);
        assert.match(menuFont, /Noto Sans/);
        assert.notEqual(menuFont, onTheSite.paragraph.fontFamily);

        assert.deepEqual(seen.outside, []);
        assert.deepEqual(seen.refused, []);
        assert.deepEqual(seen.errors, []);
      } finally {
        await session.browser.close();
      }
    });
  }
});
