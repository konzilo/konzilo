// How a post stands in its form (ADR 0098), in real Sveltia on its test repository, with no
// Compose, in the three browser engines: a new post's form and a saved draft's have the three
// choices of status, and a published post's has one line that says so, with *New coming version*
// and *Unpublish* under it, a group named by the status's label that the keyboard reaches, and the
// list of its coming versions under the status group; *New coming version* asks what to begin
// from, the post as its form holds it at first, and opens a new form of the type's coming versions
// that holds the form's unsaved changes, as a draft that names the post, while the post's form
// opens again as it was last saved; begun from another coming version the new form holds that
// version's fields, and from nothing what a new form holds; a person who leaves a coming version's
// form lands in its post's form; a coming version's own form begins another from itself; a draft
// backup left from beginning a coming version of another post is let go, and one of the same post
// offered over the filled form; *Unpublish* asks first, with the safe answer where the focus
// starts, and saves nothing unless it is confirmed; pressed by Enter and confirmed with a change
// not saved, it holds both acts while it saves, the focus staying on the one pressed, then gives
// the focus to the three choices, says so once in a status message and keeps the change in the
// form, which acceptance/post-status.test.js leaves to this file in each engine but Chromium; a
// post made from a feed has the line and no
// act; a post that went out at its moment has the line, and its next save writes the status
// published; and a Save stopped by a problem of a published post names *New coming version*, by
// which the work is put away as a draft; and on a site in two languages each translation has its
// own line, *Unpublish* names the language of its pane, and one coming version holds both
// languages. What the form makes of the service's answer alone, for a post made from a feed and
// one that went out at its moment or by its triggers, is proved in Chromium alone. The service and
// Forgejo are this test's own stand-ins.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cmsConfig } from '../src/cms/config.js';
import { frontMatterOf } from '../src/cms/groups/source.js';
import { siteDescription } from '../src/site-description.js';
import { twoLanguages } from '../tests/lib/two-languages.js';
import { ENGINES, openNew } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';
import { saveSeen } from './lib/saved.js';

const core = fileURLToPath(new URL('../', import.meta.url));
// A stand-in for Forgejo, on a port every engine asks.
const FORGEJO = 'http://localhost:4499';
const PLACE = { forgejo: FORGEJO, repository: 'a/b', clientId: 'c', site: 'http://localhost:2' };
// A body the site refuses in an article: a form.
const REFUSED = '::form{name="contact"}';
const STOPPED = 'The page has 1 problem, so the site cannot publish it, and nothing has been saved. Your text is still here. Put the problem right, or choose ‘New coming version’ to put the work away as a coming version. What to change:';

