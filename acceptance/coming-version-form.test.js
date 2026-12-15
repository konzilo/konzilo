// A coming version's form (ADR 0098), in a site made from the site template in Compose, in each
// browser engine, as an Editor meets it: no collection of coming versions in the editor's
// navigation, its menu to create or its search; the form opened at its address, which says which
// post it is a coming version of; a draft saved with a problem on its page, and opened again with
// what was saved; *Published* stopped while the page has the problem, in the words of ADR 0097;
// *Scheduled* stopped at a moment another coming version of the same post has, naming the other;
// the source file a Save writes, which names its post and holds its date and its moment apart, and
// with the choice to date the post by the moment on, the choice and no date, the date's field
// taking nothing; the form and its post's form open in two tabs, each saving; the scheduled coming
// version of the core's demo content, as the seed wrote it, whose form holds its moment (ADR 0025);
// and a legal page's coming version, which an Editor opens to read alone. On the site in two
// languages the suites share, in Sveltia on its test repository, the form holds both languages,
// each with its own status: in the engines that keep the test repository's files in the browser's
// own file system, where a coming version can be put before the editor starts.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { text } from '../src/catalogues.js';
import { cmsConfig } from '../src/cms/config.js';
import { frontMatterOf } from '../src/cms/groups/source.js';
import { twoLanguages } from '../tests/lib/two-languages.js';
import { ENGINES, openEditor, seeded, signIn } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';
import { makeSite } from './lib/site.js';

const USER = 'sveltia-cms.user';
const WITHIN = 30_000;
// What the site says of a directive it does not have, which the editor's own check finds.
const PROBLEM = 'the site has no directive :::nosuch; choose one it offers, or write the colons as \\:';
const REFUSED = ['Before.', ':::nosuch', 'Text.', ':::'].join('\n\n');
const STOPPED = text('en', 'body.problemsStoppedOne', { draft: 'Draft' });
// Each engine's own coming versions, so that what one leaves behind is no other's: the one its
// form opens, and another of the same post, scheduled for a moment of its own.
const OF = Object.fromEntries(Object.keys(ENGINES).map((engine, index) => [engine, {
  version: `c0111119000${index}`,
  other: `c0111119999${index}`,
  otherTitle: `The other one, in ${engine}`,
  // The other's moment, as its file holds it and as a browser in UTC shows it.
  moment: `2999-0${index + 1}-01T09:00:00Z`,
  shown: `2999-0${index + 1}-01T09:00`,
  own: `2999-0${index + 1}-02T09:00`,
  ownMoment: `2999-0${index + 1}-02T09:00:00Z`,
}]));
const LEGAL_VERSION = 'c01111191e9a';
// The page of the core's demo content that has a scheduled coming version there (ADR 0025).
const DEMO_PAGE = 'Early lanterns and the library';

// Each group of the editor's list of collections, with the names of the collections it holds.
const groupsOf = (page) => page.getByRole('tree', { name: /^collection list$/i }).evaluate((tree) => [...tree.querySelectorAll('[role="group"]')]
  .map((group) => [document.getElementById(group.getAttribute('aria-labelledby')).textContent.trim(), [...group.querySelectorAll('[role="treeitem"]')].map((item) => item.querySelector('.row .label').textContent.trim())]));

