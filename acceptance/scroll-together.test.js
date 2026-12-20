// Two languages' forms side by side in real Sveltia, on the suites' site in two languages
// (tests/lib/two-languages.js): scrolled with the wheel, they line up field by field inside the
// core's field groups, their bodies block by block and their structure fields row by row; a click
// in one body brings the same block into sight in the other form; and with sync scrolling off,
// nothing moves (ADR 0064).

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { cmsConfig } from '../src/cms/config.js';
import { siteDescription } from '../src/site-description.js';
import { declared as twoLanguages } from '../tests/lib/two-languages.js';
import { openNew } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';
import { drawn } from './lib/waits.js';

// Each body's blocks: the English short where the Swedish is long and the other way round, so that
// two bodies of about one height hold their paragraphs at quite different heights, and the English
// ten more, which have none to stand beside.
const LONG = 'and the lamps along the quay were lit one by one as the evening came in from the sea, ';
const paragraphs = (words, count, longWhen) => Array.from({ length: count }, (_, at) => `${words} ${at}. ${longWhen(at) ? LONG.repeat(6) : ''}`.trim());
const BODY = Object.freeze({
  'en-GB': paragraphs('Paragraph', 34, (at) => at % 2 === 1),
  'sv-SE': paragraphs('Stycke', 24, (at) => at % 2 === 0),
});
// Each structure field's rows, more of them in Swedish.
const ROWS = Object.freeze({ 'en-GB': paragraphs('Row', 40, () => false), 'sv-SE': paragraphs('Rad', 60, () => false) });

