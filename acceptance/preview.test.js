// The live preview in a site in Compose, as an editor, a Reviewer and a stranger meet it: nothing
// without a session but the way to Forgejo's sign-in, the site as a visitor browses it in a tab of
// its own once signed in there, the page itself in the pane, a draft on the page within seconds
// of a pause, drawn again in place, in the pane and in the window of its own alike, a refusal
// above the last good page, and none of what the public site offers the world (ADR 0032,
// ADR 0067). A fresh start runs in Chromium alone: what each engine makes of the frame's load of
// the page after its empty first document, the pane's words standing in every frame until then,
// acceptance/preview-pane.test.js › *the pane, in ${engine}* › *says the preview is starting while
// its first page waits for the dev server, …* proves in all three, and the words going once the
// page says it is drawn, the same file's *its word that it waits* (ADR 0014).

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { DRAFT_PATH, DRAWN_MESSAGE } from '../src/cms/preview/paths.js';
import { idOf } from '../src/demo-source.js';
import { sharp } from '../tests/lib/images.js';
import { ENGINES, openNew, reported } from './lib/editor.js';
import { framesWhile, isBlank } from './lib/frames.js';
import { readOfPage, showing } from './lib/pane-page.js';
import { freshCode, makeSite, openEditor, seeded, signIn, throughForgejo } from './lib/site.js';
import { drawn } from './lib/waits.js';

const POST = 'Northern islands and the meadow';
const ON_THE_PAGE = 30_000;

// A request sent on a kept connection that the web server lets go of just then gets no answer; a
// browser sends it again on a new one, and so does this.
const fetchAgain = async (url, init) => {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (error.cause?.code !== 'UND_ERR_SOCKET') throw error;
    return fetch(url, init);
  }
};
// An article of the demo content, as a tab of its own is opened at it.
const ARTICLE = '/golden-harbours-and-the-harbour/';
const ARTICLE_TITLE = 'Golden harbours and the harbour';
// The demo content's draft, which the live preview shows and the public site does not (ADR 0025).
const DEMO_DRAFT = '/distant-workshops-and-the-river/';
const DEMO_DRAFT_TITLE = 'Distant workshops and the river';