describe('a coming version\'s form, in Compose', () => {
  let site;
  let token;
  let signedIn;
  // The published post the coming versions are of, and a page an Admin chose as a legal page.
  let post;
  let legalPage;
  // The scheduled coming version the seed made of the core's demo content: { id, moment, date },
  // as its source file holds them.
  let demo;

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  const repository = () => `/repos/${site.name}/source`;
  const api = async (path, init = {}) => {
    const answer = await get(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    const answered = await answer.text();
    return answered ? JSON.parse(answered) : null;
  };
  const textOf = async (path) => Buffer.from((await api(`${repository()}/contents/${path}`)).content, 'base64').toString();
  // A save from outside the editor, as `login`, of a file the source does not hold yet.
  const saveAs = (login, path, contents) => api(`${repository()}/contents/${path}?sudo=${login}`, { method: 'POST', body: JSON.stringify({ content: Buffer.from(contents).toString('base64'), message: 'A save' }) });
  const lastCommit = async (path) => (await api(`${repository()}/commits?path=${path}&limit=1`))[0].sha;
  // The file once it holds what `holds` looks for, or as it stood when the time was up.
  const fileOnce = async (path, holds) => {
    const deadline = Date.now() + WITHIN;
    for (;;) {
      const held = await textOf(path);
      if (holds(frontMatterOf(held), held) || Date.now() > deadline) return held;
      await new Promise((go) => setTimeout(go, 500));
    }
  };
  // How the service says publishing stands, once it says what `holds` looks for of a file.
  const statusOnce = async (file, holds, within = 180_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const answer = await get(`${site.origin.admin}/_konzilo/status`, { headers: { authorization: `token ${token}` } });
      assert.equal(answer.status, 200);
      const found = (await answer.json()).posts.find((one) => one.file === file);
      if ((found && holds(found)) || Date.now() > deadline) return found;
      await new Promise((go) => setTimeout(go, 500));
    }
  };
  // A source file with other front matter: each key of `fields` set, a key given undefined gone.
  const withFields = (file, fields, body) => {
    const [, head, rest] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(file);
    const kept = head.split('\n').filter((line) => !Object.keys(fields).some((key) => line.startsWith(`${key}:`)));
    const added = Object.entries(fields).filter(([, value]) => value !== undefined).map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
    return `---\n${[...added, ...kept].join('\n')}\n---\n${body ?? rest}`;
  };

  before(async () => {
    site = await makeSite({ name: `accept-coming-form-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
    token = site.state('instance-token');

    // A published article of the demo content, as the site has it, with its date.
    const [article] = (await api(`${repository()}/contents/articles`)).filter(({ name }) => name.endsWith('.md'));
    const live = await statusOnce(article.path, (one) => one.status === 'live' && one.date);
    assert.equal(live?.status, 'live', 'the demo article is live');
    const file = await textOf(article.path);
    post = { id: article.name.replace(/\.md$/, ''), path: article.path, title: live.title, date: live.date, file };

    // Each engine's coming versions of it: a draft with a problem on its page and no date, and
    // another, scheduled for a moment far ahead.
    for (const [engine, { version, other, otherTitle, moment }] of Object.entries(OF)) {
      await saveAs('ebba', `articles-coming/${version}.md`, withFields(file, { versionOf: post.id, title: `Coming in ${engine}`, status: 'draft', date: undefined }, `\n${REFUSED}\n`));
      await saveAs('ebba', `articles-coming/${other}.md`, withFields(file, { versionOf: post.id, title: otherTitle, status: 'scheduled', moment, date: undefined }));
    }

    // The demo content's own coming versions of two pages, as the seed wrote them, of which one is
    // scheduled, for a moment thirty days after the seeding.
    for (const { name, path } of await api(`${repository()}/contents/pages-coming`)) {
      const fields = frontMatterOf(await textOf(path));
      if (fields.status === 'scheduled') demo = { id: name.replace(/\.md$/, ''), title: fields.title, moment: new Date(fields.moment).toISOString(), date: new Date(fields.date).toISOString() };
    }
    assert.equal(demo?.title, DEMO_PAGE, 'the demo content holds a scheduled coming version of the page');
    assert.ok(new Date(demo.moment).getTime() > Date.now() + 29 * 86_400_000, `${demo.moment} is a month ahead`);

    // A page an Admin chooses as a legal page, and an Admin's coming version of it.
    const [page] = (await api(`${repository()}/contents/pages`)).filter(({ name }) => name.endsWith('.md'));
    legalPage = page.name.replace(/\.md$/, '');
    const held = await get(`${site.origin.git}/api/v1${repository()}/contents/settings.json`, { headers: { authorization: `token ${token}` } });
    const settings = held.status === 200 ? await held.json() : null;
    const chosen = { ...(settings ? JSON.parse(Buffer.from(settings.content, 'base64').toString()) : {}), legalPages: { privacyPolicy: legalPage } };
    await api(`${repository()}/contents/settings.json?sudo=anna`, { method: settings ? 'PUT' : 'POST', body: JSON.stringify({ content: Buffer.from(`${JSON.stringify(chosen, null, 2)}\n`).toString('base64'), message: 'A save', ...(settings ? { sha: settings.sha } : {}) }) });
    await saveAs('anna', `pages-coming/${LEGAL_VERSION}.md`, withFields(await textOf(page.path), { versionOf: legalPage, title: 'The policy, as it will read', status: 'draft' }));

    // The Editor signs in once, as she would, and every other tab of hers finds the sign-in.
    const session = await openEditor('chromium', site);
    try {
      await signIn(session, site, seeded(site, 'ebba'));
      await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      signedIn = await session.page.evaluate((key) => localStorage.getItem(key), USER);
    } finally {
      await session.browser.close();
    }
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  for (const engine of Object.keys(ENGINES)) {
    test(`opens at its address, saves and is stopped as its status asks, and writes its date and its moment apart, in ${engine}`, { timeout: 600_000 }, async () => {
      const { version, other, otherTitle, shown, own, ownMoment } = OF[engine];
      const path = `articles-coming/${version}.md`;
      // A browser in UTC, so that a moment typed is the moment written.
      const session = await openEditor(engine, site, { timeZone: 'UTC' });
      const { page, seen } = session;
      // A form left with changes unsaved asks first, and the test leaves it.
      page.on('dialog', (dialog) => dialog.accept());
      const go = (to, hash) => to.evaluate((address) => {
        window.location.hash = address;
      }, hash);
      const name = (of) => of.getByRole('textbox', { name: 'Working name', exact: true });
      const status = page.locator('section.field[data-key-path="group-status"]');
      const moment = status.locator('[data-key-path="group-status.moment"] input[type="datetime-local"]');
      const date = status.locator('[data-key-path="group-status.date"] input[type="datetime-local"]');
      const choice = status.getByRole('checkbox', { name: 'Date the post by the moment this version goes out' });
      const count = page.locator('.konzilo-refusals-button');
      const save = (of = page) => of.getByRole('button', { name: 'Save', exact: true });
      const dialog = page.getByRole('alertdialog');
      const lockLine = (of) => of.locator('.konzilo-lock-line');
      // A Save that is stopped: what the dialog says, and that nothing was committed.
      const isStopped = async (...words) => {
        const before = await lastCommit(path);
        await save().click();
        for (const one of words) await dialog.getByText(one).first().waitFor({ timeout: WITHIN });
        assert.equal(await dialog.getByText('Please try again later').count(), 0);
        await dialog.getByRole('button', { name: 'OK' }).click();
        assert.equal(await lastCommit(path), before, 'nothing is committed');
      };
      // Sveltia puts a long form's fields on the page only as a person scrolls near them, so this
      // turns the wheel over the form until the field at `key` is there, and brings it into view.
      const bringNear = async (key) => {
        const wanted = page.locator(`section.field[data-key-path="${key}"]`);
        const box = await page.locator('section.field[data-key-path="group-name"]').boundingBox();
        await page.mouse.move(box.x + box.width / 2, Math.min(Math.max(box.y + 5, 10), page.viewportSize().height - 10));
        for (let tries = 0; await wanted.count() === 0 && tries < 40; tries += 1) {
          await page.mouse.wheel(0, 600);
          await page.waitForTimeout(250);
        }
        await wanted.scrollIntoViewIfNeeded();
      };
      // The form once it stands still under the pointer: its field that reads the publishing set
      // has read.
      const settled = () => status.locator('.konzilo-published-with:not([aria-busy])').waitFor({ timeout: WITHIN });

      try {
        await page.evaluate(([key, user]) => localStorage.setItem(key, user), [USER, signedIn]);
        await page.reload();
        await page.getByText('Articles').first().waitFor({ timeout: 60_000 });

        // The navigation shows no collection of coming versions: neither the list, nor the menu to
        // create, nor the search, which finds the post and not its coming version.
        const listed = (await groupsOf(page)).flatMap(([, collections]) => collections);
        assert.ok(listed.includes('Articles'));
        assert.deepEqual(listed.filter((one) => /coming version/i.test(one)), []);
        await page.getByRole('button', { name: 'Create Entry or Assets' }).click();
        // Each by its collection's singular label, as Sveltia sets it in a phrase.
        await page.getByRole('menuitem', { name: /^article$/i }).waitFor({ timeout: WITHIN });
        const offered = (await page.getByRole('menuitem').allInnerTexts()).map((one) => one.trim().toLowerCase());
        assert.ok(offered.includes('article'), offered.join(', '));
        assert.deepEqual(offered.filter((one) => /coming version/i.test(one)), []);
        await page.keyboard.press('Escape');
        await go(page, `#/search/${encodeURIComponent(`Coming in ${engine}`)}`);
        await page.getByText('No entries found.').waitFor({ timeout: WITHIN });
        await go(page, `#/search/${encodeURIComponent(post.title)}`);
        await page.getByText('Search Results', { exact: true }).waitFor({ timeout: WITHIN });
        await page.getByText(post.title, { exact: true }).first().waitFor({ timeout: WITHIN });
        assert.equal(await page.getByText('No entries found.').count(), 0);
        // The other coming version holds the post's own words, and is not found by them.
        assert.equal(await page.getByText(otherTitle, { exact: true }).count(), 0);

        // The form, at its address: it says which post it is a coming version of, by a link to the
        // post's form, is a draft, and holds the date the post has on the site.
        await go(page, `#/collections/articles-coming/entries/${version}`);
        await name(page).waitFor({ timeout: WITHIN });
        const notice = page.locator('.konzilo-version-of');
        await notice.getByText(`This is a coming version of ‘${post.title}’.`).waitFor({ timeout: WITHIN });
        await notice.getByText('Visitors read the post as it is published until this version goes out.').waitFor();
        assert.equal(await notice.getByRole('link', { name: post.title }).getAttribute('href'), `#/collections/articles/entries/${post.id}`);
        assert.equal(await page.getByRole('radio', { name: 'Draft' }).isChecked(), true);
        assert.equal(await moment.count(), 0, 'no moment while it is a draft');
        // The field as it stands at each look, since Sveltia may draw the form anew meanwhile.
        await page.waitForFunction(() => (document.querySelector('[data-key-path="group-status.date"] input[type="datetime-local"]')?.value ?? '') !== '', null, { timeout: WITHIN });
        assert.ok((await date.inputValue()).startsWith(post.date.slice(0, 16)), `${await date.inputValue()} is ${post.date}`);
        await count.filter({ hasText: '1 problem on the page' }).waitFor({ timeout: WITHIN });

        // A draft saves, with the problem on its page, and names its post in its file.
        await settled();
        await name(page).fill(`Coming in ${engine}, saved`);
        await save().click();
        const draft = frontMatterOf(await fileOnce(path, (fields) => fields.title === `Coming in ${engine}, saved`));
        assert.equal(draft.title, `Coming in ${engine}, saved`);
        assert.equal(draft.versionOf, post.id);
        assert.equal(draft.status, 'draft');
        assert.equal(new Date(draft.date).toISOString(), new Date(post.date).toISOString(), 'the date the post has on the site');
        assert.equal(draft.moment, undefined);
        assert.match(draft.body, /^:::nosuch$/m);

        // Opened again, it holds what was saved.
        await go(page, '#/collections/articles');
        await name(page).waitFor({ state: 'detached', timeout: WITHIN });
        await go(page, `#/collections/articles-coming/entries/${version}`);
        await page.waitForFunction((words) => [...document.querySelectorAll('input')].some((input) => input.value === words), `Coming in ${engine}, saved`, { timeout: WITHIN });
        await notice.getByText(`This is a coming version of ‘${post.title}’.`).waitFor({ timeout: WITHIN });
        await count.filter({ hasText: '1 problem on the page' }).waitFor({ timeout: WITHIN });
        await settled();

        // Published, it is stopped while its page has the problem, in the words of ADR 0097.
        await page.getByRole('radio', { name: 'Published' }).click();
        await isStopped(STOPPED, `Block 2: ${PROBLEM}`);

        // With the problem put right, Scheduled shows the moment, apart from the date, and is
        // stopped at a moment another coming version of the same post has, naming the other.
        await bringNear('body');
        const field = page.locator('.konzilo-body').first();
        await field.getByRole('button', { name: 'Show Markdown' }).click();
        await field.locator('.konzilo-body-source').fill('Now it is right.');
        await count.waitFor({ state: 'hidden', timeout: WITHIN });
        await status.scrollIntoViewIfNeeded();
        await settled();
        await page.getByRole('radio', { name: 'Scheduled' }).click();
        await moment.fill(shown);
        await isStopped(`‘${otherTitle}’, another coming version of this post, is scheduled for the same moment, and only one of them can replace the post then. Change the moment of one of them.`);
        assert.ok((await textOf(`articles-coming/${other}.md`)).length > 0);

        // At a moment of its own it saves, and its file holds its date and its moment apart.
        await moment.fill(own);
        await save().click();
        const scheduled = frontMatterOf(await fileOnce(path, (fields) => fields.status === 'scheduled'));
        assert.equal(scheduled.versionOf, post.id);
        assert.equal(new Date(scheduled.moment).toISOString(), new Date(ownMoment).toISOString());
        assert.equal(new Date(scheduled.date).toISOString(), new Date(post.date).toISOString());
        assert.equal(scheduled.dateByMoment, undefined);

        // With the choice to date the post by the moment on, the date's field takes nothing and
        // says so, and the file holds the choice and no date.
        await choice.check();
        await status.getByText('The date is set when this version goes out.').waitFor();
        assert.equal(await date.inputValue(), '');
        assert.equal(await date.isEditable(), false);
        await save().click();
        const byMoment = frontMatterOf(await fileOnce(path, (fields) => fields.dateByMoment === true));
        assert.equal(byMoment.dateByMoment, true);
        assert.equal(byMoment.date, undefined);
        assert.equal(new Date(byMoment.moment).toISOString(), new Date(ownMoment).toISOString());

        // Its post's form in a second tab, while this one stays open: each holds a lock of its
        // own, and each saves.
        const second = await session.context.newPage();
        session.watch(second);
        second.on('dialog', (asked) => asked.accept());
        try {
          await second.goto(`${site.origin.admin}/#/collections/articles/entries/${post.id}`);
          await name(second).waitFor({ timeout: 60_000 });
          await second.locator('section.field[data-key-path="group-status"] .konzilo-published-with:not([aria-busy]), section.field[data-key-path="group-status"] [data-free]').first().waitFor({ timeout: WITHIN });
          assert.equal(await second.getByRole('dialog', { name: 'This form is open in another tab' }).count(), 0);
          assert.equal(await lockLine(second).count(), 0);
          assert.equal(await lockLine(page).count(), 0);
          assert.equal(await name(second).isEditable(), true);
          assert.equal(await name(page).isEditable(), true);
          const breadcrumb = second.locator('[data-key-path="group-name.breadcrumb"] input').first();
          await breadcrumb.fill(`Saved beside its coming version, in ${engine}`);
          await save(second).click();
          const posts = frontMatterOf(await fileOnce(post.path, (fields) => fields.breadcrumb === `Saved beside its coming version, in ${engine}`));
          assert.equal(posts.breadcrumb, `Saved beside its coming version, in ${engine}`);
          assert.equal(posts.versionOf, undefined);
          await name(page).fill(`Coming in ${engine}, saved beside its post`);
          await save().click();
          const beside = frontMatterOf(await fileOnce(path, (fields) => fields.title === `Coming in ${engine}, saved beside its post`));
          assert.equal(beside.title, `Coming in ${engine}, saved beside its post`);
          assert.equal(beside.versionOf, post.id);
          await go(second, '#/collections/articles');
          await name(second).waitFor({ state: 'detached', timeout: WITHIN });
        } finally {
          await second.close();
        }

        // The scheduled coming version of the demo content, which the seed wrote and no form has
        // saved: its form says which page it is of, is scheduled, and holds its moment, apart from
        // the page's date.
        await go(page, `#/collections/pages-coming/entries/${demo.id}`);
        await notice.getByText(`This is a coming version of ‘${DEMO_PAGE}’.`).waitFor({ timeout: WITHIN });
        // The field as it stands at each look, since Sveltia may draw the form anew meanwhile.
        await page.waitForFunction((held) => document.querySelector('[data-key-path="group-status.moment"] input[type="datetime-local"]')?.value === held, demo.moment.slice(0, 16), { timeout: WITHIN }).catch(() => {});
        assert.equal(await moment.inputValue(), demo.moment.slice(0, 16), 'the moment its file holds, thirty days after the seeding');
        assert.equal(await page.getByRole('radio', { name: 'Scheduled' }).isChecked(), true);
        assert.equal(await date.inputValue(), demo.date.slice(0, 16), 'the date the page keeps');
        assert.equal(await choice.isChecked(), false);
        // A page's first field is its title.
        const title = page.locator('section.field[data-key-path="group-name"] input').first();
        assert.equal(await title.inputValue(), DEMO_PAGE);
        assert.equal(await title.isEditable(), true, 'an Editor\'s to change');
        await go(page, '#/collections/pages');
        await title.waitFor({ state: 'detached', timeout: WITHIN });

        // A legal page's coming version opens to read alone for an Editor, with no Save.
        await go(page, `#/collections/pages-coming/entries/${LEGAL_VERSION}`);
        const line = lockLine(page).filter({ hasText: 'This form is for Admins.' });
        await line.waitFor({ timeout: WITHIN });
        assert.equal(await line.getByRole('button', { name: 'Take over' }).count(), 0);
        assert.equal(await save().count(), 0);
        assert.equal(await page.locator('.konzilo-version-of').getByRole('link').getAttribute('href'), `#/collections/pages/entries/${legalPage}`);
        assert.equal(await page.locator('section.field[data-key-path="group-name"] input').first().isEditable(), false, 'every field inert');

        assert.deepEqual(seen.outside, []);
        assert.deepEqual(seen.refused, []);
      } finally {
        await session.browser.close();
      }
    });
  }
});

