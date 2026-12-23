// A coming version that has gone out is its post (ADR 0098), in a site made from the site template
// in Compose, in Chromium, with the save that brings it into its post's own
// file held back, so that its file stands for as long as the test looks: an Editor has a coming
// version's form open when the version goes out, and the form then says that the version has gone
// out and is now the post, in the line above it, in what names its post, in how publishing stands
// and in its share links, and leads to the post's form; the service gives no one its lock, and
// tells it apart from the coming versions; and the live preview shows the post's page drawn from
// it as the post's own, with no coming version listed, and leads to the post's form. Once the
// save is let through, the post's own file holds what the version held, the version's file is
// gone, and a form of it opened before is still refused.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { DRAFT_PATH } from '../src/cms/preview/paths.js';
import { ENGINES, errorsMet, reported } from './lib/editor.js';
import { makeSite, openEditor, seeded, signIn } from './lib/site.js';

const ON_THE_PAGE = 60_000;
const STARTS_WITHIN = 240_000;
const BUILT_WITHIN = 300_000;

// Each engine's report, with a coming version of it.
const OF = Object.fromEntries(Object.keys(ENGINES).filter((name) => name === 'chromium').map((engine, at) => [engine, {
  post: `a0e00000000${at + 1}`,
  version: `c0e00000000${at + 1}`,
  slug: `the-plan-in-${engine}`,
  address: `/reports/the-plan-in-${engine}/`,
  title: `The plan in ${engine}`,
  comingTitle: `The plan in ${engine}, as agreed`,
  published: `The plan as first written, in ${engine}.`,
  coming: `The plan as agreed, in ${engine}.`,
}]));

const report = (fields, body) => `---\n${Object.entries({ date: '2026-11-01T08:00:00Z', ...fields }).map(([key, value]) => `${key}: ${key === 'date' ? value : JSON.stringify(value)}`).join('\n')}\n---\n\n${body}\n`;
const postOf = (of) => report({ title: of.title, slug: of.slug, status: 'published' }, of.published);
const versionOf = (of, status) => report({ title: of.comingTitle, slug: of.slug, status, versionOf: of.post }, of.coming);
const postFile = (of) => `reports/${of.post}.md`;
const versionFile = (of) => `reports-coming/${of.version}.md`;

