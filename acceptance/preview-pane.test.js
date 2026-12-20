// The live preview's pane in real Sveltia, on the suites' site in two languages
// (tests/lib/two-languages.js), against a service that is this test's: what it sends, in which
// language, an image that has not been saved, and what a click on the page shows in the form, in
// the field of the language the page is in alone.
// compose.test.js's neighbour preview.test.js has the real service.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { previewDrawn } from '../src/astro/preview-drawn.js';
import { previewGuard } from '../src/astro/preview-guard.js';
import { previewLink } from '../src/astro/preview-link.js';
import { cmsConfig } from '../src/cms/config.js';
import { DRAWN_MESSAGE, PLACE_MESSAGE, READY_MESSAGE, SHOW_MESSAGE, STOPPED_MESSAGE } from '../src/cms/preview/paths.js';
import { siteDescription } from '../src/site-description.js';
import { declared as twoLanguages } from '../tests/lib/two-languages.js';
import { ENGINES, openNew } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';
import { drawn, until } from './lib/waits.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const PREVIEW = 'http://localhost:3';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==';
// A page whose body's blocks are marked as the live preview marks them, with the page's own script
// for a click on one, as in a page from the dev server.
const BLOCKS = '<!doctype html><html lang="sv"><head><meta charset="utf-8"><script>'
  + `(${previewLink})(${JSON.stringify(PLACE_MESSAGE)}, ${JSON.stringify(SHOW_MESSAGE)}, ${JSON.stringify(READY_MESSAGE)});`
  + '</script></head><body><h1>Blocks</h1>'
  + '<p data-konzilo-block="0">Första stycket</p><p data-konzilo-block="1">Andra stycket</p>'
  + '<ul data-konzilo-block="2"><li data-konzilo-block="2.0">Ett</li><li data-konzilo-block="2.1">Två</li></ul>'
  + '</body></html>';
const BLOCKS_BODY = 'Första stycket\n\nAndra stycket\n\n- Ett\n- Två';
// A page whose third block is an image, an atom, which a field finds by its place alone; and the
// body of each language that holds one there, as the body field and the structure field write it.
const IMAGE_PAGE = '<!doctype html><html><head><meta charset="utf-8"><script>'
  + `(${previewLink})(${JSON.stringify(PLACE_MESSAGE)}, ${JSON.stringify(SHOW_MESSAGE)}, ${JSON.stringify(READY_MESSAGE)});`
  + '</script></head><body><h1>A lamp</h1>'
  + '<p data-konzilo-block="0">The text</p><p data-konzilo-block="1">More text</p>'
  + `<figure data-konzilo-block="2"><img src="data:image/png;base64,${PNG}" alt="A lamp" width="240" height="160"></figure>`
  + '</body></html>';
const IMAGE_BODY = Object.freeze({
  'en-GB': 'First paragraph\n\nSecond paragraph\n\n![A lamp](/media/lamp.webp)',
  'sv-SE': 'Första stycket\n\nAndra stycket\n\n![En lykta](/media/lamp.webp)',
});