// The site in two languages the suites share, in Sveltia on its test repository, which keeps its
// files in the browser's own file system in Chromium and in Firefox: a coming version is put there
// in both languages before the editor starts. Playwright's WebKit keeps the test repository in
// memory alone, where nothing can be put before it starts, so it is left out.
for (const [engineName, engine] of Object.entries(ENGINES).filter(([name]) => name !== 'webkit')) {
  describe(`a coming version's form on a site in two languages, in ${engineName}`, () => {
    let site;
    let page;
    let seen;
    const ID = 'c0111119abcd';
    const pane = (locale) => page.locator(`.pane[data-locale="${locale}"]`);
    const status = (locale) => pane(locale).locator('section.field[data-key-path="group-status"]');
    const fileAt = (path) => page.evaluate(async (parts) => {
      let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test');
      for (const name of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(name);
      return (await (await folder.getFileHandle(parts.at(-1))).getFile()).text();
    }, path.split('/'));
    const version = (title, fields) => `---\nversionOf: aaaaaaaaaaaa\ntitle: ${title}\nheadline: ${title}\nslug: the-offer\n${fields}\n---\nText.\n`;

    before(async () => {
      const config = cmsConfig(twoLanguages(), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
      site = await openFieldPage({ engine, config: { ...config, backend: { name: 'test-repo' } } });
      ({ page, seen } = await site.newPage({ timeZone: 'UTC', viewport: { width: 1600, height: 1200 } }));
      await page.evaluate(async (files) => {
        const top = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test', { create: true });
        for (const [path, held] of Object.entries(files)) {
          const parts = path.split('/');
          let folder = top;
          for (const name of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(name, { create: true });
          const writable = await (await folder.getFileHandle(parts.at(-1), { create: true })).createWritable();
          await writable.write(held);
          await writable.close();
        }
      }, {
        [`articles-coming/en-GB/${ID}.md`]: version('The offer, opened', 'status: scheduled\nmoment: 2999-01-01T09:00:00Z\ndate: 2026-10-01T08:00:00Z'),
        [`articles-coming/sv-SE/${ID}.md`]: version('Erbjudandet, öppnat', 'status: draft\ndate: 2026-10-02T08:00:00Z'),
      });
      await page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await page.getByText('Articles', { exact: true }).first().waitFor();
    }, { timeout: 120_000 });

    after(() => site?.close());

    test('holds both languages side by side, each with its own status, moment and date, and saves each to its own file', async () => {
      await page.evaluate((id) => {
        window.location.hash = `#/collections/articles-coming/entries/${id}`;
      }, ID);
      await status('en-GB').waitFor({ timeout: WITHIN });
      // The second pane shows the other language once it is chosen there.
      await page.getByRole('radio', { name: /Swedish/ }).last().click();
      await status('sv-SE').waitFor({ timeout: WITHIN });
      const checked = (locale, name) => status(locale).getByRole('radio', { name, exact: true }).isChecked();
      const momentOf = (locale) => status(locale).locator('[data-key-path="group-status.moment"] input[type="datetime-local"]');
      const dateOf = (locale) => status(locale).locator('[data-key-path="group-status.date"] input[type="datetime-local"]');
      assert.deepEqual([await checked('en-GB', 'Scheduled'), await checked('sv-SE', 'Draft')], [true, true]);
      assert.equal(await momentOf('en-GB').inputValue(), '2999-01-01T09:00');
      assert.equal(await momentOf('sv-SE').count(), 0, 'no moment in the language that is a draft');
      assert.deepEqual([await dateOf('en-GB').inputValue(), await dateOf('sv-SE').inputValue()], ['2026-10-01T08:00', '2026-10-02T08:00']);
      // What says it is a coming version stands in each language's pane.
      for (const locale of ['en-GB', 'sv-SE']) await pane(locale).locator('.konzilo-version-of').waitFor();

      // The Swedish is scheduled for a moment of its own, and dated by it; the English stays.
      await status('sv-SE').getByRole('radio', { name: 'Scheduled', exact: true }).click();
      await momentOf('sv-SE').fill('2999-02-01T09:00');
      await status('sv-SE').getByRole('checkbox', { name: 'Date the post by the moment this version goes out' }).check();
      assert.equal(await dateOf('sv-SE').inputValue(), '');
      assert.equal(await dateOf('en-GB').inputValue(), '2026-10-01T08:00');
      assert.equal(await status('en-GB').getByRole('checkbox', { name: 'Date the post by the moment this version goes out' }).isChecked(), false);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Entry saved.').first().waitFor();
      const english = frontMatterOf(await fileAt(`articles-coming/en-GB/${ID}.md`));
      const swedish = frontMatterOf(await fileAt(`articles-coming/sv-SE/${ID}.md`));
      assert.deepEqual([english.versionOf, swedish.versionOf], ['aaaaaaaaaaaa', 'aaaaaaaaaaaa']);
      assert.deepEqual([english.status, swedish.status], ['scheduled', 'scheduled']);
      assert.deepEqual([new Date(english.moment).toISOString(), new Date(swedish.moment).toISOString()], ['2999-01-01T09:00:00.000Z', '2999-02-01T09:00:00.000Z']);
      assert.equal(new Date(english.date).toISOString(), '2026-10-01T08:00:00.000Z');
      assert.deepEqual([english.dateByMoment, swedish.dateByMoment, swedish.date], [undefined, true, undefined]);
      assert.deepEqual(seen.outside, []);
      assert.deepEqual(seen.refused, []);
    });
  });
}
