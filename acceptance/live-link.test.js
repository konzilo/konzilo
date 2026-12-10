// The editor's link to the live preview, in a site in Compose, as an Editor and an Admin meet it:
// one link in the same place on every view, which leads in the same window from a post's form to
// the post's page, and back by the preview's toolbar, and from anywhere else to the start page; in
// a new tab by the browser's own means; with a question first where the form holds unsaved
// changes; and greyed, saying why, for a post never saved (ADR 0032).

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { idOf } from '../src/demo-source.js';
import { openEditor, openNew, seeded, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

const ARTICLE = '/golden-harbours-and-the-harbour/';
const ARTICLE_TITLE = 'Golden harbours and the harbour';
const ON_THE_PAGE = 120_000;

describe('the link to the live preview', () => {
  let site;

  before(async () => {
    site = await makeSite({ name: `accept-live-link-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
  }, { timeout: 900_000 });

  after(() => site?.remove());

  const linkIn = (page) => page.getByRole('link', { name: 'Live preview', exact: true });
  const frameOf = (page) => page.frameLocator('iframe.preview').frameLocator('iframe');
  const formAddress = () => `${site.origin.admin}/#/collections/articles/entries/${idOf('articles', 'golden-harbours-and-the-harbour')}`;
  // The article's form, once the preview beside it shows its page.
  const openArticle = async (page) => {
    await page.goto(formAddress());
    await page.getByRole('textbox', { name: 'Main headline', exact: true }).waitFor({ timeout: 60_000 });
    await frameOf(page).getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: ON_THE_PAGE });
  };
  const toolbarOf = (page) => page.getByRole('region', { name: 'Live preview' });

  describe('to an Editor', () => {
    let session;
    let page;

    before(async () => {
      session = await openEditor('chromium', site);
      ({ page } = session);
      await signIn(session, site, seeded(site, 'ebba'));
    }, { timeout: 300_000 });

    after(() => session?.browser.close());

    test('leads from a post\'s form to its page in the same window, and back to the form by the preview\'s toolbar', async () => {
      await openArticle(page);
      assert.equal(await linkIn(page).getAttribute('href'), `${site.origin.preview}${ARTICLE}?konzilo-moment=now`);
      await linkIn(page).click();
      await page.waitForURL(`${site.origin.preview}${ARTICLE}`, { timeout: ON_THE_PAGE });
      await page.getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: ON_THE_PAGE });
      assert.equal(session.context.pages().length, 1, 'in the same window');
      await toolbarOf(page).getByRole('link', { name: 'Edit this page' }).click();
      await page.waitForURL(formAddress());
      const headline = page.getByRole('textbox', { name: 'Main headline', exact: true });
      await headline.waitFor({ timeout: 60_000 });
      assert.equal(await headline.inputValue(), ARTICLE_TITLE);
    });

    test('asks first where the form holds unsaved changes, stays where told to, and keeps them as a draft backup where it leaves', async () => {
      await openArticle(page);
      const headline = page.getByRole('textbox', { name: 'Main headline', exact: true });
      await headline.fill(`${ARTICLE_TITLE}, not saved`);
      const question = page.getByRole('dialog', { name: 'Leave the form for the live preview?' });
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
      for (let tries = 0; tries < 60 && await restored.inputValue() !== `${ARTICLE_TITLE}, not saved`; tries += 1) await page.waitForTimeout(500);
      assert.equal(await restored.inputValue(), `${ARTICLE_TITLE}, not saved`);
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

    const START = () => `${site.origin.preview}/?konzilo-moment=now`;

    for (const [view, hash, shown] of [
      ['a collection\'s list', '#/collections/articles', (page) => page.getByText(ARTICLE_TITLE).first()],
      // Publishing lists every post.
      ['Publishing', '#/pages/publishing', (page) => page.getByText(ARTICLE_TITLE).first()],
      ['a settings page', '#/collections/settings/entries/settings', (page) => page.locator('[data-key-path="title"]').first()],
    ]) {
      test(`leads from ${view} to the site's start page in the same window`, async () => {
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
      });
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
  });
});
