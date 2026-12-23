// A share link of a coming version (ADR 0032, ADR 0098), in a site made from the site template in
// Compose: an Admin makes an open link in a coming version's form, whose field says what such a
// link shows, and the *Share links* page names it as a coming version of its post; the service
// refuses a link for the published post itself, whose form says that it is shared by its address.
// A browser with no session, in Chromium, follows the link and reads the coming
// version at its post's address, with the document the version alone names, which no public
// address answers, while the public page shows the post as it is published. A save of the coming
// version is shown at the link after the next build. A link of another coming version ends when
// its post is unpublished, by *Unpublish* in the post's form, whose list then goes on naming the
// coming version. And once the first coming version has gone out, its link answers that
// what was shared is published, leading to the post's public address, both while its file still
// stands and once the save that brings it into its post's file has removed it. Neither the web
// server's log nor the service's holds the link's secret or the coming version.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { ENGINES, reported } from './lib/editor.js';
import { makeSite, openEditor, signIn } from './lib/site.js';

// A share's build is a whole build of the site, which takes a while on a busy machine.
const BUILT_WITHIN = 300_000;

const POST = 'reports/a0c000000001.md';
const VERSION_ID = 'c0c000000001';
const VERSION = `reports-coming/${VERSION_ID}.md`;
const ADDRESS = '/reports/the-annual-report/';
const TITLE = 'The annual report';
const COMING_TITLE = 'The annual report, as it will read';
const PUBLISHED_WORDS = 'The year in figures.';
const COMING_WORDS = 'The year as it will read.';
const REVISED_WORDS = 'The year as it will read, once revised.';
// Another report, whose coming version's link ends when the report is unpublished.
const OTHER = 'reports/a0c000000002.md';
const OTHER_VERSION_ID = 'c0c000000002';
const OTHER_VERSION = `reports-coming/${OTHER_VERSION_ID}.md`;

const PUBLISHED_PDF = Buffer.from('%PDF-1.7\n% the published report\'s document\n%%EOF\n');
const COMING_PDF = Buffer.from('%PDF-1.7\n% the coming version\'s document\n%%EOF\n');

const report = (fields, body) => `---\n${Object.entries({ date: '2026-11-01T08:00:00Z', ...fields }).map(([key, value]) => `${key}: ${key === 'date' ? value : JSON.stringify(value)}`).join('\n')}\n---\n\n${body}\n`;
const published = (body = PUBLISHED_WORDS) => report({ title: TITLE, slug: 'the-annual-report', status: 'published', documents: ['d0c0000000a1'] }, body);
const coming = (status, body) => report({ title: COMING_TITLE, slug: 'the-annual-report', status, versionOf: 'a0c000000001', documents: ['d0c0000000a2'] }, body);
const other = (status) => report({ title: 'The interim report', slug: 'the-interim-report', status }, 'The first half.');

