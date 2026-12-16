// What each pane holds on a site in several languages (ADR 0064), in real Sveltia on its test
// repository, on the suites' site in British English and Swedish (tests/lib/two-languages.js), with
// a preview of this test's own: each pane a language's form or the preview, the preview showing the
// language of the form beside it; the menu's *off* leaving two forms; a window of its own always
// holding the preview, over two forms Sveltia would restore, and *beside* giving them back; and a
// link to one language's form opening it on the left. A third language is added within the test
// that needs it. A site in one language keeps its panes and its menu as they are.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cmsConfig } from '../src/cms/config.js';
import { siteDescription } from '../src/site-description.js';
import { declared, twoLanguages } from '../tests/lib/two-languages.js';
import { openNew } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const PREVIEW = 'http://localhost:3';
const WINDOW_TITLE = 'Lamps in the window';
const NAME = Object.freeze({ 'en-GB': 'English (UK)', 'sv-SE': 'Swedish (Sweden)', 'de-DE': 'German (Germany)' });

// The editor on its test repository, for the site `description`, with a preview that answers every
// draft with one page and remembers each draft's path; a draft that holds the working name *Lamps
// in the window* with a page of its own, which names it.
async function editorFor(description) {
  const config = cmsConfig(description, { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2', preview: PREVIEW });
  const site = await openFieldPage({ config: { ...config, backend: { name: 'test-repo' } } });
  // A site that does not come up is closed here, since no test's `after` holds it, and its browser
  // and its server would keep the run from ever ending.
  try {
    const { page, seen, context, watch } = await site.newPage({ viewport: { width: 1600, height: 1000 } });
    const drafts = [];
    await context.route(`${PREVIEW}/**`, (route) => {
      const asked = route.request();
      const origin = new URL(page.url()).origin;
      const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST' };
      if (asked.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (asked.url().endsWith('/session')) return route.fulfill({ status: 200, headers, json: {} });
      if (asked.url().endsWith('/draft')) {
        drafts.push(asked.postDataJSON().path);
        const address = JSON.stringify(asked.postDataJSON()).includes(WINDOW_TITLE) ? '/lamps-in-the-window/' : '/a-page/';
        return route.fulfill({ status: 200, headers, json: { address, refusals: [] } });
      }
      const heading = new URL(asked.url()).pathname.startsWith('/lamps-in-the-window/') ? WINDOW_TITLE : 'The page';
      return route.fulfill({ status: 200, contentType: 'text/html', body: `<h1>${heading}</h1>`, headers: { 'content-security-policy': `frame-ancestors ${origin}` } });
    });
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();
    await page.locator('.main-sidebar, nav').getByText(/^(Articles|Pages)$/).first().waitFor();
    // The test repository signs in with no token, and the preview needs one to show.
    await page.evaluate(() => {
      const user = JSON.parse(localStorage.getItem('sveltia-cms.user'));
      localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...user, token: 'a-token' }));
    });

    // The panes, first and second, each as `mode:locale`, `preview:sv-SE` showing Swedish.
    const layout = () => page.locator('.content-editor .pane').evaluateAll((all) => all.map((one) => `${one.dataset.mode}:${one.dataset.locale}`));
    const shows = async (expected) => {
      await page.waitForFunction((wanted) => JSON.stringify([...document.querySelectorAll('.content-editor .pane')].map((one) => `${one.dataset.mode}:${one.dataset.locale}`)) === wanted, JSON.stringify(expected), { timeout: 15_000 }).catch(() => {});
      assert.deepEqual(await layout(), expected);
    };
    // What a pane's header offers to hold, by the names its switcher shows.
    const header = (position) => page.locator(`#${position}-pane-header`);
    const offers = (position) => header(position).getByRole('radio').evaluateAll((all) => all.map((one) => one.textContent.trim()));
    const choose = (position, name) => header(position).getByRole('radio', { name, exact: false }).click();
    const swap = () => page.getByRole('button', { name: 'Swap Panes' }).click();
    // A new post of the collection, opened from its list, as an editor opens one. What an earlier
    // new post held is kept by Sveltia as a draft backup, which it offers in an alert dialog, the
    // form read-only until the editor answers; this one starts afresh.
    const opened = async (collection) => {
      await page.evaluate((to) => {
        window.location.hash = to;
      }, `#/collections/${collection}`);
      await page.getByRole('button', { name: 'Create New Entry' }).first().waitFor();
      await openNew(page, collection);
      const offered = page.getByRole('alertdialog', { name: 'Restore Draft' });
      if (await offered.waitFor({ timeout: 3_000 }).then(() => true, () => false)) {
        await offered.getByRole('button', { name: 'Discard' }).click();
        await offered.waitFor({ state: 'hidden' });
      }
    };
    const view = async (words) => {
      await page.getByRole('button', { name: 'Show Editor Options' }).click();
      const choice = page.getByRole('menuitemradio', { name: words });
      await choice.click();
      return choice;
    };
    const viewChecked = async (words) => {
      await page.getByRole('button', { name: 'Show Editor Options' }).click();
      const checked = await page.getByRole('menuitemradio', { name: words }).getAttribute('aria-checked');
      await page.keyboard.press('Escape');
      return checked;
    };
    return { site, page, seen, watch, drafts, layout, shows, offers, choose, swap, opened, view, viewChecked };
  } catch (error) {
    await site.close();
    throw error;
  }
}