describe('two languages\' forms side by side', () => {
  let site;
  let page;
  let seen;

  const formOf = (locale) => page.locator(`.pane[data-mode="edit"][data-locale="${locale}"]`);
  // What a pane scrolls, by the language of its form.
  const AREA = (locale) => `.pane[data-mode="edit"][data-locale="${locale}"] [id$="-pane-body"] > div`;
  const scrollTopOf = (locale) => page.locator(AREA(locale)).evaluate((area) => area.scrollTop);
  const setSyncScrolling = (on) => page.evaluate((value) => {
    const view = globalThis.konziloEditorView;
    view.current = { ...view.current, syncScrolling: value };
  }, on);
  // A form scrolled to its top, as its own scrollbar would, which the other follows only where
  // this is the form worked in last.
  const toTop = (locale) => page.locator(AREA(locale)).evaluate((area) => {
    area.scrollTop = 0;
  });
  // Until both forms stand at their tops. The form worked in last is followed by the other a frame
  // after each move of it, also a move its own redrawing makes, a field in it drawn shorter under
  // a form scrolled to its end. The other form, put at its top between such a move and the
  // following of it, is taken back down beside the first, and comes up again a frame later.
  const bothAtTop = () => page.waitForFunction((areas) => areas.every((one) => document.querySelector(one).scrollTop === 0), [AREA('en-GB'), AREA('sv-SE')]);
  // Until neither pane has moved for a while, the wheel's own scrolling and what follows it done.
  const settled = async () => {
    let last = '';
    for (let still = 0, waited = 0; still < 4 && waited < 5000; waited += 100) {
      await page.waitForTimeout(100); // between two looks at where the panes stand
      const now = `${await scrollTopOf('en-GB')}/${await scrollTopOf('sv-SE')}`;
      still = now === last ? still + 1 : 0;
      last = now;
    }
  };
  // The wheel over a form, the English where none is named, scrolling it by `by` pixels.
  const wheel = async (by, locale = 'en-GB') => {
    const box = await page.locator(AREA(locale)).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, by);
    await settled();
  };
  // How far the English form must scroll for its top edge to stand `fraction` down the element
  // `selector` finds, the `index`th of them.
  const distanceTo = (selector, index, fraction) => page.locator(AREA('en-GB')).evaluate((area, [one, at, part]) => {
    const target = area.querySelectorAll(one)[at].getBoundingClientRect();
    return Math.round(target.top + target.height * part - area.getBoundingClientRect().top);
  }, [selector, index, fraction]);
  // Which of the elements `selector` finds in a form stands at its top edge, and how far down it
  // that edge is, each reaching down to the next one's top.
  const atTop = (locale, selector) => page.locator(AREA(locale)).evaluate((area, one) => {
    const edge = area.getBoundingClientRect().top;
    const all = [...area.querySelectorAll(one)].map((each) => each.getBoundingClientRect());
    const index = all.findIndex(({ top, bottom }, at) => top <= edge && edge < (all[at + 1]?.top ?? bottom));
    if (index === -1) return { index, fraction: null };
    const end = all[index + 1]?.top ?? all[index].bottom;
    return { index, fraction: (edge - all[index].top) / (end - all[index].top) };
  }, selector);
  // Whether a form shows the `index`th element `selector` finds, all of it.
  const inSight = (locale, selector, index) => page.locator(AREA(locale)).evaluate((area, [one, at]) => {
    const view = area.getBoundingClientRect();
    const { top, bottom } = area.querySelectorAll(one)[at].getBoundingClientRect();
    return top >= view.top && bottom <= view.top + area.clientHeight;
  }, [selector, index]);

  // A new post of `collection` in both languages, side by side, English on the left, its body
  // written through the field's Markdown.
  const writeInBoth = async ({ collection, ready, host, name, toSource, toVisual, bodies, more = async () => {} }) => {
    await openNew(page, collection, ready);
    await page.getByRole('radio', { name: /Swedish/ }).last().click();
    for (const locale of ['en-GB', 'sv-SE']) {
      const form = formOf(locale);
      await form.locator(ready).first().waitFor();
      await form.getByRole('textbox', { name, exact: true }).fill(`The quay, ${locale}`);
      await more(form, locale);
      const field = form.locator(host).first();
      await toSource(field);
      await field.locator('textarea').first().fill(bodies[locale].join('\n\n'));
      await toVisual(field);
    }
    await setSyncScrolling(true);
    await toTop('en-GB');
    await toTop('sv-SE');
    await bothAtTop();
  };

  before(async () => {
    const declared = twoLanguages();
    // Its editors work in English, which is what these words are in (ADR 0066).
    declared.interfaceLanguage = 'en';
    // Fields of the site's own on an article, the same in every language, in a group of their own
    // under the body, which in the Swedish form says first where it is written.
    declared.types.article.fields = Object.fromEntries(['shelf', 'code', 'room', 'floor', 'wing', 'hall', 'case', 'box'].map((name) => [name, { label: name, type: 'string', control: 'text', translated: false }]));
    declared.types.landing = { label: 'Landing', plural: 'Landings', collection: 'landings', address: { en_GB: '/landings/{slug}/', sv_SE: '/landningar/{slug}/' }, elements: ['paragraph', 'heading', 'list', 'image'], editor: 'structure', fields: {} };
    const config = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
    site = await openFieldPage({ config: { ...config, backend: { name: 'test-repo' } } });
    ({ page, seen } = await site.newPage({ viewport: { width: 1600, height: 900 } }));
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();
    await page.getByText('Articles', { exact: true }).first().waitFor();
  }, { timeout: 120_000 });

  after(() => site?.close());

  describe('an article', () => {
    const BLOCK = '.konzilo-body .ProseMirror > p';

    before(async () => {
      await writeInBoth({
        collection: 'articles',
        ready: '.konzilo-body-visual .ProseMirror',
        host: '.konzilo-body',
        name: 'Working name',
        toSource: (field) => field.locator('.konzilo-body-toggle').click(),
        toVisual: (field) => field.locator('.konzilo-body-toggle').click(),
        bodies: BODY,
      });
      await formOf('sv-SE').locator(BLOCK).nth(BODY['sv-SE'].length - 1).waitFor();
    }, { timeout: 60_000 });

    test('lines up a field group field by field, the code beside the code', async () => {
      const FIELDS = '[data-key-path^="group-ownAlike."]';
      await wheel(await distanceTo(FIELDS, 1, 0.5));
      const english = await atTop('en-GB', FIELDS);
      const swedish = await atTop('sv-SE', FIELDS);
      assert.equal(english.index, 1, 'the English code stands at the top');
      assert.equal(swedish.index, 1, 'and so does the Swedish');
      assert.ok(Math.abs(english.fraction - swedish.fraction) < 0.15, `as far down each: ${english.fraction}, ${swedish.fraction}`);
    });

    test('lines up two bodies block by block, paragraph eight beside paragraph eight', async () => {
      for (const index of [8, 15]) {
        await wheel(await distanceTo(BLOCK, index, 0.3));
        const english = await atTop('en-GB', BLOCK);
        const swedish = await atTop('sv-SE', BLOCK);
        assert.equal(english.index, index, `the English paragraph ${index} stands at the top`);
        assert.equal(swedish.index, index, `and the Swedish paragraph ${index} beside it`);
        assert.ok(Math.abs(english.fraction - swedish.fraction) < 0.15, `as far down each: ${english.fraction}, ${swedish.fraction}`);
      }
    });

    test('leaves the other form where it is at a block with no counterpart', async () => {
      await wheel(await distanceTo(BLOCK, 25, 0.1));
      const before = await scrollTopOf('sv-SE');
      await wheel(await distanceTo(BLOCK, 26, 0.5));
      assert.equal((await atTop('en-GB', BLOCK)).index, 26);
      assert.ok(Math.abs(await scrollTopOf('sv-SE') - before) < 2, 'the Swedish form has not moved');
    });

    test('brings a block clicked in one form into sight in the other, and moves nothing for one in sight', async () => {
      await setSyncScrolling(false);
      // The English paragraph 18 a little below the top, all of it in sight.
      await wheel(await distanceTo(BLOCK, 18, 0) - 100);
      await toTop('sv-SE');
      await setSyncScrolling(true);
      assert.equal(await inSight('sv-SE', BLOCK, 18), false, 'the Swedish paragraph 18 is out of sight');
      const english = await scrollTopOf('en-GB');
      await formOf('en-GB').locator(BLOCK).nth(18).click();
      for (let waited = 0; waited < 5000 && !(await inSight('sv-SE', BLOCK, 18)); waited += 100) await page.waitForTimeout(100);
      await settled();
      assert.equal(await inSight('sv-SE', BLOCK, 18), true, 'the Swedish paragraph 18 has come into sight');
      assert.equal(await scrollTopOf('en-GB'), english, 'the English form, clicked in, has not moved');

      assert.equal(await inSight('sv-SE', BLOCK, 19), true);
      const swedish = await scrollTopOf('sv-SE');
      await formOf('en-GB').locator(BLOCK).nth(19).click();
      // What a click brings into sight in the other form begins to move three frames after it.
      await drawn(page, 4);
      await settled();
      assert.equal(await scrollTopOf('sv-SE'), swedish, 'a paragraph in sight already moves nothing');
      assert.equal(await scrollTopOf('en-GB'), english);
    });

    test('brings a block into sight at once for a reader who asks for less motion', async () => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      try {
        await setSyncScrolling(false);
        await wheel(await distanceTo(BLOCK, 22, 0) - 100);
        await toTop('sv-SE');
        await setSyncScrolling(true);
        assert.equal(await inSight('sv-SE', BLOCK, 22), false, 'the Swedish paragraph 22 is out of sight');
        // The Swedish form's place in each frame from now on, for two seconds.
        await page.locator(AREA('sv-SE')).evaluate((area) => {
          const tops = [];
          globalThis.konziloTestTops = tops;
          const each = () => {
            tops.push(area.scrollTop);
            if (tops.length < 120) requestAnimationFrame(each);
          };
          requestAnimationFrame(each);
        });
        await formOf('en-GB').locator(BLOCK).nth(22).click();
        await page.waitForFunction(() => globalThis.konziloTestTops.length >= 120, null, { timeout: 10_000 });
        assert.equal(await inSight('sv-SE', BLOCK, 22), true, 'the Swedish paragraph 22 has come into sight');
        const places = [...new Set(await page.evaluate(() => globalThis.konziloTestTops))];
        assert.equal(places.length, 2, `from where it was to the block in one step: ${places.join(', ')}`);
      } finally {
        await page.emulateMedia({ reducedMotion: null });
      }
    });

    // Sync scrolling's own box in the view menu, as an editor turns it off and on.
    const menu = () => page.getByRole('button', { name: 'Show Editor Options' }).click();
    const box = () => page.getByRole('menuitemcheckbox', { name: 'Sync Scrolling' });
    // Closed, where a click in it has not closed it already: Escape with no menu open closes the form.
    const closed = async () => {
      if (await box().isVisible()) await page.keyboard.press('Escape');
    };
    const syncScrollingBy = async (on) => {
      await menu();
      if ((await box().getAttribute('aria-checked')) !== String(on)) await box().click();
      await closed();
    };
    // Whether the Swedish form follows the English, scrolled with the wheel to paragraph `to`.
    const follows = async (to) => {
      const swedish = await scrollTopOf('sv-SE');
      await wheel(await distanceTo(BLOCK, to, 0.3));
      return Math.abs(await scrollTopOf('sv-SE') - swedish) >= 2;
    };

    test('turns sync scrolling off by its own box in the view menu, and back on when a view is chosen', async () => {
      await menu();
      assert.equal(await box().getAttribute('aria-checked'), 'true');
      await box().click();
      await closed();
      assert.equal(await follows(4), false, 'off by the box, the Swedish form stays where it is');
      await menu();
      await page.getByRole('menuitemradio', { name: 'Preview: off' }).click();
      await closed();
      assert.equal(await follows(12), true, 'a view chosen, the Swedish form follows again');
      await menu();
      assert.equal(await box().getAttribute('aria-checked'), 'true', 'and the box says so');
      await closed();
    });

    test('moves nothing with sync scrolling off', async () => {
      await syncScrollingBy(false);
      const swedish = await scrollTopOf('sv-SE');
      await wheel(await distanceTo(BLOCK, 6, 0.3));
      assert.equal((await atTop('en-GB', BLOCK)).index, 6);
      await formOf('en-GB').locator(BLOCK).nth(6).click();
      // What a click brings into sight in the other form begins to move three frames after it.
      await drawn(page, 4);
      await settled();
      assert.equal(await scrollTopOf('sv-SE'), swedish, 'neither the wheel nor the click moved the Swedish form');
      await syncScrollingBy(true);
    });
  });

  describe('a landing, in the structure field', () => {
    const ROW = '.konzilo-tree-tree > li';

    before(async () => {
      await writeInBoth({
        collection: 'landings',
        ready: '.konzilo-tree-host',
        host: '.konzilo-tree-host',
        name: 'Title',
        toSource: (field) => field.locator('.konzilo-tree-modes button').nth(1).click(),
        // Back in the tree, the block the caret was in is selected: the last row, where the text
        // was written to. Nothing is selected, as in a form just opened.
        toVisual: async (field) => {
          await field.locator('.konzilo-tree-modes button').nth(0).click();
          await field.locator('.konzilo-tree-crumbs button').first().click();
        },
        bodies: ROWS,
      });
      await formOf('sv-SE').locator(ROW).nth(ROWS['sv-SE'].length - 1).waitFor();
    }, { timeout: 60_000 });

    test('lines up two structure fields row by row', async () => {
      await wheel(await distanceTo(ROW, 15, 0.5));
      const english = await atTop('en-GB', ROW);
      const swedish = await atTop('sv-SE', ROW);
      assert.equal(english.index, 15, 'the English row 15 stands at the top');
      assert.equal(swedish.index, 15, 'and the Swedish row 15 beside it');
    });

    test('brings a row chosen in one form into sight in the other', async () => {
      // The Swedish form scrolled last, with the wheel, to its top, so that the English form's
      // own scrolling to the row chosen is not followed.
      await setSyncScrolling(false);
      await wheel(-100_000, 'sv-SE');
      await setSyncScrolling(true);
      assert.equal(await inSight('sv-SE', ROW, 30), false);
      await formOf('en-GB').locator(ROW).nth(30).locator('.konzilo-tree-name').click();
      for (let waited = 0; waited < 5000 && !(await inSight('sv-SE', ROW, 30)); waited += 100) await page.waitForTimeout(100);
      assert.equal(await inSight('sv-SE', ROW, 30), true, 'the Swedish row 30 has come into sight');
      assert.equal(await formOf('sv-SE').locator(`${ROW}[data-selected="true"]`).count(), 0, 'and nothing is chosen there');
    });
  });

  test('breaks no policy', () => {
    assert.deepEqual(seen.refused, []);
  });
});
