// How a post stands in its form (ADR 0098), in a site in Compose, in Chromium, as an Editor: a
// draft's form has the three choices of status, and a published post's one line that
// says so, with *New coming version* and *Unpublish* under it, and the list of its coming versions;
// a coming version begun from the post's form with unsaved changes holds them, is saved as a draft
// at its first Save and leaves both the post's file and its public page as they were, while the
// post's form opens again with what is published; the list then shows it with its status and who
// saved it, and its link opens it; one begun from another coming version holds that version's
// fields, and one begun from nothing what a new form holds; a Save stopped by a problem of the
// published post names *New coming version*, and the coming version begun from it saves as a
// draft; *Unpublish* asks first and saves nothing on no; a refusal is said as an alert, with the
// focus on the act; on yes, with a change not saved, the acts are held while it saves, the focus
// staying on the act, and then the post is a draft, its form has the three choices, which take the
// focus, a status message says so once, the change stays in the form unsaved, its page leaves the
// site at the next build, and its scheduled coming version waits for its post, which its list and
// the *Publishing* page say; and a post that went out at its moment has the line, and a change to
// it saves with no choice of status, as published; and a legal page's own form, which an Editor
// may change, has the line and neither act for her. What each engine makes of *Unpublish* pressed
// by Enter, the focus held on the act while it saves and then given to the three choices, and the
// status message said once, acceptance/post-status-form.test.js › *Unpublish, pressed by Enter and
// confirmed with a change not saved, …* proves in all three (ADR 0014).

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { frontMatterOf } from '../src/cms/groups/source.js';
import { ENGINES, errorsMet, reported } from './lib/editor.js';
import { keptSignIn, makeSite, sessionAs } from './lib/site.js';

const WITHIN = 30_000;
// A build, and the minute the service may take to start it.
const BUILT_WITHIN = 240_000;
// A body the site refuses in an article: a form.
const REFUSED = '::form{name="contact"}';
const STOPPED = 'The page has 1 problem, so the site cannot publish it, and nothing has been saved. Your text is still here. Put the problem right, or choose ‘New coming version’ to put the work away as a coming version. What to change:';
// Each engine's own posts, so that what one leaves behind is no other's: a published one, one
// that went out at its moment, and a draft; and a scheduled coming version of the published one.
const OF = Object.fromEntries(Object.keys(ENGINES).filter((name) => name === 'chromium').map((engine, index) => [engine, {
  pub: `a5020000000${index}`,
  out: `a5020000001${index}`,
  draft: `a5020000002${index}`,
  waiting: `c5020000000${index}`,
  title: `The offer in ${engine}`,
  moment: `2999-0${index + 1}-01T09:00:00Z`,
}]));