describe('the panes on the site in two languages', () => {
  let editor;

  before(async () => {
    editor = await editorFor(twoLanguages());
  }, { timeout: 120_000 });

  after(() => editor?.site.close());

  test('hold two forms side by side in either order, each offering the languages the other does not edit, and the preview on either side, following the form beside it', async () => {
    const { shows, offers, choose, swap, opened, drafts } = editor;
    await opened('articles');
    // The main language's form on the left, its preview beside it.
    await shows(['edit:en-GB', 'preview:en-GB']);
    assert.deepEqual(await offers('first'), [NAME['en-GB'], NAME['sv-SE']]);
    assert.deepEqual(await offers('second'), [NAME['sv-SE'], 'Preview']);

    await choose('second', NAME['sv-SE']);
    await shows(['edit:en-GB', 'edit:sv-SE']);
    assert.deepEqual(await offers('first'), [NAME['en-GB'], 'Preview'], 'the left leaves out Swedish');
    assert.deepEqual(await offers('second'), [NAME['sv-SE'], 'Preview'], 'the right leaves out English');
    await swap();
    await shows(['edit:sv-SE', 'edit:en-GB']);

    // The preview on the left, of the English form beside it, and following it to Swedish.
    await choose('first', 'Preview');
    await shows(['preview:en-GB', 'edit:en-GB']);
    await choose('second', NAME['sv-SE']);
    await shows(['preview:sv-SE', 'edit:sv-SE']);
    await editor.page.locator('#second-pane-body').getByRole('textbox', { name: 'Working name', exact: true }).fill('Lyktor i snön');
    for (let waited = 0; waited < 10_000 && !drafts.some((path) => /^articles\/sv-SE\//.test(path)); waited += 100) await editor.page.waitForTimeout(100);
    assert.match(drafts.at(-1), /^articles\/sv-SE\/[0-9a-f]{12}\.md$/, 'the preview asks for the Swedish');
    await swap();
    await shows(['edit:sv-SE', 'preview:sv-SE']);
  });

  test('leave two forms when the preview is off, and open a post so', async () => {
    const { shows, layout, view, viewChecked, opened } = editor;
    await view('Preview: off');
    await editor.page.waitForFunction(() => [...document.querySelectorAll('.content-editor .pane')].map((one) => one.dataset.mode).join() === 'edit,edit', null, { timeout: 15_000 }).catch(() => {});
    assert.deepEqual((await layout()).map((one) => one.split(':')[0]), ['edit', 'edit']);
    assert.deepEqual((await layout()).map((one) => one.split(':')[1]).sort(), ['en-GB', 'sv-SE']);
    await opened('articles');
    await shows(['edit:en-GB', 'edit:sv-SE']);
    assert.equal(await viewChecked('Preview: off'), 'true');
    // Beside again: two forms are what Sveltia remembers for the collection now.
    await view('Preview: beside');
    await shows(['edit:en-GB', 'edit:sv-SE']);
  });

  test('hold the preview in a window of its own, over two forms Sveltia would restore, a post opened then too, and give the two forms back beside', async () => {
    const { page, shows, view, opened, watch } = editor;
    await shows(['edit:en-GB', 'edit:sv-SE']);
    const [popup] = await Promise.all([page.context().waitForEvent('page'), view('Preview: own window')]);
    watch(popup);
    try {
      await shows(['edit:en-GB', 'preview:en-GB']);
      await popup.frameLocator('iframe').getByRole('heading', { name: 'The page' }).waitFor({ timeout: 15_000 });
      assert.equal(await page.locator('.content-editor .pane[data-mode="preview"]').isVisible(), false, 'the pane that holds it is hidden');

      // A post opened while the window is chosen, its collection last edited as two forms.
      await opened('articles');
      await shows(['edit:en-GB', 'preview:en-GB']);
      // The window shows the new post's preview, which names its working name.
      await page.locator('.content-editor .pane[data-mode="edit"]').getByRole('textbox', { name: 'Working name', exact: true }).fill(WINDOW_TITLE);
      await popup.frameLocator('iframe').getByRole('heading', { name: WINDOW_TITLE }).waitFor({ timeout: 15_000 });
    } finally {
      await view('Preview: beside');
      if (!popup.isClosed()) await popup.waitForEvent('close');
    }
    // Beside gives back the layout the window stood over.
    await shows(['edit:en-GB', 'edit:sv-SE']);
  });

  // Sveltia reads the language of a link, `_locale`, as the preview toolbar's link to a translation
  // gives it (tests/preview-toolbar.test.js), from the address of a new post as of a saved one.
  test('open a link to the second language\'s form with that language on the left, beside its preview', async () => {
    const { page, shows } = editor;
    await page.evaluate(() => {
      window.location.hash = '#/collections/articles';
    });
    await page.getByRole('button', { name: 'Create New Entry' }).first().waitFor();
    await page.evaluate(() => {
      window.location.hash = '#/collections/articles/new?_locale=sv-SE';
    });
    await page.locator('#first-pane-body').getByRole('textbox', { name: 'Working name', exact: true }).waitFor();
    await shows(['edit:sv-SE', 'preview:sv-SE']);
  });

  test('has asked nothing outside, and broken no policy', () => {
    assert.deepEqual(editor.seen.outside, []);
    assert.deepEqual(editor.seen.refused, []);
    assert.deepEqual(editor.seen.errors, []);
  });
});

describe('the panes with a third language added', () => {
  let editor;

  before(async () => {
    const inThree = declared();
    inThree.languages = [...inThree.languages, 'de_DE'];
    for (const kind of [...Object.values(inThree.types), ...Object.values(inThree.taxonomies)]) {
      if (typeof kind.address === 'object' && kind.address !== null) kind.address = { ...kind.address, de_DE: `/de${kind.address.en_GB}` };
    }
    // A text and an address given by locale give one in every language, the German its English.
    const inGerman = (value) => {
      if (Array.isArray(value)) return value.map(inGerman);
      if (typeof value !== 'object' || value === null) return value;
      if (typeof value.en_GB === 'string' && typeof value.sv_SE === 'string') return { ...value, de_DE: value.en_GB };
      return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, inGerman(one)]));
    };
    for (const name of ['forms', 'search']) if (inThree[name]) inThree[name] = inGerman(inThree[name]);
    for (const kind of [...Object.values(inThree.types), ...Object.values(inThree.taxonomies)]) {
      if (kind.feed) kind.feed = inGerman(kind.feed);
    }
    editor = await editorFor(siteDescription(inThree));
  }, { timeout: 120_000 });

  after(() => editor?.site.close());

  test('hold any two of the three side by side in either pane, each offering the languages the other does not edit', async () => {
    const { shows, offers, choose, swap, opened, layout } = editor;
    await opened('articles');
    await shows(['edit:en-GB', 'preview:en-GB']);
    const tags = Object.keys(NAME);
    // The language each pane's form edits, none where it holds the preview.
    const panesNow = async () => (await layout()).map((one) => (one.startsWith('edit:') ? one.split(':')[1] : null));
    for (const left of tags) {
      for (const right of tags.filter((one) => one !== left)) {
        // As an editor gets there: the swap where the two stand the other way round, else a pane's
        // switcher, never offering the language the other pane edits.
        let [l, r] = await panesNow();
        if (l === right && r === left) await swap();
        else {
          if (r === left) {
            await choose('first', NAME[right]);
            await swap();
          } else if (l === right) {
            await choose('second', NAME[left]);
            await swap();
          } else {
            if (l !== left) await choose('first', NAME[left]);
            [l, r] = await panesNow();
            if (r !== right) await choose('second', NAME[right]);
          }
        }
        await shows([`edit:${left}`, `edit:${right}`]);
        assert.deepEqual(await offers('first'), [...tags.filter((one) => one !== right).map((one) => NAME[one]), 'Preview'], `${left} | ${right}: the left leaves out ${right}`);
        assert.deepEqual(await offers('second'), [...tags.filter((one) => one !== left).map((one) => NAME[one]), 'Preview'], `${left} | ${right}: the right leaves out ${left}`);
      }
    }
  });

  test('has asked nothing outside, and broken no policy', () => {
    assert.deepEqual(editor.seen.outside, []);
    assert.deepEqual(editor.seen.refused, []);
    assert.deepEqual(editor.seen.errors, []);
  });
});