describe('a share link of a coming version', () => {
  let site;
  let token;
  let editor;
  let link;
  // Each engine's browser with no session, its context and its page, open at the shared version.
  const strangers = new Map();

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
  // A save of an existing file, as anna saves.
  const save = async (path, contents) => {
    const held = await (await api(`/contents/${path}`)).json();
    const saved = await api(`/contents/${path}?sudo=anna`, { method: 'PUT', body: JSON.stringify({ content: Buffer.from(contents).toString('base64'), sha: held.sha, message: 'A save' }) });
    assert.ok(saved.ok, `${path}: ${saved.status} ${await saved.text()}`);
  };
  const service = (path, init = {}) => get(`${site.origin.admin}${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
  // How the service says publishing stands, of posts and of coming versions.
  const status = async () => {
    const answer = await service('/_konzilo/status');
    return answer.status === 200 ? answer.json() : { posts: [], coming: [] };
  };
  const onTheSite = async (address) => {
    const answer = await get(`${site.origin.site}${address}`);
    return { status: answer.status, text: answer.status === 200 ? await answer.text() : '' };
  };
  // A secret posted as the page that loads nothing posts it: 303 while its link is open.
  const opening = (secret) => get(`${site.origin.preview}/share/`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `secret=${encodeURIComponent(secret)}` });
  const linksOf = async (id) => (await (await service(`/_konzilo/shares?post=${id}`)).json()).shares;

  before(async () => {
    site = await makeSite({ name: `accept-coming-share-${process.pid}`, people: 'anna:admin' });
    site.up('--build');
    token = site.state('instance-token');
    // Two published reports of the site template's own type, each with a draft coming version: the
    // first names one document, and its coming version another.
    const files = [
      ['document-library/d0c0000000a1.json', JSON.stringify({ title: 'The figures', slug: 'the-figures', file: '/documents/the-figures-0123456789.pdf', pages: 1 })],
      ['documents/the-figures-0123456789.pdf', PUBLISHED_PDF],
      ['document-library/d0c0000000a2.json', JSON.stringify({ title: 'The coming figures', slug: 'the-coming-figures', file: '/documents/the-coming-figures-0123456789.pdf', pages: 1 })],
      ['documents/the-coming-figures-0123456789.pdf', COMING_PDF],
      [POST, published()],
      [VERSION, coming('draft', COMING_WORDS)],
      [OTHER, other('published')],
      [OTHER_VERSION, report({ title: 'The interim report, as it will read', slug: 'the-interim-report', status: 'draft', versionOf: 'a0c000000002' }, 'The first half, as it will read.')],
    ];
    const saved = await api('/contents?sudo=anna', { method: 'POST', body: JSON.stringify({ message: 'Add two reports and their coming versions', files: files.map(([path, contents]) => ({ operation: 'create', path, content: Buffer.from(contents).toString('base64') })) }) });
    assert.ok(saved.ok, `the save: ${saved.status} ${await saved.text()}`);
    // The public site built from them: the reports live, and their coming versions drafts.
    await until('the public site built from the reports', async () => {
      const { posts, coming: versions } = await status();
      return [POST, OTHER].every((file) => posts.find((one) => one.file === file)?.status === 'live') && [VERSION, OTHER_VERSION].every((file) => versions.find((one) => one.file === file)?.status === 'draft');
    }, 600_000);
  }, { timeout: 1_200_000 });

  after(async () => {
    for (const { browser } of strangers.values()) await browser.close();
    await editor?.browser.close();
    site?.remove();
  });

  test('an Admin makes a link in the coming version\'s form, the Share links page names it as a coming version of its post, and the published post itself is refused one', async () => {
    editor = await openEditor('chromium', site);
    await signIn(editor, site);
    await editor.page.goto(`${site.origin.admin}/#/collections/reports-coming/entries/${VERSION_ID}`);
    const make = editor.page.getByRole('button', { name: 'Make a share link' });
    await make.waitFor({ timeout: 60_000 });
    await editor.page.getByText(/read this coming version as it was last saved, in its post’s place on the published site, for 3 days, until it is revoked, or until the version goes out\./).waitFor({ timeout: 30_000 });
    await make.click();
    const shown = editor.page.getByRole('textbox', { name: 'The share link just made' });
    await shown.waitFor({ timeout: 30_000 });
    link = await shown.inputValue();
    assert.match(link, new RegExp(`^${site.origin.preview}/share/#[A-Za-z0-9_-]{43}$`));
    await editor.page.getByText(/Anyone who has it can read the coming version until/).waitFor();
    await editor.page.locator('[data-share="open"]').first().waitFor();

    // The published post is shared by its address: its form says so, and the service makes no link.
    const refused = await service('/_konzilo/shares', { method: 'POST', body: JSON.stringify({ path: POST }) });
    assert.equal(refused.status, 409);
    assert.deepEqual(await refused.json(), { published: true });
    await editor.page.goto(`${site.origin.admin}/#/collections/reports/entries/a0c000000001`);
    await editor.page.getByText('A published post is shared by its address on the site.').waitFor({ timeout: 60_000 });

    await editor.page.evaluate(() => {
      window.location.hash = '#/pages/shares';
    });
    const table = editor.page.getByRole('table', { name: 'Share links, the latest made first' });
    await table.waitFor({ timeout: 60_000 });
    const named = table.getByRole('link', { name: `Coming version of ‘${TITLE}’` });
    await named.waitFor({ timeout: 30_000 });
    assert.match(await named.getAttribute('href'), new RegExp(`#/collections/reports-coming/entries/${VERSION_ID}$`), 'leading to the coming version\'s own form');
  }, { timeout: 300_000 });

  // Chromium alone: the link shows the service's build; share.test.js proves its cookie (ADR 0014).
  for (const engine of Object.keys(ENGINES).filter((name) => name === 'chromium')) {
    test(`a browser with no session reads the coming version at its post's address, with the document it alone names, while the public page shows the post as published, in ${engine}`, async () => {
      assert.ok(link, 'a link was made');
      const browser = await ENGINES[engine].launch();
      const context = await browser.newContext({ locale: 'en-GB' });
      const page = await context.newPage();
      strangers.set(engine, { browser, context, page });
      await page.goto(link);
      await page.getByRole('heading', { level: 1, name: COMING_TITLE }).waitFor({ timeout: BUILT_WITHIN });
      const at = new URL(page.url());
      assert.equal(at.origin, site.origin.preview);
      assert.match(at.pathname, /^\/share\/[A-Za-z0-9_-]{22}\/reports\/the-annual-report\/$/, 'the post\'s address, below the share\'s own');
      await page.getByText(COMING_WORDS).waitFor();
      assert.equal(await page.getByText(PUBLISHED_WORDS).count(), 0);
      const [id] = at.pathname.split('/').slice(2, 3);
      strangers.get(engine).id = id;

      // The document the coming version names is the page's, and opens through the link alone.
      await page.getByRole('link', { name: 'The coming figures' }).waitFor();
      const document = await context.request.get(`${site.origin.preview}/share/${id}/documents/the-coming-figures.pdf`);
      assert.equal(document.status(), 200);
      assert.ok((await document.body()).equals(COMING_PDF));
      assert.equal((await context.request.get(`${site.origin.preview}/share/${id}/documents/the-figures.pdf`)).status(), 404, 'the published post\'s document is not the coming version\'s');
      assert.equal((await get(`${site.origin.preview}/share/${id}/documents/the-coming-figures.pdf`)).status, 403, 'nothing of it without the cookie');
      assert.equal((await get(`${site.origin.site}/documents/the-coming-figures.pdf`)).status, 404, 'and at no public address');

      // Visitors go on reading the post as it was published, with its own document.
      const visitors = await onTheSite(ADDRESS);
      assert.ok(visitors.text.includes(PUBLISHED_WORDS));
      assert.ok(!visitors.text.includes(COMING_WORDS));
      assert.ok(!visitors.text.includes(COMING_TITLE));
      assert.equal((await get(`${site.origin.site}/documents/the-figures.pdf`)).status, 200);
    }, { timeout: BUILT_WITHIN + 60_000 });
  }

  test('a save of the coming version is shown at the link after the next build', async () => {
    assert.ok(strangers.size > 0, 'a browser followed the link');
    await save(VERSION, coming('draft', REVISED_WORDS));
    for (const [engine, { page }] of strangers) {
      await until(`the coming version as saved, in ${engine}`, async () => {
        const answer = await page.reload();
        return answer.status() === 200 && await page.getByText(REVISED_WORDS).count() > 0;
      }, BUILT_WITHIN + 120_000, 2000);
      await page.getByRole('heading', { level: 1, name: COMING_TITLE }).waitFor();
    }
    assert.ok((await onTheSite(ADDRESS)).text.includes(PUBLISHED_WORDS), 'and the public page still shows the post as published');
  }, { timeout: BUILT_WITHIN + 240_000 });

  test('a link of a coming version whose post is then unpublished is ended, and none is made for it while its post is unpublished', async () => {
    const made = await service('/_konzilo/shares', { method: 'POST', body: JSON.stringify({ path: OTHER_VERSION }) });
    assert.equal(made.status, 201, await made.clone().text());
    const otherLink = (await made.json()).link;
    const secret = otherLink.split('#')[1];
    assert.equal((await opening(secret)).status, 303, 'it opens while its post is published');

    // The Admin unpublishes the report, by the act in its form, which asks first.
    assert.ok(editor, 'the Admin is signed in');
    await editor.page.goto(`${site.origin.admin}/#/collections/reports/entries/a0c000000002`);
    const standing = editor.page.locator('[data-key-path="group-status.status"]');
    const unpublish = standing.getByRole('button', { name: 'Unpublish', exact: true });
    await unpublish.and(editor.page.locator(':enabled')).waitFor({ timeout: 60_000 });
    await unpublish.click();
    const question = editor.page.locator('dialog.konzilo-question[open]');
    await question.getByRole('heading', { name: 'Unpublish ‘The interim report’?' }).waitFor({ timeout: 30_000 });
    // Its coming version is a draft, which waits for nothing, so the question counts none; but
    // the post has a coming version, so the question says that its share links end.
    await question.getByText('The page leaves the site within about a minute, and anyone who goes to its address is then told that the page is not found. Open share links to the post’s coming versions end, and stay ended when the post is published again. The post stays here as a draft, and can be published again.', { exact: true }).waitFor();
    await question.getByRole('button', { name: 'Unpublish', exact: true }).click();
    await standing.getByText('Unpublished. The post is now a draft.').waitFor({ timeout: 60_000 });
    const [unpublished] = await (await api(`/commits?path=${OTHER}&limit=1`)).json();
    assert.equal(unpublished.commit.message.trim(), 'Unpublish reports “a0c000000002”');
    // The form of the post, now a draft, goes on listing its coming version, a draft, which once
    // the build has read the post unpublished says that it will wait for it.
    await editor.page.locator(`section.field[data-key-path="konzilo-coming-versions"] li[data-version="${OTHER_VERSION_ID}"]`).getByRole('link', { name: /^Draft/ }).waitFor({ timeout: 60_000 });

    await until('the report off the public site', async () => (await onTheSite('/reports/the-interim-report/')).status === 404);
    await until('the link ended', async () => (await opening(secret)).status === 403);
    const { page } = strangers.get('chromium') ?? {};
    assert.ok(page, 'a browser with no session is open');
    const ended = await page.context().newPage();
    try {
      await ended.goto(otherLink);
      await ended.getByRole('heading', { level: 1, name: 'This share link has ended' }).waitFor({ timeout: 30_000 });
      assert.equal(await ended.getByRole('link').count(), 0, 'it leads nowhere, since nothing was published');
      assert.equal(await ended.getByText('as it will read').count(), 0);
    } finally {
      await ended.close();
    }
    assert.deepEqual((await linksOf(OTHER_VERSION_ID)).map(({ state }) => state), ['expired']);
    const again = await service('/_konzilo/shares', { method: 'POST', body: JSON.stringify({ path: OTHER_VERSION }) });
    assert.equal(again.status, 409);
    assert.deepEqual(await again.json(), { postUnpublished: true });
  }, { timeout: 480_000 });

  test('once the coming version has gone out, the link answers that what was shared is published, with the post\'s address, before and after its file is brought into the post\'s', async () => {
    assert.ok(strangers.size > 0, 'a browser followed the link');
    await save(VERSION, coming('published', REVISED_WORDS));
    await until('the coming version on the public site', async () => (await onTheSite(ADDRESS)).text.includes(REVISED_WORDS));
    // The link ends by the build's record, which the builder writes once the release it put in
    // place is indexed, a moment after the public site shows it.
    await until('the record of the build that took it out', () => {
      try {
        const { posts = {} } = JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json'));
        return posts[VERSION]?.out !== undefined || posts[POST]?.fromVersion === VERSION;
      } catch {
        return false;
      }
    }, 300_000, 2000);
    const publishedPage = async (engine, page) => {
      const answer = await page.reload();
      assert.equal(answer.status(), 403, engine);
      await page.getByRole('heading', { level: 1, name: 'This share link has ended' }).waitFor();
      await page.getByText('What was shared through this link is published now, and anyone can read it.').waitFor();
      assert.equal(await page.getByRole('link', { name: 'Go to the published page' }).getAttribute('href'), `${site.origin.site}${ADDRESS}`, engine);
      assert.equal(await page.getByText(REVISED_WORDS).count(), 0, engine);
    };
    for (const [engine, { page }] of strangers) await publishedPage(engine, page);

    // The version writer's save brings the coming version into its post's file and removes its own,
    // and the build of that save leaves the link as it was.
    await until('the save that removes the coming version\'s file', async () => (await api(`/contents/${VERSION}`)).status === 404, 300_000);
    const head = (await (await api('/branches/main')).json()).commit.id;
    await until('the build of that save', () => {
      try {
        return JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json')).source === head;
      } catch {
        return false;
      }
    }, 300_000, 2000);
    assert.ok((await onTheSite(ADDRESS)).text.includes(REVISED_WORDS));
    for (const [engine, { page }] of strangers) await publishedPage(engine, page);
    assert.deepEqual((await linksOf(VERSION_ID)).map(({ state }) => state), ['published']);
    assert.equal((await opening(link.split('#')[1])).status, 403, 'and the link opens nothing more');

    // The lead is to the post's public page, which now reads as the coming version did.
    const { page } = strangers.values().next().value;
    await page.getByRole('link', { name: 'Go to the published page' }).click();
    await page.getByRole('heading', { level: 1, name: COMING_TITLE }).waitFor({ timeout: 30_000 });
    assert.equal(new URL(page.url()).href, `${site.origin.site}${ADDRESS}`);
    assert.equal((await get(`${site.origin.site}/documents/the-coming-figures.pdf`)).status, 200, 'and the document it names is public with it');
  }, { timeout: 900_000 });

  test('the editor asks nothing outside this copy of the site, breaks no policy and reports no error', () => {
    assert.ok(editor, 'the Admin is signed in');
    assert.deepEqual(reported(editor.seen), { outside: [], refused: [], errors: [] });
  });

  test('neither the web server\'s log nor the service\'s holds the secret, the cookie or the coming version', () => {
    assert.ok(link, 'a link was made');
    const logs = site.compose('logs', '--no-color', 'web', 'editors');
    const secret = link.split('#')[1];
    for (const held of [secret, `konzilo-share=${secret}`, VERSION, VERSION_ID, OTHER_VERSION_ID, COMING_TITLE]) assert.ok(!logs.includes(held), held);
  });
});
