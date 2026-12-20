// How each pane's language stands, in the pane's header, on the site in two languages the suites
// share (tests/lib/two-languages.js), in Sveltia on its test repository, with the publish status
// given as the service would answer it (ADR 0064): each pane's header shows its own language's
// status, a translation still a draft beside a live original; a language disabled for the post
// says so there, in Sveltia's word, and is enabled there; a refusal at Save names the language it is about; and a
// site in one language keeps its header as it is.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { text } from '../src/catalogues.js';
import { cmsConfig } from '../src/cms/config.js';
import { siteDescription } from '../src/site-description.js';
import { twoLanguages } from '../tests/lib/two-languages.js';
import { openNew } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';
import { routed } from './lib/routes.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const SCHEDULED_AHEAD = text('en', 'parts.scheduledAhead');
const TAG = { en_GB: 'en-GB', sv_SE: 'sv-SE' };
const answer = (posts) => ({ posts, others: { refusals: [], warnings: [] }, reason: null, at: '2026-11-25T12:00:00Z' });
const where = { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' };

describe('each pane\'s header on a site in two languages, in chromium', () => {
  let site;
  let page;
  let seen;
  const pane = (locale) => page.locator(`.pane[data-mode="edit"][data-locale="${TAG[locale]}"]`);
  // A pane's place in its header for how its language stands, the one the pane holds.
  const state = (locale) => pane(locale).locator('.konzilo-pane-state');
  const idShown = async () => /\/entries\/([^/?#]+)/.exec(await page.evaluate(() => window.location.hash))[1];
  const signedIn = () => page.evaluate(() => localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}'), token: 'a-token' })));
  // The form of a saved entry opened anew, from the collection's list, which reads how publishing
  // stands anew.
  const reopened = async (collection, id) => {
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, `#/collections/${collection}`);
    await page.locator('.pane').first().waitFor({ state: 'detached' });
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, `#/collections/${collection}/entries/${id}`);
    await pane('en_GB').waitFor();
  };
  // The Swedish form beside the English, where the second pane holds something else.
  const besideSwedish = async () => {
    if (await pane('sv_SE').count() === 0) await page.getByRole('radio', { name: /Swedish/ }).last().click();
    await pane('sv_SE').waitFor();
  };
  const statusIs = async (locale, words) => {
    const choice = pane(locale).getByRole('radio', { name: words, exact: true });
    await choice.scrollIntoViewIfNeeded();
    await choice.click();
  };

  before(async () => {
    site = await openFieldPage({ config: { ...cmsConfig(twoLanguages(), where), backend: { name: 'test-repo' } } });
    ({ page, seen } = await site.newPage({ timeZone: 'Europe/Stockholm', viewport: { width: 1600, height: 1200 } }));
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();
    await page.getByText('Articles', { exact: true }).first().waitFor();
  }, { timeout: 120_000 });

  after(() => site?.close());

  test('shows in each pane\'s header its own language\'s status, a translation still a draft beside a live original', async () => {
    let id = null;
    const file = (tag, status) => ({ file: `articles/${tag}/${id}.md`, version: 'v1', status, stillShown: false, id, type: 'article', title: 'Lamps', terms: [], warnings: [] });
    const answering = await routed(page.context(), '**/_konzilo/status', (route) => route.fulfill({ json: answer(id ? [file('en-GB', 'live'), file('sv-SE', 'draft')] : []) }));
    await signedIn();
    try {
      await openNew(page, 'articles');
      await besideSwedish();
      for (const [locale, title] of Object.entries({ en_GB: 'Lamps on the pier', sv_SE: 'Lyktor på piren' })) {
        await pane(locale).getByRole('textbox', { name: 'Working name', exact: true }).fill(title);
        await pane(locale).getByRole('textbox', { name: 'Main headline', exact: true }).fill(title);
      }
      // Not saved yet, in either language.
      for (const locale of ['en_GB', 'sv_SE']) await state(locale).getByText('Not saved yet', { exact: true }).waitFor();
      await statusIs('en_GB', 'Published');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Entry saved.').first().waitFor();
      id = await idShown();
      await reopened('articles', id);
      await besideSwedish();
      await state('en_GB').getByText('Live', { exact: true }).waitFor({ timeout: 30_000 });
      await state('sv_SE').getByText('Draft', { exact: true }).waitFor({ timeout: 30_000 });
      assert.equal(await state('en_GB').locator('[data-tone]').getAttribute('data-tone'), 'good');
      assert.equal(await state('sv_SE').locator('[data-tone]').getAttribute('data-tone'), 'quiet');
      // The dot takes its tone's colour in Sveltia's theme, light or dark, as the publishing field does.
      const themed = (name) => page.evaluate((property) => {
        const probe = document.body.appendChild(document.createElement('span'));
        probe.style.color = `var(${property})`;
        const colour = getComputedStyle(probe).color;
        probe.remove();
        return colour;
      }, name);
      const dot = (locale) => state(locale).locator('.konzilo-pane-state-dot').evaluate((element) => getComputedStyle(element).backgroundColor);
      assert.equal(await dot('en_GB'), await themed('--sui-success-foreground-color'));
      assert.equal(await dot('sv_SE'), await themed('--sui-tertiary-foreground-color'));
      // Each named by its language for a screen reader.
      assert.equal(await state('sv_SE').getByRole('status').textContent(), 'Swedish (Sweden): Draft');
      assert.equal(await state('en_GB').getByText('Draft').count(), 0, 'and nothing of the other language');
    } finally {
      await answering.off();
    }
  });

  test('names at Save the language a refusal is about, the main language\'s too', async () => {
    await openNew(page, 'articles');
    await besideSwedish();
    for (const [locale, title] of Object.entries({ en_GB: 'The interval', sv_SE: 'Pausen' })) {
      await pane(locale).getByRole('textbox', { name: 'Working name', exact: true }).fill(title);
      await pane(locale).getByRole('textbox', { name: 'Main headline', exact: true }).fill(title);
    }
    await statusIs('en_GB', 'Scheduled');
    await pane('en_GB').locator('[data-key-path="group-status.date"] input[type="datetime-local"]').fill('2001-01-01T09:00');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText(`English (UK): ${SCHEDULED_AHEAD}`).waitFor();
    await dialog.getByRole('button', { name: 'OK' }).click();
  });

  test('says in a pane\'s header that its language is disabled for the post, and enables it there', async () => {
    // A post in English alone, as a file saved before its Swedish was written leaves it.
    const id = 'f0e1d2c3b4a5';
    await page.evaluate(async ([path, contents]) => {
      let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test');
      for (const name of path.slice(0, -1)) folder = await folder.getDirectoryHandle(name, { create: true });
      const writable = await (await folder.getFileHandle(path.at(-1), { create: true })).createWritable();
      await writable.write(contents);
      await writable.close();
    }, [['articles', 'en-GB', `${id}.md`], '---\ntitle: "The winter ferry"\nheadline: "The winter ferry"\nstatus: "published"\ntranslationKey: "7c1e0b9a2d4f6385"\n---\n\nThe ferry runs all winter.\n']);
    // Sveltia reads the test repository anew as the page loads, here from the list, and a page that
    // asks before it goes is let go.
    await page.evaluate(() => {
      window.location.hash = '#/collections/articles';
    });
    await page.locator('.pane').first().waitFor({ state: 'detached' });
    const leave = (dialog) => dialog.accept();
    page.on('dialog', leave);
    try {
      await page.reload();
    } finally {
      page.off('dialog', leave);
    }
    await page.getByText('Articles', { exact: true }).first().waitFor();
    await reopened('articles', id);
    await besideSwedish();
    const off = state('sv_SE');
    await off.getByText('Disabled for this post').waitFor();
    assert.equal(await off.getByRole('status').textContent(), 'Swedish (Sweden): Disabled for this post');
    // One act has one word in the pane: the header's button and Sveltia's own in the pane's body
    // both enable the language.
    await pane('sv_SE').locator('button:not(.konzilo-pane-state-enable)').filter({ hasText: /^\s*Enable \W?Swedish \(Sweden\)\W?\s*$/ }).first().waitFor();
    await off.getByRole('button', { name: 'Enable Swedish (Sweden)', exact: true }).click();
    await pane('sv_SE').getByRole('textbox', { name: 'Working name', exact: true }).waitFor();
    await state('sv_SE').getByText('Not saved yet', { exact: true }).waitFor();
    assert.equal(await state('sv_SE').getByRole('button').count(), 0);
  });

  test('has asked nothing outside, and broken no policy', () => {
    assert.deepEqual(seen.outside, []);
    assert.deepEqual(seen.refused, []);
    assert.deepEqual(seen.errors.map((one) => one.split('\n')[0]).map((one) => one.replace(`: English (UK): ${SCHEDULED_AHEAD}`, '')), ['Error']);
  });
});

describe('the pane\'s header on a site in one language, in chromium', () => {
  let site;
  let page;
  let seen;

  before(async () => {
    const declared = JSON.parse(readFileSync(`${core}site-template/files/site-description.json`, 'utf8'));
    site = await openFieldPage({ config: { ...cmsConfig(siteDescription(declared), where), backend: { name: 'test-repo' } } });
    ({ page, seen } = await site.newPage({ viewport: { width: 1600, height: 1200 } }));
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();
    await page.getByText('Articles', { exact: true }).first().waitFor();
  }, { timeout: 120_000 });

  after(() => site?.close());

  test('keeps its header as it is, with nothing of how the language stands', async () => {
    await openNew(page, 'articles');
    await page.locator('.pane[data-mode="edit"]').first().waitFor();
    const held = page.locator('.pane[data-mode="edit"] .konzilo-pane-state');
    assert.equal(await held.count(), 1);
    assert.equal(await held.isVisible(), false);
    assert.equal(await held.innerHTML(), '');
    assert.deepEqual(seen.errors, []);
    assert.deepEqual(seen.refused, []);
  });
});
