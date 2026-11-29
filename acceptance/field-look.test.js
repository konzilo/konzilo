// The site's body styles in the body field (ADR 0030, The look), in a site made from the site
// template in Compose, in each browser engine: the field loads the body.css konzilo-cms built
// beside the editor's configuration, and a heading and a paragraph of the demo content's article
// have the font, size, weight and colour in the field that they have on the public page, while
// the field's frame, its menus and a kept block keep their own look, and the editor loads nothing
// it should not.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { ENGINES, openEditor, openNew, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

const ARTICLE = '/every-element/';
const ARTICLE_TITLE = 'Every element of body text';
const LOOK = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color'];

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
          heading: await lookOf(visitor.locator('.body-text h2').first()),
          paragraph: await lookOf(visitor.locator('.body-text > p').first()),
        };
        await visitor.close();

        await signIn(session, site);
        await page.getByText('Articles').first().waitFor({ timeout: 60_000 });
        await page.goto(`${site.origin.admin}/#/collections/articles`);
        await page.getByText(ARTICLE_TITLE).first().click();
        const text = page.locator('.konzilo-body-visual .ProseMirror.konzilo-site-body.body-text');
        await text.waitFor({ timeout: 60_000 });
        assert.equal(await page.locator('link[data-konzilo-body-styles]').count(), 1, 'the stylesheet, once');

        assert.deepEqual(await lookOf(text.locator('h2').first()), onTheSite.heading, 'a heading');
        assert.deepEqual(await lookOf(text.locator('> p').first()), onTheSite.paragraph, 'a paragraph');

        // The frame keeps the room for the block handle, and a kept block its own look.
        assert.equal(await text.evaluate((element) => getComputedStyle(element).paddingLeft), '80px');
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