for (const [engineName, engine] of Object.entries(ENGINES)) {
  describe(`how a post stands in its form, in ${engineName}`, () => {
    // Chromium alone where a test proves what the form makes of the service's answer (ADR 0014).
    const inChromium = engineName === 'chromium' ? test : () => {};
    let site;
    let page;
    let seen;
    // What the stand-ins answer: the posts' publish status, each post's coming versions by the
    // post's ID, the forms a feed made, and what was asked of Forgejo to change; the files the
    // stand-in for Forgejo holds, by path, which it answers a read of, and what answers a commit
    // where a test takes it.
    const service = { posts: [], versions: {}, fromFeed: new Set(), commits: [], files: {}, committing: null };

    const fieldAt = (path) => page.locator(`section.field[data-key-path="${path}"], section.field [data-key-path="${path}"]`);
    const status = () => fieldAt('group-status.status');
    const list = () => page.locator('section.field[data-key-path="konzilo-coming-versions"]');
    const name = () => page.getByRole('textbox', { name: 'Working name', exact: true });
    const headline = () => page.getByRole('textbox', { name: 'Main headline', exact: true });
    const newVersion = () => status().getByRole('button', { name: 'New coming version', exact: true });
    const unpublish = () => status().getByRole('button', { name: 'Unpublish', exact: true });
    const question = () => page.locator('dialog.konzilo-question[open]');
    const notice = () => page.getByText('Entry saved.');
    const hash = () => page.evaluate(() => window.location.hash);
    const idShown = async () => /\/entries\/([^/?#]+)/.exec(await hash())?.[1] ?? null;
    const save = async () => {
      await notice().first().waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await notice().first().waitFor();
    };
    // The form at `address`, once the form shown before it has gone.
    const go = async (address) => {
      const left = await page.evaluate((to) => {
        if (window.location.hash === to) return false;
        for (const field of document.querySelectorAll('section.field')) field.dataset.left = '';
        window.location.hash = to;
        return true;
      }, address);
      if (left) await page.locator('section.field[data-left]').first().waitFor({ state: 'detached' });
      await name().waitFor();
    };
    // The list of articles, once the form shown has gone.
    const toList = async () => {
      await page.evaluate(() => {
        window.location.hash = '#/collections/articles';
      });
      await name().waitFor({ state: 'detached' });
    };
    // The form the editor goes to by itself, once the form shown before it has gone.
    const arrivedAt = async (pattern, act) => {
      await page.evaluate(() => {
        for (const field of document.querySelectorAll('section.field')) field.dataset.left = '';
      });
      await act();
      await page.waitForFunction((source) => new RegExp(source).test(window.location.hash), pattern.source);
      await page.locator('section.field[data-left]').first().waitFor({ state: 'detached' });
      await name().waitFor();
    };
    // One file of the test repository, by its path, where the engine keeps them in the browser's
    // own file system: Playwright's WebKit keeps them in memory alone, where none is read.
    const readable = engineName !== 'webkit';
    const fileAt = (path) => page.evaluate(async (parts) => {
      let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test');
      for (const one of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(one);
      return (await (await folder.getFileHandle(parts.at(-1))).getFile()).text();
    }, path.split('/'));
    const statusOf = (id, title, more = {}) => ({ file: `articles/${id}.md`, version: 'v1', status: 'live', stillShown: true, id, type: 'article', title, address: '/the-offer/', ...more });
    const versionOf = (id, standing, more = {}) => ({ id, collection: 'articles-coming', languages: [{ language: null, file: `articles-coming/${id}.md`, version: 'v1', status: standing, moment: null, dateByMoment: false, saved: { moment: '2026-12-14T15:10:00Z', account: { login: 'ebba', name: 'Ebba Editor' } }, ...more }] });
    // A published article, saved through its form, and its ID.
    const published = async (title) => {
      await openNew(page, 'articles');
      await name().fill(title);
      await headline().fill(title);
      await status().getByRole('radio', { name: 'Published', exact: true }).click();
      await save();
      const id = await idShown();
      assert.ok(id, 'the post is saved');
      service.posts = [...service.posts, statusOf(id, title)];
      return id;
    };

    let post;
    let version;

    before(async () => {
      const declared = JSON.parse(readFileSync(`${core}site-template/files/site-description.json`, 'utf8'));
      const config = cmsConfig(siteDescription(declared), PLACE);
      site = await openFieldPage({ engine, forgejo: FORGEJO, config: { ...config, backend: { ...config.backend, name: 'test-repo' } } });
      let context;
      ({ page, seen, context } = await site.newPage({ viewport: { width: 1400, height: 1600 } }));
      await context.route('**/_konzilo/status', (route) => route.fulfill({ json: { posts: service.posts, coming: [], others: { refusals: [], warnings: [] }, reason: null, at: '2026-12-01T12:00:00Z' } }));
      await context.route((url) => url.pathname === '/_konzilo/coming-versions', (route) => route.fulfill({ json: { versions: service.versions[new URL(route.request().url()).searchParams.get('post')] ?? [] } }));
      // A form's lock, which the tab is given, unless a feed made the form's post.
      await context.route((url) => url.pathname.startsWith('/_konzilo/locks/'), (route) => {
        if (route.request().method() !== 'PUT') return route.continue();
        const form = decodeURIComponent(new URL(route.request().url()).pathname.slice('/_konzilo/locks/'.length));
        return service.fromFeed.has(form) ? route.fulfill({ status: 403, json: { fromFeed: true } }) : route.fulfill({ json: { since: '2026-12-01T12:00:00Z' } });
      });
      // A source that holds no file but the editor's own and those a test gives it, and takes note
      // of what would change it.
      const CONTENTS = '/api/v1/repos/a/b/contents';
      await context.route(`${FORGEJO}/api/v1/**`, (route) => {
        const { pathname } = new URL(route.request().url());
        if (route.request().method() !== 'GET') service.commits.push(route.request().url());
        const held = pathname.startsWith(`${CONTENTS}/`) ? service.files[decodeURIComponent(pathname.slice(CONTENTS.length + 1))] : undefined;
        if (route.request().method() === 'GET' && held !== undefined) return route.fulfill({ json: { content: Buffer.from(held).toString('base64'), sha: 'the-version-read' } });
        if (route.request().method() === 'POST' && pathname === CONTENTS && service.committing) return service.committing(route);
        return route.fulfill({ json: [] });
      });
      await page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await page.getByText('Articles', { exact: true }).first().waitFor();
      // The service and Forgejo are asked with what Sveltia signed in with.
      await page.evaluate(() => localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}'), token: 'a-token' })));
    }, { timeout: 120_000 });

    after(() => site?.close());

    test('a new post\'s form and a saved draft\'s have the three choices, and a published post\'s one line with the two acts, which the keyboard reaches, and the list of its coming versions', async () => {
      await openNew(page, 'articles');
      await name().fill('The offer');
      await headline().fill('The offer');
      const choices = status().getByRole('radiogroup', { name: 'Status' });
      for (const choice of ['Draft', 'Scheduled', 'Published']) await choices.getByRole('radio', { name: choice, exact: true }).waitFor();
      assert.equal(await status().getByRole('button').count(), 0, 'no act in a new post\'s form');
      assert.equal(await list().isVisible(), false, 'and no list of coming versions');
      const versionsRead = page.waitForResponse((answer) => answer.url().includes('/_konzilo/coming-versions?'));
      await save();
      await choices.getByRole('radio', { name: 'Draft', exact: true }).waitFor();
      assert.equal(await choices.getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true);
      assert.equal(await status().getByRole('button').count(), 0, 'no act in a draft\'s form');
      // A draft with no coming version shows no list, once the list has read them and drawn what
      // it read.
      await versionsRead;
      await page.evaluate(() => new Promise((drawn) => {
        requestAnimationFrame(() => requestAnimationFrame(drawn));
      }));
      assert.equal(await list().isVisible(), false);

      await choices.getByRole('radio', { name: 'Published', exact: true }).click();
      await save();
      post = await idShown();
      service.posts = [statusOf(post, 'The offer')];
      // The line stands in the place of the select, with the acts under it, in a group named by
      // the status's label.
      const group = status().getByRole('group', { name: 'Status' });
      await group.getByText('Published', { exact: true }).waitFor();
      assert.equal(await status().getByRole('radio').count(), 0, 'no select');
      await newVersion().and(page.locator(':enabled')).waitFor();
      assert.deepEqual(await group.getByRole('button').evaluateAll((all) => all.map((one) => one.textContent)), ['New coming version', 'Unpublish']);
      assert.equal(await group.evaluate((one) => document.getElementById(one.getAttribute('aria-describedby'))?.textContent), 'Published', 'the group is described by the line');
      // The keyboard reaches each, the Tab key going from the one to the other, and Enter presses
      // the one it is on.
      await newVersion().focus();
      // Safari's Tab key passes buttons by unless the system is set to full keyboard access, and
      // takes them with the Option key.
      await page.keyboard.press(engineName === 'webkit' ? 'Alt+Tab' : 'Tab');
      assert.equal(await unpublish().evaluate((one) => one === document.activeElement), true);
      await page.keyboard.press('Enter');
      await question().getByRole('heading', { name: 'Unpublish ‘The offer’?' }).waitFor();
      await page.keyboard.press('Escape');
      await question().waitFor({ state: 'detached' });
      // The list, under the status group, says in a line that the post has none.
      await list().getByText('This post has no coming version.').waitFor();
      const order = await page.locator('section.field[data-key-path]').evaluateAll((all) => all.map((one) => one.dataset.keyPath).filter((key) => !key.includes('.')));
      assert.equal(order[order.indexOf('group-status') + 1], 'konzilo-coming-versions');
    });

    test('New coming version asks what to begin from, the post as its form holds it at first, and opens a form that holds the unsaved changes, while the post\'s form opens again as it was last saved', async () => {
      await go(`#/collections/articles/entries/${post}`);
      await newVersion().and(page.locator(':enabled')).waitFor();
      await name().fill('The offer, rewritten');
      await newVersion().click();
      const dialog = question();
      // The post is named by its saved title, not by what the form holds unsaved.
      await dialog.getByRole('heading', { name: 'New coming version of ‘The offer’' }).waitFor();
      await dialog.getByText('The coming version opens in a form of its own, as a draft. Nothing is saved until you save that form. This form holds changes that are not saved. A coming version begun from this post takes them with it, and this form goes back to what was last saved.').waitFor();
      const from = dialog.getByRole('group', { name: 'Begin from' });
      assert.deepEqual(await from.getByRole('radio').evaluateAll((all) => all.map((one) => [one.closest('label').textContent, one.checked])), [['This post, as the form holds it', true], ['Nothing, an empty form', false]]);
      assert.equal(await from.getByRole('radio', { name: 'This post, as the form holds it' }).evaluate((one) => one === document.activeElement), true, 'the focus starts on what is chosen');
      assert.deepEqual(await dialog.getByRole('button').evaluateAll((all) => all.map((one) => one.textContent)), ['Cancel', 'Begin']);
      // Escape leaves, and nothing is begun.
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert.match(await hash(), new RegExp(`/articles/entries/${post}$`));
      assert.equal(await name().inputValue(), 'The offer, rewritten');

      // Enter goes on with what is chosen.
      await newVersion().click();
      await dialog.getByRole('radio', { name: 'This post, as the form holds it' }).and(page.locator(':focus')).waitFor();
      await arrivedAt(/\/collections\/articles-coming\/new$/, () => page.keyboard.press('Enter'));
      await page.getByText('This is a coming version of ‘The offer’.').waitFor();
      await page.getByRole('link', { name: 'The offer', exact: true }).waitFor();
      await page.waitForFunction(() => document.querySelector('input[aria-label="Working name"], [data-key-path="group-name.title"] input')?.value === 'The offer, rewritten');
      assert.equal(await name().inputValue(), 'The offer, rewritten', 'the unsaved change is in the new form');
      assert.equal(await headline().inputValue(), 'The offer');
      assert.equal(await status().getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true, 'as a draft');
      assert.equal(await newVersion().count(), 0, 'a coming version not yet saved begins no other');
      // Its first Save saves it, as a new post's.
      await save();
      version = await idShown();
      assert.ok(version, 'the coming version is saved');
      assert.match(await hash(), new RegExp(`/articles-coming/entries/${version}$`));
      service.versions[post] = [versionOf(version, 'draft', { ownTitle: 'The offer, rewritten' })];

      // Sveltia's way back from the form leads to the post's form, which holds what was last saved
      // and offers no draft backup.
      await arrivedAt(new RegExp(`/collections/articles/entries/${post}$`), () => page.getByRole('button', { name: 'Cancel Editing' }).click());
      await status().getByText('Published', { exact: true }).waitFor();
      assert.equal(await name().inputValue(), 'The offer');
      // Once the form's lock is answered, Sveltia looks for a draft backup to offer: the form
      // keeps none, so none is offered.
      await newVersion().and(page.locator(':enabled')).waitFor();
      assert.equal(await page.evaluate(async () => {
        const draft = globalThis.konziloForms.storeAt(document.querySelector('.konzilo-status')).current;
        return (await globalThis.konziloForms.backupOf(draft)) ?? null;
      }), null, 'the form keeps no draft backup');
      assert.equal(await page.getByRole('alertdialog', { name: 'Restore Draft' }).count(), 0);
      // The list names the coming version by how it stands and its own title, and who saved it
      // last, and its link opens it.
      const row = list().getByRole('listitem');
      await row.getByRole('link', { name: 'Draft: ‘The offer, rewritten’', exact: true }).waitFor();
      assert.match(await row.textContent(), /^Draft: ‘The offer, rewritten’\. Last saved .*2026 at \d{2}:\d{2} \S+ by Ebba Editor\.$/);
      assert.equal(await list().getByRole('list', { name: 'Coming versions' }).count(), 1);
      await arrivedAt(new RegExp(`/collections/articles-coming/entries/${version}$`), () => row.getByRole('link').click());
      assert.equal(await name().inputValue(), 'The offer, rewritten');
    });

    test('begun from another coming version the new form holds that version\'s fields, and from nothing what a new form holds, each naming the post', async () => {
      await go(`#/collections/articles/entries/${post}`);
      await newVersion().and(page.locator(':enabled')).waitFor();
      await newVersion().click();
      await question().waitFor();
      const from = question().getByRole('group', { name: 'Begin from' });
      const choices = await from.getByRole('radio').evaluateAll((all) => all.map((one) => one.closest('label').textContent));
      assert.equal(choices.length, 3);
      assert.match(choices[1], /^Draft: ‘The offer, rewritten’\. Last saved .*2026.* by Ebba Editor\.$/, 'named as the list names it');
      // The arrow key moves the choice, as in any group of radio buttons.
      await page.keyboard.press('ArrowDown');
      assert.equal(await from.getByRole('radio').nth(1).isChecked(), true);
      await arrivedAt(/\/collections\/articles-coming\/new$/, () => question().getByRole('button', { name: 'Begin', exact: true }).click());
      await page.getByText('This is a coming version of ‘The offer’.').waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll('input')].some((one) => one.value === 'The offer, rewritten'));
      assert.equal(await name().inputValue(), 'The offer, rewritten');
      assert.equal(await status().getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true);

      await arrivedAt(new RegExp(`/collections/articles/entries/${post}$`), () => page.getByRole('button', { name: 'Cancel Editing' }).click());
      await newVersion().and(page.locator(':enabled')).waitFor();
      await newVersion().click();
      await question().getByRole('radio', { name: 'Nothing, an empty form' }).check();
      await arrivedAt(/\/collections\/articles-coming\/new$/, () => question().getByRole('button', { name: 'Begin', exact: true }).click());
      await page.getByText('This is a coming version of ‘The offer’.').waitFor();
      assert.equal(await name().inputValue(), '');
      assert.equal(await headline().inputValue(), '');
      assert.equal(await status().getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true);
      // A new form of the collection that the editor did not begin is not shown, and the way on
      // from there leads to the list of the type's posts.
      await toList();
      await page.evaluate(() => {
        window.location.hash = '#/collections/articles-coming/new';
      });
      await page.getByText('Creating new entries in this collection is disabled by the administrator.', { exact: true }).waitFor();
      assert.equal(await name().count(), 0);
      await page.getByRole('button', { name: 'Back to Collection' }).click();
      await page.waitForFunction(() => window.location.hash === '#/collections/articles');
    });

    test('a coming version\'s own form begins another from itself, asking first where it holds unsaved changes, and leaving the new one leads to the post\'s form', async () => {
      await go(`#/collections/articles-coming/entries/${version}`);
      await status().getByRole('radiogroup', { name: 'Status' }).waitFor();
      await newVersion().and(page.locator(':enabled')).waitFor();
      await name().fill('The offer, rewritten again');
      await newVersion().click();
      // The question names the post the version is of, by the post's saved title.
      await question().getByRole('heading', { name: 'New coming version of ‘The offer’' }).waitFor();
      await arrivedAt(/\/collections\/articles-coming\/new$/, () => question().getByRole('button', { name: 'Begin', exact: true }).click());
      await page.waitForFunction(() => [...document.querySelectorAll('input')].some((one) => one.value === 'The offer, rewritten again'));
      assert.equal(await name().inputValue(), 'The offer, rewritten again', 'with the unsaved change');
      await page.getByText('This is a coming version of ‘The offer’.').waitFor();
      await arrivedAt(new RegExp(`/collections/articles/entries/${post}$`), () => page.getByRole('button', { name: 'Cancel Editing' }).click());
    });

    // A type's coming versions that are not yet saved share one draft backup in Sveltia, whichever
    // post each is begun from, so one may be left from an earlier beginning.
    test('a draft backup left from beginning a coming version of another post is let go, and one of the same post is offered over the filled form', async () => {
      // What the draft backup of the form shown holds, as the post each language names and its
      // working name, or null where it has none.
      const backup = () => page.evaluate(async () => {
        const draft = globalThis.konziloForms.storeAt(document.querySelector('.konzilo-status')).current;
        const kept = await globalThis.konziloForms.backupOf(draft);
        return kept ? Object.values(kept.currentValues).map((values) => [String(values.versionOf), values['group-name.title']]) : null;
      });
      const begin = () => arrivedAt(/\/collections\/articles-coming\/new$/, async () => {
        await newVersion().click();
        await question().getByRole('button', { name: 'Begin', exact: true }).click();
      });
      // A coming version begun from the post's form with an unsaved change, which is kept in a draft
      // backup at once, and left unsaved.
      const leftUnsaved = async (id, title) => {
        await go(`#/collections/articles/entries/${id}`);
        await newVersion().and(page.locator(':enabled')).waitFor();
        await name().fill(title);
        await begin();
        await page.waitForFunction(async (wanted) => {
          const draft = globalThis.konziloForms.storeAt(document.querySelector('.konzilo-status'))?.current;
          const kept = draft ? await globalThis.konziloForms.backupOf(draft) : null;
          return JSON.stringify(kept ? Object.values(kept.currentValues).map((values) => [String(values.versionOf), values['group-name.title']]) : null) === wanted;
        }, JSON.stringify([[id, title]]));
        await toList();
      };
      const market = await published('The market');
      const square = await published('The square');

      // Begun from another post, the new form holds that post, and the backup is let go unoffered.
      await leftUnsaved(market, 'The market, rewritten');
      await go(`#/collections/articles/entries/${square}`);
      await newVersion().and(page.locator(':enabled')).waitFor();
      await begin();
      await page.getByText('This is a coming version of ‘The square’.').waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll('input')].some((one) => one.value === 'The square'));
      assert.equal(await backup(), null, 'the backup left is let go');
      assert.equal(await page.getByRole('alertdialog', { name: 'Restore Draft' }).count(), 0, 'and not offered');
      assert.equal(await name().inputValue(), 'The square');
      await toList();

      // Begun from the same post with nothing unsaved, the backup is offered over the filled form,
      // and restoring it gives the work back.
      await leftUnsaved(market, 'The market, rewritten');
      await go(`#/collections/articles/entries/${market}`);
      await newVersion().and(page.locator(':enabled')).waitFor();
      await begin();
      const offered = page.getByRole('alertdialog', { name: 'Restore Draft' });
      await offered.waitFor();
      await offered.getByRole('button', { name: 'Restore', exact: true }).click();
      await offered.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => [...document.querySelectorAll('input')].some((one) => one.value === 'The market, rewritten'));
      assert.equal(await name().inputValue(), 'The market, rewritten');
      await page.getByText('This is a coming version of ‘The market’.').waitFor();
      await save();
    });

    // Sveltia's way on after a deletion leads where its way back does. And a coming version may
    // stand while its post is gone, as one restored from the *Deleted* page while its post is
    // still deleted does (ADR 0077): its post's form is then no place to land in.
    test('a coming version deleted in its form leads to its post\'s form, and leaving the form of one whose post is gone leads to the list of the type\'s posts', async () => {
      // A coming version of the post of the form shown, begun from the post and saved, and its ID.
      const begun = async () => {
        await newVersion().and(page.locator(':enabled')).waitFor();
        await newVersion().click();
        await arrivedAt(/\/collections\/articles-coming\/new$/, () => question().getByRole('button', { name: 'Begin', exact: true }).click());
        await save();
        return idShown();
      };
      const deleteIt = async () => {
        await page.getByRole('button', { name: 'Show Editor Options' }).click();
        await page.getByRole('menuitem', { name: /Delete/ }).click();
        await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
      };
      const kept = await published('The stall');
      const thrown = await begun();
      assert.match(await hash(), new RegExp(`/articles-coming/entries/${thrown}$`));
      // Another post's coming version is begun since, so that what was begun last tells nothing
      // of the one deleted.
      const gone = await published('The fair');
      const left = await begun();
      await go(`#/collections/articles-coming/entries/${thrown}`);
      await arrivedAt(new RegExp(`/collections/articles/entries/${kept}$`), deleteIt);
      assert.equal(await name().inputValue(), 'The stall');

      // The other post deleted, in its own form, while its coming version stands.
      await go(`#/collections/articles/entries/${gone}`);
      await deleteIt();
      await page.waitForFunction(() => window.location.hash === '#/collections/articles');
      await name().waitFor({ state: 'detached' });
      service.posts = service.posts.filter((one) => one.id !== gone);
      await go(`#/collections/articles-coming/entries/${left}`);
      assert.equal(await name().inputValue(), 'The fair');
      await page.getByRole('button', { name: 'Cancel Editing' }).click();
      await page.waitForFunction(() => window.location.hash === '#/collections/articles');
      await name().waitFor({ state: 'detached' });
      assert.equal(await page.getByRole('button', { name: 'Back to Collection' }).count(), 0, 'no page that says the entry is not found');
    });

    test('Unpublish asks first, saying what leaves the site, what its address then answers and how many coming versions then wait, with the safe answer where the focus starts, and saves nothing unless it is confirmed', async () => {
      service.versions[post] = [versionOf('cvscheduled0', 'scheduled', { moment: '2031-03-01T08:00:00Z', at: '2031-03-01T08:00:00Z', ownTitle: 'The offer, opened' }), versionOf(version, 'draft', { ownTitle: 'The offer, rewritten' })];
      await go(`#/collections/articles/entries/${post}`);
      await unpublish().and(page.locator(':enabled')).waitFor();
      await list().getByRole('link', { name: /^Scheduled: ‘The offer, opened’, .*2031/ }).waitFor();
      await unpublish().click();
      const dialog = question();
      await dialog.getByRole('heading', { name: 'Unpublish ‘The offer’?' }).waitFor();
      await dialog.getByText('The page leaves the site within about a minute, and anyone who goes to its address is then told that the page is not found. One coming version of the post then waits until the post is published again. Open share links to the post’s coming versions end, and stay ended when the post is published again. The post stays here as a draft, and can be published again.', { exact: true }).waitFor();
      assert.deepEqual(await dialog.getByRole('button').evaluateAll((all) => all.map((one) => one.textContent)), ['Cancel', 'Unpublish']);
      assert.equal(await dialog.getByRole('button', { name: 'Cancel', exact: true }).evaluate((one) => one === document.activeElement), true, 'the focus starts on the answer that changes nothing');
      await page.keyboard.press('Enter');
      await dialog.waitFor({ state: 'detached' });
      await status().getByText('Published', { exact: true }).waitFor();
      assert.deepEqual(service.commits, [], 'nothing is saved');
      // Escape answers no too.
      await unpublish().click();
      await question().waitFor();
      await page.keyboard.press('Escape');
      await question().waitFor({ state: 'detached' });
      assert.deepEqual(service.commits, []);
    });

    // What each engine does with the focus of an act it holds and then takes away, and with the
    // words a region of the page says, which the post's form in Compose leans on
    // (acceptance/post-status.test.js).
    test('Unpublish, pressed by Enter and confirmed with a change not saved, holds both acts while it saves, the focus staying on the one pressed, then gives the focus to the three choices, says so once, and keeps the change in the form', async () => {
      const title = 'The leaflet';
      const id = await published(title);
      const path = `articles/${id}.md`;
      // The post's file as the stand-in for Forgejo holds it, which the unpublishing reads.
      service.files[path] = `---\ntitle: ${title}\nheadline: ${title}\nstatus: published\n---\nText.\n`;
      await unpublish().and(page.locator(':enabled')).waitFor();
      await headline().fill(`${title}, not saved`);
      // Each commit as it is asked, which is answered once the test lets it go on. Sveltia's test
      // repository looks for no commit of Forgejo's, so the stand-in then gives the entry Sveltia
      // holds the status the commit wrote, as Sveltia's look for changes reads a commit into it in
      // a site.
      const written = [];
      let goOn;
      const held = new Promise((go) => {
        goOn = go;
      });
      service.committing = async (route) => {
        const { files } = JSON.parse(route.request().postData());
        written.push(...files.map((file) => ({ path: file.path, text: Buffer.from(file.content, 'base64').toString() })));
        await held;
        await page.evaluate(({ slug, standing }) => {
          const entry = globalThis.konziloSveltia.entries().find((one) => one.slug === slug);
          const kept = entry.locales._default;
          entry.locales._default = { ...kept, content: { ...kept.content, 'group-status.status': standing } };
        }, { slug: id, standing: frontMatterOf(written.at(-1).text).status });
        return route.fulfill({ status: 201, json: {} });
      };
      try {
        // Pressed by the keyboard, which leaves the focus on the act: a click does not in Safari.
        await unpublish().focus();
        await page.keyboard.press('Enter');
        await question().getByText(/ The changes in this form that are not saved stay in the form, unsaved\.$/).waitFor();
        await question().getByRole('button', { name: 'Unpublish', exact: true }).click();
        await page.waitForFunction(() => document.activeElement?.dataset.act === 'unpublish' && document.activeElement.getAttribute('aria-disabled') === 'true');
        assert.equal(await newVersion().getAttribute('aria-disabled'), 'true', 'both acts are held');
        goOn();
        await status().getByRole('radio', { name: 'Draft', exact: true }).waitFor();
        assert.equal(await status().getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true);
        await page.waitForFunction(() => document.activeElement?.closest('[data-key-path="group-status.status"]') && document.activeElement.getAttribute('aria-checked') === 'true');
        const words = 'Unpublished. The post is now a draft.';
        await status().getByText(words).waitFor();
        // Once the page's status message has said it, which it does a moment after the form shows
        // it, nothing else says it.
        await page.waitForFunction((said) => [...document.querySelectorAll('[role="status"]')].some((one) => one.textContent.includes(said) && !one.closest('[data-key-path="group-status.status"]')), words);
        assert.equal(await page.getByRole('status').filter({ hasText: words }).count(), 1, 'said once');
        assert.equal(await status().getByRole('button').count(), 0, 'no act in a draft\'s form');
        assert.equal(await headline().inputValue(), `${title}, not saved`, 'the change not saved stays in the form');
        assert.deepEqual(written.map((file) => file.path), [path], 'one commit, of the post\'s file');
        assert.deepEqual([frontMatterOf(written[0].text).status, frontMatterOf(written[0].text).headline], ['draft', title], 'nothing of what the form holds unsaved is saved');
      } finally {
        service.committing = null;
        goOn();
        await toList();
      }
    });

    inChromium('a post made from a feed has the line and no act', async () => {
      service.fromFeed.add(`articles/${post}`);
      try {
        await toList();
        await go(`#/collections/articles/entries/${post}`);
        await page.getByText('This post is made from a feed, and only the feed changes it.').first().waitFor();
        await status().getByText('Published', { exact: true }).waitFor();
        assert.equal(await status().getByRole('button').count(), 0);
        assert.equal(await status().getByRole('radio').count(), 0);
      } finally {
        service.fromFeed.delete(`articles/${post}`);
        await toList();
      }
    });

    inChromium('a post that went out at its moment has the line, and a change to it saves with no choice of status, as published', async () => {
      await openNew(page, 'articles');
      await name().fill('The opening');
      await headline().fill('The opening');
      await status().getByRole('radio', { name: 'Scheduled', exact: true }).click();
      await fieldAt('group-status.date').locator('input[type="datetime-local"]').fill('2999-01-01T09:00');
      await save();
      const id = await idShown();
      // The site says that it is live: it went out.
      service.posts = [...service.posts, statusOf(id, 'The opening', { address: '/the-opening/' })];
      await toList();
      await go(`#/collections/articles/entries/${id}`);
      await status().getByRole('group', { name: 'Status' }).getByText('Published', { exact: true }).waitFor();
      assert.equal(await status().getByRole('radio').count(), 0);
      await newVersion().and(page.locator(':enabled')).waitFor();
      // The form holds no unsaved change for it: what it holds differs in nothing from what it
      // was opened with.
      const differing = await page.evaluate(() => {
        const draft = globalThis.konziloForms.storeAt(document.querySelector('.konzilo-status')).current;
        const [was, is] = [draft.originalValues._default, draft.currentValues._default];
        return [...new Set([...Object.keys(was), ...Object.keys(is)])].filter((key) => JSON.stringify(was[key]) !== JSON.stringify(is[key])).map((key) => `${key}: ${JSON.stringify(was[key])} -> ${JSON.stringify(is[key])}`);
      });
      assert.deepEqual(differing, []);
      assert.equal(await page.evaluate(() => globalThis.konziloForms.storeAt(document.querySelector('.konzilo-status')).current.currentValues._default['group-status.status']), 'published');
      assert.equal(await page.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true, 'so its Save is not offered');
      // Its moment has passed, which the stand-in for the site cannot wait for: the date is set to
      // a moment that has, since a Save of a published post dated ahead is stopped.
      await fieldAt('group-status.date').locator('input[type="datetime-local"]').fill('2026-01-10T09:00');
      await headline().fill('The opening night');
      await save();
      // Its file now says published: the line stays whatever the site says of it.
      service.posts = service.posts.map((one) => (one.id === id ? { ...one, status: 'being-published' } : one));
      await toList();
      await go(`#/collections/articles/entries/${id}`);
      await status().getByText('Published', { exact: true }).waitFor();
      assert.equal(await status().getByRole('radio').count(), 0);
      assert.equal(await headline().inputValue(), 'The opening night');
    });

    inChromium('a post that went out by its triggers holds the date the site gave it and no triggers, with nothing counted as changed, and its next save writes them with the status', async () => {
      await openNew(page, 'articles');
      await name().fill('The sequel');
      await headline().fill('The sequel');
      await status().getByRole('radio', { name: 'Scheduled', exact: true }).click();
      await fieldAt('group-status.date').locator('input[type="datetime-local"]').fill('2999-01-01T09:00');
      const group = page.locator('section.field[data-key-path="group-status"]');
      await group.getByRole('button', { name: '+ Or another trigger', exact: true }).click();
      await group.getByRole('group', { name: 'Trigger 2 on row 1' }).getByRole('combobox', { name: 'Type', exact: true }).selectOption('article');
      await save();
      const id = await idShown();
      const held = () => page.evaluate(() => {
        const draft = globalThis.konziloForms.storeAt(document.querySelector('.konzilo-status')).current;
        const [was, is] = [draft.originalValues._default, draft.currentValues._default];
        return {
          status: is['group-status.status'],
          date: is['group-status.date'],
          triggers: Object.keys(is).filter((key) => key.startsWith('group-status.triggers')),
          differing: [...new Set([...Object.keys(was), ...Object.keys(is)])].filter((key) => JSON.stringify(was[key]) !== JSON.stringify(is[key])),
        };
      });
      assert.notDeepEqual((await held()).triggers, [], 'its file holds triggers, and no date');
      // The site says that it is live, dated by the moment its triggers came to hold.
      service.posts = [...service.posts, statusOf(id, 'The sequel', { address: '/the-sequel/', date: '2026-11-21T08:00:00Z' })];
      await toList();
      await go(`#/collections/articles/entries/${id}`);
      await status().getByRole('group', { name: 'Status' }).getByText('Published', { exact: true }).waitFor();
      await newVersion().and(page.locator(':enabled')).waitFor();
      assert.deepEqual(await held(), { status: 'published', date: '2026-11-21T08:00:00Z', triggers: [], differing: [] });
      assert.equal(await page.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true, 'so its Save is not offered');
      await headline().fill('The sequel, changed');
      await save();
      if (readable) {
        const file = frontMatterOf(await fileAt(`articles/${id}.md`));
        assert.deepEqual([file.status, file.date, file.triggers, file.headline], ['published', '2026-11-21T08:00:00Z', undefined, 'The sequel, changed']);
      }
      await toList();
      await go(`#/collections/articles/entries/${id}`);
      await status().getByText('Published', { exact: true }).waitFor();
      assert.deepEqual(await held(), { status: 'published', date: '2026-11-21T08:00:00Z', triggers: [], differing: [] });
    });

    test('a Save stopped by a problem of a published post names New coming version, and the coming version begun from it saves as a draft', async () => {
      await published('The notice');
      await status().getByText('Published', { exact: true }).waitFor();
      const body = fieldAt('body');
      await body.scrollIntoViewIfNeeded();
      await body.getByRole('button', { name: 'Show Markdown' }).click();
      await body.locator('.konzilo-body-source').fill(REFUSED);
      await page.locator('.konzilo-refusals-button').filter({ hasText: '1 problem on the page' }).waitFor();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      const stopped = page.getByRole('alertdialog');
      await stopped.getByText(STOPPED).waitFor();
      await stopped.getByRole('button', { name: 'OK' }).click();
      await status().scrollIntoViewIfNeeded();
      await newVersion().click();
      await arrivedAt(/\/collections\/articles-coming\/new$/, () => question().getByRole('button', { name: 'Begin', exact: true }).click());
      await page.getByText('This is a coming version of ‘The notice’.').waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll('input')].some((one) => one.value === 'The notice'));
      await save();
      assert.match(await hash(), /\/articles-coming\/entries\/[0-9a-f]{12}$/);
      assert.equal(await status().getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true);
    });

    test('a Save of a published post dated ahead is stopped, in words that say the page would leave the site and name New coming version, and goes through once the date has passed', async () => {
      await published('The date');
      await status().getByText('Published', { exact: true }).waitFor();
      const date = fieldAt('group-status.date').locator('input[type="datetime-local"]');
      await date.fill('2999-01-01T09:00');
      await notice().first().waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      const stopped = page.getByRole('alertdialog');
      await stopped.getByText('Saved like this, the page would leave the site, so nothing has been saved. Your text is still here. What to change:').waitFor();
      await stopped.getByText(/^The post is published, but its date, 1 January 2999 at 09:00.*, lies ahead, so the page would leave the site until then\. To have the page change on a later day, choose ‘New coming version’\. Otherwise give it a date that has passed\.$/).waitFor();
      await stopped.getByRole('button', { name: 'OK' }).click();
      assert.equal(await notice().count(), 0, 'nothing is saved');
      await date.fill('2020-01-01T09:00');
      await save();
      await status().getByText('Published', { exact: true }).waitFor();
    });

    test('nothing was refused by the policy, nothing left the copy, and no error was logged', () => {
      assert.deepEqual(seen.refused, []);
      assert.deepEqual(seen.outside, []);
      // Sveltia logs the refusal each stopped Save was given, a problem on the page and a date
      // ahead, and nothing else; some engines with its words after the kind of error.
      assert.deepEqual(seen.errors.map((one) => one.split('\n')[0].split(':')[0]), ['Error', 'Error']);
    });
  });
}