describe('the panes on a site in one language', () => {
  let editor;

  before(async () => {
    editor = await editorFor(siteDescription(JSON.parse(readFileSync(join(core, 'site-template/files/site-description.json'), 'utf8'))));
  }, { timeout: 120_000 });

  after(() => editor?.site.close());

  test('keep the menu\'s four choices, *off* leaving the form alone', async () => {
    const { page, shows, view, opened } = editor;
    await opened('pages');
    await shows(['edit:_default', 'preview:_default']);
    await page.getByRole('button', { name: 'Show Editor Options' }).click();
    for (const words of ['Preview: beside', 'Preview: own window', 'Preview: switch', 'Preview: off']) await page.getByRole('menuitemradio', { name: words }).waitFor();
    assert.equal(await page.getByRole('menuitemcheckbox', { name: 'Sync Scrolling' }).count(), 0, 'and no box for sync scrolling, which a site in several languages has');
    await page.keyboard.press('Escape');
    await view('Preview: off');
    await shows(['edit:_default']);
    await view('Preview: beside');
    await shows(['edit:_default', 'preview:_default']);
  });

  test('has asked nothing outside, and broken no policy', () => {
    assert.deepEqual(editor.seen.outside, []);
    assert.deepEqual(editor.seen.refused, []);
    assert.deepEqual(editor.seen.errors, []);
  });
});