describe('the preview\'s pane, on a site in two languages', () => {
  let site;
  let page;
  let seen;
  let drafts;
  let sessions;
  let answer;
  let wheres;
  let whereAnswer;

  const newEntry = (collection) => openNew(page, collection);
  const draftWith = async (check) => {
    for (let waited = 0; waited < 10_000; waited += 100) {
      const found = drafts.findLast(check);
      if (found) return found;
      await page.waitForTimeout(100); // and the drafts sent meanwhile looked through again
    }
    throw new Error(`no such draft among ${JSON.stringify(drafts.map(({ path, fields }) => ({ path, title: fields.title })))}`);
  };
  const pane = () => page.frameLocator('iframe.preview');

  before(async () => {
    const declared = twoLanguages();
    // Its editors work in English, which is what these words are in (ADR 0066).
    declared.interfaceLanguage = 'en';
    declared.types.landing = { label: 'Landing', plural: 'Landings', collection: 'landings', address: { en_GB: '/landings/{slug}/', sv_SE: '/landningar/{slug}/' }, elements: ['paragraph', 'heading', 'list', 'image'], editor: 'structure', fields: {} };
    const config = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2', preview: PREVIEW });
    site = await openFieldPage({ config: { ...config, backend: { name: 'test-repo' } } });
    let context;
    ({ page, seen, context } = await site.newPage({ viewport: { width: 1600, height: 900 } }));
    await context.route(`${PREVIEW}/**`, (route) => {
      const asked = route.request();
      const origin = new URL(page.url()).origin;
      const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST' };
      if (asked.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (asked.url().endsWith('/session')) {
        sessions.push(asked.headers().authorization);
        return route.fulfill({ status: 200, headers, json: {} });
      }
      if (asked.url().endsWith('/draft')) {
        drafts.push(asked.postDataJSON());
        return route.fulfill({ status: 200, headers, json: answer });
      }
      if (asked.url().includes('/where?')) {
        wheres.push(new URL(asked.url()).searchParams.get('to'));
        return route.fulfill({ status: 200, headers, json: whereAnswer });
      }
      if (new URL(asked.url()).pathname === '/lamp/') return route.fulfill({ status: 200, contentType: 'text/html', body: IMAGE_PAGE, headers: { 'content-security-policy': `frame-ancestors ${origin}` } });
      if (new URL(asked.url()).pathname === '/blocks/') return route.fulfill({ status: 200, contentType: 'text/html', body: BLOCKS, headers: { 'content-security-policy': `frame-ancestors ${origin}` } });
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>The page</h1><button id="leave">Leave</button><script>document.getElementById("leave").onclick = () => parent.postMessage({ type: "konzilo-preview-stopped", to: `${location.origin}/x/`, how: "link" }, "*");</script>', headers: { 'content-security-policy': `frame-ancestors ${origin}` } });
    });
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();
    await page.getByText('Articles', { exact: true }).first().waitFor();
    // The test repository signs in with no token, and the pane needs one to show.
    await page.evaluate(() => {
      const user = JSON.parse(localStorage.getItem('sveltia-cms.user'));
      localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...user, token: 'a-token' }));
    });
  }, { timeout: 120_000 });

  after(() => site?.close());

  beforeEach(() => {
    drafts = [];
    sessions = [];
    answer = { address: '/a-page/', refusals: [] };
    wheres = [];
    whereAnswer = { status: 200, redirect: null, loop: false };
  });

  test('asks for a session with the editor\'s token, and shows what it is told to', async () => {
    await newEntry('pages');
    await page.getByRole('textbox', { name: 'Title' }).first().fill('En sida');
    await draftWith(({ fields }) => fields.title === 'En sida');
    assert.equal(sessions.at(-1), 'token a-token');
    await pane().frameLocator('iframe').getByRole('heading', { name: 'The page' }).waitFor();
  });

  test('sends the language it shows, from that language\'s folder', async () => {
    await newEntry('pages');
    await page.getByRole('textbox', { name: 'Title' }).first().fill('An English title');
    const english = await draftWith(({ fields }) => fields.title === 'An English title');
    assert.match(english.path, /^pages\/en-GB\/[0-9a-f]{12}\.md$/);
  });

  test('keeps to one file while a new post has none', async () => {
    await newEntry('pages');
    await page.getByRole('textbox', { name: 'Title' }).first().fill('Ett');
    const one = await draftWith(({ fields }) => fields.title === 'Ett');
    await page.getByRole('textbox', { name: 'Title' }).first().fill('Två');
    const two = await draftWith(({ fields }) => fields.title === 'Två');
    assert.equal(two.path, one.path);
  });

  test('chooses a post\'s image from the image library, with no file of the post\'s own to send', async () => {
    await newEntry('articles');
    const field = page.locator('.field[data-key-path="image"]').first();
    await field.locator('.konzilo-pick-choose').waitFor();
    assert.equal(await field.locator('.konzilo-pick input[type=file]').count(), 0);
    assert.equal(await field.getByRole('checkbox').count(), 0, 'and none of Sveltia\'s own image field');
  });

  test('says why a draft cannot be published, and what becomes of the page', async () => {
    await newEntry('pages');
    // By its name, which the pane shows in the interface language, with the field it names.
    answer = { address: '/a-page/', refusals: [{ field: 'title', name: 'refusal.title-empty', values: {}, reason: 'give it a title' }] };
    await page.getByRole('textbox', { name: 'Title' }).first().fill('Ett');
    const alert = pane().getByRole('alert');
    await alert.waitFor();
    assert.match(await alert.textContent(), /last good one/);
    assert.match(await alert.textContent(), /the field title: the site cannot publish a post without a title; give it one/);
    answer = { address: '/a-page/', refusals: [] };
    await page.getByRole('textbox', { name: 'Title' }).first().fill('Två');
    await draftWith(({ fields }) => fields.title === 'Två');
    await pane().getByRole('alert').waitFor({ state: 'detached' });
  });

  describe('a page kept from leaving', () => {
    const shownPage = () => pane().frameLocator('iframe');
    // The link's note alone: the pane's own, that it waits for the page, may stand beside it.
    const linkNote = () => pane().getByRole('status').filter({ hasText: 'this link goes to' });
    const leave = async () => {
      await newEntry('pages');
      await page.getByRole('textbox', { name: 'Title' }).first().fill('En sida');
      await shownPage().getByRole('heading', { name: 'The page' }).waitFor();
      await shownPage().locator('#leave').click();
      const note = linkNote();
      await note.waitFor();
      return note;
    };
    const says = async (note, words) => {
      for (let waited = 0; waited < 5000 && !words.test(await note.textContent()); waited += 50) await page.waitForTimeout(50);
      assert.match(await note.textContent(), words);
    };

    test('says where it would have gone, over the page, which does not move', async () => {
      const box = () => pane().locator('iframe').evaluate((element) => {
        const { width, height } = element.getBoundingClientRect();
        return { width, height };
      });
      await newEntry('pages');
      await page.getByRole('textbox', { name: 'Title' }).first().fill('En sida');
      await shownPage().getByRole('heading', { name: 'The page' }).waitFor();
      const before = await box();
      await shownPage().locator('#leave').click();
      const note = linkNote();
      await note.waitFor();
      assert.match(await note.textContent(), /On the public site, this link goes to \/x\/\./);
      assert.deepEqual(await box(), before);
      assert.equal(await note.evaluate((element) => getComputedStyle(element).pointerEvents), 'none', 'a note in the way keeps nothing from a click');
    });

    test('says where a redirect would have taken a visitor', async () => {
      whereAnswer = { status: 200, redirect: { status: 301, to: '/y/' }, loop: false };
      await says(await leave(), /goes to \/x\/\. That address redirects to \/y\/ \(301\)\./);
      assert.equal(wheres.at(-1), '/x/');
    });

    test('says when there is nothing to arrive at', async () => {
      whereAnswer = { status: 404, redirect: null, loop: false };
      await says(await leave(), /There is no page there \(404\)\./);
    });

    test('says when a redirect goes round in a circle', async () => {
      whereAnswer = { status: null, redirect: null, loop: true };
      await says(await leave(), /round in a circle/);
    });

    test('hears only the page in its frame', async () => {
      await newEntry('pages');
      await page.getByRole('textbox', { name: 'Title' }).first().fill('En sida');
      await shownPage().getByRole('heading', { name: 'The page' }).waitFor();
      // Heard by the pane's own listener before one added after it, and drawn, were it taken, in the
      // frames after.
      await pane().locator('html').evaluate((element, target) => new Promise((heard) => {
        const view = element.ownerDocument.defaultView;
        view.addEventListener('message', () => view.requestAnimationFrame(() => view.requestAnimationFrame(heard)), { once: true });
        view.postMessage({ type: 'konzilo-preview-stopped', to: `${target}/forged/`, how: 'link' }, '*');
      }), PREVIEW);
      assert.equal(await pane().getByText('forged').count(), 0);
    });
  });

  describe('a click on a block of the page', () => {
    const shownPage = () => pane().frameLocator('iframe');
    const fields = () => page.locator('.konzilo-body');
    // Where the cursor stands in the editor's own document, which a click elsewhere leaves.
    const cursor = () => page.evaluate(() => {
      const { anchorNode, anchorOffset, focusOffset } = document.getSelection();
      return { text: anchorNode?.textContent ?? null, anchorOffset, focusOffset };
    });
    // A frame from a click before has gone, as it does after a moment.
    const unframed = () => page.waitForFunction(() => document.querySelector('.konzilo-body-ring') === null);
    const previewHasFocus = () => page.evaluate(() => document.activeElement?.matches('iframe.preview') ?? false);
    // The text of the block a field frames: the largest element within the frame.
    const framed = (field) => field.evaluate((frame) => {
      const ring = frame.querySelector('.konzilo-body-ring');
      if (!ring) return null;
      const around = ring.getBoundingClientRect();
      const inside = [...frame.querySelectorAll('.ProseMirror *')].filter((one) => {
        const { left, top, right, bottom } = one.getBoundingClientRect();
        return left >= around.left && top >= around.top && right <= around.right && bottom <= around.bottom;
      });
      const area = (one) => one.getBoundingClientRect().width * one.getBoundingClientRect().height;
      return inside.sort((one, other) => area(other) - area(one))[0]?.textContent ?? null;
    });

    // An article whose body has the page's blocks, with the cursor at the end of the second.
    const openBlocks = async () => {
      answer = { address: '/blocks/', refusals: [] };
      await newEntry('articles');
      await page.getByRole('textbox', { name: 'Working name' }).first().fill('Block');
      const field = fields().first();
      await field.locator('.konzilo-body-toggle').click();
      await field.locator('.konzilo-body-source').fill(BLOCKS_BODY);
      await field.locator('.konzilo-body-toggle').click();
      await field.locator('.ProseMirror p', { hasText: 'Andra stycket' }).click();
      await page.keyboard.press('End');
      return field;
    };

    test('frames the block in the body field, and leaves the focus in the preview and the cursor where it was', async () => {
      const field = await openBlocks();
      const before = await cursor();
      assert.equal(before.text, 'Andra stycket');
      const text = await field.locator('.ProseMirror').textContent();

      await unframed();
      await shownPage().getByText('Första stycket').click();
      await field.locator('.konzilo-body-ring').waitFor();
      assert.equal(await framed(field), 'Första stycket');
      assert.equal(await page.locator('.konzilo-body-ring').count(), 1, 'and no other field frames anything');
      assert.equal(await previewHasFocus(), true, 'the focus stays in the preview');
      assert.deepEqual(await cursor(), before, 'the cursor has not moved');
      await page.keyboard.type('§ ', { delay: 30 });
      // A key is given to the page by the time it is typed, and what the field would make of it is
      // drawn in the frames after.
      await drawn(page);
      assert.equal(await field.locator('.ProseMirror').textContent(), text, 'a key goes nowhere into the text');
    });

    test('frames the block from the preview\'s window of its own, and leaves the focus there', async () => {
      const field = await openBlocks();
      const view = (words) => page.getByRole('menuitemradio', { name: words });
      await page.getByRole('button', { name: 'Show Editor Options' }).click();
      const [popup] = await Promise.all([page.context().waitForEvent('page'), view(/own window|eget fönster/).click()]);
      try {
        const before = await cursor();
        assert.equal(before.text, 'Andra stycket');
        const text = await field.locator('.ProseMirror').textContent();

        await unframed();
        await popup.frameLocator('iframe').getByText('Första stycket').click();
        await field.locator('.konzilo-body-ring').waitFor();
        assert.equal(await framed(field), 'Första stycket');
        assert.equal(await popup.evaluate(() => document.activeElement?.tagName), 'IFRAME', 'the focus stays in the window\'s page');
        assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('.ProseMirror'))), false, 'and the field does not take it');
        assert.deepEqual(await cursor(), before, 'the cursor has not moved');
        await popup.keyboard.type('§ ', { delay: 30 });
        // A key is given to the window by the time it is typed, and what the field would make of
        // it is drawn in the frames after.
        await drawn(page);
        assert.equal(await field.locator('.ProseMirror').textContent(), text, 'a key goes nowhere into the text');
      } finally {
        await page.getByRole('button', { name: 'Show Editor Options' }).click();
        await view(/beside|bredvid/).click();
        if (!popup.isClosed()) await popup.waitForEvent('close');
      }
    });

    test('opens the block\'s row in the structure field, and leaves the focus in the preview', async () => {
      answer = { address: '/blocks/', refusals: [] };
      await openNew(page, 'landings', '.konzilo-tree-host');
      const tree = page.locator('.konzilo-tree-host').first();
      await tree.locator('.konzilo-tree-modes button').nth(1).click();
      await tree.locator('.konzilo-tree-source').fill(BLOCKS_BODY);
      await tree.locator('.konzilo-tree-modes button').nth(0).click();
      // Back in the tree, the block the caret was in is selected: the last one, where the text was
      // written to. Nothing is selected, as in a form just opened.
      await tree.locator('.konzilo-tree-crumbs button').first().click();
      await page.getByRole('textbox', { name: 'Title' }).first().fill('Block');
      const selected = () => tree.locator('li[data-selected="true"]');

      await shownPage().getByText('Två').click();
      await selected().waitFor();
      assert.equal(await selected().getAttribute('data-kind'), 'item');
      assert.equal(await selected().locator('.konzilo-tree-text').first().textContent(), 'Två');
      assert.equal(await tree.locator('li[data-kind="list"]').getAttribute('data-open'), 'true', 'with the list it stands in open');
      // A field that took the focus would take it as its row opens, in the frames that draw it.
      await drawn(page);
      assert.equal(await previewHasFocus(), true, 'the focus stays in the preview');

      await shownPage().getByText('Andra stycket').click();
      await selected().locator('.konzilo-tree-body .ProseMirror').waitFor();
      assert.equal(await selected().locator('.konzilo-tree-text').first().textContent(), 'Andra stycket');
      // As its row's own field opens, in the frames that draw it.
      await drawn(page);
      assert.equal(await previewHasFocus(), true, 'the focus stays in the preview, with the paragraph\'s own field open');
      await page.keyboard.type('§ ', { delay: 30 });
      // A key is given to the page by the time it is typed, and what the field would make of it is
      // drawn in the frames after.
      await drawn(page);
      assert.equal(await selected().locator('.konzilo-tree-body .ProseMirror').textContent(), 'Andra stycket', 'a key goes nowhere into the text');
    });

    // A language's form, and the preview, by the pane that holds it.
    const formOf = (locale) => page.locator(`.pane[data-mode="edit"][data-locale="${locale}"]`);
    const previewPane = () => page.locator('.pane[data-mode="preview"]');
    // A post of `collection` in both languages, its body in each `IMAGE_BODY`'s, written in the
    // field that `host` finds in a form, through its Markdown, `toSource` and `toVisual` its modes;
    // shown at the end as the English form and its preview, which the page with an image draws.
    const writeInBoth = async ({ collection, ready, host, toSource, toVisual, name }) => {
      answer = { address: '/lamp/', refusals: [] };
      await openNew(page, collection, ready);
      await page.getByRole('radio', { name: /Swedish/ }).last().click();
      for (const locale of ['en-GB', 'sv-SE']) {
        const form = formOf(locale);
        await form.locator(ready).first().waitFor();
        await form.getByRole('textbox', { name, exact: true }).fill(`A lamp, ${locale}`);
        const field = form.locator(host).first();
        await toSource(field);
        await field.locator('textarea').first().fill(IMAGE_BODY[locale]);
        await toVisual(field);
      }
      await formOf('sv-SE').getByRole('radio', { name: 'Preview' }).click();
      await previewPane().waitFor();
    };
    // A click on the page's image, once the page is drawn in the preview's language.
    const clickImage = async (locale) => {
      await previewPane().and(page.locator(`[data-locale="${locale}"]`)).waitFor();
      await pane().frameLocator('iframe').getByRole('img', { name: 'A lamp' }).click();
    };
    // The kind of the largest element a field's frame holds, the image's own where it frames one.
    const framedImage = (field) => field.evaluate((frame) => {
      const ring = frame.querySelector('.konzilo-body-ring');
      if (!ring) return null;
      const around = ring.getBoundingClientRect();
      const inside = [...frame.querySelectorAll('.ProseMirror *')].filter((one) => {
        const { left, top, right, bottom } = one.getBoundingClientRect();
        return left >= around.left && top >= around.top && right <= around.right && bottom <= around.bottom;
      });
      return inside.some((one) => one.matches('img, [data-type*="image"], .konzilo-image, figure'));
    });

    test('frames an image in the body field of the language the preview shows, and in no other', async () => {
      await writeInBoth({
        collection: 'articles',
        ready: '.konzilo-body-visual .ProseMirror',
        host: '.konzilo-body',
        name: 'Working name',
        toSource: (field) => field.locator('.konzilo-body-toggle').click(),
        toVisual: (field) => field.locator('.konzilo-body-toggle').click(),
      });
      for (const [locale, other] of [['en-GB', 'sv-SE'], ['sv-SE', 'en-GB']]) {
        if (locale === 'sv-SE') await formOf('en-GB').getByRole('radio', { name: /Swedish/ }).click();
        await unframed();
        await clickImage(locale);
        const field = formOf(locale).locator('.konzilo-body').first();
        await field.locator('.konzilo-body-ring').waitFor();
        assert.equal(await framedImage(field), true, `the image is framed in the ${locale} field`);
        assert.equal(await page.locator('.konzilo-body-ring').count(), 1, `and in no other field than the ${locale} one`);
        assert.equal(await formOf(other).locator('.konzilo-body-ring').count(), 0);
      }
    });

    test('opens an image\'s row in the structure field of the language the preview shows, and in no other', async () => {
      await writeInBoth({
        collection: 'landings',
        ready: '.konzilo-tree-host',
        host: '.konzilo-tree-host',
        name: 'Title',
        toSource: (field) => field.locator('.konzilo-tree-modes button').nth(1).click(),
        // Back in the tree, the block the caret was in is selected: the image, where the text was
        // written to. Nothing is selected, as in a form just opened.
        toVisual: async (field) => {
          await field.locator('.konzilo-tree-modes button').nth(0).click();
          await field.locator('.konzilo-tree-crumbs button').first().click();
        },
      });
      for (const locale of ['en-GB', 'sv-SE']) {
        if (locale === 'sv-SE') await formOf('en-GB').getByRole('radio', { name: /Swedish/ }).click();
        await clickImage(locale);
        const selected = formOf(locale).locator('.konzilo-tree-host li[data-selected="true"]');
        await selected.waitFor();
        assert.equal(await selected.getAttribute('data-kind'), 'image', `the image's row is open in the ${locale} field`);
        assert.equal(await page.locator('.konzilo-tree-host li[data-selected="true"]').count(), 1, `and in no other field than the ${locale} one`);
      }
    });
  });

  describe('a draft at an address that redirects', () => {
    test('is never shown there, says where it leads, and asks once however long it is worked on', async () => {
      answer = { address: '/moved/', refusals: [] };
      whereAnswer = { status: 200, redirect: { status: 301, to: '/y/' }, loop: false };
      await newEntry('pages');
      await page.getByRole('textbox', { name: 'Title' }).first().fill('Ett');
      const note = pane().getByText('/moved/ redirects to /y/ (301)');
      await note.waitFor();
      for (const title of ['Två', 'Tre']) {
        await page.getByRole('textbox', { name: 'Title' }).first().fill(title);
        await draftWith(({ fields }) => fields.title === title);
      }
      assert.deepEqual(wheres, ['/moved/']);
      for (const frame of await pane().locator('iframe').all()) assert.doesNotMatch(await frame.getAttribute('src'), /moved/);
      assert.equal(await note.count(), 1);
    });
  });

  test('stays calm when the preview is away, and the entry can be written on', async () => {
    await newEntry('pages');
    answer = 'not json at all';
    await page.getByRole('textbox', { name: 'Title' }).first().fill('Ett');
    const alert = pane().getByRole('alert');
    await alert.waitFor();
    assert.match(await alert.textContent(), /still here/);
    await page.getByRole('textbox', { name: 'Title' }).first().fill('Två');
    assert.equal(await page.getByRole('textbox', { name: 'Title' }).first().inputValue(), 'Två');
  });

  test('breaks no policy, and asks nothing outside', () => {
    assert.deepEqual(seen.refused, []);
    assert.deepEqual(seen.errors.filter((one) => !/preview/i.test(one)), []);
  });
});

