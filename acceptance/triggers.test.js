// A scheduled post's triggers in real Sveltia on its test repository, with no Compose, in the three
// browser engines (ADR 0076): added beside the date by the keyboard alone, each control named for a
// screen reader, saved as rows in the source file, a moment alone kept in the date as it always
// was; each moment taken in the browser's time zone, named, and written in UTC, with a warning
// where the browser's zone is not the site's; a window wholly passed and a cycle stopped at Save, in
// words of the catalogues; each trigger ticked on the Publishing page where it has happened; and a
// waiting post that will be refused at its moment listed there, with its moment and each refusal
// (ADR 0031), the Publishing page in Chromium alone, since it shows what the service answers. On
// the site in two languages the suites share, in Chromium alone, as the save in two
// languages is proved (ADR 0042): each translation's status, date and triggers its own, the check at
// Save reading the posts of each language by itself, and each language's form ticking its own
// translation's triggers.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { text } from '../src/catalogues.js';
import { cmsConfig } from '../src/cms/config.js';
import { frontMatterOf } from '../src/cms/groups/source.js';
import { siteDescription } from '../src/site-description.js';
import { twoLanguages } from '../tests/lib/two-languages.js';
import { ENGINES, openNew } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';

const core = fileURLToPath(new URL('../', import.meta.url));
// The refusal at Save of a moment alone that has passed.
const SCHEDULED_AHEAD = text('en', 'parts.scheduledAhead');

