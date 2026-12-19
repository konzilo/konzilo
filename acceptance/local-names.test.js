// A local copy that goes by another local name than `localhost` (ADR 0002, ADR 0041): its `.env`
// names it in KONZILO_LOCAL_HOST, and every host goes by it, each on its own port. A copy that
// goes by a name under `.localhost` is signed in to and saved in by each engine, with an image,
// which the builder reaches through Forgejo's LFS answer by that name, and the public site shows
// the post there, its canonical link naming that origin. A copy that goes by `[::1]` answers on
// each of its four hosts there, is signed in to there, and shows a post saved with an image, which
// the builder reaches through Forgejo's LFS answer at `[::1]`. Neither leaves an address of the
// copy on `localhost`.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { sharp } from '../tests/lib/images.js';
import { ENGINES, openEditor, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

// Each engine edits a post of its own, with an image of its own.
const POST_OF = { chromium: 'Patient rivers and the meadow', firefox: 'Golden harbours and the harbour', webkit: 'Hidden meadows and the bridge' };
const COLOUR_OF = { chromium: '#aa3322', firefox: '#22aa33', webkit: '#2233aa' };

const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// What a visitor meets at `address` on the site, once it holds `words`, or what it held when the
// time was up.
const onTheSite = async (site, address, words, within = 90_000) => {
  const deadline = Date.now() + within;
  for (;;) {
    const answer = await fetch(`${site.origin.site}${address}`);
    const text = await answer.text();
    if (answer.status === 200 && text.includes(words)) return text;
    if (Date.now() > deadline) return `${answer.status} ${text}`;
    await wait(500);
  }
};

// The source file of the post whose title holds `title`, through Forgejo's API as an operator
// reads it, once it holds `holds`, or null when the time is up.
const savedFile = async (site, token, title, holds = () => true) => {
  const api = async (path) => (await fetch(`${site.origin.git}/api/v1/repos/${site.name}/source${path}`, { headers: { authorization: `token ${token}` } })).json();
  const deadline = Date.now() + 30_000;
  for (;;) {
    for (const file of await api('/contents/articles')) {
      const text = Buffer.from((await api(`/contents/${file.path}`)).content, 'base64').toString();
      if ((text.includes(`title: ${title}`) || text.includes(`title: "${title}"`)) && holds(text)) return text;
    }
    if (Date.now() > deadline) return null;
    await wait(500);
  }
};
const addressOf = (text) => `/${/^slug: "?([^"\n]+)"?$/m.exec(text)[1]}/`;

// Every host the browser asked for, which must all be the copy's own name.
const watchHosts = (context) => {
  const hosts = new Set();
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http')) hosts.add(url.hostname);
  });
  return hosts;
};