// In each engine: the first page of a form, which may wait for the dev server to start, and a
// block a field shows. Until the preview's page is in the frame, the frame holds an empty document
// of the editor's own origin, and a message meant for the preview's origin would be refused there,
// which WebKit and Firefox say in the console. So a block a field shows is asked of the page only
// once it is there.
for (const [name, engine] of Object.entries(ENGINES)) {
  describe(`the pane, in ${name}`, () => {
    let site;
    let page;
    let seen;
    let answer;
    let arrived;
    let arrive;
    // Whether the session says the dev server is starting, and what a draft's answer waits for.
    let starting;
    let drafted;
    // What a test holds back, by its path, until it lets it arrive (heldBack(), below).
    const held = new Map();

    before(async () => {
      const declared = JSON.parse(readFileSync(join(core, 'site-template/files/site-description.json'), 'utf8'));
      declared.interfaceLanguage = 'en';
      const config = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2', preview: PREVIEW });
      site = await openFieldPage({ engine, config: { ...config, backend: { name: 'test-repo' } } });
      let context;
      ({ page, seen, context } = await site.newPage({ viewport: { width: 1600, height: 900 } }));
      await context.route(`${PREVIEW}/**`, async (route) => {
        const asked = route.request();
        const origin = new URL(page.url()).origin;
        const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST' };
        if (asked.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        if (asked.url().endsWith('/session')) return route.fulfill({ status: 200, headers, json: { lasts: 3_600_000, starting } });
        if (asked.url().endsWith('/draft')) {
          await drafted;
          return route.fulfill({ status: 200, headers, json: answer });
        }
        if (asked.url().includes('/where?')) return route.fulfill({ status: 200, headers, json: { status: 200, redirect: null, loop: false } });
        const one = held.get(new URL(asked.url()).pathname);
        if (one) {
          one.asked = true;
          await one.arrived;
          // A frame taken away meanwhile no longer waits for it.
          return route.fulfill({ status: 200, contentType: one.type, body: one.body, headers: { 'content-security-policy': `frame-ancestors ${origin}` } }).catch(() => {});
        }
        // The page, once the test lets it arrive, as a dev server's page arrives after a while.
        await arrived;
        return route.fulfill({ status: 200, contentType: 'text/html', body: BLOCKS, headers: { 'content-security-policy': `frame-ancestors ${origin}` } });
      });
      await page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await page.getByText('Articles', { exact: true }).first().waitFor();
      await page.evaluate(() => {
        const user = JSON.parse(localStorage.getItem('sveltia-cms.user'));
        localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...user, token: 'a-token' }));
      });
    }, { timeout: 120_000 });

    after(() => site?.close());

    beforeEach(() => {
      arrived = new Promise((resolve) => {
        arrive = resolve;
      });
      starting = false;
      drafted = Promise.resolve();
    });

    // A form opened while the dev server starts, and then touched by nothing: the pane says what it
    // is doing for as long as that takes, beside a busy indicator, and shows the page by itself as
    // soon as it is there. The frame holds its empty first document, of the editor's own origin,
    // until the page comes, and what each engine says of it, its load among it, is its own: so
    // each frame the pane draws is looked at until the frame's load of the page, and in none is it
    // blank, which acceptance/preview.test.js's fresh start leaves to this test in each engine but
    // Chromium (ADR 0014).
    test('says the preview is starting while its first page waits for the dev server, and shows the page with nothing done', async () => {
      starting = true;
      let started;
      drafted = new Promise((resolve) => {
        started = resolve;
      });
      answer = { address: '/blocks/', refusals: [] };
      await openNew(page, 'articles');
      const pane = page.frameLocator('iframe.preview');
      const told = pane.getByRole('status').filter({ hasText: 'The preview is starting' });
      await told.waitFor();
      assert.match(await told.textContent(), /shows here by itself/);
      assert.equal(await told.locator('[aria-hidden="true"]').count(), 1, 'a busy indicator beside the words');
      assert.equal(await pane.locator('[aria-busy="true"]').count(), 1, 'the page\'s region busy');
      // What the pane shows at each frame it draws: its words that it waits, the busy indicator
      // beside them, the region of the page marked busy, whether it holds a frame, and whether that
      // frame has loaded the page in place of its empty first document. That document, of the
      // editor's own origin, tells in Chromium and WebKit: it has no window once it is replaced.
      // Firefox keeps its window, and there the frame no longer gives the editor its document,
      // which Firefox says nothing of, where WebKit says it in the console. Nothing is looked at
      // once the page has loaded, so that no later test meets it.
      await pane.locator('body').evaluate((body, words) => {
        const shown = body.ownerDocument;
        const view = shown.defaultView;
        const pages = new WeakSet();
        const firsts = new WeakMap();
        const done = new view.AbortController();
        const watch = () => {
          for (const frame of shown.querySelectorAll('iframe')) {
            if (firsts.has(frame)) continue;
            firsts.set(frame, frame.contentDocument);
            frame.addEventListener('load', () => {
              if (firsts.get(frame)?.defaultView === null || frame.contentDocument === null) pages.add(frame);
            }, { signal: done.signal });
          }
        };
        watch();
        const added = new view.MutationObserver(watch);
        added.observe(shown, { childList: true, subtree: true });
        view.konziloSamples = [];
        const sample = () => {
          const note = [...shown.querySelectorAll('[role="status"]')].find((one) => words.some((said) => one.textContent.includes(said)));
          const frame = shown.querySelector('iframe');
          view.konziloSamples.push({ note: Boolean(note), indicator: Boolean(note?.querySelector('[aria-hidden="true"]')), busy: shown.querySelector('[aria-busy="true"]') !== null, frame: Boolean(frame), loaded: Boolean(frame && pages.has(frame)) });
          if (!frame || !pages.has(frame)) {
            view.requestAnimationFrame(sample);
          } else {
            added.disconnect();
            done.abort();
          }
        };
        sample();
      }, ['Opening the preview', 'The preview is starting']);
      const samples = () => pane.locator('body').evaluate((body) => body.ownerDocument.defaultView.konziloSamples);
      started();
      // The page comes once the frame has held its empty first document for some frames, as it
      // does while a dev server's first page is on its way.
      await until('frames drawn with the frame holding its empty first document', async () => (await samples()).filter(({ frame, loaded }) => frame && !loaded).length >= 3);
      arrive();
      await pane.frameLocator('iframe').getByText('Första stycket').waitFor({ timeout: 10_000 });
      await until('frames looked at until the frame has loaded the page', async () => (await samples()).at(-1).loaded);
      const seenFrames = await samples();
      assert.deepEqual(seenFrames.filter(({ note, loaded }) => !note && !loaded), [], 'nothing blank between the words and the page');
      assert.deepEqual(seenFrames.filter(({ note, indicator, busy }) => note && (!indicator || !busy)), [], 'busy while the words stand');
      // Once the frame has drawn the page, which its load says.
      await told.waitFor({ state: 'detached', timeout: 10_000 });
      await pane.locator('[aria-busy="true"]').waitFor({ state: 'detached', timeout: 10_000 });
    });

    // An article whose body has the page's blocks.
    const openBlocks = async () => {
      await openNew(page, 'articles');
      await page.getByRole('textbox', { name: 'Working name' }).first().fill('Block');
      const field = page.locator('.konzilo-body').first();
      await field.locator('.konzilo-body-toggle').click();
      await field.locator('.konzilo-body-source').fill(BLOCKS_BODY);
      await field.locator('.konzilo-body-toggle').click();
      return field;
    };

    // A click in the field while the page is on its way to the frame in `host` asks nothing of the
    // frame, and once the page is there, a click shows its block in it.
    const askedOnceThere = async (field, host) => {
      const errors = seen.errors.length;
      await host.locator('iframe').waitFor({ state: 'attached' });
      await field.locator('.ProseMirror p', { hasText: 'Andra stycket' }).click();
      // A message the click had sent to a frame the page has not reached would be refused in a
      // console, this page's or that of the window it was meant for, which Playwright is told of
      // a moment later by the browser, and nothing says when: half a second is well past it.
      await page.waitForTimeout(500);
      assert.deepEqual(seen.errors.slice(errors), [], 'nothing asked of a frame the page has not reached');

      arrive();
      const shown = host.frameLocator('iframe');
      await shown.getByText('Första stycket').waitFor();
      await field.locator('.ProseMirror p', { hasText: 'Första stycket' }).click();
      await shown.locator('[data-konzilo-block="0"][style*="box-shadow"]').waitFor();
      assert.deepEqual(seen.errors.slice(errors), []);
    };

    test('is asked of the page in the pane once it is there, and of nothing before', async () => {
      answer = { address: '/blocks/', refusals: [] };
      await askedOnceThere(await openBlocks(), page.frameLocator('iframe.preview'));
    });

    test('is asked of the page in the window of its own once it is there, and of nothing before', async () => {
      answer = { address: '/blocks/', refusals: [] };
      const field = await openBlocks();
      const view = (words) => page.getByRole('menuitemradio', { name: words });
      await page.getByRole('button', { name: 'Show Editor Options' }).click();
      const [popup] = await Promise.all([page.context().waitForEvent('page'), view(/own window/).click()]);
      // WebKit says a refused message in the console of the window it was meant for.
      popup.on('console', (message) => {
        if (message.type() === 'error') seen.errors.push(message.text());
      });
      try {
        await askedOnceThere(field, popup);
      } finally {
        await page.getByRole('button', { name: 'Show Editor Options' }).click();
        await view(/beside/).click();
        if (!popup.isClosed()) await popup.waitForEvent('close');
      }
    });

    // The pane's word that it waits for its first page, beside its busy indicator, goes once the
    // page asked for is read and drawn, and so answers to a click, whatever it still loads, such as
    // a slow image; never for an empty frame, for a page asked for before it, or for another form's
    // page (ADR 0032).
    describe('its word that it waits', () => {
      const WAITED = ['Opening the preview', 'The preview is starting'];
      // Far longer than reading and drawing a page takes.
      const HELD_FOR = 5000;
      // A page as the dev server draws it for the pane, with the scripts the live preview writes
      // into its head (src/astro/index.js) and a link, and `rest` after them.
      const pageOf = (heading, rest = '') => '<!doctype html><html lang="sv"><head><meta charset="utf-8"><script>'
        + `(${previewGuard})(${JSON.stringify(STOPPED_MESSAGE)});\n`
        + `(${previewLink})(${JSON.stringify(PLACE_MESSAGE)}, ${JSON.stringify(SHOW_MESSAGE)}, ${JSON.stringify(READY_MESSAGE)});\n`
        + `(${previewDrawn})(${JSON.stringify(DRAWN_MESSAGE)});`
        + `</script></head><body><h1>${heading}</h1><p data-konzilo-block="0">Read on <a href="/elsewhere/">elsewhere</a>.</p>${rest}</body></html>`;
      // `path` held back by the service until what this gives is called.
      const heldBack = (path, body, type = 'text/html') => {
        let arrive;
        const arrived = new Promise((resolve) => {
          arrive = resolve;
        });
        held.set(path, { body, type, arrived, arrive, asked: false });
        return arrive;
      };
      const asked = (path) => until(`${path} asked for`, () => held.get(path).asked);
      // A new form of `collection`, opened anew where one stands open at its address already, as
      // after a test before.
      const openAnew = async (collection) => {
        const left = await page.evaluate((list) => {
          const fields = document.querySelectorAll('section.field');
          if (fields.length === 0 || window.location.hash === list) return false;
          for (const field of fields) field.dataset.left = '';
          window.location.hash = list;
          return true;
        }, '#/collections/articles');
        if (left) await page.locator('section.field[data-left]').first().waitFor({ state: 'detached' });
        await openNew(page, collection);
      };
      const pane = () => page.frameLocator('iframe.preview');
      const waiting = () => pane().getByRole('status').filter({ hasText: new RegExp(WAITED.join('|')) });
      const busy = () => pane().locator('[aria-busy="true"]').count();
      // A page that would take the word away does so within a few of its frames once it is let
      // go, and nothing tells of a word that does not go: half a second is well past it.
      const settled = () => page.waitForTimeout(500);
      let errors;

      beforeEach(() => {
        errors = seen.errors.length;
      });

      afterEach(() => {
        for (const one of held.values()) one.arrive();
        held.clear();
      });

      test('goes once the page is drawn and answers to a click, while an image on it is still loading', async () => {
        starting = true;
        answer = { address: '/a-slow-page/', refusals: [] };
        const image = heldBack('/a-slow-image.png', Buffer.from(PNG, 'base64'), 'image/png');
        const shown = heldBack('/a-slow-page/', pageOf('A slow page', '<img src="/a-slow-image.png" width="240" height="160" alt="A lamp">'));
        arrive();
        await openAnew('articles');
        const word = waiting();
        await word.waitFor();
        // When the word goes, by the pane's clock.
        await pane().locator('body').evaluate((body, words) => {
          const view = body.ownerDocument.defaultView;
          const stands = () => [...view.document.querySelectorAll('[role="status"]')].some((note) => words.some((said) => note.textContent.includes(said)));
          view.konziloWordGone = null;
          new view.MutationObserver(() => {
            if (view.konziloWordGone === null && !stands()) view.konziloWordGone = view.performance.timeOrigin + view.performance.now();
          }).observe(view.document, { childList: true, subtree: true, characterData: true });
        }, WAITED);
        // An empty frame, its page not answered yet, takes nothing away.
        await asked('/a-slow-page/');
        await settled();
        assert.equal(await word.count(), 1, 'the word stands while the frame is empty');
        assert.equal(await busy(), 1, 'the page\'s region busy');

        shown();
        const framed = pane().frameLocator('iframe');
        await framed.getByRole('heading', { name: 'A slow page' }).waitFor();
        await asked('/a-slow-image.png');
        const gone = await word.waitFor({ state: 'detached', timeout: HELD_FOR }).then(() => true, () => false);
        image();
        await word.waitFor({ state: 'detached' });
        // When the page was read and when it had loaded, by its own clock.
        const [read, loaded] = await framed.locator('html').evaluate(() => new Promise((resolve) => {
          const times = () => {
            const [at] = performance.getEntriesByType('navigation');
            resolve([performance.timeOrigin + at.domContentLoadedEventEnd, performance.timeOrigin + at.loadEventEnd]);
          };
          if (document.readyState === 'complete') setTimeout(times);
          else window.addEventListener('load', () => setTimeout(times), { once: true });
        }));
        const wordGone = await pane().locator('body').evaluate((body) => body.ownerDocument.defaultView.konziloWordGone);
        console.log(`# ${name}: the word that the pane waits went ${Math.round(wordGone - read)} ms after its page was read, ${gone ? 'its image still held back' : `${Math.round(wordGone - loaded)} ms after the page's load, once its image came after ${HELD_FOR} ms`}`);
        assert.ok(gone, 'the word went while the image was still loading');
        assert.equal(await busy(), 0, 'the page\'s region no longer busy');

        // The page answers to a click: a link on it is kept from leaving, and the pane says where it
        // goes, alone, with the focus left in the preview.
        await framed.getByRole('link', { name: 'elsewhere' }).click();
        await pane().getByRole('status').filter({ hasText: 'this link goes to /elsewhere/' }).waitFor();
        assert.equal(await word.count(), 0);
        assert.equal(await page.evaluate(() => document.activeElement?.matches('iframe.preview') ?? false), true, 'the focus stays in the preview');
        assert.deepEqual(seen.errors.slice(errors), []);
      });

      test('stands while the page asked for is not there, whatever a page asked for before it does', async () => {
        answer = { address: '/an-old-page/', refusals: [] };
        const script = heldBack('/an-old-script.js', 'void 0;', 'text/javascript');
        const old = heldBack('/an-old-page/', pageOf('The old page', '<script src="/an-old-script.js"></script><p>The rest of the old page</p>'));
        const next = heldBack('/a-new-page/', pageOf('The new page'));
        arrive();
        await openAnew('articles');
        const word = waiting();
        await word.waitFor();
        // The old page arrives, and is read as far as a script of its own, which is held back.
        old();
        await asked('/an-old-script.js');
        // The draft's address changes meanwhile, and the new page is asked for and held back.
        answer = { address: '/a-new-page/', refusals: [] };
        await page.getByRole('textbox', { name: 'Working name' }).first().fill('A new address');
        await asked('/a-new-page/');
        // The old page, let go, is read to its end and drawn, and loads, where it is still there.
        script();
        await settled();
        assert.equal(await word.count(), 1, 'the word stands while the new page is not there');
        assert.equal(await busy(), 1, 'the page\'s region busy');

        next();
        await pane().frameLocator('iframe').getByRole('heading', { name: 'The new page' }).waitFor();
        await word.waitFor({ state: 'detached' });
        assert.equal(await busy(), 0, 'the page\'s region no longer busy');
        assert.deepEqual(seen.errors.slice(errors), []);
      });

      test('stands in a form opened after another while its own page is not there, whatever the other\'s page does', async () => {
        answer = { address: '/the-first-form/', refusals: [] };
        const first = heldBack('/the-first-form/', pageOf('The first form\'s page'));
        const second = heldBack('/the-second-form/', pageOf('The second form\'s page'));
        arrive();
        await openAnew('articles');
        await waiting().waitFor();
        await asked('/the-first-form/');
        answer = { address: '/the-second-form/', refusals: [] };
        await openNew(page, 'pages');
        await asked('/the-second-form/');
        const word = waiting();
        await word.waitFor();
        // The first form's page arrives now, and is read and drawn, wherever anything still holds it.
        first();
        await settled();
        assert.equal(await word.count(), 1, 'the word stands while the second form\'s page is not there');
        assert.equal(await busy(), 1, 'the page\'s region busy');

        second();
        await pane().frameLocator('iframe').getByRole('heading', { name: 'The second form\'s page' }).waitFor();
        await word.waitFor({ state: 'detached' });
        assert.deepEqual(seen.errors.slice(errors), []);
      });
    });
  });
}
