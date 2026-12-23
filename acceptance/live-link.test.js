// The editor's link to the live preview, in a site in Compose, as an Editor and an Admin meet it:
// one link in the same place on every view, which leads in the same window from a post's form to
// the post's page, and back by the preview's toolbar, whether or not the preview beside the form is
// on or has shown the page, and from anywhere else to the start page; in a new tab by the browser's
// own means; with a question first where the form holds unsaved changes; and greyed, saying why,
// for a post never saved and one the site cannot publish (ADR 0032).
//
// The live run runs this file on a server too (PARTS in server/lib/live-part.js): a deadline
// counted here goes through waits() (lib/waits.js), and a test that needs this machine says why by
// machineNeeded() (lib/live-copy.js).

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { idOf } from '../src/demo-source.js';
import { DRAWN, errorsMet, iconOf, openNew, reported } from './lib/editor.js';
import { machineNeeded, makeSite, openEditor, seeded, signIn } from './lib/site.js';
import { until } from './lib/waits.js';

const ARTICLE = '/golden-harbours-and-the-harbour/';
const ARTICLE_TITLE = 'Golden harbours and the harbour';
const ON_THE_PAGE = 120_000;
// A page saved as anna saves it, whose title the site cannot publish, holding markup.
const REFUSED = 'a42d0000000c';

