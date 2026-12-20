// A post's publishing set in real Sveltia on its test repository, with no Compose, in the three
// browser engines (ADR 0084): the field *Published with*, last in the status group after the
// triggers, picks a post by title among those that have never gone out, lists it as a link to its
// form, takes it out, and is saved to the file of sets once the post is saved, with Forgejo standing
// in for that file, and where that file cannot be saved, given back to the form for Save to try once
// more; Save is stopped where a post picked has gone out meanwhile, and a post that has
// gone out is offered nothing; the choice to publish a post's translations together shows on a site
// in several languages alone; and the Publishing page names what holds a held-back member, in
// Chromium alone, since it shows what the service answers.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cmsConfig } from '../src/cms/config.js';
import { frontMatterOf } from '../src/cms/groups/source.js';
import { siteDescription } from '../src/site-description.js';
import { ENGINES, openNew } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';

const core = fileURLToPath(new URL('../', import.meta.url));
// A stand-in for Forgejo on a port every engine asks, WebKit refusing port 1 before a route can
// answer for it.
const FORGEJO = 'http://localhost:4499';
const PLACE = { forgejo: FORGEJO, repository: 'a/b', clientId: 'c', site: 'http://localhost:2' };
const SETS = `${FORGEJO}/api/v1/repos/a/b/contents/publishing-sets.json`;

// The file of sets as Forgejo holds it, which the page reads and saves through its contents API,
// the root folder's listing holding it where there is one: `text`, or null for none, each commit
// kept; the next `refusing` commits are turned away.
function setsForgejo(page) {
  const held = { text: null, commits: [], refusing: 0 };
  const routing = page.context().route(`${FORGEJO}/api/v1/**`, async (route) => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(`${FORGEJO}/api/v1/repos/a/b/contents?`) && request.method() === 'GET') {
      return route.fulfill({ json: held.text === null ? [] : [{ name: 'publishing-sets.json', path: 'publishing-sets.json', type: 'file', sha: `sha-${held.commits.length}` }] });
    }
    if (url.startsWith(SETS) && request.method() === 'GET') {
      return held.text === null
        ? route.fulfill({ status: 404, json: { message: 'not found' } })
        : route.fulfill({ json: { type: 'file', encoding: 'base64', content: Buffer.from(held.text).toString('base64'), sha: `sha-${held.commits.length}` } });
    }
    if (url === `${FORGEJO}/api/v1/repos/a/b/contents` && request.method() === 'POST') {
      if (held.refusing > 0) {
        held.refusing -= 1;
        return route.fulfill({ status: 403, json: { message: 'forbidden' } });
      }
      const body = JSON.parse(request.postData());
      held.commits.push(body);
      held.text = Buffer.from(body.files[0].content, 'base64').toString();
      return route.fulfill({ status: 201, json: {} });
    }
    return route.fulfill({ status: 404, json: { message: 'not found' } });
  });
  return { held, routing };
}

