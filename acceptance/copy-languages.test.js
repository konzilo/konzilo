// Copying from another language's form, on the site in two languages the suites share
// (tests/lib/two-languages.js), in Sveltia on its test repository (ADR 0064): the body from the
// other language with its blocks, images and links as they were, undone by Revert Changes; a field
// group from its one menu; the whole post from the pane header's menu, filling only the empty
// fields and asking before it writes over one; and never a field the same in every language, nor
// the slug. The teaser is each language's own: the Swedish pane shows its headline and text, and a
// save writes each language's into its own file.

import assert from 'node:assert/strict';
import { after, afterEach, before, describe, test } from 'node:test';

import { cmsConfig } from '../src/cms/config.js';
import { frontMatterOf } from '../src/cms/groups/source.js';
import { twoLanguages } from '../tests/lib/two-languages.js';
import { openFieldPage } from './lib/field-page.js';

const where = { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' };
const ID = 'c0ffee123456';
const KEY = '9a8b7c6d5e4f3021';
const ENGLISH_BODY = 'The keepers light every lamp at dusk.\n\n![A lamp on the quay](/media/lamp.webp)\n\nThey walk along [the harbours](/en/category/harbours/).';
// Sveltia names a language in its menus between marks that isolate its direction.
const FROM_ENGLISH = /^Copy from \W?English \(UK\)\W?$/;
const SWEDISH_BODY = 'Väktarna tänder lyktorna.';
const FILES = {
  'en-GB': `---\ntitle: "Lamps at dusk"\nimage: {"src":"/media/lamp.webp","alt":"A lamp on the quay"}\nheadline: "Lamps at dusk"\nstandfirst: "Every lamp is lit by hand."\nstatus: "published"\ntranslationKey: "${KEY}"\n---\n\n${ENGLISH_BODY}\n`,
  'sv-SE': `---\ntitle: "Lyktor i skymningen"\nheadline: "Lyktor i skymningen"\ntranslationKey: "${KEY}"\n---\n\n${SWEDISH_BODY}\n`,
};

describe('copying from the other pane\'s language, in chromium', () => {
  let site;
  let page;
  let seen;
  const pane = (tag) => page.locator(`.pane[data-mode="edit"][data-locale="${tag}"]`);
  const field = (tag, keyPath) => pane(tag).locator(`section.field[data-key-path="${keyPath}"]`);
  // A field's own menu of Sveltia's, and a group's of the core's, opened.
  const fieldMenu = async (tag, keyPath) => {
    await field(tag, keyPath).locator(':scope > header').getByRole('button', { name: 'Show Field Options' }).click();
    return page.getByRole('menu');
  };
  const groupMenu = async (tag, keyPath) => {
    await field(tag, keyPath).locator('.konzilo-group-options').click();
    return field(tag, keyPath).getByRole('menu');
  };
  const headerMenu = async (tag) => {
    await pane(tag).getByRole('button', { name: /Content Options/ }).click();
    return page.getByRole('menu');
  };
  const text = (tag, name) => pane(tag).getByRole('textbox', { name, exact: true });
  const body = (tag) => field(tag, 'body').locator('.konzilo-body-visual .ProseMirror');
  const question = () => page.locator('dialog.konzilo-question');

  before(async () => {
    site = await openFieldPage({ config: { ...cmsConfig(twoLanguages(), where), backend: { name: 'test-repo' } } });
    ({ page, seen } = await site.newPage({ viewport: { width: 1600, height: 1200 } }));
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();
    await page.getByText('Articles', { exact: true }).first().waitFor();
    // A post in both languages, its English body with an image and a link, written into the test
    // repository, which Sveltia reads anew as the page loads.
    await page.evaluate(async (files) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test', { create: true });
      for (const [path, contents] of files) {
        let folder = root;
        for (const name of path.slice(0, -1)) folder = await folder.getDirectoryHandle(name, { create: true });
        const writable = await (await folder.getFileHandle(path.at(-1), { create: true })).createWritable();
        await writable.write(contents);
        await writable.close();
      }
    }, Object.entries(FILES).map(([tag, contents]) => [['articles', tag, `${ID}.md`], contents]));
    await page.reload();
    await page.getByText('Articles', { exact: true }).first().waitFor();
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, `#/collections/articles/entries/${ID}`);
    await pane('en-GB').waitFor();
    if (await pane('sv-SE').count() === 0) await page.getByRole('radio', { name: /Swedish/ }).last().click();
    await body('sv-SE').waitFor();
  }, { timeout: 120_000 });

  after(() => site?.close());

  // Nothing a test leaves open stands in the next one's way.
  afterEach(async () => {
    await page.evaluate(() => document.querySelector('dialog.konzilo-question[open]')?.close());
    if (await page.getByRole('menu').count() > 0) await page.keyboard.press('Escape');
  });

  test('copies the body from the other language with its blocks, images and links as they were, and Revert Changes undoes it', async () => {
    assert.equal(await body('sv-SE').textContent(), SWEDISH_BODY);
    const menu = await fieldMenu('sv-SE', 'body');
    await menu.getByRole('menuitem', { name: FROM_ENGLISH }).click();
    // The Swedish body holds its own text, which the copy asks before it replaces.
    await question().getByText('Body already has content of its own in Swedish (Sweden).', { exact: false }).waitFor();
    // The choice that writes over what a field holds stands apart from the safe ones, in Sveltia's
    // colour of an error, light or dark.
    const colourOf = (button) => button.evaluate((element) => getComputedStyle(element).color);
    const danger = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = 'var(--sui-error-foreground-color)';
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    });
    assert.equal(await colourOf(question().getByRole('button', { name: 'Replace', exact: true })), danger);
    assert.notEqual(await colourOf(question().getByRole('button', { name: 'Cancel', exact: true })), danger);
    await question().getByRole('button', { name: 'Replace', exact: true }).click();
    await body('sv-SE').locator('img').waitFor({ state: 'attached' });
    assert.equal(await body('sv-SE').locator('p').first().textContent(), 'The keepers light every lamp at dusk.');
    assert.equal(await body('sv-SE').locator('img').getAttribute('alt'), 'A lamp on the quay');
    assert.equal(await body('sv-SE').getByRole('link', { name: 'the harbours' }).getAttribute('href'), '/en/category/harbours/');
    // The English body is as it was.
    assert.equal(await body('en-GB').locator('p').first().textContent(), 'The keepers light every lamp at dusk.');
    await (await fieldMenu('sv-SE', 'body')).getByRole('menuitem', { name: 'Revert Changes' }).click();
    await body('sv-SE').getByText(SWEDISH_BODY).waitFor();
    assert.equal(await body('sv-SE').locator('img').count(), 0);
  });

  test('copies a field group from its one menu, and never one the same in every language', async () => {
    await text('sv-SE', 'Main headline').fill('');
    const menu = await groupMenu('sv-SE', 'group-headline');
    await menu.getByRole('menuitem', { name: FROM_ENGLISH }).click();
    assert.equal(await question().isVisible(), false, `an empty field is filled without a question: ${await question().textContent()}`);
    await page.waitForFunction(() => document.querySelector('.pane[data-locale="sv-SE"] [data-key-path="group-headline.headline"] input')?.value === 'Lamps at dusk');
    // The publishing set is the same in every language: its menu offers no copy.
    const set = await groupMenu('en-GB', 'group-set');
    assert.equal(await set.getByRole('menuitem', { name: /Copy from/ }).count(), 0);
    await page.keyboard.press('Escape');
    // Revert Changes gives the group back what it held.
    await (await groupMenu('sv-SE', 'group-headline')).getByRole('menuitem', { name: 'Revert Changes' }).click();
    await page.waitForFunction(() => document.querySelector('.pane[data-locale="sv-SE"] [data-key-path="group-headline.headline"] input')?.value === 'Lyktor i skymningen');
  });

  test('copies the whole post filling only the empty fields, and asks before it writes over a value', async () => {
    // The English slug of its own, which a copy never takes into Swedish.
    const englishSlug = pane('en-GB').locator('[data-key-path="group-name.slug"]');
    await englishSlug.getByRole('button', { name: 'Change', exact: true }).click();
    await englishSlug.locator('input').fill('lamps-in-english');
    await englishSlug.locator('input').press('Enter');
    assert.equal(await englishSlug.locator('input').inputValue(), 'lamps-in-english');
    await (await headerMenu('sv-SE')).getByRole('menuitem', { name: FROM_ENGLISH }).click();
    const asked = question();
    await asked.waitFor();
    const words = await asked.locator('p').textContent();
    for (const label of ['Working name', 'Main headline', 'Body']) assert.match(words, new RegExp(label), `names ${label}`);
    assert.doesNotMatch(words, /Standfirst|Featured image/, 'and no field that is empty');
    await asked.getByRole('button', { name: 'Fill the empty fields only' }).click();
    await page.waitForFunction(() => document.querySelector('.pane[data-locale="sv-SE"] [data-key-path="standfirst"] textarea')?.value === 'Every lamp is lit by hand.');
    assert.equal(await text('sv-SE', 'Main headline').inputValue(), 'Lyktor i skymningen', 'a field with a value of its own is left');
    assert.equal(await body('sv-SE').textContent(), SWEDISH_BODY);
    assert.equal(await text('sv-SE', 'Working name').inputValue(), 'Lyktor i skymningen');
    // Asked again, the editor replaces them too.
    await (await headerMenu('sv-SE')).getByRole('menuitem', { name: FROM_ENGLISH }).click();
    await asked.getByRole('button', { name: 'Replace', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.pane[data-locale="sv-SE"] [data-key-path="group-headline.headline"] input')?.value === 'Lamps at dusk');
    await body('sv-SE').locator('img').waitFor({ state: 'attached' });
    // The Swedish slug follows the copied working name, as a slug that is not written follows it.
    assert.equal(await pane('sv-SE').locator('[data-key-path="group-name.slug"] input').inputValue(), 'lamps-at-dusk');
    // A copy is unsaved changes, which the pane's Revert Changes takes back, once confirmed.
    await (await headerMenu('sv-SE')).getByRole('menuitem', { name: 'Revert Changes', exact: true }).click();
    await page.locator('[role="dialog"], [role="alertdialog"]').filter({ hasText: 'Are you sure' }).getByRole('button', { name: 'Revert Changes', exact: true }).click();
    await body('sv-SE').getByText(SWEDISH_BODY).waitFor();
    assert.equal(await text('sv-SE', 'Main headline').inputValue(), 'Lyktor i skymningen');
  });

  test('shows the teaser\'s headline and text in the Swedish pane, and saves each language\'s teaser in its own file', async () => {
    // Sveltia draws a field as it comes near the pane's view, so the pane is scrolled down until
    // the teaser is there, and its bar is opened.
    const teaser = async (tag) => {
      for (let tries = 0; tries < 40 && await field(tag, 'teaser').count() === 0; tries += 1) {
        await pane(tag).locator('section.field').last().scrollIntoViewIfNeeded();
        await page.waitForTimeout(150); // for Sveltia to draw the fields that came near
      }
      const bar = field(tag, 'teaser').locator('button[aria-controls$="-item-list"]');
      await bar.scrollIntoViewIfNeeded();
      if (await bar.getAttribute('aria-expanded') === 'false') await bar.click();
      return field(tag, 'teaser');
    };
    const written = { 'en-GB': { headline: 'Lit by hand', text: 'Every lamp, at dusk.' }, 'sv-SE': { headline: 'Tända för hand', text: 'Varje lykta, i skymningen.' } };
    for (const [tag, { headline, text: words }] of Object.entries(written)) {
      const group = await teaser(tag);
      await group.getByRole('textbox', { name: 'Headline', exact: true }).fill(headline);
      await group.getByRole('textbox', { name: 'Text', exact: true }).fill(words);
    }
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Entry saved.').first().waitFor();
    const saved = await page.evaluate(async (id) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test');
      const articles = await root.getDirectoryHandle('articles');
      const read = async (tag) => (await (await (await articles.getDirectoryHandle(tag)).getFileHandle(`${id}.md`)).getFile()).text();
      return { 'en-GB': await read('en-GB'), 'sv-SE': await read('sv-SE') };
    }, ID);
    for (const [tag, teaserOf] of Object.entries(written)) assert.deepEqual(frontMatterOf(saved[tag]).teaser, teaserOf, `${tag}: ${saved[tag]}`);
  });

  test('has asked nothing outside, and broken no policy', () => {
    assert.deepEqual(seen.outside, []);
    assert.deepEqual(seen.refused, []);
    assert.deepEqual(seen.errors, []);
  });
});