describe('the link to the live preview', () => {
  let site;

  before(async () => {
    site = await makeSite({ name: `accept-live-link-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
    const token = site.state('instance-token');
    const saved = await fetch(`${site.origin.git}/api/v1/repos/${site.name}/source/contents/pages/${REFUSED}.md?sudo=anna`, {
      method: 'POST',
      headers: { authorization: `token ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ content: Buffer.from('---\ntitle: "A <b>bold</b> page"\nslug: "a-refused-page"\nstatus: "draft"\n---\n\nWords of a page.\n').toString('base64'), message: 'A save' }),
    });
    assert.equal(saved.status, 201);
  }, { timeout: 900_000 });

  after(() => site?.remove());

  const linkIn = (page) => page.getByRole('link', { name: 'Live preview', exact: true });
  const paneOf = (page) => page.frameLocator('iframe.preview');
  const frameOf = (page) => paneOf(page).frameLocator('iframe');
  const formAddress = () => `${site.origin.admin}/#/collections/articles/entries/${idOf('articles', 'golden-harbours-and-the-harbour')}`;
  // The article's form, once the preview beside it shows its page.
  const openArticle = async (page) => {
    await page.goto(formAddress());
    await page.getByRole('textbox', { name: 'Main headline', exact: true }).waitFor({ timeout: 60_000 });
    await frameOf(page).getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: ON_THE_PAGE });
  };
  const toolbarOf = (page) => page.getByRole('region', { name: 'Live preview' });
  const START = () => `${site.origin.preview}/?konzilo-moment=now`;
  // The live preview's own address of the article, which leads on to its page.
  const ownAddress = () => `${site.origin.preview}/_konzilo/preview/post/articles/${idOf('articles', 'golden-harbours-and-the-harbour')}/`;
  // From the article's form to its page in the same window, and back to the form by the preview's
  // toolbar.
  const thereAndBack = async (session) => {
    const { page } = session;
    await linkIn(page).click();
    await page.waitForURL(`${site.origin.preview}${ARTICLE}`, { timeout: ON_THE_PAGE * 2 });
    await page.getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: ON_THE_PAGE });
    assert.equal(session.context.pages().length, 1, 'in the same window');
    await toolbarOf(page).getByRole('link', { name: 'Edit this page' }).click();
    await page.waitForURL(formAddress());
    const headline = page.getByRole('textbox', { name: 'Main headline', exact: true });
    await headline.waitFor({ timeout: 60_000 });
    assert.equal(await headline.inputValue(), ARTICLE_TITLE);
  };
  // The editor's choice of where the preview stands, from its menu.
  const viewIn = async (page, words) => {
    await page.getByRole('button', { name: 'Show Editor Options' }).click();
    await page.getByRole('menuitemradio', { name: words }).click();
  };
  // A list of the editor, `hash`, until `shown(page)` finds what it shows.
  const leadsToTheStart = async (session, hash, shown) => {
    const { page } = session;
    await page.goto(`${site.origin.admin}/${hash}`);
    await shown(page).waitFor({ timeout: 60_000 });
    const link = linkIn(page);
    await link.waitFor({ timeout: 30_000 });
    assert.equal(await link.count(), 1, 'one link');
    assert.equal(await link.getAttribute('href'), START());
    await link.click();
    await page.waitForURL(`${site.origin.preview}/`, { timeout: ON_THE_PAGE });
    await toolbarOf(page).waitFor({ timeout: ON_THE_PAGE });
    assert.equal(session.context.pages().length, 1, 'in the same window');
  };

  describe('to an Editor', () => {
    let session;
    let page;

    before(async () => {
      session = await openEditor('chromium', site);
      ({ page } = session);
      await signIn(session, site, seeded(site, 'ebba'));
    }, { timeout: 300_000 });

    after(() => session?.browser.close());

    // A fresh start of the preview, so that the pane beside the form has shown nothing yet.
    test('leads from a post\'s form to its page before the preview beside it has shown it', { skip: machineNeeded('it starts the live preview again') }, async () => {
      site.compose('restart', 'preview');
      for (let tries = 0; (await fetch(`${site.origin.preview}/_konzilo/preview/health`).catch(() => null))?.status !== 200; tries += 1) {
        assert.ok(tries < 120, 'the preview stands again');
        await page.waitForTimeout(500); // before it is asked again
      }
      await page.goto(formAddress());
      await page.getByRole('textbox', { name: 'Main headline', exact: true }).waitFor({ timeout: 60_000 });
      await linkIn(page).waitFor();
      assert.equal(await frameOf(page).getByRole('heading', { level: 1 }).count(), 0, 'the pane has shown nothing yet');
      assert.equal(await linkIn(page).getAttribute('href'), ownAddress());
      await thereAndBack(session);
      // The address answers so, with a notice that loads itself again, for as long as the preview
      // starts.
      assert.deepEqual([...new Set(errorsMet(session.seen))], [`503 ${ownAddress()}`]);
    });

    test('leads from a post\'s form to its page in the same window, and back to the form by the preview\'s toolbar', async () => {
      await openArticle(page);
      assert.equal(await linkIn(page).getAttribute('href'), `${site.origin.preview}${ARTICLE}?konzilo-moment=now`);
      await thereAndBack(session);
    });

    test('leads from a post\'s form to its page with the preview beside the form switched off', async () => {
      await page.goto(formAddress());
      await page.getByRole('textbox', { name: 'Main headline', exact: true }).waitFor({ timeout: 60_000 });
      await viewIn(page, 'Preview: off');
      try {
        await page.goto(`${site.origin.admin}/#/collections/articles`);
        // Loaded anew, since the pane may have shown the page before it was switched off.
        await page.reload();
        await page.goto(formAddress());
        await page.getByRole('textbox', { name: 'Main headline', exact: true }).waitFor({ timeout: 60_000 });
        assert.equal(await page.locator('iframe.preview').count(), 0, 'no preview beside the form');
        assert.equal(await linkIn(page).getAttribute('href'), ownAddress());
        await thereAndBack(session);
      } finally {
        await viewIn(page, 'Preview: beside');
      }
    });

    test('leads from a collection\'s list to the site\'s start page in the same window', () => leadsToTheStart(session, '#/collections/articles', (one) => one.getByText(ARTICLE_TITLE).first()));

    test('asks first where the form holds unsaved changes, stays where told to, and keeps them as a draft backup where it leaves', async () => {
      await openArticle(page);
      const headline = page.getByRole('textbox', { name: 'Main headline', exact: true });
      await headline.fill(`${ARTICLE_TITLE}, not saved`);
      // The page beside the form shows what is typed, from the preview's host, before any save.
      await frameOf(page).getByRole('heading', { level: 1, name: `${ARTICLE_TITLE}, not saved`, exact: true }).waitFor({ timeout: ON_THE_PAGE });
      const question = page.getByRole('alertdialog', { name: 'Leave the form for the live preview?' });
      await linkIn(page).click();
      await question.waitFor();
      await question.getByRole('button', { name: 'Stay' }).click();
      await question.waitFor({ state: 'detached' });
      assert.equal(page.url(), formAddress());
      assert.equal(await headline.inputValue(), `${ARTICLE_TITLE}, not saved`);
      await linkIn(page).click();
      await question.getByRole('button', { name: 'Leave' }).click();
      await page.waitForURL(`${site.origin.preview}${ARTICLE}`, { timeout: ON_THE_PAGE });
      await page.getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: ON_THE_PAGE });
      await toolbarOf(page).getByRole('link', { name: 'Edit this page' }).click();
      await page.waitForURL(formAddress());
      // Sveltia offers the draft backup the changes were kept in, as it does for a form left.
      await page.getByText(/Do you want to restore the edited draft\?/).waitFor({ timeout: 60_000 });
      await page.getByRole('button', { name: 'Restore', exact: true }).click();
      const restored = page.getByRole('textbox', { name: 'Main headline', exact: true });
      await until('the change not saved, back in the form', async () => await restored.inputValue() === `${ARTICLE_TITLE}, not saved`);
    });

    test('draws its icon before its words, a glyph of Material Symbols, as Sveltia draws its own', async () => {
      await page.goto(`${site.origin.admin}/#/collections/articles`);
      await linkIn(page).waitFor({ timeout: 60_000 });
      assert.deepEqual(await iconOf(linkIn(page)), DRAWN);
    });

    test('is greyed in a post never saved, and says why in words', async () => {
      await openNew(page, 'articles');
      const link = linkIn(page);
      await link.waitFor();
      assert.equal(await link.getAttribute('aria-disabled'), 'true');
      assert.equal(await link.getAttribute('href'), null);
      assert.equal(await page.getByText('Save it first to see it in the live preview.').filter({ visible: true }).count(), 1);
      await link.click({ force: true });
      assert.equal(new URL(page.url()).origin, site.origin.admin, 'leads nowhere');
    });

    test('is greyed in the form of a post the site cannot publish, and says why in words', async () => {
      await page.goto(`${site.origin.admin}/#/collections/pages/entries/${REFUSED}`);
      // The preview beside the form finds what the site refuses.
      await paneOf(page).getByRole('alert').waitFor({ timeout: ON_THE_PAGE });
      const link = linkIn(page);
      await until('the link greyed once the preview has found it', async () => await link.getAttribute('aria-disabled') === 'true');
      assert.equal(await link.getAttribute('href'), null);
      assert.equal(await page.getByText('The site cannot publish this yet, so the live preview has no page for it. The form’s preview says what to change.').filter({ visible: true }).count(), 1);
      await link.click({ force: true });
      assert.equal(new URL(page.url()).origin, site.origin.admin, 'leads nowhere');
    });

    test('asks nothing outside this copy of the site, breaks no policy and reports no error', () => {
      assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
    });
  });

  describe('to an Admin', () => {
    let session;
    let page;

    before(async () => {
      session = await openEditor('chromium', site);
      ({ page } = session);
      await signIn(session, site);
    }, { timeout: 300_000 });

    after(() => session?.browser.close());

    test('leads from a post\'s form to its page in the same window, and back to the form by the preview\'s toolbar', async () => {
      await openArticle(page);
      await thereAndBack(session);
    });

    for (const [view, hash, shown] of [
      ['a collection\'s list', '#/collections/articles', (page) => page.getByText(ARTICLE_TITLE).first()],
      // Publishing lists every post.
      ['Publishing', '#/pages/publishing', (page) => page.getByText(ARTICLE_TITLE).first()],
      ['a settings page', '#/collections/settings/entries/settings', (page) => page.locator('[data-key-path="title"]').first()],
    ]) {
      test(`leads from ${view} to the site's start page in the same window`, () => leadsToTheStart(session, hash, shown));
    }

    test('opens in a new tab by a middle click or a click with the key for it, leaving the editor where it is', async () => {
      await page.goto(`${site.origin.admin}/#/collections/articles`);
      await linkIn(page).waitFor({ timeout: 60_000 });
      for (const how of [{ button: 'middle' }, { modifiers: ['ControlOrMeta'] }]) {
        const [tab] = await Promise.all([session.context.waitForEvent('page'), linkIn(page).click(how)]);
        await tab.waitForURL(`${site.origin.preview}/`, { timeout: ON_THE_PAGE });
        assert.equal(new URL(page.url()).origin, site.origin.admin);
        await tab.close();
      }
    });

    test('asks nothing outside this copy of the site, breaks no policy and reports no error', () => {
      assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
    });
  });
});