describe('how a post stands in its form, in Compose', () => {
  let site;
  let token;
  let ebba;
  // A published page an Admin chose as a legal page.
  let legalPage;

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
  const lastCommit = async (path) => (await api(`${repository()}/commits?path=${path}&limit=1`))[0];
  // The file once it holds what `holds` looks for, or as it stood when the time was up.
  const fileOnce = async (path, holds) => {
    const deadline = Date.now() + WITHIN;
    for (;;) {
      const held = await textOf(path);
      if (holds(frontMatterOf(held), held) || Date.now() > deadline) return held;
      await new Promise((go) => setTimeout(go, 500));
    }
  };
  // What the service says of a file's publish status, a post's or a coming version's, once it
  // says what `holds` looks for.
  const statusOnce = async (file, holds, within = BUILT_WITHIN) => {
    const deadline = Date.now() + within;
    for (;;) {
      const answer = await get(`${site.origin.admin}/_konzilo/status`, { headers: { authorization: `token ${token}` } });
      assert.equal(answer.status, 200);
      const { posts, coming } = await answer.json();
      const found = [...posts, ...coming].find((one) => one.file === file);
      if ((found && holds(found)) || Date.now() > deadline) return found;
      await new Promise((go) => setTimeout(go, 500));
    }
  };
  // What the public site answers at `address`, once `holds(answer status)`.
  const siteOnce = async (address, holds, within = BUILT_WITHIN) => {
    const deadline = Date.now() + within;
    for (;;) {
      const answer = await get(`${site.origin.site}${address}`, { redirect: 'manual' });
      if (holds(answer.status) || Date.now() > deadline) return { status: answer.status, text: await answer.text() };
      await new Promise((go) => setTimeout(go, 1000));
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
    site = await makeSite({ name: `accept-post-status-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
    token = site.state('instance-token');
    const account = await api('/users/ebba');
    ebba = account.full_name || account.login;

    // Each engine's posts, written from a published article of the demo content: one published,
    // one scheduled for a moment long passed, which the site takes as gone out, and a draft.
    const [article] = (await api(`${repository()}/contents/articles`)).filter(({ name }) => name.endsWith('.md'));
    const file = await textOf(article.path);
    for (const [engine, { pub, out, draft, title }] of Object.entries(OF)) {
      const written = (words, slug, more) => withFields(file, { title: words, headline: words, slug, ...more });
      await saveAs('ebba', `articles/${pub}.md`, written(title, `the-offer-in-${engine}`, { status: 'published' }));
      await saveAs('ebba', `articles/${out}.md`, written(`${title}, scheduled`, `the-scheduled-offer-in-${engine}`, { status: 'scheduled', date: '2026-01-10T08:00:00Z' }));
      await saveAs('ebba', `articles/${draft}.md`, written(`${title}, a draft`, `the-draft-offer-in-${engine}`, { status: 'draft' }));
    }
    for (const { pub, out } of Object.values(OF)) {
      for (const id of [pub, out]) assert.equal((await statusOnce(`articles/${id}.md`, (one) => one.status === 'live'))?.status, 'live', `${id} is live`);
    }

    // A page an Admin chooses as a legal page.
    const [page] = (await api(`${repository()}/contents/pages`)).filter(({ name }) => name.endsWith('.md'));
    legalPage = page.name.replace(/\.md$/, '');
    const settings = await api(`${repository()}/contents/settings.json`);
    const chosen = { ...JSON.parse(Buffer.from(settings.content, 'base64').toString()), legalPages: { privacyPolicy: legalPage } };
    await api(`${repository()}/contents/settings.json?sudo=anna`, { method: 'PUT', body: JSON.stringify({ content: Buffer.from(`${JSON.stringify(chosen, null, 2)}\n`).toString('base64'), message: 'A save', sha: settings.sha }) });

    // The Editor signs in once, as she would, and every other tab of hers finds the sign-in.
    await keptSignIn(site, 'ebba');
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  // Chromium alone: its Unpublish by Enter, with its focus and its message, is proved in each
  // engine by post-status-form (ADR 0014).
  for (const engine of Object.keys(ENGINES).filter((name) => name === 'chromium')) {
    test(`a published post's form holds what is out, begins its coming versions, lists them and unpublishes the post, in ${engine}`, { timeout: 1_200_000 }, async () => {
      const { pub, out, draft, waiting, title, moment } = OF[engine];
      const pubPath = `articles/${pub}.md`;
      const session = await sessionAs(engine, site, 'ebba', { timeZone: 'UTC' });
      const { page, seen } = session;
      // A form left with changes unsaved asks first, and the test leaves it.
      page.on('dialog', (dialog) => dialog.accept());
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
        await notice().first().waitFor({ timeout: WITHIN });
      };
      // The form the editor arrives at by `act`, once the form shown before it has gone and `ready`
      // is shown, its name by default.
      const arrivedAt = async (pattern, act, ready = name()) => {
        await page.evaluate(() => {
          for (const field of document.querySelectorAll('section.field')) field.dataset.left = '';
        });
        await act();
        await page.waitForFunction((source) => new RegExp(source).test(window.location.hash), pattern.source, { timeout: WITHIN });
        await page.locator('section.field[data-left]').first().waitFor({ state: 'detached', timeout: WITHIN });
        await ready.waitFor({ timeout: WITHIN });
      };
      const go = (address, ready) => arrivedAt(new RegExp(`${address.slice(1)}$`), () => page.evaluate((to) => {
        window.location.hash = to;
      }, address), ready);
      const toPost = () => arrivedAt(new RegExp(`/collections/articles/entries/${pub}$`), () => page.getByRole('button', { name: 'Cancel Editing' }).click());
      // The acts, once the tab holds the form's lock and they are on.
      const actsOn = () => newVersion().and(page.locator(':enabled')).waitFor({ timeout: WITHIN });
      const headlineIs = (words) => page.waitForFunction((held) => [...document.querySelectorAll('input')].some((one) => one.value === held), words, { timeout: WITHIN });

      try {
        const live = await statusOnce(pubPath, (one) => one.status === 'live');
        const published = await siteOnce(live.address, (answered) => answered === 200);
        assert.match(published.text, new RegExp(title));

        // A draft's form has the select with its three choices, and no act.
        await go(`#/collections/articles/entries/${draft}`);
        const choices = status().getByRole('radiogroup', { name: 'Status' });
        for (const choice of ['Draft', 'Scheduled', 'Published']) await choices.getByRole('radio', { name: choice, exact: true }).waitFor();
        assert.equal(await status().getByRole('button').count(), 0);

        // A published post's form has the line and the two acts, and no select; its list says in
        // a line that it has no coming version.
        await go(`#/collections/articles/entries/${pub}`);
        const group = status().getByRole('group', { name: 'Status' });
        await group.getByText('Published', { exact: true }).waitFor();
        await actsOn();
        assert.deepEqual(await group.getByRole('button').evaluateAll((all) => all.map((one) => one.textContent)), ['New coming version', 'Unpublish']);
        assert.equal(await status().getByRole('radio').count(), 0);
        await list().getByText('This post has no coming version.').waitFor({ timeout: WITHIN });

        // With unsaved changes in the form, a coming version begun from the post holds them, as a
        // draft that names the post, and is saved at its first Save.
        const before = await lastCommit(pubPath);
        const coming = `${title}, as it will read`;
        await headline().fill(coming);
        await newVersion().click();
        await question().getByRole('heading', { name: `New coming version of ‘${title}’` }).waitFor();
        assert.equal(await question().getByRole('radio', { name: 'This post, as the form holds it' }).isChecked(), true);
        await arrivedAt(/\/collections\/articles-coming\/new$/, () => question().getByRole('button', { name: 'Begin', exact: true }).click());
        await page.getByText(`This is a coming version of ‘${title}’.`).waitFor({ timeout: WITHIN });
        await headlineIs(coming);
        assert.equal(await headline().inputValue(), coming);
        assert.equal(await name().inputValue(), title);
        assert.equal(await status().getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true);
        await save();
        const first = await idShown();
        assert.ok(first, 'the coming version is saved');
        const firstPath = `articles-coming/${first}.md`;
        const firstFile = frontMatterOf(await textOf(firstPath));
        assert.deepEqual([String(firstFile.versionOf), firstFile.status, firstFile.headline, firstFile.title], [pub, 'draft', coming, title]);
        // The post's file is as it was, and so is its public page, once the site has read the
        // coming version.
        assert.equal((await lastCommit(pubPath)).sha, before.sha, 'the post is not saved');
        assert.equal((await statusOnce(firstPath, (one) => one.status === 'draft'))?.status, 'draft');
        const still = await siteOnce(live.address, (answered) => answered === 200);
        assert.match(still.text, new RegExp(title));
        assert.doesNotMatch(still.text, /as it will read/);

        // The post's form, opened again from the coming version's, holds what is published, and
        // offers no draft backup; its list shows the coming version with its status and who saved
        // it, and its link opens it.
        await toPost();
        await status().getByText('Published', { exact: true }).waitFor();
        assert.equal(await headline().inputValue(), title);
        // Once the form's lock is answered, Sveltia looks for a draft backup to offer: the form
        // keeps none, so none is offered.
        await actsOn();
        assert.equal(await page.evaluate(async () => {
          const draft = globalThis.konziloForms.storeAt(document.querySelector('.konzilo-status')).current;
          return (await globalThis.konziloForms.backupOf(draft)) ?? null;
        }), null, 'the form keeps no draft backup');
        assert.equal(await page.getByRole('alertdialog', { name: 'Restore Draft' }).count(), 0);
        const row = list().locator(`li[data-version="${first}"]`);
        await row.getByRole('link', { name: `Draft: ‘${title}’`, exact: true }).waitFor({ timeout: WITHIN });
        await row.getByText(new RegExp(`^Last saved .* by ${ebba}\\.$`)).waitFor({ timeout: 60_000 });
        assert.equal(await list().getByRole('list', { name: 'Coming versions' }).count(), 1);
        await arrivedAt(new RegExp(`/collections/articles-coming/entries/${first}$`), () => row.getByRole('link').click());
        await headlineIs(coming);
        assert.equal(await headline().inputValue(), coming);
        await status().getByRole('radiogroup', { name: 'Status' }).waitFor();
        await toPost();

        // Begun from that coming version, a new one holds its fields; begun from nothing, what a
        // new form holds. Neither is saved.
        await actsOn();
        await newVersion().click();
        const from = question().getByRole('group', { name: 'Begin from' });
        await from.waitFor();
        assert.deepEqual((await from.getByRole('radio').evaluateAll((all) => all.map((one) => one.closest('label').textContent))).map((words) => words.replace(/\. Last saved .*$/, '')), ['This post, as the form holds it', `Draft: ‘${title}’`, 'Nothing, an empty form']);
        await from.getByRole('radio').nth(1).check();
        await arrivedAt(/\/collections\/articles-coming\/new$/, () => question().getByRole('button', { name: 'Begin', exact: true }).click());
        await page.getByText(`This is a coming version of ‘${title}’.`).waitFor({ timeout: WITHIN });
        await headlineIs(coming);
        assert.equal(await status().getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true);
        await toPost();
        await actsOn();
        await newVersion().click();
        await question().getByRole('radio', { name: 'Nothing, an empty form' }).check();
        await arrivedAt(/\/collections\/articles-coming\/new$/, () => question().getByRole('button', { name: 'Begin', exact: true }).click());
        await page.getByText(`This is a coming version of ‘${title}’.`).waitFor({ timeout: WITHIN });
        assert.equal(await name().inputValue(), '');
        assert.equal(await headline().inputValue(), '');
        await toPost();

        // A problem on the published post's page stops its Save, in words that name New coming
        // version, and the coming version begun from the form saves as a draft, problem and all.
        await actsOn();
        const body = fieldAt('body');
        await body.scrollIntoViewIfNeeded();
        await body.getByRole('button', { name: 'Show Markdown' }).click();
        await body.locator('.konzilo-body-source').fill(REFUSED);
        await page.locator('.konzilo-refusals-button').filter({ hasText: '1 problem on the page' }).waitFor({ timeout: WITHIN });
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        const stopped = page.getByRole('alertdialog');
        await stopped.getByText(STOPPED).waitFor({ timeout: WITHIN });
        await stopped.getByRole('button', { name: 'OK' }).click();
        assert.equal((await lastCommit(pubPath)).sha, before.sha, 'nothing is committed');
        // Sveltia logs the refusal it showed.
        assert.deepEqual(errorsMet(seen), ['Error: Block 1: this kind of post cannot hold a form; take it out, or ask the site’s developer to allow it']);
        await status().scrollIntoViewIfNeeded();
        await newVersion().click();
        await arrivedAt(/\/collections\/articles-coming\/new$/, () => question().getByRole('button', { name: 'Begin', exact: true }).click());
        await page.getByText(`This is a coming version of ‘${title}’.`).waitFor({ timeout: WITHIN });
        await headlineIs(title);
        await save();
        const second = await idShown();
        const secondFile = await textOf(`articles-coming/${second}.md`);
        assert.equal(frontMatterOf(secondFile).status, 'draft');
        assert.ok(secondFile.includes(REFUSED), 'with the body the post\'s Save was stopped for');
        await toPost();

        // Unpublish asks first, naming how many coming versions then wait: the scheduled one, and
        // no draft. On no nothing is saved.
        await saveAs('ebba', `articles-coming/${waiting}.md`, withFields(await textOf(pubPath), { versionOf: pub, title: `${title}, later`, status: 'scheduled', moment }));
        assert.equal((await statusOnce(`articles-coming/${waiting}.md`, (one) => one.status === 'scheduled'))?.status, 'scheduled');
        await list().locator(`li[data-version="${waiting}"]`).getByRole('link', { name: new RegExp(`^Scheduled: ‘${title}, later’, .*2999`) }).waitFor({ timeout: 60_000 });
        await actsOn();
        await unpublish().click();
        await question().getByRole('heading', { name: `Unpublish ‘${title}’?` }).waitFor();
        await question().getByText('The page leaves the site within about a minute, and anyone who goes to its address is then told that the page is not found. One coming version of the post then waits until the post is published again. Open share links to the post’s coming versions end, and stay ended when the post is published again. The post stays here as a draft, and can be published again.', { exact: true }).waitFor();
        assert.equal(await question().getByRole('button', { name: 'Cancel', exact: true }).evaluate((one) => one === document.activeElement), true);
        await question().getByRole('button', { name: 'Cancel', exact: true }).click();
        await question().waitFor({ state: 'detached' });
        assert.equal((await lastCommit(pubPath)).sha, before.sha, 'nothing is saved on no');
        await status().getByText('Published', { exact: true }).waitFor();

        // A refusal is said under the acts, as an alert, and the focus stands on the act refused:
        // here Forgejo refuses the commit.
        const commits = (url) => url.href === `${site.origin.git}/api/v1${repository()}/contents`;
        await page.route(commits, (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 403, json: {} }) : route.continue()));
        await unpublish().click();
        await question().getByRole('button', { name: 'Unpublish', exact: true }).click();
        await status().getByRole('alert').getByText('The post could not be unpublished just now. Nothing has been saved.').waitFor({ timeout: WITHIN });
        assert.equal(await unpublish().evaluate((one) => one === document.activeElement), true, 'the focus stands on the act refused');
        // Once the handlers still running have ended: one that ends after its route is removed may
        // find its request handled already, and throw where nothing catches it.
        await page.unrouteAll({ behavior: 'wait' });
        assert.equal((await lastCommit(pubPath)).sha, before.sha, 'nothing is saved');
        assert.deepEqual(errorsMet(seen), [`403 ${site.origin.git}/api/v1${repository()}/contents`], 'the refusal the test made');

        // On yes, with a change in the form that is not saved, the post is a draft, saved by the
        // Editor: while it saves, both acts are held and the focus stays on the act pressed; then
        // its form has the three choices, which take the focus, a status message says so once, and
        // the change stays in the form, unsaved.
        await headline().fill(`${title}, not saved`);
        // Pressed by the keyboard, which leaves the focus on the act: a click does not in Safari.
        await unpublish().focus();
        let goOn;
        const held = new Promise((go) => {
          goOn = go;
        });
        await page.route(commits, async (route) => {
          if (route.request().method() === 'POST') await held;
          return route.continue();
        });
        await page.keyboard.press('Enter');
        await question().getByText(/ The changes in this form that are not saved stay in the form, unsaved\.$/).waitFor();
        await question().getByRole('button', { name: 'Unpublish', exact: true }).click();
        await page.waitForFunction(() => document.activeElement?.dataset.act === 'unpublish' && document.activeElement.getAttribute('aria-disabled') === 'true', null, { timeout: WITHIN });
        assert.equal(await newVersion().getAttribute('aria-disabled'), 'true');
        goOn();
        await status().getByRole('radio', { name: 'Draft', exact: true }).waitFor({ timeout: 60_000 });
        await page.unrouteAll({ behavior: 'wait' });
        assert.equal(await status().getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true);
        await page.waitForFunction(() => document.activeElement?.closest('[data-key-path="group-status.status"]') && document.activeElement.getAttribute('aria-checked') === 'true', null, { timeout: WITHIN });
        await status().getByText('Unpublished. The post is now a draft.').waitFor();
        const told = page.getByRole('status').filter({ hasText: 'Unpublished. The post is now a draft.' });
        await told.waitFor();
        assert.equal(await told.count(), 1, 'said once');
        assert.equal(await status().getByRole('button').count(), 0);
        const draftFile = frontMatterOf(await fileOnce(pubPath, (fields) => fields.status === 'draft'));
        assert.deepEqual([draftFile.status, draftFile.headline], ['draft', title], 'nothing of what the form holds unsaved is saved');
        const unpublished = await lastCommit(pubPath);
        assert.notEqual(unpublished.sha, before.sha);
        assert.equal(unpublished.commit.message.trim(), `Unpublish articles “${pub}”`);
        assert.equal(await headline().inputValue(), `${title}, not saved`, 'the change not saved stays in the form');
        // Its page leaves the site at the next build, and its scheduled coming version then waits
        // for its post, which its list says.
        assert.equal((await siteOnce(live.address, (answered) => answered === 404)).status, 404);
        assert.equal((await statusOnce(`articles-coming/${waiting}.md`, (one) => one.status === 'waiting-for-post'))?.status, 'waiting-for-post');
        await list().locator(`li[data-version="${waiting}"]`).getByRole('link', { name: /^Waits for its post/ }).waitFor({ timeout: 60_000 });
        // And so does the Publishing page, in its part of the coming versions, by the post's title.
        await page.evaluate(() => {
          window.location.hash = '#/collections/articles';
        });
        await name().waitFor({ state: 'detached', timeout: WITHIN });
        await page.getByRole('radio', { name: 'Publishing' }).click({ timeout: WITHIN });
        const waits = page.getByRole('table', { name: 'Coming versions' }).locator('tr', { has: page.locator(`a[href="#/collections/articles-coming/entries/${waiting}"]`) });
        await waits.getByText(/^Waits for its post to be published, and goes out .+ at the earliest\.$/).waitFor({ timeout: 60_000 });
        assert.equal(await waits.getByRole('link').textContent(), title);

        // A post that went out at its moment, whose file still says scheduled, has the line, and
        // a change to it saves with no choice of status, as published.
        await go(`#/collections/articles/entries/${out}`);
        await status().getByRole('group', { name: 'Status' }).getByText('Published', { exact: true }).waitFor({ timeout: WITHIN });
        assert.equal(await status().getByRole('radio').count(), 0);
        await actsOn();
        assert.equal(frontMatterOf(await textOf(`articles/${out}.md`)).status, 'scheduled');
        await headline().fill(`${title}, changed`);
        await save();
        const saved = frontMatterOf(await fileOnce(`articles/${out}.md`, (fields) => fields.status === 'published'));
        assert.deepEqual([saved.status, saved.headline], ['published', `${title}, changed`]);
        await status().getByText('Published', { exact: true }).waitFor();

        // A legal page's own form is the Editor's to change, and what becomes of the page on the
        // site an Admin's alone: once the service has answered for the form's lock, the line stands
        // with neither act.
        // A page has no main headline, so its title is no working name.
        const pageTitle = page.getByRole('textbox', { name: 'Title', exact: true });
        const [shares] = await Promise.all([
          page.waitForResponse((answer) => new URL(answer.url()).pathname === '/_konzilo/shares', { timeout: WITHIN }),
          go(`#/collections/pages/entries/${legalPage}`, pageTitle),
        ]);
        await status().getByRole('group', { name: 'Status' }).getByText('Published', { exact: true }).waitFor({ timeout: WITHIN });
        await page.waitForFunction(() => document.querySelector('.konzilo-status') !== null && document.querySelector('.konzilo-status button') === null, null, { timeout: WITHIN });
        assert.equal(await pageTitle.isEditable(), true, 'the form is the Editor\'s to change');
        assert.equal(await status().getByRole('button').count(), 0);
        await status().getByText('Published', { exact: true }).waitFor();

        // The service refuses the Editor the page's share links too, since they are an Admin's.
        assert.equal(shares.status(), 403);
        assert.deepEqual(reported(seen), { outside: [], refused: [], errors: [`403 ${site.origin.admin}/_konzilo/shares?post=${legalPage}`] });
      } finally {
        await session.browser.close();
      }
    });
  }
});