describe('the live preview', () => {
  let site;

  before(async () => {
    // A Reviewer among the site's people, seeded as the Admin is (ADR 0008).
    site = await makeSite({ people: 'anna:admin,rut:reviewer' });
    // The categories have pages here, as a site may give them, so that a term's page is in the
    // preview; the demo content stays the site template's.
    const description = join(site.directory, 'site-description.json');
    const read = JSON.parse(readFileSync(description, 'utf8'));
    // And a type without an address, whose posts, inserts, the preview draws alone (ADR 0082).
    const types = { ...read.types, callout: { label: 'Callout', plural: 'Callouts', collection: 'callouts', elements: ['paragraph'] } };
    writeFileSync(description, `${JSON.stringify({ ...read, types, taxonomies: { ...read.taxonomies, category: { ...read.taxonomies.category, address: '/category/{slug}/' } } }, null, 2)}\n`);
    site.up('--build');
  }, { timeout: 900_000 });

  after(() => site?.remove());

  const frameOf = (page) => page.frameLocator('iframe.preview').frameLocator('iframe');
  const paneOf = (page) => page.frameLocator('iframe.preview');
  // The page in the pane, which the dev server may draw again at any change, looked into by one
  // reading at a time that waits for nothing, as acceptance/lib/pane-page.js reads it, since
  // Playwright's Firefox at times loses the frame then, and a wait of its own ends as for what
  // never came. `found(frame)` locates what is read in the pane's frame: how many of it show, and
  // until it shows, within `within`.
  const showingInPane = (page, found) => readOfPage(frameOf(page), found(frameOf(page)), showing);
  const untilInPane = async (page, found, within = ON_THE_PAGE) => {
    for (const deadline = Date.now() + within; await showingInPane(page, found) === 0;) {
      assert.ok(Date.now() < deadline, 'the page in the pane never showed it');
      await new Promise((go) => setTimeout(go, 250));
    }
  };
  const openPost = async (page, title = POST) => {
    await page.getByText(title).first().click();
    await page.locator('.kz-body-visual .ProseMirror').waitFor({ timeout: 30_000 });
  };
  // Where the page is shown: in the pane, in the editor's page, or in the preview's window of its
  // own, a page of its own with the page in a frame.
  const inPane = (page) => ({ on: page, frame: frameOf(page), element: paneOf(page).locator('iframe') });
  const inWindow = (popup) => ({ on: popup, frame: popup.frameLocator('iframe'), element: popup.locator('iframe') });
  // The editor's choice of where the preview stands, from its menu.
  const viewIn = async (page, words) => {
    await page.getByRole('button', { name: 'Show Editor Options' }).click();
    await page.getByRole('menuitemradio', { name: words }).click();
  };
  // A new main headline typed in an article's form, which its page's heading shows, with the page
  // scrolled a little, and every frame of where it is shown
  // while the page is drawn again with it, until a moment after it shows. The draft the pane sends
  // on opening reloads the page once, at a moment of its own, so a first change goes before.
  const drawnAgain = async (page, changed, view = inPane(page)) => {
    const title = page.getByRole('textbox', { name: 'Main headline', exact: true });
    const shown = view.frame.locator('html');
    await title.fill(`${changed}, at first`);
    await view.frame.getByRole('heading', { level: 1, name: `${changed}, at first` }).waitFor({ timeout: ON_THE_PAGE });
    await shown.evaluate(() => new Promise((resolve) => {
      if (document.readyState === 'complete') resolve();
      else window.addEventListener('load', resolve, { once: true });
    }));
    await shown.evaluate(() => window.scrollTo(0, 200));
    const scrolled = await shown.evaluate(() => window.scrollY);
    const frames = await framesWhile(view.on, view.element, async () => {
      await title.fill(changed);
      await view.frame.getByRole('heading', { level: 1, name: changed }).waitFor({ timeout: ON_THE_PAGE });
      // The frames a while after the page shows are caught too, as a blank one would come as the
      // document is swapped or its transition ends, which nothing on the page tells of.
      await page.waitForTimeout(800);
    });
    return { scrolled, frames, now: await shown.evaluate(() => window.scrollY), transitions: await shown.evaluate(() => 'CSSViewTransitionRule' in window) };
  };
  // Where the browser has view transitions across documents, no frame is blank; without them, the
  // page is reloaded on the white behind it, and never goes transparent.
  const noEmptyFrame = ({ frames, transitions }) => {
    assert.ok(frames.length > 0, 'frames were caught');
    const blank = frames.filter(isBlank);
    if (transitions) assert.deepEqual(blank, []);
    else assert.deepEqual(blank.filter(({ brightness }) => brightness < 250), []);
  };

  // What the live preview's frame meets in a session from now on, in the pane and in the window of
  // its own alike, each with its time: a draft answered, with the moment its page is shown at and how
  // many refusals it has, a page asked for, by its address, with the status it is answered with, and a page drawn, by its
  // address and its main headline, as the page itself tells it.
  const trailIn = async ({ context }) => {
    const trail = [];
    const began = Date.now();
    const keep = (what) => trail.push({ ms: Date.now() - began, ...what });
    const inPreview = (address) => {
      const url = new URL(address);
      return url.origin === site.origin.preview ? `${url.pathname}${url.search}` : null;
    };
    context.on('response', (response) => {
      const address = inPreview(response.url());
      if (address === null) return;
      if (address === DRAFT_PATH && response.request().method() === 'POST') response.json().then(({ moment, refusals }) => keep({ draft: moment, refused: refusals.length }), () => {});
      else if (response.request().isNavigationRequest()) keep({ status: response.status(), address });
    });
    await context.exposeBinding('konziloTestDrawn', ({ frame }, { address, headline }) => {
      if (frame.parentFrame() !== null && inPreview(address) !== null) keep({ drawn: headline, address: inPreview(address) });
    });
    await context.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => globalThis.konziloTestDrawn({ address: location.href, headline: document.querySelector('h1')?.textContent.trim() ?? null }));
    });
    return trail;
  };

  // The preview's toolbar on a page in a tab of its own: what it says, and the links it holds,
  // each by its name and where it leads (ADR 0032).
  const toolbarOn = async (page) => {
    const region = page.getByRole('region', { name: 'Live preview' });
    await region.waitFor({ timeout: ON_THE_PAGE });
    const links = await region.getByRole('link').evaluateAll((all) => all.map((link) => [link.textContent.trim(), link.href]));
    return { says: (await region.textContent()).replace(/\s+/g, ' ').trim(), links };
  };

  // Forgejo's sign-in in a tab, in place, until the tab is back on the preview's host.
  const signInInTab = (page) => throughForgejo(page, site, page.waitForURL((url) => url.origin === site.origin.preview, { timeout: 120_000 }));

  // Saved as anna saves, once for the whole suite, from the source of an article of the demo
  // content: a draft without a moment, two scheduled articles far ahead, and a page the site
  // cannot publish. Waits until the public site has been built from them.
  const DRAFT = 'A draft of the harbours';
  const SCHEDULED = 'The harbours to come';
  const FURTHER = 'The harbours further on';
  const AT = '2099-03-01T08:00:00Z';
  const FURTHER_AT = '2099-06-01T08:00:00Z';
  const idIn = (file) => file.split('/').at(-1).replace(/\.md$/, '');
  // What a save as anna's is made with: `save(path, text)`, the source of an article of the demo
  // content, `golden`, `article()`, that article under another title, address, status and moment, and
  // `built(saved)`, which waits until the public site has been built from each file, by its status.
  const sourceOf = async () => {
    const token = site.state('instance-token');
    const contents = `${site.origin.git}/api/v1/repos/${site.name}/source/contents`;
    const headers = { authorization: `token ${token}`, 'content-type': 'application/json' };
    const save = async (path, text) => {
      const answer = await fetch(`${contents}/${path}?sudo=anna`, { method: 'POST', headers, body: JSON.stringify({ content: Buffer.from(text).toString('base64'), message: 'A save' }) });
      assert.equal(answer.status, 201, path);
    };
    const golden = Buffer.from((await (await fetch(`${contents}/articles/${idOf('articles', 'golden-harbours-and-the-harbour')}.md`, { headers })).json()).content, 'base64').toString('utf8');
    const article = (title, slug, status, date) => golden
      .replace(/^title: .*$/m, `title: ${JSON.stringify(title)}`)
      .replace(/^headline: .*$/m, `headline: ${JSON.stringify(title)}`)
      .replace(/^slug: .*$/m, `slug: ${JSON.stringify(slug)}`)
      .replace(/^status: .*$/m, `status: ${JSON.stringify(status)}`)
      .replace(/^date: .*\n/m, date ? `date: ${date}\n` : '')
      // A teaser's headline follows an eyebrow, which would stand before the title.
      .replace(/^eyebrow: .*\n/m, '');
    const built = async (saved) => {
      const deadline = Date.now() + 180_000;
      for (;;) {
        const answer = await fetch(`${site.origin.admin}/_konzilo/status`, { headers });
        const { posts } = answer.status === 200 ? await answer.json() : { posts: [] };
        if (Object.entries(saved).every(([file, status]) => posts.find((one) => one.file === file)?.status === status)) return;
        assert.ok(Date.now() < deadline, `the public site was never built from them: ${JSON.stringify(posts.filter(({ file }) => file in saved))}`);
        await new Promise((go) => setTimeout(go, 1000));
      }
    };
    return { save, golden, article, built };
  };
  let saving = null;
  const savedAhead = () => {
    saving ??= (async () => {
      const { save, article, built } = await sourceOf();
      const saved = {
        'articles/a42d0000000a.md': ['draft', article(DRAFT, 'a-draft-of-the-harbours', 'draft', null)],
        'articles/a42d0000000b.md': ['scheduled', article(SCHEDULED, 'the-harbours-to-come', 'scheduled', AT)],
        'articles/a42d0000000d.md': ['scheduled', article(FURTHER, 'the-harbours-further-on', 'scheduled', FURTHER_AT)],
        'pages/a42d0000000c.md': ['draft', '---\ntitle: "A <b>bold</b> page"\nslug: "a-refused-page"\nstatus: "draft"\n---\n\nWords of a page.\n'],
      };
      for (const [path, [, text]] of Object.entries(saved)) await save(path, text);
      await built(Object.fromEntries(Object.entries(saved).map(([file, [status]]) => [file, status])));
    })();
    return saving;
  };

  // The toolbar's choice of a moment, by its name, and the moment it shows, chosen as a keyboard
  // chooses it: the list, then its button.
  const momentChoice = (page) => page.getByRole('region', { name: 'Live preview' }).getByRole('combobox', { name: 'The site at' });
  // The timeline's moment of the demo content's scheduled coming version, thirty days after the
  // seeding, named by its post, as a coming version (ADR 0025, ADR 0098), which comes before the
  // suite's own.
  const DEMO_VERSION = /^\d{1,2} [A-Z][a-z]+ \d{4} at \d\d:\d\d CES?T: Early lanterns and the library \(coming version\)$/;
  const chooseMoment = async (page, moment) => {
    const choice = momentChoice(page);
    await choice.waitFor({ timeout: ON_THE_PAGE });
    await choice.selectOption(moment);
    await choice.focus();
    // WebKit, as Safari, moves to a button by Tab with Option held.
    await page.keyboard.press(page.context().browser().browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab');
    const show = page.getByRole('region', { name: 'Live preview' }).getByRole('button', { name: 'Show', exact: true });
    assert.equal(await show.evaluate((button) => button.getRootNode().activeElement === button), true, 'the button is next by the keyboard');
    await Promise.all([page.waitForEvent('load'), page.keyboard.press('Enter')]);
  };
  // A page in a tab until `locator()` finds what it waits for, its moment being prepared or the
  // preview reading what is saved meanwhile.
  const shownIn = async (page, path, locator) => {
    const until = Date.now() + ON_THE_PAGE * 2;
    for (;;) {
      if (path !== null) await page.goto(`${site.origin.preview}${path}`);
      try {
        await locator().first().waitFor({ timeout: 4000 });
        return;
      } catch {
        assert.ok(Date.now() < until, `${path ?? page.url()} never showed it`);
        if (path === null) await page.reload();
      }
    }
  };

  describe('to someone without a session', () => {
    test('stands, and shows nothing but the way to sign in', async () => {
      assert.equal((await fetchAgain(`${site.origin.preview}/_konzilo/preview/health`)).status, 200);
      const visit = await fetchAgain(`${site.origin.preview}${ARTICLE}`, { redirect: 'manual', headers: { 'sec-fetch-dest': 'document', accept: 'text/html' } });
      assert.equal(visit.status, 303);
      const to = visit.headers.get('location');
      assert.ok(to.startsWith(`${site.origin.git}/login/oauth/authorize?`), to);
      assert.equal(visit.headers.get('x-robots-tag'), 'noindex, nofollow');
      // The proxy lets the way through, and Forgejo asks for a sign-in.
      const forgejo = await fetchAgain(to, { redirect: 'manual' });
      assert.ok([302, 303].includes(forgejo.status), String(forgejo.status));
      assert.match(forgejo.headers.get('location'), /\/user\/login/);
      for (const path of ['/', '/robots.txt', '/@fs/secret/read-token', '/site-description.json']) {
        const answer = await fetchAgain(`${site.origin.preview}${path}`);
        assert.equal(answer.status, 403, path);
        assert.equal(answer.headers.get('x-robots-tag'), 'noindex, nofollow');
        assert.match(answer.headers.get('cache-control'), /private/);
      }
    });

    test('gives no session to a credential that cannot write, or from another origin', async () => {
      const session = (headers) => fetchAgain(`${site.origin.preview}/_konzilo/preview/session`, { method: 'POST', headers });
      assert.equal((await session({ origin: site.origin.admin, authorization: 'token nothing-of-the-kind' })).status, 403);
      assert.equal((await session({ origin: site.origin.site, authorization: 'token nothing-of-the-kind' })).status, 403);
      const reader = site.compose('exec', '-T', 'preview', 'cat', '/secret/read-token').trim();
      assert.equal((await session({ origin: site.origin.admin, authorization: `token ${reader}` })).status, 403, 'its own credential can only read');
    });

    test('its credential can read the source, and nothing else', async () => {
      const reader = site.compose('exec', '-T', 'preview', 'cat', '/secret/read-token').trim();
      const api = (path, init) => fetchAgain(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${reader}`, 'content-type': 'application/json' } });
      assert.equal((await api(`/repos/${site.name}/source`)).status, 200);
      const { permissions } = await (await api(`/repos/${site.name}/source`)).json();
      assert.equal(permissions.push, false);
      const writing = await api(`/repos/${site.name}/source/contents/pages/not-allowed.md`, { method: 'POST', body: JSON.stringify({ content: 'eA==', message: 'no' }) });
      assert.ok(writing.status === 403 || writing.status === 404, String(writing.status));
    });
  });

  describe('in a tab of its own', () => {
    let browser;
    let context;
    let page;
    // Every address the tab has been at, in order.
    const went = [];

    before(async () => {
      browser = await ENGINES.chromium.launch();
      // A reader in Stockholm, whose browser says a moment in its own time zone.
      context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Stockholm' });
      page = await context.newPage();
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) went.push(frame.url());
      });
    });

    after(() => browser?.close());

    const noSession = () => context.clearCookies({ name: `${site.name}_preview` });

    test('leads a visit through Forgejo\'s sign-in and back to the address asked for, starting the preview with a notice until the page is ready', async () => {
      const notices = [];
      page.on('response', (answer) => {
        if (answer.status() === 503 && answer.url().startsWith(site.origin.preview)) notices.push(answer.url());
      });
      await page.goto(`${site.origin.preview}${ARTICLE}?from=a-tab`);
      assert.ok(page.url().startsWith(`${site.origin.git}/user/login`), page.url());
      await signInInTab(page);
      await page.getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: 240_000 });
      assert.equal(page.url(), `${site.origin.preview}${ARTICLE}?from=a-tab`);
      assert.ok(notices.length > 0, 'a notice while the preview started');
    });

    test('keeps noindex, private caching and its framing rule, and holds no token where a page could read it', async () => {
      const answer = await page.goto(`${site.origin.preview}${ARTICLE}`);
      assert.equal(answer.status(), 200);
      const headers = answer.headers();
      assert.equal(headers['x-robots-tag'], 'noindex, nofollow');
      assert.match(headers['cache-control'], /^private/);
      assert.equal(headers['content-security-policy'], `frame-ancestors ${site.origin.admin}`);
      const held = (await context.cookies(site.origin.preview)).find(({ name }) => name === `${site.name}_preview`);
      assert.equal(held.httpOnly, true);
      const readable = await page.evaluate(() => JSON.stringify([document.cookie, { ...localStorage }, { ...sessionStorage }]));
      assert.doesNotMatch(readable, new RegExp(`${site.name}_preview=|eyJ|token`, 'i'));
    });

    test('leads on by its links and the browser\'s history, as the public site does', async () => {
      await page.goto(`${site.origin.preview}${ARTICLE}`);
      const to = await page.evaluate((here) => [...document.querySelectorAll('main a[href^="/"], header a[href^="/"]')]
        .map((link) => new URL(link.href))
        .find((url) => url.pathname !== here && url.hash === '')?.pathname, ARTICLE);
      assert.ok(to, 'a link to follow');
      await page.locator(`a[href="${to}"]`).first().click();
      await page.waitForURL(`${site.origin.preview}${to}`);
      await page.goBack();
      await page.waitForURL(`${site.origin.preview}${ARTICLE}`);
      await page.getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: ON_THE_PAGE });
      await page.goForward();
      await page.waitForURL(`${site.origin.preview}${to}`);
    });

    test('still says that a form cannot send', async () => {
      await page.goto(`${site.origin.preview}/pages/contact/`);
      await page.getByText('This is a preview: the form sends nothing.').waitFor({ timeout: ON_THE_PAGE });
    });

    test('shows now what is out by now, a draft without a moment too, and a scheduled post from its moment on, chosen in its toolbar, and a refused one\'s refusal at its page, while the public site shows none of them', async () => {
      await savedAhead();
      for (const path of ['/a-draft-of-the-harbours/', '/the-harbours-to-come/', '/pages/a-refused-page/']) assert.equal((await fetch(`${site.origin.site}${path}`)).status, 404, path);
      for (const path of ['/', ARTICLE]) {
        const answer = await fetch(`${site.origin.site}${path}`);
        assert.equal(answer.status, 200, path);
        assert.doesNotMatch(await answer.text(), new RegExp(`${DRAFT}|${SCHEDULED}`), path);
      }
      // The articles' feed, as the release holds it.
      const feed = site.compose('exec', '-T', 'web', 'cat', '/srv/site/current/pages/feed/index.rss');
      assert.ok(feed.includes(ARTICLE_TITLE), 'the feed of the published articles');
      assert.doesNotMatch(feed, new RegExp(`${DRAFT}|${SCHEDULED}`));

      // Now: the draft, which has no moment, and nothing ahead.
      await shownIn(page, '/a-draft-of-the-harbours/', () => page.getByRole('heading', { level: 1, name: DRAFT, exact: true }));
      await shownIn(page, '/', () => page.locator('main .kz-post-list').getByRole('link', { name: DRAFT, exact: true }));
      assert.equal(await page.locator('main .kz-post-list').getByRole('link', { name: SCHEDULED, exact: true }).count(), 0, 'nothing ahead now');
      assert.equal(await momentChoice(page).inputValue(), 'now');
      // The timeline, each moment in the reader's own time zone, with what goes out then.
      const options = await momentChoice(page).locator('option').evaluateAll((all) => all.map((one) => one.textContent));
      assert.match(options[1], DEMO_VERSION);
      assert.deepEqual(options.toSpliced(1, 1), ['Now', `1 March 2099 at 09:00 CET: ${SCHEDULED}`, `1 June 2099 at 10:00 CEST: ${FURTHER}`]);
      assert.equal((await page.goto(`${site.origin.preview}/the-harbours-to-come/`)).status(), 404);

      // At the scheduled post's moment, in every list, page and feed that will hold it, and still
      // nothing that goes out after it; across the tab's pages.
      await page.goto(`${site.origin.preview}/`);
      await chooseMoment(page, AT);
      await shownIn(page, null, () => page.locator('main .kz-post-list').getByRole('link', { name: SCHEDULED, exact: true }));
      assert.equal(await momentChoice(page).inputValue(), AT);
      assert.equal(await page.locator('main .kz-post-list').getByRole('link', { name: FURTHER, exact: true }).count(), 0);
      await page.locator('main .kz-post-list').getByRole('link', { name: SCHEDULED, exact: true }).first().click();
      await page.getByRole('heading', { level: 1, name: SCHEDULED, exact: true }).waitFor({ timeout: ON_THE_PAGE });
      assert.equal(await momentChoice(page).inputValue(), AT, 'the moment holds across the tab\'s pages');
      await shownIn(page, ARTICLE, () => page.locator('main section[data-konzilo-beside]').getByText(SCHEDULED, { exact: true }));
      assert.equal(await page.locator('main section[data-konzilo-beside]').getByText(FURTHER, { exact: true }).count(), 0);

      // A new tab starts at now.
      const another = await context.newPage();
      try {
        await shownIn(another, '/', () => another.locator('main .kz-post-list').getByRole('link', { name: DRAFT, exact: true }));
        assert.equal(await momentChoice(another).inputValue(), 'now');
        assert.equal(await another.locator('main .kz-post-list').getByRole('link', { name: SCHEDULED, exact: true }).count(), 0);
      } finally {
        await another.close();
      }

      await page.goto(`${site.origin.preview}/pages/a-refused-page/`);
      await page.getByRole('heading', { level: 1, name: 'This page cannot be published yet' }).waitFor({ timeout: ON_THE_PAGE });
      const said = await page.locator('main').textContent();
      assert.match(said, /what is saved of ‘A <b>bold<\/b> page’/);
      assert.match(said, /the field Title: the site cannot publish a title holding HTML/);

      // Each page's toolbar says its status, and leads an Admin to its form, or, where the page is
      // built from many posts, to the editor's start.
      const forms = `${site.origin.admin}/#/collections`;
      const refusedOne = await toolbarOn(page);
      assert.match(refusedOne.says, /^Draft/);
      assert.deepEqual(refusedOne.links, [['Edit this page', `${forms}/pages/entries/a42d0000000c`]]);
      for (const [path, says, entry] of [
        ['/a-draft-of-the-harbours/', /^Draft/, 'articles/entries/a42d0000000a'],
        ['/the-harbours-to-come/', /^Scheduled: goes live 1 March 2099 at 09:00 CET/, 'articles/entries/a42d0000000b'],
        [ARTICLE, /^Published/, `articles/entries/${idOf('articles', 'golden-harbours-and-the-harbour')}`],
      ]) {
        await shownIn(page, path, () => page.getByRole('region', { name: 'Live preview' }));
        const toolbar = await toolbarOn(page);
        assert.match(toolbar.says, says, path);
        assert.deepEqual(toolbar.links, [['Edit this page', `${forms}/${entry}`]], path);
      }
      await page.goto(`${site.origin.preview}/`);
      const start = await toolbarOn(page);
      assert.match(start.says, /^Not edited in one place/);
      assert.deepEqual(start.links, [['Open the editor', `${site.origin.admin}/`]]);
      // Back to now, for what comes after.
      await chooseMoment(page, 'now');
      await shownIn(page, ARTICLE, () => page.getByRole('heading', { level: 1, name: ARTICLE_TITLE }));
      assert.equal(await momentChoice(page).inputValue(), 'now');
    });

    test('lets someone already signed in to Forgejo in without typing anything', async () => {
      await noSession();
      const from = went.length;
      await page.goto(`${site.origin.preview}${ARTICLE}`, { waitUntil: 'commit' });
      await page.getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: ON_THE_PAGE });
      assert.equal(page.url(), `${site.origin.preview}${ARTICLE}`);
      const since = went.slice(from);
      assert.ok(since.some((url) => url.startsWith(`${site.origin.git}/login/oauth/authorize`)), since.join('\n'));
      assert.ok(!since.some((url) => url.startsWith(`${site.origin.git}/user/`)), since.join('\n'));
    });

    test('refuses someone removed from the site\'s teams with a page that says who can give access, and nothing of the site', async () => {
      const token = site.state('instance-token');
      const api = (method, path) => fetch(`${site.origin.git}/api/v1${path}`, { method, headers: { authorization: `token ${token}` } });
      const teams = await (await api('GET', `/orgs/${site.name}/teams`)).json();
      const { id } = teams.find(({ name }) => name === 'admins');
      assert.equal((await api('DELETE', `/teams/${id}/members/anna`)).status, 204);
      try {
        await noSession();
        const back = page.waitForResponse((answer) => answer.url().startsWith(`${site.origin.preview}/_konzilo/preview/sign-in`));
        await page.goto(`${site.origin.preview}${ARTICLE}`, { waitUntil: 'commit' });
        assert.equal((await back).status(), 403);
        await page.getByRole('heading', { level: 1, name: 'This account may not see the preview' }).waitFor({ timeout: ON_THE_PAGE });
        assert.match(await page.locator('body').textContent(), /The site’s Admins can give it access\./);
        assert.equal(await page.getByText(ARTICLE_TITLE).count(), 0);
        assert.equal((await context.cookies(site.origin.preview)).some(({ name }) => name === `${site.name}_preview`), false, 'no session');
      } finally {
        assert.equal((await api('PUT', `/teams/${id}/members/anna`)).status, 204);
      }
    });
  });

  // The demo content's draft on its page in a tab of the preview, as a draft, and on the public
  // site nowhere.
  const seesTheDemoDraft = async (page) => {
    await shownIn(page, DEMO_DRAFT, () => page.getByRole('heading', { level: 1, name: DEMO_DRAFT_TITLE, exact: true }));
    const toolbar = await toolbarOn(page);
    assert.match(toolbar.says, /^Draft/);
    assert.deepEqual(toolbar.links, [], 'nothing to edit');
    assert.equal((await fetchAgain(`${site.origin.site}${DEMO_DRAFT}`)).status, 404);
    assert.doesNotMatch(await (await fetchAgain(`${site.origin.site}/`)).text(), new RegExp(DEMO_DRAFT_TITLE));
  };

  // A Reviewer, who reads what is coming and changes nothing (ADR 0008): one of the site's people,
  // with an account of their own, in the site's team that reads the source, who signs in with a
  // code from `konzilo-code rut`.
  describe('to a Reviewer', () => {
    let browser;
    let context;
    let page;
    let reviewer;

    before(async () => {
      reviewer = seeded(site, 'rut');
      browser = await ENGINES.chromium.launch();
      context = await browser.newContext({ locale: 'en-GB' });
      page = await context.newPage();
    }, { timeout: 120_000 });

    after(() => browser?.close());

    test('has an account of their own, with a second factor, which may read the source and write nothing to it', async () => {
      const basic = `Basic ${Buffer.from(`${reviewer.login}:${reviewer.password}`).toString('base64')}`;
      const source = `${site.origin.git}/api/v1/repos/${site.name}/source`;
      assert.notEqual((await fetch(source, { headers: { authorization: basic } })).status, 200, 'not without the second factor');
      const code = await freshCode(reviewer.login, reviewer.code);
      const as = (path, init = {}) => fetch(`${source}${path}`, { ...init, headers: { authorization: basic, 'x-forgejo-otp': code, 'content-type': 'application/json' } });
      const asked = await as('');
      assert.equal(asked.status, 200);
      const { permissions } = await asked.json();
      assert.deepEqual([permissions.pull, permissions.push], [true, false]);
      const writing = await as('/contents/pages/a-reviewers.md', { method: 'POST', body: JSON.stringify({ content: 'eA==', message: 'A Reviewer\'s change' }) });
      assert.ok([403, 404].includes(writing.status), String(writing.status));
    });

    test('signs in to the preview\'s tab, and sees the page an Editor sees there', async () => {
      await page.goto(`${site.origin.preview}${ARTICLE}`);
      assert.ok(page.url().startsWith(`${site.origin.git}/user/login`), page.url());
      await throughForgejo(page, site, page.waitForURL((url) => url.origin === site.origin.preview, { timeout: 120_000 }), reviewer);
      await page.getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: 240_000 });
      assert.equal(page.url(), `${site.origin.preview}${ARTICLE}`);
    });

    test('sees each page\'s status in the preview\'s toolbar, and no link to edit it', async () => {
      await page.goto(`${site.origin.preview}${ARTICLE}`);
      const toolbar = await toolbarOn(page);
      assert.match(toolbar.says, /^Published/);
      assert.deepEqual(toolbar.links, []);
    });

    test('sees the demo content\'s draft, which the public site does not show', () => seesTheDemoDraft(page));

    test('is told on the admin host that the account reads the preview only and can save nothing there, and is signed out', async () => {
      const editor = await context.newPage();
      await editor.goto(`${site.origin.admin}/`);
      const button = editor.getByRole('button', { name: /Forgejo/ });
      await button.waitFor();
      // Safari opened no popup for a click right after a load (ADR 0007).
      await editor.waitForTimeout(1000);
      // Signed in to Forgejo by the tab, the sign-in passes without a word.
      const [popup] = await Promise.all([context.waitForEvent('page'), button.click()]);
      await popup.waitForEvent('close', { timeout: 120_000 });
      await editor.getByText(`This account reads the site’s live preview only, and can save nothing here. The preview is at ${site.origin.preview}.`).waitFor({ timeout: 60_000 });
      assert.equal(await editor.locator('.kz-body-visual').count(), 0);
      const held = await editor.evaluate(() => {
        try {
          return JSON.parse(localStorage.getItem('sveltia-cms.user'))?.token ?? null;
        } catch {
          return null;
        }
      });
      assert.equal(held, null, 'the browser keeps no token of theirs');
    });
  });

  // A fresh start of the preview, whose dev server the tests before have started: the service makes
  // its first run over the site as it starts, and its dev server waits for someone to look, so that
  // a form opened once that run is done shows its page within a few seconds. The pane says that it
  // waits, beside a busy indicator, in longer words once the wait has lasted a moment, until the
  // frame has drawn the page (ADR 0032).
  const FIRST_RUN = /The preview made its first run over the site in (\d+\.\d) s\./g;
  const WAITED = ['Opening the preview', 'The preview is starting'];
  // Whether a dev server runs in the preview's container.
  const devServerRuns = () => site.compose('exec', '-T', 'preview', 'node', '-e', `
    const { readdirSync, readFileSync } = require('node:fs');
    console.log(readdirSync('/proc').filter((name) => /^[0-9]+$/.test(name)).some((id) => {
      try {
        return id !== String(process.pid) && readFileSync(\`/proc/\${id}/cmdline\`, 'utf8').includes('.bin/astro');
      } catch {
        return false;
      }
    }));`).trim() === 'true';
  // Chromium alone: the frame's load after its empty first document, frame by frame, and the
  // page's word that it is drawn are proved in each engine by preview-pane (ADR 0014).
  for (const engine of Object.keys(ENGINES).filter((name) => name === 'chromium')) {
    describe(`a fresh start, in ${engine}`, () => {
      test('makes its first run as it starts, starts no dev server until a form is opened, then shows the page within a few seconds, saying that it waits until it is drawn', async () => {
        const session = await openEditor(engine, site);
        try {
          const { page } = session;
          await signIn(session, site);
          const runsBefore = [...site.compose('logs', '--no-log-prefix', 'preview').matchAll(FIRST_RUN)].length;
          site.compose('restart', 'preview');
          for (let tries = 0; (await fetchAgain(`${site.origin.preview}/_konzilo/preview/health`).catch(() => null))?.status !== 200; tries += 1) {
            assert.ok(tries < 120, 'the preview stands again');
            await page.waitForTimeout(500); // before it is asked again
          }
          let runs = [];
          for (let tries = 0; runs.length <= runsBefore; tries += 1) {
            assert.ok(tries < 240, 'the preview makes its first run');
            await page.waitForTimeout(500); // before its log is read again
            runs = [...site.compose('logs', '--no-log-prefix', 'preview').matchAll(FIRST_RUN)];
          }
          assert.equal(devServerRuns(), false, 'no dev server before anyone looks');
          const opened = Date.now();
          await openPost(page);
          // What the pane shows at each frame the browser draws: its words that it waits, the busy
          // indicator beside them, the region of the page marked busy, and whether the frame
          // there has drawn its page, as the page says once it is read and drawn, or, where it says
          // nothing, its load; until the words have gone, and when, by the pane's clock.
          await paneOf(page).locator('body').evaluate((body, [words, drawnKind]) => {
            const pane = body.ownerDocument;
            const view = pane.defaultView;
            const drawn = new WeakSet();
            const watched = new WeakSet();
            const watch = () => {
              for (const frame of pane.querySelectorAll('iframe')) {
                if (watched.has(frame)) continue;
                watched.add(frame);
                frame.addEventListener('load', () => drawn.add(frame));
              }
            };
            watch();
            new view.MutationObserver(watch).observe(pane, { childList: true, subtree: true });
            view.addEventListener('message', ({ source, data }) => {
              const frame = [...pane.querySelectorAll('iframe')].find((one) => one.contentWindow === source);
              if (frame && data?.type === drawnKind) drawn.add(frame);
            });
            view.konziloSamples = [];
            view.konziloWordsGone = null;
            const sample = () => {
              const note = [...pane.querySelectorAll('[role="status"]')].find((one) => words.some((said) => one.textContent.includes(said)));
              const frame = pane.querySelector('iframe');
              view.konziloSamples.push({ note: Boolean(note), indicator: Boolean(note?.querySelector('[aria-hidden="true"]')), busy: pane.querySelector('[aria-busy="true"]') !== null, drawn: Boolean(frame && drawn.has(frame)) });
              if (!note && view.konziloSamples.some((one) => one.note)) view.konziloWordsGone ??= view.performance.timeOrigin + view.performance.now();
              if (!frame || !drawn.has(frame) || note) view.requestAnimationFrame(sample);
            };
            sample();
          }, [WAITED, DRAWN_MESSAGE]);
          await frameOf(page).getByRole('heading', { level: 1, name: POST }).waitFor({ timeout: ON_THE_PAGE });
          const shownAfter = (Date.now() - opened) / 1000;
          console.log(`# ${engine}: first run ${runs.at(-1)[1]} s at the start; the page shown ${shownAfter.toFixed(1)} s after the form was opened`);
          assert.ok(shownAfter < 8, `the page shown within a few seconds, not ${shownAfter.toFixed(1)} s`);
          const samples = await paneOf(page).locator('body').evaluate((body) => body.ownerDocument.defaultView.konziloSamples);
          assert.ok(samples.length > 1, 'frames were sampled');
          assert.deepEqual(samples.filter(({ note, drawn }) => !note && !drawn), [], 'nothing blank between the words and the page');
          assert.deepEqual(samples.filter(({ note, indicator, busy }) => note && (!indicator || !busy)), [], 'busy while the words stand');
          for (const said of WAITED) await paneOf(page).getByText(said).waitFor({ state: 'detached', timeout: ON_THE_PAGE });
          // How long the words stood once the page could be used: from when the page was read to
          // when they went, and from then to its load, which waits for its images too, each by
          // its own clock; unless the page was drawn again meanwhile.
          const wordsGone = await paneOf(page).locator('body').evaluate((body) => body.ownerDocument.defaultView.konziloWordsGone);
          const timed = await frameOf(page).locator('html').evaluate(() => new Promise((resolve) => {
            const times = () => {
              const [at] = performance.getEntriesByType('navigation');
              resolve({ began: performance.timeOrigin, read: performance.timeOrigin + at.domContentLoadedEventEnd, loaded: performance.timeOrigin + at.loadEventEnd });
            };
            if (document.readyState === 'complete') setTimeout(times);
            else window.addEventListener('load', () => setTimeout(times), { once: true });
          })).catch(() => null);
          if (timed === null || wordsGone === null || timed.began > wordsGone) console.log(`# ${engine}: the first page was drawn again before it was timed`);
          else console.log(`# ${engine}: the first page read ${Math.round(timed.read - timed.began)} ms after it was asked for, its load ${Math.round(timed.loaded - timed.read)} ms after that; the words that the pane waits went ${Math.round(wordsGone - timed.read)} ms after it was read`);
          // A later form shows its page within about a second.
          await page.goto(`${site.origin.admin}/#/collections/articles`);
          const later = Date.now();
          await openPost(page, ARTICLE_TITLE);
          await frameOf(page).getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: ON_THE_PAGE });
          console.log(`# ${engine}: a later form's page shown ${((Date.now() - later) / 1000).toFixed(1)} s after it was opened`);
          assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
        } finally {
          await session.browser.close();
        }
      });
    });
  }

  describe('to an editor', () => {
    let session;
    let page;

    before(async () => {
      session = await openEditor('chromium', site);
      ({ page } = session);
      await signIn(session, site);
      await openPost(page);
    }, { timeout: 300_000 });

    after(() => session?.browser.close());

    test('shows the page itself, on an origin of its own, in the pane', async () => {
      await frameOf(page).getByRole('heading', { level: 1, name: POST }).waitFor({ timeout: 240_000 });
      const frame = paneOf(page).locator('iframe');
      assert.ok((await frame.getAttribute('src')).startsWith(`${site.origin.preview}/`));
      assert.doesNotMatch(await frame.getAttribute('sandbox'), /allow-top-navigation/);
    });

    test('scales the page from a desktop\'s width to the pane', async () => {
      const { width, offered } = await paneOf(page).locator('iframe').evaluate((element) => ({ width: element.getBoundingClientRect().width, offered: element.offsetWidth }));
      assert.equal(offered, 1280);
      assert.ok(width < 1280 && width > 0, String(width));
    });

    // The page is laid out wider and taller than the pane and scaled down into it, so whatever the
    // page scrolls into view, as a script of the site's may, must not move it within the pane,
    // where nothing could move it back and an edge of it would stay hidden (ADR 0064).
    test('shows the page whole in the pane, whatever the page scrolls into view', async () => {
      const where = () => paneOf(page).locator('iframe').evaluate((element) => {
        const box = element.getBoundingClientRect();
        const around = element.parentElement.getBoundingClientRect();
        return [Math.round(box.x - around.x), Math.round(box.y - around.y)];
      });
      assert.deepEqual(await where(), [0, 0]);
      await frameOf(page).locator('body').evaluate((body) => {
        const far = document.createElement('div');
        far.style.cssText = 'position: absolute; top: 2000px; left: 1100px; width: 100px; height: 100px;';
        body.append(far);
        far.scrollIntoView({ block: 'start', inline: 'start', behavior: 'instant' });
        far.remove();
        window.scrollTo(0, 0);
      });
      assert.deepEqual(await where(), [0, 0]);
    });

    test('shows what is typed, after a pause, drawn again with no empty frame, and keeps the scroll position', async () => {
      const drawn = await drawnAgain(page, `${POST}, changed`);
      assert.ok(drawn.scrolled > 0, 'the page could be scrolled');
      assert.equal(drawn.now, drawn.scrolled);
      noEmptyFrame(drawn);
    });

    test('shows a change in the body', async () => {
      const paragraph = page.locator('.kz-body-visual .ProseMirror p').last();
      await paragraph.click();
      await page.keyboard.press('End');
      await page.keyboard.type(' Words only this draft holds.', { delay: 50 });
      await untilInPane(page, (frame) => frame.getByText('Words only this draft holds.'));
    });

    test('shows an image the moment it is uploaded, from the file now in the repository', async () => {
      const editor = page.locator('.kz-body-visual .ProseMirror');
      await editor.locator('> p').last().click();
      // A paragraph runs over several lines, where End goes to the end of one. The editor takes a
      // selection the page sets once the browser tells of it by selectionchange, which the editor
      // heard first; Enter before that would split the block it held.
      const atTheEnd = await editor.locator('> p').last().evaluate((paragraph) => new Promise((told) => {
        document.addEventListener('selectionchange', () => setTimeout(() => {
          const { focusNode, focusOffset, isCollapsed } = document.getSelection();
          const after = document.createRange();
          after.setStart(focusNode, focusOffset);
          after.setEnd(paragraph, paragraph.childNodes.length);
          told(isCollapsed && paragraph.contains(focusNode) && after.toString() === '');
        }), { once: true });
        const range = document.createRange();
        range.selectNodeContents(paragraph);
        range.collapse(false);
        const selection = document.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }));
      assert.equal(atTheEnd, true, 'the selection stands at the end of the last paragraph');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/image', { delay: 30 });
      await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Image' }).waitFor();
      await page.keyboard.press('Enter');
      const chooser = page.getByRole('dialog', { name: 'Choose an image' });
      await chooser.getByRole('button', { name: 'Upload a new image' }).click();
      const bytes = await sharp({ create: { width: 1400, height: 900, channels: 3, background: '#883366' } }).png().toBuffer();
      await chooser.locator('input[type=file]').setInputFiles({ name: 'just-uploaded.png', mimeType: 'image/png', buffer: bytes });
      await chooser.getByRole('textbox', { name: 'Alt text' }).fill('Uploaded this moment');
      await chooser.getByRole('button', { name: 'Upload and use' }).click();
      await chooser.waitFor({ state: 'detached', timeout: 30_000 });
      const shown = frameOf(page).locator('figure img[alt="Uploaded this moment"]').first();
      await shown.waitFor({ timeout: ON_THE_PAGE });
      assert.equal(await shown.evaluate((image) => image.decode().then(() => image.naturalWidth > 0)), true);
      assert.equal(await paneOf(page).getByRole('alert').count(), 0);

      // Its lightbox opens in the pane, and Escape there closes that, not the form.
      await shown.click();
      const large = frameOf(page).locator('dialog.kz-lightbox[open]');
      await large.waitFor();
      await page.keyboard.press('Escape');
      await large.waitFor({ state: 'hidden' });
      assert.equal(await page.locator('.kz-body-visual').count(), 1);
      await page.locator('.kz-image').last().getByRole('button', { name: 'Edit the image' }).click();
      const editing = page.getByRole('dialog', { name: 'Edit the image' });
      await editing.getByRole('button', { name: 'Remove the image' }).click();
      await editing.getByRole('button', { name: 'Remove', exact: true }).click();
      await editing.waitFor({ state: 'detached' });
    });

    test('frames the block in the field where the page is clicked, and leaves the focus in the preview', async () => {
      const sentence = frameOf(page).getByText('Words only this draft holds.');
      await sentence.waitFor({ timeout: ON_THE_PAGE });
      const field = page.locator('.kz-body-visual .ProseMirror');
      const text = await field.textContent();
      const cursor = () => page.evaluate(() => {
        const { anchorNode, anchorOffset } = document.getSelection();
        return { text: anchorNode?.textContent ?? null, anchorOffset };
      });
      const before = await cursor();
      await sentence.click();
      const ring = page.locator('.kz-body-ring');
      await ring.waitFor();
      const [around, paragraph] = await Promise.all([ring.boundingBox(), field.locator('p', { hasText: 'Words only this draft holds.' }).boundingBox()]);
      assert.ok(around.x <= paragraph.x && around.y <= paragraph.y && around.x + around.width >= paragraph.x + paragraph.width && around.y + around.height >= paragraph.y + paragraph.height, 'around the paragraph clicked');
      assert.equal(await page.evaluate(() => document.activeElement?.matches('iframe.preview') ?? false), true, 'the focus stays in the preview');
      assert.deepEqual(await cursor(), before, 'the cursor has not moved');
      await page.keyboard.type('§', { delay: 30 });
      // A key is given to the page by the time it is typed, and what the field would make of it is
      // drawn in the frames after.
      await drawn(page);
      assert.equal(await field.textContent(), text, 'a key goes nowhere into the text');
    });

    test('says why it cannot publish a draft, above the last good page', async () => {
      const title = page.getByRole('textbox', { name: 'Main headline', exact: true });
      await title.fill('');
      const refused = paneOf(page).getByRole('alert');
      await refused.waitFor({ timeout: ON_THE_PAGE });
      assert.match(await refused.textContent(), /headline/);
      assert.equal(await showingInPane(page, (frame) => frame.getByRole('heading', { level: 1, name: `${POST}, changed` })), 1, 'the last good page stands');
      await title.fill(`${POST}, again`);
      await untilInPane(page, (frame) => frame.getByRole('heading', { level: 1, name: `${POST}, again` }));
      assert.equal(await refused.count(), 0);
    });

    test('stays on the page when a link on it is followed, and says where it would have gone', async () => {
      const frame = frameOf(page);
      const here = () => frame.locator('html').evaluate(() => location.pathname);
      const before = await here();
      const link = frame.locator('main a[href^="/"], header a[href^="/"]').first();
      const to = await link.getAttribute('href');
      await link.click();
      // The link's note alone: the pane's own, that it waits for the page, may stand beside it.
      const note = paneOf(page).getByRole('status').filter({ hasText: 'this link goes to' });
      await note.waitFor({ timeout: ON_THE_PAGE });
      assert.match(await note.textContent(), new RegExp(`this link goes to ${to}`));
      assert.equal(await here(), before);
      assert.equal(new URL(await paneOf(page).locator('iframe').getAttribute('src')).pathname, before);
    });

    test('goes on showing what is typed after that', async () => {
      const title = page.getByRole('textbox', { name: 'Main headline', exact: true });
      await title.fill(`${POST}, still here`);
      await untilInPane(page, (frame) => frame.getByRole('heading', { level: 1, name: `${POST}, still here` }));
    });

    test('says where a link leads when a rule of the site redirects it, and follows nothing', async () => {
      // A rule, saved as an Admin saves one, as the preview's next run reads it.
      const token = await page.evaluate(() => JSON.parse(localStorage.getItem('sveltia-cms.user')).token);
      const headers = { authorization: `token ${token}`, 'content-type': 'application/json' };
      const file = `${site.origin.git}/api/v1/repos/${site.name}/source/contents/redirects.json`;
      const { sha } = await (await fetch(file, { headers })).json();
      const content = Buffer.from(JSON.stringify({ rules: [{ from: '/an-old-address/', to: '/a-new-address/', status: 302 }] })).toString('base64');
      assert.equal((await fetch(file, { method: 'PUT', headers, body: JSON.stringify({ content, sha, message: 'A rule' }) })).status, 200);
      const { request } = page.context();
      const title = page.getByRole('textbox', { name: 'Main headline', exact: true });
      for (let tried = 0; ; tried += 1) {
        await title.fill(`${POST}, ${tried}`);
        await page.waitForTimeout(3000); // for the next run, which reads what is saved, to come
        if ((await request.get(`${site.origin.preview}/an-old-address/`, { maxRedirects: 0 })).status() === 302) break;
        assert.ok(tried < 20, 'the preview never read the rule');
      }

      const frame = frameOf(page);
      await frame.getByRole('heading', { level: 1 }).waitFor({ timeout: ON_THE_PAGE });
      const before = await frame.locator('html').evaluate(() => location.pathname);
      await frame.locator('body').evaluate((body) => {
        const link = document.createElement('a');
        link.id = 'to-a-rule';
        link.href = '/an-old-address/';
        link.textContent = 'To a rule';
        link.style.cssText = 'position: fixed; top: 0; left: 0; z-index: 100000; background: white;';
        body.append(link);
      });
      await frame.locator('#to-a-rule').click();
      // Said at once, as the pane hears of the click, and what a visitor meets there once the gate
      // has looked, so that a wait that ends says which of the two never came.
      const note = paneOf(page).getByRole('status').filter({ hasText: 'this link goes to /an-old-address/' });
      await note.waitFor({ timeout: ON_THE_PAGE });
      await note.getByText('That address redirects to /a-new-address/ (302).').waitFor({ timeout: ON_THE_PAGE });
      assert.equal(await frame.locator('html').evaluate(() => location.pathname), before);
    });

    test('has no sitemap, robots, feeds, llms.txt or Markdown alternates, whoever asks', async () => {
      const { request } = page.context();
      const address = new URL(await paneOf(page).locator('iframe').getAttribute('src')).pathname;
      for (const path of ['/robots.txt', '/sitemap.xml', '/sitemap-1.xml', '/llms.txt', '/llms-full.txt', '/feed.xml', '/index.xml', `${address}index.md`]) {
        const answer = await request.get(`${site.origin.preview}${path}`);
        assert.ok(answer.status() >= 400, `${path}: ${answer.status()}`);
      }
      const shown = await request.get(`${site.origin.preview}${address}`);
      assert.equal(shown.status(), 200);
      assert.equal(shown.headers()['x-robots-tag'], 'noindex, nofollow');
      assert.equal(shown.headers()['x-frame-options'], undefined);
      assert.equal(shown.headers()['content-security-policy'], `frame-ancestors ${site.origin.admin}`);
      assert.doesNotMatch(await shown.text(), /rel="alternate"[^>]*text\/markdown/);
    });

    test('keeps every secret out of a dev server\'s reach', async () => {
      const { request } = page.context();
      const secret = site.compose('exec', '-T', 'preview', 'cat', '/secret/read-token').trim();
      const paths = [
        '/@fs/secret/read-token',
        '/@fs//secret/read-token',
        '/@fs/secret/read-token?raw',
        '/@fs/secret/read-token?import&raw',
        '/@fs/site/local-secrets/account-password',
        '/@fs/work/source/.git/config',
        '/@fs/proc/self/environ',
        '/@fs/run/secrets/instance-password',
        '/local-secrets/account-password',
        '/.env',
        '/.git/config',
        '/../secret/read-token',
        '/..%2fsecret/read-token',
      ];
      for (const path of paths) {
        const answer = await request.get(`${site.origin.preview}${path}`);
        const text = await answer.text();
        assert.ok(!text.includes(secret), `${path} shows the credential`);
        assert.notEqual(answer.status() === 200 && /export default "/.test(text) && text.includes('read-token'), true, path);
      }
      const environment = site.compose('exec', '-T', 'preview', 'node', '-e', `
        const { readdirSync, readFileSync } = require('node:fs');
        for (const id of readdirSync('/proc').filter((name) => /^[0-9]+$/.test(name))) {
          try {
            if (id !== String(process.pid) && readFileSync(\`/proc/\${id}/cmdline\`, 'utf8').includes('.bin/astro')) console.log(readFileSync(\`/proc/\${id}/environ\`, 'utf8').replaceAll('\\0', '\\n'));
          } catch {}
        }`);
      assert.doesNotMatch(environment, /TOKEN|PASSWORD|SECRET|KONZILO_ADMIN|KONZILO_REPOSITORY/);
      assert.match(environment, /KONZILO_PREVIEW=1/);
    });

    test('leads from a page in a tab of its own to its post\'s form, by the toolbar the pane does not show', async () => {
      assert.equal(await frameOf(page).locator('konzilo-preview-toolbar').count(), 0, 'none in the pane');
      // Signed in to Forgejo, the editor's browser passes its sign-in without a word.
      const tab = await session.context.newPage();
      session.watch(tab);
      try {
        await tab.goto(`${site.origin.preview}${ARTICLE}`);
        await tab.getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: 120_000 });
        await tab.getByRole('region', { name: 'Live preview' }).getByRole('link', { name: 'Edit this page' }).click();
        await tab.waitForURL(`${site.origin.admin}/#/collections/articles/entries/${idOf('articles', 'golden-harbours-and-the-harbour')}`);
        const headline = tab.getByRole('textbox', { name: 'Main headline', exact: true });
        await headline.waitFor({ timeout: 60_000 });
        assert.equal(await headline.inputValue(), ARTICLE_TITLE);
        assert.equal(session.context.pages().length, 2, 'in the same tab');
      } finally {
        await tab.close();
      }
    });

    test('leads from a term\'s page in a tab of its own to the term\'s form', async () => {
      const tab = await session.context.newPage();
      session.watch(tab);
      try {
        await tab.goto(`${site.origin.preview}/category/meadows/`);
        await tab.getByRole('heading', { level: 1, name: 'Meadows' }).waitFor({ timeout: 120_000 });
        await tab.getByRole('region', { name: 'Live preview' }).getByRole('link', { name: 'Edit the term' }).click();
        await tab.waitForURL(`${site.origin.admin}/#/collections/categories/entries/${idOf('categories', 'meadows')}`);
        const name = tab.getByRole('textbox', { name: 'Name', exact: true });
        await name.waitFor({ timeout: 60_000 });
        assert.equal(await name.inputValue(), 'Meadows');
        assert.equal(session.context.pages().length, 2, 'in the same tab');
      } finally {
        await tab.close();
      }
    });

    // The start page an Admin chooses, as the page for addresses not found is chosen: the page's
    // form opens as any page's, the pane beside it shows the page at /, and so does the public site
    // once it is built (ADR 0033).
    test('shows a page an Admin chose as the start page at /, in the pane beside its form and on the public site', async () => {
      const START = 'Hidden gardens and the valley';
      const id = idOf('pages', 'hidden-gardens-and-the-valley');
      const token = await page.evaluate(() => JSON.parse(localStorage.getItem('sveltia-cms.user')).token);
      const headers = { authorization: `token ${token}`, 'content-type': 'application/json' };
      const file = `${site.origin.git}/api/v1/repos/${site.name}/source/contents/settings.json`;
      const { sha, content } = await (await fetch(file, { headers })).json();
      const settings = JSON.parse(Buffer.from(content, 'base64').toString('utf8'));
      const save = async (value, at, message) => {
        const answer = await fetch(file, { method: 'PUT', headers, body: JSON.stringify({ content: Buffer.from(`${JSON.stringify(value, null, 2)}\n`).toString('base64'), sha: at, message }) });
        assert.equal(answer.status, 200);
        return (await answer.json()).content.sha;
      };
      const chosen = await save({ ...settings, startPage: { page: id } }, sha, 'Choose a start page');
      const tab = await session.context.newPage();
      session.watch(tab);
      try {
        // The preview reads what is saved at most every ten seconds, so the form is opened again
        // until its pane shows the page where the choice puts it.
        const address = async () => {
          const frame = paneOf(tab).locator('iframe');
          await frame.waitFor({ timeout: ON_THE_PAGE });
          return new URL(await frame.getAttribute('src')).pathname;
        };
        for (let tried = 0; ; tried += 1) {
          // A second goto to the same address changes no more than its fragment, and loads nothing.
          if (tried === 0) await tab.goto(`${site.origin.admin}/#/collections/pages/entries/${id}`);
          else await tab.reload();
          await tab.locator('.kz-body-visual .ProseMirror').waitFor({ timeout: 60_000 });
          assert.equal(await tab.getByRole('textbox', { name: 'Title', exact: true }).inputValue(), START);
          await tab.waitForTimeout(3000); // for the pane to show the page the form is at
          if (await address() === '/') break;
          assert.ok(tried < 10, 'the preview never read the choice');
        }
        await frameOf(tab).getByRole('heading', { level: 1, name: START }).waitFor({ timeout: ON_THE_PAGE });
        for (let waited = 0; !/<h1 [^>]*>Hidden gardens and the valley<\/h1>/.test(await (await fetch(`${site.origin.site}/`)).text()); waited += 2000) {
          assert.ok(waited < 180_000, 'the public site never showed the chosen page at /');
          await tab.waitForTimeout(2000); // before the public site is asked again
        }
        assert.equal((await fetch(`${site.origin.site}/pages/hidden-gardens-and-the-valley/`, { redirect: 'manual' })).status, 301);
      } finally {
        await tab.close();
        await save(settings, chosen, 'Choose no start page');
      }
    });

    test('leaves the page that has been saved, and what is published, as they are', async () => {
      const answer = await fetch(`${site.origin.site}/`);
      assert.equal(answer.status, 200);
      assert.doesNotMatch(await answer.text(), /Words only this draft holds/);
      const held = await fetch(`${site.origin.site}/pages/`);
      assert.doesNotMatch(await held.text(), /Words only this draft holds/);
    });

    test('asks nothing outside this copy of the site, breaks no policy and reports no error', () => {
      assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
    });
  });

  describe('a new post', () => {
    let session;
    let page;

    before(async () => {
      session = await openEditor('chromium', site);
      ({ page } = session);
      await signIn(session, site);
    }, { timeout: 300_000 });

    after(() => session?.browser.close());

    const newEntry = (collection) => openNew(page, collection);

    test('has a page before it has been saved', async () => {
      await newEntry('pages');
      await page.getByRole('textbox', { name: 'Title', exact: true }).fill('A page nobody has saved');
      await frameOf(page).getByRole('heading', { level: 1, name: 'A page nobody has saved' }).waitFor({ timeout: ON_THE_PAGE });
    });

    test('of a type without an address shows its body alone, drawn by the site\'s design, on a page of the preview\'s own', async () => {
      await newEntry('callouts');
      await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Join us at the harbour');
      await page.locator('.kz-body-visual .ProseMirror').first().click();
      await page.keyboard.type('Words of the insert alone.', { delay: 50 });
      await frameOf(page).locator('main.kz-body-text').getByText('Words of the insert alone.').waitFor({ timeout: ON_THE_PAGE });
      assert.ok((await paneOf(page).locator('iframe').getAttribute('src')).startsWith(`${site.origin.preview}/_konzilo/preview/insert/callouts/join-us-at-the-harbour/`));
      assert.equal(await paneOf(page).getByText('This has no page of its own.').count(), 0);
    });

    test('says what it lacks while it can have no page, and shows none', async () => {
      await newEntry('articles');
      await page.getByRole('textbox', { name: 'Working name', exact: true }).fill('An article with no main headline');
      const refused = paneOf(page).getByRole('alert');
      await refused.waitFor({ timeout: ON_THE_PAGE });
      assert.match(await refused.textContent(), /no page to show/);
      assert.match(await refused.textContent(), /headline/);
      assert.equal(await paneOf(page).locator('iframe').count(), 0);
    });

    test('asks nothing outside this copy of the site, breaks no policy and reports no error', () => {
      assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
    });
  });

  for (const engine of Object.keys(ENGINES).filter((name) => name !== 'chromium')) {
    describe(`in ${engine}`, () => {
      test('shows the page, with its cookie in a frame, and keeps to it', async () => {
        const session = await openEditor(engine, site);
        try {
          await signIn(session, site);
          const { page } = session;
          await openPost(page, 'Golden harbours and the harbour');
          await frameOf(page).getByRole('heading', { level: 1, name: 'Golden harbours and the harbour' }).waitFor({ timeout: ON_THE_PAGE * 2 });
          const here = () => frameOf(page).locator('html').evaluate(() => location.pathname);
          const before = await here();
          await frameOf(page).locator('main a[href^="/"], header a[href^="/"]').first().click();
          await paneOf(page).getByRole('status').filter({ hasText: 'this link goes to' }).waitFor({ timeout: ON_THE_PAGE });
          assert.equal(await here(), before);

          // A click on the body's text frames that block in the field, and the focus stays in the
          // preview.
          const paragraph = frameOf(page).locator('p[data-konzilo-block]').first();
          const words = (await paragraph.textContent()).trim();
          const box = await paragraph.boundingBox();
          await paragraph.click({ position: { x: Math.min(box.width / 3, 120), y: Math.min(box.height / 2, 8) } });
          await page.locator('.kz-body-ring').waitFor({ timeout: 10_000 });
          const framed = await page.evaluate(() => {
            const around = document.querySelector('.kz-body-ring').getBoundingClientRect();
            return [...document.querySelectorAll('.kz-body-visual .ProseMirror :is(p, li, h2, h3, h4, h5, h6)')].find((one) => {
              const { left, top, right, bottom } = one.getBoundingClientRect();
              return left >= around.left && top >= around.top && right <= around.right && bottom <= around.bottom;
            })?.textContent ?? '';
          });
          assert.equal(framed.trim().slice(0, 40), words.slice(0, 40));
          assert.equal(await page.evaluate(() => document.activeElement?.matches('iframe.preview') ?? false), true, 'the focus stays in the preview');

          // A change is drawn again in place, on a page long enough to be scrolled in the pane.
          await page.goto(`${site.origin.admin}/#/collections/articles`);
          await openPost(page, 'Every element of body text');
          await frameOf(page).getByRole('heading', { level: 1, name: 'Every element of body text' }).waitFor({ timeout: ON_THE_PAGE * 2 });
          const drawn = await drawnAgain(page, 'Every element, drawn again');
          assert.ok(drawn.scrolled > 0, 'the page could be scrolled');
          assert.equal(drawn.now, drawn.scrolled);
          noEmptyFrame(drawn);
          assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
        } finally {
          await session.browser.close();
        }
      });
    });
  }

  // A tab of its own signs in through Forgejo in every engine, with its cookies, and shows the site
  // at a moment of its timeline chosen in its toolbar, across its pages (ADR 0032).
  for (const engine of Object.keys(ENGINES).filter((name) => name !== 'chromium')) {
    describe(`in a tab of its own, in ${engine}`, () => {
      test('signs in through Forgejo and shows the page asked for, at the moment chosen in its toolbar', async () => {
        await savedAhead();
        const browser = await ENGINES[engine].launch();
        try {
          const page = await (await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Stockholm' })).newPage();
          await page.goto(`${site.origin.preview}${ARTICLE}`);
          await signInInTab(page);
          await page.getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: ON_THE_PAGE * 2 });
          assert.equal(page.url(), `${site.origin.preview}${ARTICLE}`);
          await shownIn(page, null, () => momentChoice(page));
          assert.equal(await momentChoice(page).inputValue(), 'now');
          assert.equal(await page.locator('main section[data-konzilo-beside]').getByText(SCHEDULED, { exact: true }).count(), 0);
          const options = await momentChoice(page).locator('option').evaluateAll((all) => all.map((one) => one.textContent));
          assert.match(options[1], DEMO_VERSION);
          assert.deepEqual(options.toSpliced(1, 1), ['Now', `1 March 2099 at 09:00 CET: ${SCHEDULED}`, `1 June 2099 at 10:00 CEST: ${FURTHER}`]);
          await chooseMoment(page, FURTHER_AT);
          await shownIn(page, null, () => page.locator('main section[data-konzilo-beside]').getByText(FURTHER, { exact: true }));
          assert.equal(await momentChoice(page).inputValue(), FURTHER_AT);
          await page.goto(`${site.origin.preview}/`);
          await shownIn(page, null, () => page.locator('main .kz-post-list').getByRole('link', { name: SCHEDULED, exact: true }));
          assert.equal(await momentChoice(page).inputValue(), FURTHER_AT, 'the moment holds across the tab\'s pages');
        } finally {
          await browser.close();
        }
      });
    });
  }

  // The pane beside a post's form shows the moment the post goes out, follows a moment changed in
  // the form before it is saved, and the editor's link to the live preview leads to its page at that
  // moment, here in a new tab by the browser's own means, the preview beside the form or in a window
  // of its own (ADR 0032).
  for (const engine of Object.keys(ENGINES)) {
    describe(`the pane at its post's moment, in ${engine}`, () => {
      test('shows a scheduled post\'s page at its moment, follows its moment as it changes, and leads to it at that moment', async () => {
        await savedAhead();
        // The form takes a moment in the browser's time zone (ADR 0083): in UTC, 09:00 is 09:00Z.
        const session = await openEditor(engine, site, { timeZone: 'UTC' });
        try {
          await signIn(session, site);
          const { page } = session;
          await page.goto(`${site.origin.admin}/#/collections/articles`);
          await openPost(page, SCHEDULED);
          // Its page is nowhere now: the pane shows it at its moment, where what goes out later is not.
          await frameOf(page).getByRole('heading', { level: 1, name: SCHEDULED }).waitFor({ timeout: ON_THE_PAGE * 2 });
          const momentInPane = async () => new URL(await paneOf(page).locator('iframe').getAttribute('src')).searchParams.get('konzilo-moment');
          assert.equal(await momentInPane(), AT);
          await untilInPane(page, (frame) => frame.locator('main section[data-konzilo-beside]'));
          assert.equal(await readOfPage(frameOf(page), frameOf(page).locator('main section[data-konzilo-beside]').getByText(FURTHER, { exact: true }), (all) => all.length), 0);
          const date = page.locator('[data-key-path="group-status.date"] input[type="datetime-local"]');
          await date.scrollIntoViewIfNeeded();
          await date.fill('2099-08-01T09:00');
          // The page is drawn again at the new moment, and shows what goes out before it.
          await untilInPane(page, (frame) => frame.locator('main section[data-konzilo-beside]').getByText(FURTHER, { exact: true }), ON_THE_PAGE * 2);
          assert.equal(await showingInPane(page, (frame) => frame.locator('main section[data-konzilo-beside]').getByText(FURTHER, { exact: true })), 1);
          // Drawn there before the pane hears of the moment, which then names it.
          for (const deadline = Date.now() + ON_THE_PAGE; await momentInPane() !== '2099-08-01T09:00:00Z';) {
            assert.ok(Date.now() < deadline, 'the pane never named the new moment');
            await new Promise((go) => setTimeout(go, 100));
          }
          // The link is in the form's toolbar, wherever the preview stands.
          const live = page.getByRole('link', { name: 'Live preview', exact: true });
          assert.equal(await paneOf(page).getByRole('link', { name: 'Live preview', exact: true }).count(), 0, 'not in the pane');
          const openedAt = async () => {
            const [tab] = await Promise.all([page.context().waitForEvent('page'), live.click({ modifiers: ['ControlOrMeta'] })]);
            await tab.getByRole('heading', { level: 1, name: SCHEDULED }).waitFor({ timeout: ON_THE_PAGE * 2 });
            await momentChoice(tab).waitFor({ timeout: ON_THE_PAGE });
            assert.equal(await momentChoice(tab).inputValue(), '2099-08-01T09:00:00Z');
            assert.equal(new URL(tab.url()).searchParams.get('konzilo-moment'), null, 'the moment is the tab\'s, not its address\'s');
            await tab.close();
          };
          await openedAt();
          const [popup] = await Promise.all([page.context().waitForEvent('page'), viewIn(page, /own window/)]);
          try {
            await inWindow(popup).frame.getByRole('heading', { level: 1, name: SCHEDULED }).waitFor({ timeout: ON_THE_PAGE * 2 });
            await openedAt();
          } finally {
            await viewIn(page, /beside/);
            if (!popup.isClosed()) await popup.waitForEvent('close');
          }
          assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
        } finally {
          await session.browser.close();
        }
      });
    });
  }

  // Whatever moment an editor gives a post that waits, its frame goes from the page it had to the
  // page at the new moment, and shows nothing else meanwhile: a scheduled post, in the pane and in
  // the window of its own, a post its publishing set holds back to the set's moment (ADR 0084), and
  // a coming version of a published post (ADR 0098). Each of its own, saved as anna saves, so that
  // what the other tests list stays as they list it.
  const MOVED = { file: 'articles/a42d00000010.md', title: 'The harbours on the move', at: '2099-04-01T08:00:00Z' };
  const TOGETHER = { file: 'articles/a42d00000011.md', title: 'The harbours together', at: '2099-03-15T08:00:00Z', shownAt: '2099-05-01T08:00:00Z' };
  const ALONGSIDE = { file: 'articles/a42d00000012.md', title: 'The harbours alongside', at: '2099-05-01T08:00:00Z' };
  const VERSION = { file: 'articles-coming/c42d00000010.md', title: 'The harbour, renewed', at: '2099-04-15T08:00:00Z' };
  let savingToMove = null;
  const savedToMove = () => {
    savingToMove ??= (async () => {
      const { save, golden, article, built } = await sourceOf();
      await save(MOVED.file, article(MOVED.title, 'the-harbours-on-the-move', 'scheduled', MOVED.at));
      await save(ALONGSIDE.file, article(ALONGSIDE.title, 'the-harbours-alongside', 'scheduled', ALONGSIDE.at));
      await save(TOGETHER.file, article(TOGETHER.title, 'the-harbours-together', 'scheduled', TOGETHER.at));
      await save('publishing-sets.json', `${JSON.stringify({ sets: [{ members: [TOGETHER, ALONGSIDE].map(({ file }) => ({ post: idIn(file) })) }] }, null, 2)}\n`);
      await save(VERSION.file, golden
        .replace(/^title: .*$/m, `title: ${JSON.stringify(VERSION.title)}`)
        .replace(/^headline: .*$/m, `headline: ${JSON.stringify(VERSION.title)}`)
        .replace(/^status: .*$/m, `status: "scheduled"\nmoment: ${VERSION.at}\nversionOf: ${JSON.stringify(idOf('articles', 'golden-harbours-and-the-harbour'))}`)
        .replace(/^eyebrow: .*\n/m, ''));
      await built({ [MOVED.file]: 'scheduled', [ALONGSIDE.file]: 'scheduled', [TOGETHER.file]: 'held-back' });
    })();
    return savingToMove;
  };
  for (const engine of Object.keys(ENGINES)) {
    describe(`a post whose moment is moved, in ${engine}`, () => {
      test('keeps its page until the page at the new moment is drawn, moved later and earlier and its date cleared, in the pane and in the window of its own', { timeout: 600_000 }, async () => {
        await savedToMove();
        const session = await openEditor(engine, site, { timeZone: 'UTC' });
        try {
          await signIn(session, site);
          const { page } = session;
          const trail = await trailIn(session);
          // The heading of the page in the frame, and the moment its address names, read at once, and
          // none where another page came as it was read.
          const shownIn = (view) => readOfPage(view.frame, view.frame.locator('h1'), (all) => all.map((one) => [one.textContent.trim(), new URLSearchParams(one.ownerDocument.location.search).get('konzilo-moment')])).catch((error) => {
            if (/context was destroyed|frame was detached/i.test(error.message)) return [];
            throw error;
          });
          const untilShown = async (view, title, moment) => {
            for (const deadline = Date.now() + ON_THE_PAGE * 2; ;) {
              const shown = await shownIn(view);
              if (shown.length === 1 && shown[0][0] === title && shown[0][1] === moment) return;
              assert.ok(Date.now() < deadline, `the page at ${moment} was never shown: ${JSON.stringify(shown)}: ${JSON.stringify(trail)}`);
              await new Promise((go) => setTimeout(go, 100));
            }
          };
          const opened = async ({ file, title, at, shownAt = at }, view) => {
            const [collection] = file.split('/');
            await page.goto(`${site.origin.admin}/#/collections/${collection}/entries/${idIn(file)}`);
            await untilShown(view, title, shownAt);
          };
          // The moment written into the form, and what the frame met until it showed the page there,
          // kept where any of it was another page than the post's. A date cleared, `to` empty, is
          // refused, and the page stays where it was.
          const others = [];
          const moved = async ({ title }, view, field, to, shownAt = to) => {
            const from = trail.length;
            const control = page.locator(`[data-key-path="group-status.${field}"] input[type="datetime-local"]`);
            await control.scrollIntoViewIfNeeded();
            await control.fill(to.slice(0, 16));
            for (const deadline = Date.now() + ON_THE_PAGE; to === '' && !trail.slice(from).some(({ refused }) => refused > 0);) {
              assert.ok(Date.now() < deadline, `the cleared date was never refused: ${JSON.stringify(trail.slice(from))}`);
              await new Promise((go) => setTimeout(go, 100));
            }
            await untilShown(view, title, shownAt);
            const met = trail.slice(from);
            if (met.some(({ status, drawn }) => status >= 400 || (drawn !== undefined && drawn !== title))) others.push({ title, to, met });
          };
          const LATER = '2099-08-01T09:00:00Z';
          const EARLIER = '2099-02-01T09:00:00Z';
          await opened(MOVED, inPane(page));
          await moved(MOVED, inPane(page), 'date', LATER);
          await moved(MOVED, inPane(page), 'date', EARLIER);
          await moved(MOVED, inPane(page), 'date', '', EARLIER);
          await moved(MOVED, inPane(page), 'date', LATER);
          await moved(MOVED, inPane(page), 'date', EARLIER);
          const [popup] = await Promise.all([page.context().waitForEvent('page'), viewIn(page, /own window/)]);
          session.watch(popup);
          try {
            await untilShown(inWindow(popup), MOVED.title, EARLIER);
            await moved(MOVED, inWindow(popup), 'date', LATER);
            await moved(MOVED, inWindow(popup), 'date', EARLIER);
          } finally {
            await viewIn(page, /beside/);
            if (!popup.isClosed()) await popup.waitForEvent('close');
          }
          // A set goes out at its last member's moment, whichever member that is.
          await opened(TOGETHER, inPane(page));
          await moved(TOGETHER, inPane(page), 'date', LATER);
          await moved(TOGETHER, inPane(page), 'date', EARLIER, ALONGSIDE.at);
          await opened(VERSION, inPane(page));
          await moved(VERSION, inPane(page), 'moment', LATER);
          await moved(VERSION, inPane(page), 'moment', EARLIER);
          assert.equal(others.length, 0, JSON.stringify(others, null, 1));
          assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
        } finally {
          await session.browser.close();
        }
      });
    });
  }

  // The dev server has a page drawn again over a channel the page opens with a script of its own,
  // which here comes a second late, as over a slow connection. The next draft is shown before that,
  // so the page of the one before never hears of it (ADR 0032).
  for (const engine of Object.keys(ENGINES)) {
    describe(`on a slow connection, in ${engine}`, () => {
      test('shows the last words written, though the page they came after could not hear of them, and draws a page that shows them once', async () => {
        const session = await openEditor(engine, site);
        try {
          await signIn(session, site);
          const { page } = session;
          // Each page the frame is answered with, by its main headline, read from the answer itself:
          // Playwright's Firefox at times loses the frame as its page is drawn again, and then tells
          // nothing of what the page there does.
          const pages = [];
          session.context.on('response', (response) => {
            if (new URL(response.url()).origin !== site.origin.preview || !response.request().isNavigationRequest()) return;
            const one = { status: response.status(), headline: null };
            pages.push(one);
            response.text().then((html) => {
              one.headline = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1].replace(/<[^>]*>/g, '').trim() ?? null;
            }, () => {});
          });
          const untilAnswered = async (headline) => {
            for (const deadline = Date.now() + ON_THE_PAGE; pages.at(-1)?.headline !== headline;) {
              assert.ok(Date.now() < deadline, `the page never came to show ${headline}: ${JSON.stringify(pages)}`);
              await new Promise((go) => setTimeout(go, 50));
            }
          };
          const title = page.getByRole('textbox', { name: 'Main headline', exact: true });
          await openPost(page, ARTICLE_TITLE);
          await untilAnswered(ARTICLE_TITLE);
          await page.waitForTimeout(2000); // for the draft the pane sends on opening to have the page drawn again

          // Written, a pause, some more, and no more than that.
          await session.context.route('**/@vite/client*', async (route) => {
            await new Promise((go) => setTimeout(go, 1000));
            await route.continue().catch(() => {});
          });
          const first = pages.length;
          const sent = page.waitForRequest((request) => request.url().endsWith(DRAFT_PATH));
          await title.fill('Words written first');
          await sent;
          await title.fill('Words written last');
          await untilAnswered('Words written last');
          await page.waitForTimeout(3000); // for the page to be drawn once more, should it be, which nothing tells of
          assert.equal(pages.at(-1).headline, 'Words written last');
          assert.ok(pages.length - first <= 3, `the page went round: ${JSON.stringify(pages.slice(first))}`);

          // The page's channel is open by now, so that the dev server tells it, and the pane too.
          const then = pages.length;
          await title.fill('Words written after a while');
          await untilAnswered('Words written after a while');
          await page.waitForTimeout(3000); // for the page to be drawn once more, should it be, which nothing tells of
          assert.deepEqual(pages.slice(then), [{ status: 200, headline: 'Words written after a while' }], 'drawn once');
          if (engine !== 'firefox') assert.equal(await inPane(page).frame.locator('h1').first().textContent(), 'Words written after a while');
          assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
        } finally {
          await session.browser.close();
        }
      });
    });
  }

  // The preview's window of its own draws a page again as the pane does (ADR 0064, ADR 0067).
  for (const engine of Object.keys(ENGINES)) {
    describe(`in its window of its own, in ${engine}`, () => {
      test('draws the page again with no empty frame, at the scroll it had', async () => {
        const session = await openEditor(engine, site);
        try {
          await signIn(session, site);
          const { page } = session;
          await openPost(page, 'Every element of body text');
          const [popup] = await Promise.all([page.context().waitForEvent('page'), viewIn(page, /own window/)]);
          try {
            await inWindow(popup).frame.getByRole('heading', { level: 1, name: 'Every element of body text' }).waitFor({ timeout: ON_THE_PAGE * 2 });
            const drawn = await drawnAgain(page, 'Every element, drawn again in its window', inWindow(popup));
            assert.ok(drawn.scrolled > 0, 'the page could be scrolled');
            assert.equal(drawn.now, drawn.scrolled);
            noEmptyFrame(drawn);
          } finally {
            await viewIn(page, /beside/);
            if (!popup.isClosed()) await popup.waitForEvent('close');
          }
          assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
        } finally {
          await session.browser.close();
        }
      });
    });
  }
});