for (const [engineName, engine] of Object.entries(ENGINES)) {
  describe(`a post's publishing set in Sveltia, in ${engineName}`, () => {
    // Chromium alone where a test proves what a page makes of the service's answer (ADR 0014).
    const inChromium = engineName === 'chromium' ? test : () => {};
    let site;
    let page;
    let seen;
    let forgejo;
    // What the service says of each post, which a test changes as it goes.
    let posts;
    // The ID of the post the first test saves.
    let report;

    const status = () => page.locator('section.field[data-key-path="group-status"]');
    const field = () => status().locator('[data-key-path="group-status.publishedWith"]');
    const answer = () => ({ posts, others: { refusals: [], warnings: [] }, reason: null, at: '2026-12-01T12:00:00Z' });
    const notice = () => page.getByText('Entry saved.');
    const save = async () => {
      await notice().first().waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await notice().first().waitFor();
    };
    const idShown = async () => /\/entries\/([^/?#]+)/.exec(await page.evaluate(() => window.location.hash))?.[1] ?? null;
    // The file of sets is written once the post is saved, by a commit of its own.
    const committed = async (count) => {
      for (let tries = 0; forgejo.held.commits.length < count && tries < 100; tries += 1) await page.waitForTimeout(100);
      assert.equal(forgejo.held.commits.length, count);
    };

    before(async () => {
      const declared = JSON.parse(readFileSync(`${core}site-template/files/site-description.json`, 'utf8'));
      const config = cmsConfig(siteDescription(declared), PLACE);
      site = await openFieldPage({ engine, forgejo: FORGEJO, config: { ...config, backend: { ...config.backend, name: 'test-repo' } } });
      ({ page, seen } = await site.newPage({ viewport: { width: 1400, height: 1200 } }));
      forgejo = setsForgejo(page);
      await forgejo.routing;
      posts = [
        { file: 'articles/pressrelease.md', version: 'v1', status: 'draft', stillShown: false, id: 'pressrelease', type: 'article', title: 'The press release' },
        { file: 'pages/oldnewsoldnew.md', version: 'v1', status: 'live', stillShown: true, id: 'oldnewsoldnew', type: 'page', title: 'The old news', wentOut: true },
      ];
      await page.context().route('**/_konzilo/status', (route) => route.fulfill({ json: answer() }));
      await page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await page.getByText('Articles', { exact: true }).first().waitFor();
      // The service and Forgejo are asked with what Sveltia signed in with.
      await page.evaluate(() => localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}'), token: 'a-token' })));
    }, { timeout: 120_000 });

    after(() => site?.close());

    test('picks a post by title, lists it as a link to its form, takes it out, and saves the set to its own file with the post, last in the status group', async () => {
      await openNew(page, 'articles');
      await page.getByRole('textbox', { name: 'Working name', exact: true }).fill('The report');
      await page.getByRole('textbox', { name: 'Main headline', exact: true }).fill('The report');
      // Last in the status group, after the triggers, which show while the post is scheduled, and no
      // choice of translations on a site in one language.
      await page.getByRole('radio', { name: 'Scheduled' }).click();
      await field().scrollIntoViewIfNeeded();
      const order = await status().locator('[data-key-path^="group-status."]').evaluateAll((all) => all.map((one) => one.dataset.keyPath));
      assert.deepEqual(order.slice(-2), ['group-status.triggers', 'group-status.publishedWith']);
      assert.equal(await status().getByRole('checkbox', { name: 'Publish the translations together' }).count(), 0);
      await page.getByRole('radio', { name: 'Draft' }).click();

      // Only a post that has never gone out is offered, by its title and its type, once the field
      // has read which posts there are, and its picker is on.
      const pick = field().getByRole('combobox', { name: 'Add a post' });
      await field().locator('select:enabled').waitFor();
      const offered = await pick.locator('option').evaluateAll((all) => all.map((one) => one.textContent));
      assert.deepEqual(offered, ['Choose a post', 'The press release (Article)']);
      await pick.selectOption('pressrelease');
      await field().getByRole('button', { name: 'Add', exact: true }).click();
      const link = field().getByRole('link', { name: 'The press release' });
      await link.waitFor();
      assert.match(await link.getAttribute('href'), /#\/collections\/articles\/entries\/pressrelease$/);
      await save();
      report = await idShown();
      await committed(1);
      assert.deepEqual(forgejo.held.commits[0].files.map(({ path }) => path), ['publishing-sets.json'], 'no post\'s source file is written by it');
      assert.deepEqual(JSON.parse(forgejo.held.text), { sets: [{ members: [report, 'pressrelease'].sort().map((post) => ({ post })) }] });

      // Taken out, and saved: the set is no more.
      await field().getByRole('button', { name: 'Take ‘The press release’ out of the publishing set' }).click();
      await field().getByText('This post is published alone.').waitFor();
      await save();
      await committed(2);
      assert.deepEqual(JSON.parse(forgejo.held.text), { sets: [] });
    });

    test('where the set cannot be saved with the post, says so and gives the form back what it picked, so that Save tries once more', async () => {
      await openNew(page, 'articles');
      await page.getByRole('textbox', { name: 'Working name', exact: true }).fill('The appendix');
      await page.getByRole('textbox', { name: 'Main headline', exact: true }).fill('The appendix');
      await field().scrollIntoViewIfNeeded();
      const pick = field().getByRole('combobox', { name: 'Add a post' });
      await pick.waitFor();
      await pick.selectOption('pressrelease');
      await field().getByRole('button', { name: 'Add', exact: true }).click();
      await field().getByRole('link', { name: 'The press release' }).waitFor();
      const commits = forgejo.held.commits.length;
      forgejo.held.refusing = 1;
      const told = new Promise((resolve) => {
        page.once('dialog', async (dialog) => {
          const said = dialog.message();
          await dialog.accept();
          resolve(said);
        });
      });
      await save();
      assert.equal(await told, 'The post is saved, but its publishing set could not be. Save the post again to try once more.');
      const appendix = await idShown();
      await field().getByRole('link', { name: 'The press release' }).waitFor();
      await save();
      await committed(commits + 1);
      assert.deepEqual(JSON.parse(forgejo.held.text), { sets: [{ members: [appendix, 'pressrelease'].sort().map((post) => ({ post })) }] });
    });

    test('stops a save where a post picked has gone out meanwhile, naming it, and offers a post that has gone out nothing', async () => {
      await openNew(page, 'articles');
      await page.getByRole('textbox', { name: 'Working name', exact: true }).fill('The follow-up');
      await page.getByRole('textbox', { name: 'Main headline', exact: true }).fill('The follow-up');
      await field().scrollIntoViewIfNeeded();
      const pick = field().getByRole('combobox', { name: 'Add a post' });
      await pick.waitFor();
      await pick.selectOption('pressrelease');
      await field().getByRole('button', { name: 'Add', exact: true }).click();
      posts = posts.map((one) => (one.id === 'pressrelease' ? { ...one, status: 'live', wentOut: true } : one));
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      const dialog = page.getByRole('alertdialog');
      await dialog.getByText('‘The press release’ has gone out already, so it cannot be published with this post. Take it out of the publishing set.').waitFor();
      await dialog.getByRole('button', { name: 'OK' }).click();
      assert.match(await page.evaluate(() => window.location.hash), /\/new$/, 'nothing is saved');

      // A post that has gone out says on its form why it is offered nothing.
      posts = [...posts, { file: `articles/${report}.md`, version: 'v1', status: 'live', stillShown: true, id: report, type: 'article', title: 'The report', wentOut: true }];
      await page.evaluate((id) => {
        for (const one of document.querySelectorAll('section.field')) one.dataset.left = '';
        window.location.hash = `#/collections/articles/entries/${id}`;
      }, report);
      await page.locator('section.field[data-left]').first().waitFor({ state: 'detached' });
      await field().scrollIntoViewIfNeeded();
      await field().getByText('This post has gone out, so it is free of every publishing set: its later changes go out alone, and it cannot be published with other posts.').waitFor();
      assert.equal(await field().getByRole('combobox').count(), 0);
    });

    inChromium('names on the Publishing page the member that holds a held-back post, and why', async () => {
      posts = [{ file: 'articles/pressrelease.md', version: 'v1', status: 'held-back', at: null, stillShown: false, id: 'pressrelease', type: 'article', title: 'The press release', heldBy: { file: 'articles/reportreport.md', id: 'reportreport', type: 'article', title: 'The report', why: 'draft', at: null } }];
      await page.goto(`${new URL(page.url()).origin}/#/collections/articles`);
      await page.getByRole('radio', { name: 'Publishing' }).click();
      await page.getByRole('row', { name: /The press release/ }).getByText('Held back: waits for its publishing set, since ‘The report’ is still a draft.').waitFor();
    });

    test('has asked nothing outside, and broken no policy', () => {
      assert.deepEqual(seen.outside, []);
      assert.deepEqual(seen.refused, []);
      // Sveltia logs each refusal it showed, and nothing else.
      assert.deepEqual(seen.errors.map((one) => one.split('\n')[0]).map((one) => one.replace(/: ‘The press release’ has gone out already.*$/, '')), ['Error']);
    });
  });

  describe(`the choice to publish a post's translations together in Sveltia, in ${engineName}`, () => {
    let site;
    let page;
    let seen;

    before(async () => {
      const { language: _one, ...declared } = JSON.parse(readFileSync(`${core}site-template/files/site-description.json`, 'utf8'));
      declared.languages = ['sv_SE', 'en_GB'];
      declared.interfaceLanguage = 'en';
      const config = cmsConfig(siteDescription(declared), PLACE);
      site = await openFieldPage({ engine, forgejo: FORGEJO, config: { ...config, backend: { ...config.backend, name: 'test-repo' } } });
      ({ page, seen } = await site.newPage({ viewport: { width: 1600, height: 1200 } }));
      await setsForgejo(page).routing;
      await page.context().route('**/_konzilo/status', (route) => route.fulfill({ json: { posts: [], others: { refusals: [], warnings: [] }, reason: null, at: null } }));
      await page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await page.getByText('Articles', { exact: true }).first().waitFor();
      await page.evaluate(() => localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}'), token: 'a-token' })));
    }, { timeout: 120_000 });

    after(() => site?.close());

    test('shows on a site in several languages, last in the publishing set\'s group under the status, on by default, and is written to the post\'s file only while it is off', async () => {
      await openNew(page, 'articles');
      // Each language's pane, with the name and main headline each requires.
      await page.getByRole('radio', { name: 'English (UK)' }).last().click();
      await page.locator('.konzilo-body-visual .ProseMirror').nth(1).waitFor();
      for (const [at, words] of [[0, 'Rapporten'], [1, 'The report']]) {
        await page.getByRole('textbox', { name: 'Working name', exact: true }).nth(at).fill(words);
        await page.getByRole('textbox', { name: 'Main headline', exact: true }).nth(at).fill(words);
      }
      // The status is each translation's own, and the publishing set, alike in each, a group of its
      // own under it.
      const set = page.locator('section.field[data-key-path="group-set"]').first();
      const together = set.getByRole('checkbox', { name: 'Publish the translations together' });
      await page.getByRole('radio', { name: 'Scheduled' }).first().click();
      await together.scrollIntoViewIfNeeded();
      assert.equal(await together.isChecked(), true);
      const order = await set.locator('[data-key-path^="group-set."]').evaluateAll((all) => all.map((one) => one.dataset.keyPath));
      assert.deepEqual(order, ['group-set.publishedWith', 'group-set.translationsTogether']);
      const sections = await page.locator('.pane').first().locator('section.field').evaluateAll((all) => all.map((one) => one.dataset.keyPath));
      assert.equal(sections[sections.indexOf('group-status') + 1], 'group-set');
      await page.getByRole('radio', { name: 'Draft' }).first().click();
      await together.uncheck();
      assert.equal(await together.isChecked(), false);
      // The test repository keeps its files in the browser's own file system, which Playwright's
      // WebKit has not, so there the file is not read (form.test.js).
      if (engineName === 'webkit') return;
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Entry saved.').first().waitFor();
      const id = /\/entries\/([^/?#]+)/.exec(await page.evaluate(() => window.location.hash))[1];
      const text = await page.evaluate(async (name) => {
        const folder = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test')).getDirectoryHandle('articles');
        return (await (await (await folder.getDirectoryHandle('sv-SE')).getFileHandle(`${name}.md`)).getFile()).text();
      }, id);
      assert.equal(frontMatterOf(text).translationsTogether, false);
    });

    test('has asked nothing outside, and broken no policy', () => {
      assert.deepEqual(seen.outside, []);
      assert.deepEqual(seen.refused, []);
      assert.deepEqual(seen.errors, []);
    });
  });
}