describe('a coming version that has gone out, while its file still stands', () => {
  let site;
  let token;

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  const api = (path, init = {}) => get(`${site.origin.git}/api/v1/repos/${site.name}/source${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
  const until = async (what, check, within = 180_000, every = 1000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const found = await check();
      if (found) return found;
      assert.ok(Date.now() < deadline, `waited in vain for ${what}`);
      await new Promise((go) => setTimeout(go, every));
    }
  };
  // A save of an existing file, as `login` saves.
  const save = async (path, contents, login) => {
    const held = await (await api(`/contents/${path}`)).json();
    const saved = await api(`/contents/${path}?sudo=${login}`, { method: 'PUT', body: JSON.stringify({ content: Buffer.from(contents).toString('base64'), sha: held.sha, message: 'A save' }) });
    assert.ok(saved.ok, `${path}: ${saved.status} ${await saved.text()}`);
  };
  const textOf = async (path) => {
    const answer = await api(`/contents/${path}`);
    return answer.status === 200 ? Buffer.from((await answer.json()).content, 'base64').toString('utf8') : null;
  };
  const service = (path, init = {}) => get(`${site.origin.admin}${path}`, { ...init, headers: { authorization: `token ${token}` } });
  const status = async () => {
    const answer = await service('/_konzilo/status');
    return answer.status === 200 ? answer.json() : { posts: [], coming: [], wentOut: [] };
  };
  const onTheSite = async (address) => {
    const answer = await get(`${site.origin.site}${address}`);
    return answer.status === 200 ? answer.text() : '';
  };
  // What the service answers a tab that asks for a form's lock.
  const lockOf = async (form) => {
    const answer = await service(`/_konzilo/locks/${encodeURIComponent(form)}?tab=tab-of-the-suite`, { method: 'PUT' });
    return { status: answer.status, body: await answer.json() };
  };
  // Whether the version writer may write to the source, which the save that brings a coming
  // version into its post's own file is made by.
  const versionWriterMay = async (permission) => {
    const answer = await api('/collaborators/version-writer', { method: 'PUT', body: JSON.stringify({ permission }) });
    assert.equal(answer.status, 204, `the version writer's permission: ${answer.status}`);
  };

  before(async () => {
    site = await makeSite({ name: `accept-version-out-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
    token = site.state('instance-token');
    // The save is held back: the version writer may read the source, and write nothing.
    await versionWriterMay('read');
    const files = Object.values(OF).flatMap((of) => [[postFile(of), postOf(of)], [versionFile(of), versionOf(of, 'draft')]]);
    const saved = await api('/contents?sudo=ebba', { method: 'POST', body: JSON.stringify({ message: 'Add the plans and their coming versions', files: files.map(([path, contents]) => ({ operation: 'create', path, content: Buffer.from(contents).toString('base64') })) }) });
    assert.ok(saved.ok, `the save: ${saved.status} ${await saved.text()}`);
    await until('the public site built from the plans', async () => {
      const { posts, coming } = await status();
      return Object.values(OF).every((of) => posts.find((one) => one.file === postFile(of))?.status === 'live' && coming.find((one) => one.file === versionFile(of))?.status === 'draft');
    }, 600_000);
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  // Chromium alone: what the open form is told, and the lock, are the service's (ADR 0014).
  for (const engine of Object.keys(ENGINES).filter((name) => name === 'chromium')) {
    test(`its form, open as it goes out, says that it is now the post and leads to the post's form, no one gets its lock, and the live preview shows the post's page as the post's own, in ${engine}`, { timeout: 900_000 }, async () => {
      const of = OF[engine];
      const form = `reports-coming/${of.version}`;
      const postForm = `#/collections/reports/entries/${of.post}`;
      const session = await openEditor(engine, site);
      try {
        await signIn(session, site, seeded(site, 'ebba'));
        const { page } = session;
        // The form's draft, as its pane sends it to the live preview, which answers once it shows
        // it, the first time after the preview has started. The preview reads a coming version's
        // draft as standing over its file as that was saved when it first read it, so the form is
        // open as the version goes out once the preview has its draft: one the pane sends a moment
        // after the save stands over what the save wrote.
        const taken = page.waitForResponse((answer) => answer.request().method() === 'POST' && new URL(answer.url()).pathname === DRAFT_PATH && answer.request().postDataJSON()?.path === versionFile(of), { timeout: STARTS_WITHIN + ON_THE_PAGE });
        await page.goto(`${site.origin.admin}/#/collections/reports-coming/entries/${of.version}`);
        await page.getByText(`This is a coming version of ‘${of.title}’.`).waitFor({ timeout: ON_THE_PAGE });
        await page.getByText('Visitors read the post as it is published until this version goes out.').waitFor();
        await page.getByRole('button', { name: 'Make a share link' }).waitFor({ timeout: ON_THE_PAGE });
        assert.equal((await taken).status(), 200, 'the live preview has the form\'s draft');

        // It goes out: saved as published, and built, while the form is open.
        await save(versionFile(of), versionOf(of, 'published'), 'anna');
        await until('the coming version on the public site', async () => (await onTheSite(of.address)).includes(of.coming), BUILT_WITHIN);
        assert.equal((await api(`/contents/${versionFile(of)}`)).status, 200, 'its file still stands, since the save is held back');

        // The open form is told: the line above it, what names its post, how publishing stands
        // and its share links, each say that it is the post now.
        const line = page.locator('.konzilo-lock-line');
        await line.getByText('This coming version has gone out and is now the post. You can read it here, but not change or delete it.').waitFor({ timeout: ON_THE_PAGE });
        const lead = line.getByRole('link', { name: 'Open the post' });
        assert.equal(await lead.getAttribute('href'), postForm);
        assert.equal(await line.getByRole('button', { name: 'Back to the list' }).count(), 0);
        const notice = page.locator('.konzilo-version-of');
        await notice.getByText(`This coming version has gone out and is now the post ‘${of.title}’.`).waitFor({ timeout: ON_THE_PAGE });
        assert.equal(await notice.getByRole('link', { name: of.title }).getAttribute('href'), postForm);
        assert.equal(await page.getByText('Visitors read the post as it is published until this version goes out.').count(), 0);
        await page.getByText('Has gone out and is now the post.', { exact: true }).waitFor({ timeout: ON_THE_PAGE });
        await page.getByText('This coming version has gone out, so it is shared by its post’s address on the site.').waitFor({ timeout: ON_THE_PAGE });
        assert.equal(await page.getByRole('button', { name: 'Make a share link' }).count(), 0);

        // The service gives no one its lock, and tells it apart from the coming versions.
        assert.deepEqual(await lockOf(form), { status: 403, body: { wentOut: { post: `reports/${of.post}` } } });
        const stands = await status();
        assert.deepEqual(stands.wentOut.filter(({ file }) => file === versionFile(of)), [{ file: versionFile(of), status: 'went-out', post: postFile(of) }]);
        assert.equal(stands.coming.some(({ file }) => file === versionFile(of)), false);

        // The live preview: the post's page, drawn from what has gone out, is the post's own. No
        // coming version is listed, and the way to edit the page leads to the post's form.
        const tab = await session.context.newPage();
        session.watch(tab);
        await tab.goto(`${site.origin.preview}${of.address}`);
        await tab.getByRole('heading', { level: 1, name: of.comingTitle, exact: true }).waitFor({ timeout: STARTS_WITHIN });
        const toolbar = tab.getByRole('region', { name: 'Live preview' });
        await toolbar.waitFor({ timeout: ON_THE_PAGE });
        assert.match((await toolbar.locator('.says').textContent()).trim(), /^Published/);
        assert.equal(await toolbar.getByRole('list', { name: 'Coming versions:' }).count(), 0);
        assert.equal(await toolbar.getByRole('link', { name: 'Edit this page' }).getAttribute('href'), `${site.origin.admin}/${postForm}`);
        await tab.close();

        // The form opened anew is refused the same way, and its link opens the post's form.
        await page.reload();
        await line.getByText('This coming version has gone out and is now the post. You can read it here, but not change or delete it.').waitFor({ timeout: ON_THE_PAGE });
        await line.getByRole('link', { name: 'Open the post' }).click();
        await page.waitForFunction((hash) => window.location.hash === hash, postForm, { timeout: ON_THE_PAGE });
        await page.locator('[data-key-path="group-status.status"]').getByRole('group', { name: 'Status' }).getByText('Published', { exact: true }).waitFor({ timeout: ON_THE_PAGE });

        // The service refuses the form its lock each time it opens, and the preview's tab is told to
        // wait, with a notice that loads itself again, where the preview was still starting.
        const [refused, starting] = [`403 ${site.origin.admin}/_konzilo/locks/reports-coming%2F${of.version}`, `503 ${site.origin.preview}${of.address}`];
        assert.deepEqual(errorsMet(session.seen).filter((one) => one !== starting), [refused, refused]);
        assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
      } finally {
        await session.browser.close();
      }
    });
  }

  test('once the save is let through, each post\'s own file holds what its coming version held, the version\'s file is gone, and a form of it opened before is still refused', { timeout: 900_000 }, async () => {
    await versionWriterMay('write');
    // A save of anything, whose build makes the save that the builds before could not.
    const made = await api('/contents/reports/a0e0000000ff.md?sudo=anna', { method: 'POST', body: JSON.stringify({ content: Buffer.from(report({ title: 'Something else', slug: 'something-else', status: 'draft' }, 'Words.')).toString('base64'), message: 'A save' }) });
    assert.equal(made.status, 201);
    for (const of of Object.values(OF)) {
      await until(`the save that removes ${versionFile(of)}`, async () => (await api(`/contents/${versionFile(of)}`)).status === 404, BUILT_WITHIN, 2000);
      const own = await textOf(postFile(of));
      assert.ok(own.includes(of.coming), own);
      assert.match(own, /^status: "?published"?$/m);
      assert.doesNotMatch(own, /^versionOf:/m);
    }
    const head = (await (await api('/branches/main')).json()).commit.id;
    await until('the build of that save', () => {
      try {
        return JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json')).source === head;
      } catch {
        return false;
      }
    }, BUILT_WITHIN, 2000);
    for (const of of Object.values(OF)) {
      assert.ok((await onTheSite(of.address)).includes(of.coming), 'the public page is as it was');
      assert.deepEqual(await lockOf(`reports-coming/${of.version}`), { status: 403, body: { wentOut: { post: `reports/${of.post}` } } });
      assert.equal((await lockOf(`reports/${of.post}`)).status, 200, 'the post\'s own form is anyone\'s to change');
    }
    assert.deepEqual((await status()).wentOut, [], 'no file of one that has gone out stands');
  });
});