for (const [engineName, engine] of Object.entries(ENGINES)) {
  describe(`a scheduled post's triggers in Sveltia, in ${engineName}`, () => {
    // Chromium alone where a test proves what a page makes of the service's answer (ADR 0014).
    const inChromium = engineName === 'chromium' ? test : () => {};
    let site;
    let page;
    let seen;

    // One file of the test repository, by its path. WebKit may fail a read while Sveltia is still
    // at the file, and the read is made again.
    const fileAt = async (path, tries = 10) => {
      try {
        return await page.evaluate(async (parts) => {
          let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test');
          for (const name of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(name);
          return (await (await folder.getFileHandle(parts.at(-1))).getFile()).text();
        }, path.split('/'));
      } catch (error) {
        if (tries <= 1) throw error;
        await page.waitForTimeout(300);
        return fileAt(path, tries - 1);
      }
    };
    const status = () => page.locator('section.field[data-key-path="group-status"]');
    const date = () => status().locator('[data-key-path="group-status.date"]');
    // A keyboard's press of a button, found by what a screen reader calls it.
    const press = async (within, name) => {
      await within.getByRole('button', { name, exact: true }).focus();
      await page.keyboard.press('Enter');
    };
    // What the last save wrote of the post, as its notice says, which stays a few seconds. The test
    // repository keeps its files in the browser's own file system, which Playwright's WebKit has
    // not, its test repository keeping them in memory alone, so there the file is not read, and
    // null stands for it (form.test.js).
    const readable = engineName !== 'webkit';
    const saved = async () => {
      const notice = page.getByText('Entry saved.');
      await notice.first().waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await notice.first().waitFor();
      if (!readable) return null;
      const id = /\/entries\/([^/?#]+)/.exec(await page.evaluate(() => window.location.hash))[1];
      return frontMatterOf(await fileAt(`articles/${id}.md`));
    };
    const refusedWith = async (words) => {
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      const dialog = page.getByRole('alertdialog');
      await dialog.getByText(words).waitFor();
      await dialog.getByRole('button', { name: 'OK' }).click();
    };
    const scheduled = async (title) => {
      await openNew(page, 'articles');
      await page.getByRole('textbox', { name: 'Working name', exact: true }).fill(title);
      await page.getByRole('textbox', { name: 'Main headline', exact: true }).fill(title);
      await page.getByRole('radio', { name: 'Scheduled' }).click();
    };

    before(async () => {
      // A site in Stockholm, edited in a browser there.
      const declared = { ...JSON.parse(readFileSync(`${core}site-template/files/site-description.json`, 'utf8')), timeZone: 'Europe/Stockholm' };
      const config = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
      site = await openFieldPage({ engine, config: { ...config, backend: { name: 'test-repo' } } });
      ({ page, seen } = await site.newPage({ timeZone: 'Europe/Stockholm', viewport: { width: 1400, height: 1200 } }));
      await page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await page.getByText('Articles', { exact: true }).first().waitFor();
    }, { timeout: 120_000 });

    after(() => site?.close());

    test('adds triggers beside the date by the keyboard alone, each named for a screen reader, saves them as rows, and keeps a moment alone in the date', async () => {
      await scheduled('After the launch');
      const moment = date().locator('input[type="datetime-local"]');
      await moment.scrollIntoViewIfNeeded();
      await moment.fill('2999-01-01T09:00');
      // The browser's zone, named under the date, with no warning, since it is the site's.
      await status().getByText('In your browser’s time zone, Europe/Stockholm.', { exact: true }).waitFor();

      // An alternative beside the date's moment, on its row: the date goes into the row with it.
      await press(status(), '+ Or another trigger');
      await date().waitFor({ state: 'detached' });
      const row = status().getByRole('group', { name: 'Row 1: one of these' });
      const first = row.getByRole('group', { name: 'Trigger 1 on row 1' });
      const second = row.getByRole('group', { name: 'Trigger 2 on row 1' });
      assert.equal(await first.getByRole('combobox', { name: 'Trigger', exact: true }).inputValue(), 'moment');
      assert.equal(await first.getByLabel('Date and time', { exact: true }).inputValue(), '2999-01-01T09:00');
      await status().getByText(/In your browser’s time zone, Europe\/Stockholm\.$/).waitFor();
      assert.equal(await second.getByRole('combobox', { name: 'Trigger', exact: true }).inputValue(), 'published');

      // Its conditions: an article, or words in its title.
      const conditions = second.getByRole('group', { name: 'Conditions, row 1' });
      await conditions.getByRole('combobox', { name: 'Type', exact: true }).selectOption('article');
      await press(conditions, '+ Or another condition');
      const condition = conditions.getByRole('combobox', { name: 'Condition', exact: true }).nth(1);
      await condition.selectOption('words');
      await conditions.getByRole('textbox', { name: 'Words', exact: true }).focus();
      await page.keyboard.type('launch');
      // And a row of its own: a term, as a second row of the same post's conditions.
      await press(second, '+ And another row of conditions');
      assert.equal(await second.getByRole('group', { name: 'Conditions, row 2' }).count(), 1);
      await press(second.getByRole('group', { name: 'Conditions, row 2' }), 'Remove the condition');
      assert.equal(await second.getByRole('group', { name: 'Conditions, row 2' }).count(), 0);

      // A post published before the save does not count, so the trigger counts from the save.
      await page.waitForTimeout(1100);
      const pressed = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const held = await saved();
      // What the form shows once saved, in every engine, and what the file holds, where it is read.
      assert.equal(await conditions.getByRole('textbox', { name: 'Words', exact: true }).inputValue(), 'launch');
      if (held) {
        assert.equal(held.status, 'scheduled');
        assert.equal(held.date, undefined, 'the moment is among the triggers');
        // 09:00 in Stockholm in winter is 08:00 in UTC.
        assert.deepEqual(held.triggers.map((one) => one.map(({ since, ...trigger }) => trigger)), [[{ moment: '2999-01-01T08:00:00Z' }, { published: [[{ type: 'article' }, { words: 'launch' }]] }]]);
        assert.match(held.triggers[0][1].since, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
        assert.ok(held.triggers[0][1].since >= pressed, `it counts from the save, not from its last change: ${held.triggers[0][1].since} before ${pressed}`);
      }

      // The post trigger taken away leaves the moment alone, which the date holds again.
      await press(second, 'Remove the trigger');
      await date().waitFor();
      assert.equal(await date().locator('input[type="datetime-local"]').inputValue(), '2999-01-01T09:00');
      const alone = await saved();
      if (alone) {
        assert.equal(alone.triggers, undefined);
        assert.match(String(alone.date), /^2999-01-01T08:00:00(?:\.000)?Z$/);
      }
      // 09:00 in Stockholm in summer is 07:00 in UTC.
      await date().locator('input[type="datetime-local"]').fill('2999-07-01T09:00');
      const summer = await saved();
      if (summer) assert.match(String(summer.date), /^2999-07-01T07:00:00(?:\.000)?Z$/);
    });

    test('warns under the date and under the triggers where the browser\'s zone is not the site\'s, naming both', async () => {
      const own = await site.newPage({ timeZone: 'Europe/London', viewport: { width: 1400, height: 1200 } });
      try {
        await own.page.getByRole('button', { name: 'Work with Test Repository' }).click();
        await openNew(own.page, 'articles');
        await own.page.getByRole('radio', { name: 'Scheduled' }).click();
        const ownStatus = own.page.locator('section.field[data-key-path="group-status"]');
        const warning = 'In your browser’s time zone, Europe/London, which is not the site’s, Europe/Stockholm.';
        await ownStatus.getByText(warning, { exact: true }).waitFor();
        await ownStatus.getByRole('button', { name: '+ And another row', exact: true }).click();
        await ownStatus.getByText(new RegExp(`${warning.replace(/[.()/]/g, '\\$&')}$`)).waitFor();
      } finally {
        await own.context.close();
      }
    });

    test('stops a save whose window has wholly passed, and one whose posts wait for each other in a cycle, naming the post', async () => {
      await scheduled('Opening night');
      await press(status(), '+ And another row');
      // With no moment on the date, the trigger added is the only one.
      const trigger = status().getByRole('group', { name: 'Trigger 1 on row 1' });
      const conditions = trigger.getByRole('group', { name: 'Conditions, row 1' });
      await conditions.getByRole('combobox', { name: 'Condition', exact: true }).selectOption('window');
      await conditions.getByLabel('To', { exact: true }).fill('2020-01-01T09:00');
      await refusedWith('A trigger’s window has passed: its end needs to lie ahead. Change it, remove it, or choose another status.');
      assert.match(await page.evaluate(() => window.location.hash), /\/new$/, 'nothing is saved');

      // Another post waits for this one, as the last build read it, and this one for it.
      await conditions.getByRole('combobox', { name: 'Condition', exact: true }).selectOption('words');
      await conditions.getByRole('textbox', { name: 'Words', exact: true }).fill('programme');
      const answer = {
        posts: [{ file: 'articles/bbbbbbbbbbbb.md', version: 'v1', status: 'scheduled', at: null, stillShown: false, id: 'bbbbbbbbbbbb', type: 'article', title: 'The programme', terms: [], triggers: [[{ published: [[{ words: 'opening' }]], since: '2026-11-20T00:00:00Z', happened: false }]] }],
        others: { refusals: [], warnings: [] },
        reason: null,
        at: '2026-11-25T12:00:00Z',
      };
      await page.context().route('**/_konzilo/status', (route) => route.fulfill({ json: answer }));
      // The service asks Forgejo who is asking, so the page sends what Sveltia signed in with.
      await page.evaluate(() => localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}'), token: 'a-token' })));
      await refusedWith('This post waits for ‘The programme’, which in turn waits for this one, so neither would ever go out. Change a trigger of one of them.');
      await page.context().unroute('**/_konzilo/status');
    });

    inChromium('shows each trigger of a waiting post on the Publishing page, in its rows, ticked where it has happened', async () => {
      const answer = {
        posts: [{
          file: 'articles/cccccccccccc.md', version: 'v1', status: 'scheduled', at: null, stillShown: false, id: 'cccccccccccc', type: 'article', title: 'Waits for the launch', terms: [],
          triggers: [
            [{ moment: '2026-11-01T09:00:00Z', happened: true }],
            [{ published: [[{ type: 'article', label: 'Article' }], [{ words: 'launch' }]], since: '2026-11-20T00:00:00Z', happened: false }, { moment: '2999-01-01T09:00:00Z', happened: false }],
          ],
        }],
        others: { refusals: [], warnings: [] },
        reason: null,
        at: '2026-11-25T12:00:00Z',
      };
      await page.context().route('**/_konzilo/status', (route) => route.fulfill({ json: answer }));
      await page.evaluate(() => localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}'), token: 'a-token' })));
      await page.goto(`${new URL(page.url()).origin}/#/collections/articles`);
      await page.getByRole('radio', { name: 'Publishing' }).click();
      const row = page.getByRole('row', { name: /Waits for the launch/ });
      await row.getByText('Scheduled: goes live once a trigger on each row has happened.').waitFor();
      const rows = await row.locator('[data-triggers] > li').evaluateAll((items) => items.map((item) => item.textContent));
      assert.equal(rows.length, 2);
      assert.match(rows[0], /^✓Has happened: on 1 November 2026/);
      assert.match(rows[1], /^and ○Has not happened yet: once a post is published that is of the type article, and has ‘launch’ in its title or ○Has not happened yet: on 1 January 2999/);
      await page.context().unroute('**/_konzilo/status');
    });

    inChromium('lists on the Publishing page a waiting post that will be refused at its moment, with each refusal', async () => {
      const at = '2999-01-01T09:00:00Z';
      const answer = {
        posts: [{
          file: 'articles/dddddddddddd.md', version: 'v1', status: 'scheduled', at, stillShown: false, id: 'dddddddddddd', type: 'article', title: 'The harbour opens',
          foreseen: [{ file: 'articles/dddddddddddd.md', field: { name: 'slug', label: { en: 'Slug', sv: 'Slug' } }, name: 'refusal.address-held', values: { address: '/the-harbour-opens/', holder: 'Another post' }, reason: 'the address /the-harbour-opens/ belongs to ‘Another post’; change this post’s slug or parent', foreseen: true, at }],
        }],
        others: { refusals: [], warnings: [] },
        reason: null,
        at: '2026-11-25T12:00:00Z',
      };
      await page.context().route('**/_konzilo/status', (route) => route.fulfill({ json: answer }));
      await page.evaluate(() => localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}'), token: 'a-token' })));
      await page.goto(`${new URL(page.url()).origin}/#/collections/articles`);
      await page.getByRole('radio', { name: 'Publishing' }).click();
      const section = page.locator('[data-foreseen]');
      await section.getByRole('heading', { name: 'Scheduled posts that will be refused' }).waitFor();
      await section.getByRole('link', { name: 'The harbour opens' }).waitFor();
      const said = await section.textContent();
      assert.match(said, /Scheduled: goes live .*2999.*\. It will be refused on .*2999.*:/);
      assert.match(said, /the address \/the-harbour-opens\/ belongs to ‘Another post’; change this post’s slug or parent/);
      await page.getByRole('row', { name: /The harbour opens/ }).getByText(/It will be refused on/).waitFor();
      await page.context().unroute('**/_konzilo/status');
    });

    test('has asked nothing outside, and broken no policy', () => {
      assert.deepEqual(seen.outside, []);
      assert.deepEqual(seen.refused, []);
      // Sveltia logs each refusal it showed, and nothing else, in the words, or not, that the engine
      // logs an error with.
      const refusals = ['A trigger’s window has passed: its end needs to lie ahead. Change it, remove it, or choose another status.', 'This post waits for ‘The programme’, which in turn waits for this one, so neither would ever go out. Change a trigger of one of them.'];
      assert.deepEqual(seen.errors.map((one) => one.split('\n')[0]).map((one, at) => one.replace(`: ${refusals[at]}`, '')), ['Error', 'Error']);
    });
  });
}

describe('each translation\'s own status, date and triggers in Sveltia, on a site in two languages, in chromium', () => {
  let site;
  let page;
  let seen;
  const TAG = { en_GB: 'en-GB', sv_SE: 'sv-SE' };
  const pane = (locale) => page.locator(`.pane[data-locale="${TAG[locale]}"]`);
  const status = (locale) => pane(locale).locator('section.field[data-key-path="group-status"]');
  const fileAt = (path) => page.evaluate(async (parts) => {
    let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test');
    for (const name of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(name);
    return (await (await folder.getFileHandle(parts.at(-1))).getFile()).text();
  }, path.split('/'));
  const idShown = async () => /\/entries\/([^/?#]+)/.exec(await page.evaluate(() => window.location.hash))[1];
  // A new post of the collection with both languages' panes, each with its names.
  const opened = async (collection, titles) => {
    await openNew(page, collection);
    await page.getByRole('radio', { name: /Swedish/ }).last().click();
    for (const [locale, title] of Object.entries(titles)) {
      await pane(locale).waitFor();
      if (collection === 'articles') {
        await pane(locale).getByRole('textbox', { name: 'Working name', exact: true }).fill(title);
        await pane(locale).getByRole('textbox', { name: 'Main headline', exact: true }).fill(title);
      } else {
        await pane(locale).getByRole('textbox', { name: 'Title', exact: true }).fill(title);
      }
    }
  };
  const statusIs = async (locale, words) => {
    const choice = pane(locale).getByRole('radio', { name: words, exact: true });
    await choice.scrollIntoViewIfNeeded();
    await choice.click();
  };
  // A post-published trigger, in a language's pane, that waits for a post with the words in its title.
  const waitsFor = async (locale, words) => {
    await statusIs(locale, 'Scheduled');
    await status(locale).getByRole('button', { name: '+ And another row', exact: true }).click();
    const conditions = status(locale).getByRole('group', { name: 'Trigger 1 on row 1' }).getByRole('group', { name: 'Conditions, row 1' });
    await conditions.getByRole('combobox', { name: 'Condition', exact: true }).selectOption('words');
    await conditions.getByRole('textbox', { name: 'Words', exact: true }).fill(words);
  };
  const answer = (posts) => ({ posts, others: { refusals: [], warnings: [] }, reason: null, at: '2026-11-25T12:00:00Z' });
  const signedIn = () => page.evaluate(() => localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}'), token: 'a-token' })));

  before(async () => {
    const config = cmsConfig(twoLanguages(), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
    site = await openFieldPage({ config: { ...config, backend: { name: 'test-repo' } } });
    ({ page, seen } = await site.newPage({ timeZone: 'Europe/Stockholm', viewport: { width: 1600, height: 1200 } }));
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();
    await page.getByText('Articles', { exact: true }).first().waitFor();
  }, { timeout: 120_000 });

  after(() => site?.close());

  test('gives each language\'s pane its own status and date, and writes each to its own file, with the publishing set alike in each', async () => {
    await opened('articles', { en_GB: 'The lamp count', sv_SE: 'Lykträkningen' });
    await statusIs('en_GB', 'Published');
    await statusIs('sv_SE', 'Scheduled');
    const moment = status('sv_SE').locator('[data-key-path="group-status.date"] input[type="datetime-local"]');
    await moment.fill('2999-01-01T09:00');
    assert.equal(await status('en_GB').getByRole('radio', { name: 'Published', exact: true }).isChecked(), true);
    assert.equal(await status('en_GB').getByRole('radio', { name: 'Scheduled', exact: true }).isChecked(), false);
    // The publishing set under the status, chosen in the main language's pane and shown in the other's.
    const set = (locale) => pane(locale).locator('section.field[data-key-path="group-set"]');
    await set('en_GB').getByRole('checkbox', { name: 'Publish the translations together' }).uncheck();
    assert.equal(await set('sv_SE').getByRole('checkbox').count(), 0, 'read-only in the other language');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Entry saved.').first().waitFor();
    const id = await idShown();
    const english = frontMatterOf(await fileAt(`articles/en-GB/${id}.md`));
    const swedish = frontMatterOf(await fileAt(`articles/sv-SE/${id}.md`));
    assert.equal(english.status, 'published');
    assert.equal(english.date, undefined);
    assert.equal(swedish.status, 'scheduled');
    // 09:00 in Stockholm in winter is 08:00 in UTC.
    assert.match(String(swedish.date), /^2999-01-01T08:00:00(?:\.000)?Z$/);
    assert.deepEqual([english.translationsTogether, swedish.translationsTogether], [false, false]);
  });

  test('stops at Save a cycle within a language, naming the language, and not one across languages', async () => {
    // As the last build read them: an English programme that waits for an English opening night, and
    // a Swedish one that waits for a Swedish premiere.
    const waiting = (file, title, words) => ({ file, version: 'v1', status: 'scheduled', at: null, stillShown: false, id: file.split('/').at(-1).slice(0, -3), type: 'article', title, terms: [], triggers: [[{ published: [[{ words }]], since: '2026-11-20T00:00:00Z', happened: false }]] });
    await page.context().route('**/_konzilo/status', (route) => route.fulfill({ json: answer([
      waiting('articles/en-GB/bbbbbbbbbbbb.md', 'The programme', 'opening'),
      waiting('articles/sv-SE/bbbbbbbbbbbb.md', 'Programmet', 'premiären'),
    ]) }));
    await signedIn();
    try {
      await opened('articles', { en_GB: 'Opening night', sv_SE: 'Premiären' });
      // The Swedish waits for the English programme, which waits for the English opening night: no
      // cycle, since each counts posts in its own language.
      await waitsFor('sv_SE', 'programme');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Entry saved.').first().waitFor();
      // The English waits for the English programme: a cycle in English, named by its language.
      await page.getByText('Entry saved.').first().waitFor({ state: 'detached' });
      await waitsFor('en_GB', 'programme');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      const dialog = page.getByRole('alertdialog');
      await dialog.getByText('English (UK): This post waits for ‘The programme’, which in turn waits for this one, so neither would ever go out. Change a trigger of one of them.').waitFor();
      await dialog.getByRole('button', { name: 'OK' }).click();
      // And the Swedish waits for the Swedish programme: a cycle in Swedish, named by its language.
      await statusIs('en_GB', 'Draft');
      const words = status('sv_SE').getByRole('textbox', { name: 'Words', exact: true });
      await words.fill('programmet');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await dialog.getByText('Swedish (Sweden): This post waits for ‘Programmet’, which in turn waits for this one, so neither would ever go out. Change a trigger of one of them.').waitFor();
      await dialog.getByRole('button', { name: 'OK' }).click();
    } finally {
      await page.context().unroute('**/_konzilo/status');
    }
  });

  test('ticks in each language\'s form its own translation\'s triggers', async () => {
    let id = null;
    const scheduled = (tag, title, happened) => ({
      file: `reports/${tag}/${id}.md`, version: 'v1', status: 'scheduled', at: null, stillShown: false, id, type: 'report', title, terms: [],
      triggers: [[{ published: [[{ type: 'article', label: 'Article' }]], since: '2026-11-20T00:00:00Z', happened }]],
    });
    await page.context().route('**/_konzilo/status', (route) => route.fulfill({ json: answer(id ? [scheduled('en-GB', 'The lamp count', true), scheduled('sv-SE', 'Lykträkningen', false)] : []) }));
    await signedIn();
    try {
      await opened('reports', { en_GB: 'The lamp count', sv_SE: 'Lykträkningen' });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Entry saved.').first().waitFor();
      id = await idShown();
      const ticks = (locale) => pane(locale).locator('[data-triggers] [data-happened]');
      await ticks('en_GB').first().waitFor({ timeout: 30_000 });
      await ticks('sv_SE').first().waitFor({ timeout: 30_000 });
      assert.deepEqual(await ticks('en_GB').evaluateAll((all) => all.map((one) => one.dataset.happened)), ['true']);
      assert.deepEqual(await ticks('sv_SE').evaluateAll((all) => all.map((one) => one.dataset.happened)), ['false']);
      assert.equal(await pane('en_GB').getByText(/^Swedish \(Sweden\): /).count(), 0, 'and nothing of the other language');
    } finally {
      await page.context().unroute('**/_konzilo/status');
    }
  });

  test('checks each language\'s moment at Save where the status of the others cannot be read', async () => {
    await page.context().route('**/_konzilo/status', (route) => route.fulfill({ status: 503, body: '' }));
    await signedIn();
    try {
      await opened('articles', { en_GB: 'The interval', sv_SE: 'Pausen' });
      // The English waits for a post, which needs the status read; the Swedish for a moment passed.
      await waitsFor('en_GB', 'programme');
      await statusIs('sv_SE', 'Scheduled');
      await status('sv_SE').locator('[data-key-path="group-status.date"] input[type="datetime-local"]').fill('2001-01-01T09:00');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      const dialog = page.getByRole('alertdialog');
      await dialog.getByText(`Swedish (Sweden): ${SCHEDULED_AHEAD}`).waitFor();
      await dialog.getByRole('button', { name: 'OK' }).click();
    } finally {
      await page.context().unroute('**/_konzilo/status');
    }
  });

  test('has asked nothing outside, and broken no policy', () => {
    assert.deepEqual(seen.outside, []);
    assert.deepEqual(seen.refused, []);
    const refusals = ['English (UK): This post waits for ‘The programme’, which in turn waits for this one, so neither would ever go out. Change a trigger of one of them.', 'Swedish (Sweden): This post waits for ‘Programmet’, which in turn waits for this one, so neither would ever go out. Change a trigger of one of them.', `Swedish (Sweden): ${SCHEDULED_AHEAD}`];
    assert.deepEqual(seen.errors.map((one) => one.split('\n')[0]).map((one, at) => one.replace(`: ${refusals[at]}`, '')), ['Error', 'Error', 'Error']);
  });
});