// A site in two languages, in Sveltia on its test repository, which keeps its files in the
// browser's own file system in Chromium and in Firefox: a post is put there, published in English
// and a draft in Swedish, before the editor starts, and the stand-in for Forgejo reads and writes
// there. Playwright's WebKit keeps the test repository in memory alone, where nothing can be put
// before it starts, so it is left out.
for (const [engineName, engine] of Object.entries(ENGINES).filter(([name]) => name !== 'webkit')) {
  describe(`how a post stands in its form on a site in two languages, in ${engineName}`, () => {
    let site;
    let page;
    let seen;
    const ID = 'aaaaaaaaaaaa';
    const pane = (locale) => page.locator(`.pane[data-locale="${locale}"]`);
    const status = (locale) => pane(locale).locator('[data-key-path="group-status.status"]');
    const name = (locale) => pane(locale).getByRole('textbox', { name: 'Working name', exact: true });
    const question = () => page.locator('dialog.konzilo-question[open]');
    const fileAt = (path) => page.evaluate(async (parts) => {
      let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test');
      for (const one of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(one);
      return (await (await folder.getFileHandle(parts.at(-1))).getFile()).text();
    }, path.split('/'));
    const post = (title, standing) => `---\ntitle: ${title}\nheadline: ${title}\nslug: the-offer\nstatus: ${standing}\ndate: 2026-10-01T08:00:00Z\n---\nText.\n`;
    // What was asked of Forgejo to change: the files of each commit, and what is told of the next.
    const commits = [];
    let committed = () => {};
    // What was asked of Forgejo, by method and path, which a failure names.
    const askedOfForgejo = [];

    before(async () => {
      const config = cmsConfig(twoLanguages(), { forgejo: FORGEJO, repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
      site = await openFieldPage({ engine, forgejo: FORGEJO, config: { ...config, backend: { ...config.backend, name: 'test-repo' } } });
      let context;
      ({ page, seen, context } = await site.newPage({ timeZone: 'UTC', viewport: { width: 1600, height: 1400 } }));
      const file = (tag, title, standing) => ({ file: `articles/${tag}/${ID}.md`, version: 'v1', status: standing, stillShown: standing === 'live', id: ID, type: 'article', title });
      await context.route('**/_konzilo/status', (route) => route.fulfill({ json: { posts: [file('en-GB', 'The offer', 'live'), file('sv-SE', 'Erbjudandet', 'draft')], coming: [], others: { refusals: [], warnings: [] }, reason: null, at: '2026-12-01T12:00:00Z' } }));
      await context.route((url) => url.pathname === '/_konzilo/coming-versions', (route) => route.fulfill({ json: { versions: [] } }));
      await context.route((url) => url.pathname.startsWith('/_konzilo/locks/'), (route) => (route.request().method() === 'PUT' ? route.fulfill({ json: { since: '2026-12-01T12:00:00Z' } }) : route.continue()));
      // Forgejo as a stand-in over the test repository: a file is read from it, and a commit
      // written into it, as Forgejo would write it into the source the editor reads.
      const CONTENTS = '/api/v1/repos/a/b/contents';
      await context.route(`${FORGEJO}/api/v1/**`, async (route) => {
        const { pathname } = new URL(route.request().url());
        askedOfForgejo.push(`${route.request().method()} ${pathname}`);
        if (route.request().method() === 'POST' && pathname === CONTENTS) {
          const { files } = JSON.parse(route.request().postData());
          commits.push(files.map(({ path }) => path));
          await page.evaluate(async (written) => {
            for (const { path, content } of written) {
              const parts = path.split('/');
              let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test');
              for (const one of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(one);
              const writable = await (await folder.getFileHandle(parts.at(-1))).createWritable();
              await writable.write(new TextDecoder().decode(Uint8Array.from(atob(content), (one) => one.charCodeAt(0))));
              await writable.close();
            }
          }, files);
          committed();
          return route.fulfill({ status: 201, json: {} });
        }
        if (route.request().method() === 'GET' && pathname.startsWith(`${CONTENTS}/`)) {
          const text = await fileAt(decodeURIComponent(pathname.slice(CONTENTS.length + 1))).catch(() => null);
          return text === null ? route.fulfill({ status: 404, json: {} }) : route.fulfill({ json: { content: Buffer.from(text).toString('base64'), sha: 'the-version-read' } });
        }
        return route.fulfill({ json: [] });
      });
      await page.evaluate(async (files) => {
        const top = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test', { create: true });
        for (const [path, held] of Object.entries(files)) {
          const parts = path.split('/');
          let folder = top;
          for (const one of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(one, { create: true });
          const writable = await (await folder.getFileHandle(parts.at(-1), { create: true })).createWritable();
          await writable.write(held);
          await writable.close();
        }
      }, { [`articles/en-GB/${ID}.md`]: post('The offer', 'published'), [`articles/sv-SE/${ID}.md`]: post('Erbjudandet', 'draft') });
      await page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await page.getByText('Articles', { exact: true }).first().waitFor();
      await page.evaluate(() => localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}'), token: 'a-token' })));
    }, { timeout: 120_000 });

    after(() => site?.close());

    test('each translation has its own line, Unpublish names the language of its pane, and one coming version holds both languages', async () => {
      await page.evaluate((id) => {
        window.location.hash = `#/collections/articles/entries/${id}`;
      }, ID);
      await status('en-GB').waitFor();
      // The second pane shows the other language once it is chosen there.
      await page.getByRole('radio', { name: /Swedish/ }).last().click();
      await status('sv-SE').waitFor();
      // Published in English: the line and its acts. A draft in Swedish: the three choices.
      await status('en-GB').getByRole('group', { name: 'Status' }).getByText('Published', { exact: true }).waitFor();
      await status('en-GB').locator('button:enabled').first().waitFor();
      assert.deepEqual(await status('en-GB').getByRole('button').evaluateAll((all) => all.map((one) => one.textContent)), ['New coming version', 'Unpublish']);
      assert.equal(await status('en-GB').getByRole('radio').count(), 0);
      assert.equal(await status('sv-SE').getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true);
      assert.equal(await status('sv-SE').getByRole('button').count(), 0);
      assert.deepEqual([await name('en-GB').inputValue(), await name('sv-SE').inputValue()], ['The offer', 'Erbjudandet']);

      // Unpublish asks of the pane's language alone.
      await status('en-GB').getByRole('button', { name: 'Unpublish', exact: true }).click();
      await question().getByRole('heading', { name: 'Unpublish ‘The offer’ in English (UK)?' }).waitFor();
      await question().getByText(/ The post’s other translations stay as they are\. /).waitFor();
      await question().getByRole('button', { name: 'Cancel', exact: true }).click();
      await question().waitFor({ state: 'detached' });

      // A coming version begun from the form holds what each language's form holds, the unsaved
      // change among it, as a draft in each.
      await name('en-GB').fill('The offer, rewritten');
      await status('en-GB').getByRole('button', { name: 'New coming version', exact: true }).click();
      await question().getByRole('button', { name: 'Begin', exact: true }).click();
      await page.waitForFunction(() => /\/collections\/articles-coming\/new$/.test(window.location.hash));
      await page.locator('.konzilo-version-of').first().waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll('input')].some((one) => one.value === 'The offer, rewritten'));
      await page.getByRole('radio', { name: /Swedish/ }).last().click();
      await status('sv-SE').waitFor();
      const held = await page.evaluate(() => {
        const draft = globalThis.konziloForms.storeAt(document.querySelector('.konzilo-status')).current;
        return { locales: draft.currentLocales, titles: Object.fromEntries(Object.entries(draft.currentValues).map(([locale, values]) => [locale, values['group-name.title']])), of: Object.fromEntries(Object.entries(draft.currentValues).map(([locale, values]) => [locale, values.versionOf])) };
      });
      assert.deepEqual(held, { locales: { 'en-GB': true, 'sv-SE': true }, titles: { 'en-GB': 'The offer, rewritten', 'sv-SE': 'Erbjudandet' }, of: { 'en-GB': ID, 'sv-SE': ID } });
      assert.deepEqual([await name('en-GB').inputValue(), await name('sv-SE').inputValue()], ['The offer, rewritten', 'Erbjudandet']);
      for (const locale of ['en-GB', 'sv-SE']) assert.equal(await status(locale).getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true, locale);
      await saveSeen(page);
      const id = /\/entries\/([^/?#]+)/.exec(await page.evaluate(() => window.location.hash))[1];
      const english = frontMatterOf(await fileAt(`articles-coming/en-GB/${id}.md`));
      const swedish = frontMatterOf(await fileAt(`articles-coming/sv-SE/${id}.md`));
      assert.deepEqual([english.versionOf, swedish.versionOf], [ID, ID]);
      assert.deepEqual([english.status, swedish.status], ['draft', 'draft']);
      assert.deepEqual([english.title, swedish.title], ['The offer, rewritten', 'Erbjudandet']);
      // The post's own files are as they were.
      assert.equal(frontMatterOf(await fileAt(`articles/en-GB/${ID}.md`)).title, 'The offer');
      assert.deepEqual(seen.outside, []);
      assert.deepEqual(seen.refused, []);
    });

    // The stand-in for Forgejo writes the commit into the test repository, which Sveltia reads as it
    // starts, and not again: the form that unpublished is shown the file anew only once the editor
    // has started again, which Compose's suite does not need (acceptance/post-status.test.js).
    test('Unpublish, confirmed, saves the translation of its pane as a draft and no other, in one commit', async () => {
      const swedish = await fileAt(`articles/sv-SE/${ID}.md`);
      await page.evaluate((id) => {
        window.location.hash = `#/collections/articles/entries/${id}`;
      }, ID);
      const english = status('en-GB').getByRole('button', { name: 'Unpublish', exact: true });
      await english.and(page.locator(':enabled')).waitFor();
      await english.click();
      await question().getByRole('heading', { name: 'Unpublish ‘The offer’ in English (UK)?' }).waitFor();
      const written = new Promise((go) => {
        committed = go;
      });
      await question().getByRole('button', { name: 'Unpublish', exact: true }).click();
      // The commit, or what the form says where it was refused.
      const refused = await Promise.race([written.then(() => null), status('en-GB').getByRole('alert').waitFor({ timeout: 60_000 }).then(() => status('en-GB').getByRole('alert').textContent())])
        .catch((error) => `neither a commit nor a refusal: ${error.message}`);
      assert.equal(refused, null, `Forgejo was asked: ${askedOfForgejo.join(', ')}; errors: ${seen.errors.join(' | ')}`);
      assert.deepEqual(commits, [[`articles/en-GB/${ID}.md`]], 'one commit, of the English file alone');
      assert.equal(frontMatterOf(await fileAt(`articles/en-GB/${ID}.md`)).status, 'draft');
      assert.equal(await fileAt(`articles/sv-SE/${ID}.md`), swedish, 'the Swedish file is as it was');
      // The editor started again reads the English translation as a draft, with its three choices.
      await page.reload();
      const start = page.getByRole('button', { name: 'Work with Test Repository' });
      await start.or(page.getByText('Articles', { exact: true }).first()).first().waitFor();
      if (await start.isVisible()) await start.click();
      await page.getByText('Articles', { exact: true }).first().waitFor();
      await page.evaluate((id) => {
        window.location.hash = `#/collections/articles/entries/${id}`;
      }, ID);
      await status('en-GB').getByRole('radio', { name: 'Draft', exact: true }).waitFor();
      assert.equal(await status('en-GB').getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true);
      assert.deepEqual(seen.outside, []);
      assert.deepEqual(seen.refused, []);
    });
  });
}