// Opens the post `post`, names it `title` and saves it, with an image of `colour` uploaded into its
// body where `colour` is given, as an editor does.
const savePost = async (page, post, title, colour = null) => {
  await page.getByText(post).first().click();
  const field = page.getByRole('textbox', { name: 'Working name' });
  await field.waitFor();
  await field.fill(title);
  await page.getByRole('textbox', { name: 'Main headline' }).fill(title);
  if (colour) {
    const editor = page.locator('.konzilo-body-visual .ProseMirror');
    await editor.waitFor({ timeout: 30_000 });
    await editor.locator('> p').last().evaluate((paragraph) => {
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      range.collapse(false);
      const selection = document.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.waitForTimeout(100);
    await page.keyboard.press('Enter');
    await page.keyboard.type('/image', { delay: 30 });
    await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Image' }).waitFor();
    await page.keyboard.press('Enter');
    const chooser = page.getByRole('dialog', { name: 'Choose an image' });
    await chooser.waitFor();
    await chooser.getByRole('button', { name: 'Upload a new image' }).click();
    const bytes = await sharp({ create: { width: 800, height: 600, channels: 3, background: colour } }).png().toBuffer();
    try {
      await chooser.locator('input[type=file]').setInputFiles({ name: `${title}.png`, mimeType: 'image/png', buffer: bytes });
    } catch (error) {
      // Twice in a gate of 0.41.0, in WebKit and in Firefox, no upload form came of the click: say
      // what the page held then, so that the next time names the cause.
      const held = await page.evaluate(() => [...document.querySelectorAll('dialog')].map((one) => `${one.open ? 'open' : 'closed'} "${one.getAttribute('aria-label')}": ${[...(one.querySelector('.konzilo-dialog-body')?.children ?? [])].map((part) => part.className || part.tagName).join(', ')}`));
      throw new Error(`no upload form after the click on Upload a new image; the page's dialogs: ${JSON.stringify(held)}`, { cause: error });
    }
    await chooser.getByRole('textbox', { name: 'Alt text' }).fill(`An image for ${title}`);
    await chooser.getByRole('textbox', { name: 'Caption' }).fill(`The caption of ${title}`);
    await chooser.getByRole('button', { name: 'Upload and use' }).click();
    await chooser.waitFor({ state: 'detached', timeout: 30_000 });
    await page.locator('.konzilo-image-picture[data-state="shown"]').last().waitFor({ timeout: 30_000 });
  }
  await page.getByRole('button', { name: 'Save', exact: true }).click();
};

// That the public site shows the post at its address on the copy's name, with its canonical link
// naming that origin, and returns the page.
const shownThere = async (site, file, words) => {
  const page = await onTheSite(site, addressOf(file), words);
  assert.ok(page.includes(words), `${words} on the public site:\n${page.slice(0, 300)}`);
  const canonical = /<link[^>]*rel="canonical"[^>]*>/.exec(page)?.[0] ?? '';
  assert.ok(canonical.includes(`href="${site.origin.site}${addressOf(file)}"`), canonical);
  assert.doesNotMatch(page, /\/\/localhost[:/"]/, 'no address of the copy on localhost');
  return page;
};

// That the master of the image `title`'s post shows on `page`, which the builder made from its
// original in LFS, reached by the address Forgejo's answer names, on the copy's name, is served.
const masterServed = async (site, page, title) => {
  const [, image] = new RegExp(`<img[^>]*src="([^"]+)"[^>]*alt="An image for ${title}"|<img[^>]*alt="An image for ${title}"[^>]*src="([^"]+)"`).exec(page)?.filter(Boolean) ?? [];
  assert.ok(image, 'the image on the page');
  const served = await fetch(new URL(image, site.origin.site));
  assert.equal(served.status, 200, image);
  assert.match(served.headers.get('content-type'), /^image\//);
};

describe('a local copy that goes by a name under .localhost', () => {
  const NAME = 'acme.localhost';
  let site;
  let token;

  before(async () => {
    site = await makeSite({ name: `accept-name-${process.pid}`, localHost: NAME });
    site.up('--build');
    token = site.state('instance-token');
  }, { timeout: 900_000 });

  after(() => site?.remove());

  test('answers on each of its hosts by that name', async () => {
    assert.equal(new URL(site.origin.site).hostname, NAME);
    assert.match(await (await fetch(`${site.origin.site}/`)).text(), /The Gentle Garden/);
    assert.equal((await fetch(`${site.origin.admin}/`)).status, 200);
    assert.equal((await fetch(`${site.origin.git}/api/healthz`)).status, 200);
    assert.equal((await fetch(`${site.origin.preview}/_konzilo/preview/health`)).status, 200);
    // Forgejo's closed root leads to the editor by the same name.
    assert.equal((await fetch(`${site.origin.git}/`, { redirect: 'manual' })).headers.get('location'), `${site.origin.admin}/`);
  });

  for (const engine of Object.keys(ENGINES)) {
    test(`is signed in to at the admin host by that name in ${engine}, and a post saved there with an image shows on the public site there`, async () => {
      const session = await openEditor(engine, site);
      const hosts = watchHosts(session.context);
      try {
        await signIn(session, site);
        await session.page.getByText('Articles').first().waitFor();
        const title = `Saved on ${NAME} in ${engine}`;
        await savePost(session.page, POST_OF[engine], title, COLOUR_OF[engine]);
        const file = await savedFile(site, token, title, (text) => text.includes(`An image for ${title}`));
        assert.ok(file, 'the post and its image reached the repository');
        const page = await shownThere(site, file, `The caption of ${title}`);
        await masterServed(site, page, title);
        assert.deepEqual([...hosts], [NAME], 'the browser asked the copy by its name alone');
        assert.deepEqual(session.seen, { outside: [], refused: [], errors: [] });
      } finally {
        await session.browser.close();
      }
    });
  }
});

describe('a local copy that goes by [::1]', () => {
  const NAME = '[::1]';
  let site;
  let token;

  before(async () => {
    site = await makeSite({ name: `accept-v6-${process.pid}`, localHost: NAME });
    site.up('--build');
    token = site.state('instance-token');
  }, { timeout: 900_000 });

  after(() => site?.remove());

  test('answers on each of its four hosts there', async () => {
    assert.equal(new URL(site.origin.site).hostname, NAME);
    assert.match(await (await fetch(`${site.origin.site}/`)).text(), /The Gentle Garden/);
    assert.match(await (await fetch(`${site.origin.admin}/`)).text(), /<title>Konzilo<\/title>/);
    assert.match(await (await fetch(`${site.origin.git}/api/healthz`)).text(), /"status":\s*"pass"/);
    assert.match(await (await fetch(`${site.origin.preview}/_konzilo/preview/health`)).text(), /The gate stands/);
  });

  // The web server's four hosts and the local mailbox's page (ADR 0002, ADR 0003).
  test('has its ports on the loopback alone', () => {
    const services = site.compose('ps', '--format', 'json').trim().split('\n').map((line) => JSON.parse(line));
    const published = services.flatMap((service) => service.Publishers.filter((one) => one.PublishedPort > 0).map((one) => ({ ...one, service: service.Service })));
    assert.equal(published.length, 10);
    assert.deepEqual(published.filter((one) => one.service !== 'web').map((one) => `${one.service} ${one.TargetPort}`), ['mailbox 8025', 'mailbox 8025']);
    for (const one of published) {
      assert.ok(['web', 'mailbox'].includes(one.service), one.service);
      assert.ok(['127.0.0.1', '::1'].includes(one.URL), one.URL);
    }
  });

  test('is signed in to at the admin host there, and a post saved there with an image shows on the public site there', async () => {
    const session = await openEditor('chromium', site);
    const hosts = watchHosts(session.context);
    try {
      await signIn(session, site);
      await session.page.getByText('Articles').first().waitFor();
      const title = 'Saved on the loopback in IPv6';
      await savePost(session.page, POST_OF.chromium, title, COLOUR_OF.chromium);
      const file = await savedFile(site, token, title, (text) => text.includes(`An image for ${title}`));
      assert.ok(file, 'the post and its image reached the repository');
      const page = await shownThere(site, file, `The caption of ${title}`);
      await masterServed(site, page, title);
      assert.deepEqual([...hosts], [NAME], 'the browser asked the copy by its name alone');
      assert.deepEqual(session.seen, { outside: [], refused: [], errors: [] });
    } finally {
      await session.browser.close();
    }
  });
});
