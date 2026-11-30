// Share links in a site in Compose (ADR 0032): an editor makes an open share link to a draft in the
// post's form; a browser with no session follows it and reads the draft as saved, from the share's
// own build on the preview's host, holding the share's cookie for the share's own address alone, in
// Chromium, Firefox and WebKit, whose handling of a cookie's name and path on http://localhost is
// what differs (ADR 0002); the editor revokes it, and the next request gets 403. An editor then
// makes a personal link for one address, once an Admin has turned mail on, and this local copy
// writes its mail to the service's log; a browser with no session follows it, asks for a code,
// which reaches the log too, types it in and reads the draft, and the post's form names the
// opening. An Editor makes a link of her own and is told that the *Share links* page is an Admin's,
// and the Admin finds every link there, the personal one with its recipient and opening, and
// revokes the Editor's, which then answers 403. Neither the web server's log nor the service's
// holds an open link's secret, a cookie or the post, and the web server's holds neither a personal
// link's secret nor its code.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { idOf } from '../src/demo-source.js';
import { ENGINES, openEditor, seeded, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

const ID = 'a5a4e000000a';
const PATH = `articles/${ID}.md`;
const TITLE = 'A shared draft of the harbours';
const SLUG = 'a-shared-draft-of-the-harbours';
// A share's build is a whole build of the site, which takes a while on a busy machine.
const BUILT_WITHIN = 300_000;

describe('share links', () => {
  let site;
  let editor;
  let link;
  // Each engine's browser with no session, and its page, open at the shared post.
  const strangers = new Map();
  // The personal link as mailed, its code, and the cookie of the browser it opened in.
  let personal;
  // What this local copy wrote of each mail it would have sent, from the service's log.
  const LOCAL = 'A local copy sends no mail.';
  const mailsLogged = () => site.compose('logs', '--no-color', 'editors').split('\n').map((line) => line.replace(/^[^|]*\| ?/, '')).join('\n').split(LOCAL).slice(1);

  before(async () => {
    site = await makeSite({ name: `accept-share-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
    // The draft, saved as anna saves, from an article of the demo content, and the public site
    // built from it, which leaves it out.
    const token = site.state('instance-token');
    const contents = `${site.origin.git}/api/v1/repos/${site.name}/source/contents`;
    const headers = { authorization: `token ${token}`, 'content-type': 'application/json' };
    const golden = Buffer.from((await (await fetch(`${contents}/articles/${idOf('articles', 'golden-harbours-and-the-harbour')}.md`, { headers })).json()).content, 'base64').toString('utf8');
    const draft = golden
      .replace(/^title: .*$/m, `title: ${JSON.stringify(TITLE)}`)
      .replace(/^headline: .*$/m, `headline: ${JSON.stringify(TITLE)}`)
      .replace(/^slug: .*$/m, `slug: ${JSON.stringify(SLUG)}`)
      .replace(/^status: .*$/m, 'status: "draft"')
      .replace(/^date: .*\n/m, '')
      .replace(/^eyebrow: .*\n/m, '');
    const saved = await fetch(`${contents}/${PATH}?sudo=anna`, { method: 'POST', headers, body: JSON.stringify({ content: Buffer.from(draft).toString('base64'), message: 'A save' }) });
    assert.equal(saved.status, 201);
    const deadline = Date.now() + 180_000;
    for (;;) {
      const answer = await fetch(`${site.origin.admin}/_konzilo/status`, { headers });
      const { posts } = answer.status === 200 ? await answer.json() : { posts: [] };
      if (posts.find((one) => one.file === PATH)?.status === 'draft') break;
      assert.ok(Date.now() < deadline, 'the public site was never built from the draft');
      await new Promise((go) => setTimeout(go, 1000));
    }
  }, { timeout: 900_000 });

  after(async () => {
    for (const { browser } of strangers.values()) await browser.close();
    await personal?.browser?.close();
    await editor?.browser.close();
    site?.remove();
  });

  test('an editor makes a link in the post\'s form, shown once', async () => {
    editor = await openEditor('chromium', site);
    await signIn(editor, site);
    await editor.page.goto(`${site.origin.admin}/#/collections/articles/entries/${ID}`);
    const make = editor.page.getByRole('button', { name: 'Make a share link' });
    await make.waitFor({ timeout: 60_000 });
    await editor.page.getByText(/for 3 days, until it is revoked/).waitFor({ timeout: 30_000 });
    await make.click();
    const shown = editor.page.getByRole('textbox', { name: 'The share link just made' });
    await shown.waitFor({ timeout: 30_000 });
    link = await shown.inputValue();
    assert.match(link, new RegExp(`^${site.origin.preview}/share/#[A-Za-z0-9_-]{43}$`));
    await editor.page.locator('[data-share="open"]').first().waitFor();
  }, { timeout: 300_000 });

  for (const engine of Object.keys(ENGINES)) {
    test(`a browser with no session reads the draft as saved, and holds the share's cookie for its own address alone, in ${engine}`, async () => {
      assert.ok(link, 'a link was made');
      const browser = await ENGINES[engine].launch();
      const context = await browser.newContext({ locale: 'en-GB' });
      const page = await context.newPage();
      strangers.set(engine, { browser, page });
      await page.goto(link);
      await page.getByRole('heading', { level: 1, name: TITLE }).waitFor({ timeout: BUILT_WITHIN });
      const at = new URL(page.url());
      assert.equal(at.origin, site.origin.preview);
      assert.match(at.pathname, new RegExp(`^/share/[A-Za-z0-9_-]{22}/${SLUG}/$`));
      assert.equal(at.hash, '', 'the secret is out of the address bar');
      const [id] = at.pathname.split('/').slice(2, 3);
      // The cookies the page's own address is sent, which a cookie for another path is not.
      const cookies = await context.cookies(page.url());
      assert.deepEqual(cookies.map(({ name, path, httpOnly, sameSite, secure }) => ({ name, path, httpOnly, sameSite, secure })), [{ name: 'konzilo-share', path: `/share/${id}/`, httpOnly: true, sameSite: 'Lax', secure: false }]);
      // Nothing of it at the share's address without the cookie.
      assert.equal((await fetch(`${site.origin.preview}/share/${id}/${SLUG}/`)).status, 403);
    }, { timeout: BUILT_WITHIN + 60_000 });
  }

  test('the editor revokes it, and the next request gets 403 in every engine', async () => {
    assert.ok(strangers.size > 0, 'a browser followed the link');
    await editor.page.getByRole('button', { name: 'Revoke' }).first().click();
    await editor.page.locator('[data-share="revoked"]').first().waitFor({ timeout: 30_000 });
    for (const [engine, { page }] of strangers) {
      const answer = await page.reload();
      assert.equal(answer.status(), 403, engine);
      await page.getByRole('heading', { level: 1, name: 'This share link has ended' }).waitFor();
      assert.equal(await page.getByText(TITLE).count(), 0, engine);
    }
  }, { timeout: 120_000 });

  test('an editor makes a personal link for one address, which the service mails, here to its log', async () => {
    assert.ok(editor, 'the editor is open');
    const token = site.state('instance-token');
    const mail = { adapter: 'smtp', smtp: { host: 'smtp.invalid', port: 587, security: 'starttls', username: '', password: '', sender: 'site@example.com' }, forms: {} };
    const on = await fetch(`${site.origin.admin}/_konzilo/mail`, { method: 'PUT', headers: { authorization: `token ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(mail) });
    assert.equal(on.status, 200);
    await editor.page.reload();
    const kind = editor.page.getByRole('radio', { name: 'Personal link, for one e-mail address' });
    await kind.waitFor({ timeout: 60_000 });
    await editor.page.waitForFunction(() => !document.querySelector('input[type="radio"][value="personal"]')?.disabled, null, { timeout: 30_000 });
    await kind.check();
    await editor.page.getByRole('textbox', { name: 'The recipient\'s e-mail address' }).fill('adviser@example.org');
    await editor.page.getByRole('button', { name: 'Mail a personal link' }).click();
    await editor.page.getByText(/^The link was mailed to adviser@example\.org\./).waitFor({ timeout: 30_000 });
    await editor.page.getByText(/^For adviser@example\.org: Open until/).waitFor();
    await editor.page.getByText('Not opened yet').waitFor();
    const mailed = mailsLogged().find((one) => one.includes('To: adviser@example.org') && one.includes('shared a draft with you'));
    assert.ok(mailed, 'the mail reached the log');
    const found = mailed.match(new RegExp(`${site.origin.preview}/share/#[A-Za-z0-9_-]{43}`));
    assert.ok(found, 'with the link');
    assert.ok(!mailed.includes(TITLE), 'and nothing of the draft');
    personal = { link: found[0] };
  }, { timeout: 180_000 });

  test('a browser with no session types the code mailed to the address, and reads the draft, and the form names the opening', async () => {
    assert.ok(personal, 'a personal link was made');
    const browser = await ENGINES.chromium.launch();
    personal.browser = browser;
    const context = await browser.newContext({ locale: 'en-GB' });
    const page = await context.newPage();
    await page.goto(personal.link);
    await page.getByRole('heading', { level: 1, name: 'This link is for one person' }).waitFor({ timeout: 30_000 });
    assert.equal(await page.getByText('adviser').count(), 0, 'the page shows no address');
    assert.equal(await page.getByText(TITLE).count(), 0, 'nor anything of the draft');
    const before = mailsLogged().length;
    await page.getByRole('button', { name: 'Mail me a code' }).click();
    await page.getByRole('textbox', { name: 'Code' }).waitFor({ timeout: 30_000 });
    const coded = mailsLogged().slice(before).find((one) => one.includes('To: adviser@example.org'));
    assert.ok(coded, 'the code reached the log');
    personal.code = coded.match(/Your code is ([0-9]{6})/)[1];
    await page.getByRole('textbox', { name: 'Code' }).fill(personal.code);
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await page.getByRole('heading', { level: 1, name: TITLE }).waitFor({ timeout: BUILT_WITHIN });
    const at = new URL(page.url());
    assert.match(at.pathname, new RegExp(`^/share/[A-Za-z0-9_-]{22}/${SLUG}/$`));
    const [cookie] = await context.cookies(page.url());
    assert.equal(cookie.name, 'konzilo-share');
    assert.notEqual(cookie.value, personal.link.split('#')[1], 'the browser\'s own cookie, not the link\'s secret');
    personal.cookie = cookie.value;

    await editor.page.reload();
    await editor.page.getByText(/^For adviser@example\.org: Open until/).waitFor({ timeout: 60_000 });
    await editor.page.locator('[data-share-opening]').filter({ hasText: /^Opened \d/ }).waitFor({ timeout: 30_000 });
  }, { timeout: BUILT_WITHIN + 120_000 });

  test('an Admin revokes an Editor\'s link on the Share links page, and it answers 403, while the Editor is told the page is an Admin\'s', async () => {
    assert.ok(personal?.cookie, 'a personal link was opened');
    // A secret posted as the page that loads nothing posts it: 303 while its link is open.
    const opening = (secret) => fetch(`${site.origin.preview}/share/`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `secret=${encodeURIComponent(secret)}` });
    let secret;
    const ebba = await openEditor('chromium', site);
    try {
      await signIn(ebba, site, seeded(site, 'ebba'));
      await ebba.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      const token = await ebba.page.evaluate(() => JSON.parse(localStorage.getItem('sveltia-cms.user')).token);
      const made = await fetch(`${site.origin.admin}/_konzilo/shares`, { method: 'POST', headers: { authorization: `token ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ path: PATH }) });
      assert.equal(made.status, 201);
      secret = (await made.json()).link.split('#')[1];
      assert.equal((await opening(secret)).status, 303, 'her link opens');
      await ebba.page.evaluate(() => {
        window.location.hash = '#/pages/shares';
      });
      await ebba.page.getByText('Only an Admin may see every share link of the site.').waitFor({ timeout: 30_000 });
      assert.equal(await ebba.page.getByRole('table').count(), 0);
    } finally {
      await ebba.browser.close();
    }

    await editor.page.evaluate(() => {
      window.location.hash = '#/pages/shares';
    });
    const table = editor.page.getByRole('table', { name: 'Share links, the latest made first' });
    await table.waitFor({ timeout: 60_000 });
    const mine = table.getByRole('row').filter({ hasText: 'adviser@example.org' });
    await mine.first().waitFor();
    assert.match(await mine.first().textContent(), /Opened \d/, 'a personal link with its recipient and who opened it');
    assert.ok(await table.getByRole('link', { name: TITLE }).count() >= 3, 'each link\'s post by its title');
    await editor.page.getByLabel('Made by').selectOption('ebba');
    const hers = table.locator('tbody tr');
    assert.equal(await hers.count(), 1, 'the Editor\'s link alone');
    assert.equal(await hers.getAttribute('data-share'), 'open');
    await hers.getByRole('button', { name: 'Revoke' }).click();
    await editor.page.getByText(/^The link was revoked\./).waitFor({ timeout: 30_000 });
    await table.locator('tbody tr[data-share="revoked"]').waitFor({ timeout: 30_000 });
    assert.equal((await opening(secret)).status, 403, 'and it answers 403');
  }, { timeout: 300_000 });

  test('neither the web server\'s log nor the service\'s holds the secret, the cookie or the post', () => {
    assert.ok(link, 'a link was made');
    const logs = site.compose('logs', '--no-color', 'web', 'editors');
    const secret = link.split('#')[1];
    for (const held of [secret, `konzilo-share=${secret}`, PATH, ID, TITLE, SLUG]) assert.ok(!logs.includes(held), held);
    // A local copy writes the mails it would have sent to the service's log, a personal link's and
    // its code among them; nothing else holds them, nor the cookie of the browser it opened in.
    assert.ok(personal?.cookie, 'a personal link was opened');
    const web = site.compose('logs', '--no-color', 'web');
    for (const held of [personal.link.split('#')[1], personal.code, personal.cookie]) assert.ok(!web.includes(held), 'the web server\'s log');
    assert.ok(!logs.includes(personal.cookie), 'the browser\'s cookie');
  });
});
