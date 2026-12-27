// A translation's revisions (ADR 0074), on a site in two languages of this test's own, in Compose:
// a form's History follows the language of the pane beside it, lists and compares that language's
// revisions, and restores into that language alone, leaving the other language's unsaved changes as
// they are. That a site in one language's History follows its one file is held in history.test.js.

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { errorsMet, reported } from './lib/editor.js';
import { makeSite, openEditor, seeded, signIn } from './lib/site.js';

// British English the main language, and Swedish; one article in both, by one translation key, so
// that the seed gives the two files one ID.
const ENGLISH = 'articles/en-GB';
const SWEDISH = 'articles/sv-SE';

let site;
let token;
let session;
let articleId;

const repository = () => `/repos/${site.name}/source`;
const api = async (path, init = {}) => {
  const answer = await fetch(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
  assert.ok(answer.ok, `${path}: ${answer.status}`);
  const text = await answer.text();
  return text ? JSON.parse(text) : null;
};
const fileOf = async (path) => {
  const { content, sha } = await api(`${repository()}/contents/${path}`);
  return { text: Buffer.from(content, 'base64').toString(), sha };
};
// A push from outside the editor, as `login`, of the file with `change` made to it.
const pushAs = async (login, path, change) => {
  const { text, sha } = await fileOf(path);
  await api(`${repository()}/contents/${path}?sudo=${login}`, {
    method: 'PUT',
    body: JSON.stringify({ content: Buffer.from(change(text)).toString('base64'), sha, message: 'A push from outside the editor' }),
  });
};
const commitsOf = async (path) => (await api(`${repository()}/commits?path=${encodeURIComponent(path)}&limit=50&stat=false&files=false&verification=false`)).map(({ sha }) => sha);
const retitled = (title) => (text) => text.replace(/^title: .*$/m, `title: "${title}"`);

before(async () => {
  site = await makeSite({ name: `accept-history-languages-${process.pid}`, people: 'anna:admin,ebba:editor' });
  const description = JSON.parse(readFileSync(join(site.directory, 'site-description.json'), 'utf8'));
  delete description.language;
  description.languages = ['en_GB', 'sv_SE'];
  writeFileSync(join(site.directory, 'site-description.json'), `${JSON.stringify(description, null, 2)}\n`);
  const content = join(site.directory, 'demo-content');
  const write = (path, text) => {
    mkdirSync(join(content, path, '..'), { recursive: true });
    writeFileSync(join(content, path), text);
  };
  write(`${ENGLISH}/lanterns.md`, '---\ntitle: "Lanterns"\ntranslationKey: "5a1d7c03e9b2f468"\n---\n\nThe lanterns of the harbour.\n');
  write(`${SWEDISH}/lanterns.md`, '---\ntitle: "Lyktor"\ntranslationKey: "5a1d7c03e9b2f468"\n---\n\nHamnens lyktor.\n');
  for (const tag of ['en-GB', 'sv-SE']) write(`settings/${tag}.json`, `${JSON.stringify({ title: tag === 'en-GB' ? 'The Lanterns' : 'Lyktorna' }, null, 2)}\n`);
  site.up('--build');
  token = site.state('instance-token');
  [articleId] = (await api(`${repository()}/contents/${ENGLISH}`)).filter(({ name }) => name.endsWith('.md')).map(({ name }) => name.replace(/\.md$/, ''));
  assert.ok(articleId, 'the article is in the source');

  // Two pushes to the translation, and one to the original after them, so that each file's
  // revisions are its own.
  await pushAs('ebba', `${SWEDISH}/${articleId}.md`, retitled('Gamla lyktor'));
  await pushAs('ebba', `${SWEDISH}/${articleId}.md`, retitled('Nya lyktor'));
  await pushAs('ebba', `${ENGLISH}/${articleId}.md`, retitled('New lanterns'));

  session = await openEditor('chromium', site);
  session.page.on('dialog', (dialog) => dialog.accept());
  await signIn(session, site, seeded(site, 'anna'));
  await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
}, { timeout: 1_200_000 });

after(async () => {
  await session?.browser.close();
  site?.remove();
});

test('a translation\'s History lists, compares and restores the translation\'s own revisions, and leaves the original\'s unsaved changes', async () => {
  const { page } = session;
  const pane = (tag) => page.locator(`.pane[data-locale="${tag}"][data-mode="edit"]`);
  const titleIn = (tag) => pane(tag).getByRole('textbox', { name: 'Working name' });
  const panel = page.locator('.kz-history');
  const revisions = panel.locator('.kz-history-list > li[data-commit]');
  const listed = async () => revisions.evaluateAll((items) => items.map((item) => item.dataset.commit));

  await page.evaluate((to) => {
    window.location.hash = to;
  }, `#/collections/articles/entries/${articleId}`);
  await titleIn('en-GB').waitFor({ timeout: 30_000 });

  // The original's form beside its preview: the History is the original's.
  await page.locator('.sidebar [aria-label="History"]').first().click();
  await panel.getByText('Revisions in English (UK)').waitFor({ timeout: 30_000 });
  const english = await commitsOf(`${ENGLISH}/${articleId}.md`);
  await page.waitForFunction((count) => document.querySelectorAll('.kz-history-list > li[data-commit]').length === count, english.length, { timeout: 30_000 });
  assert.deepEqual(await listed(), english);

  // An unsaved change to the original, then the translation's form in the pane beside the panel.
  await titleIn('en-GB').fill('Unsaved lanterns');
  await page.getByRole('radio', { name: 'Swedish (Sweden)' }).last().click();
  await titleIn('sv-SE').waitFor();
  await panel.getByText('Revisions in Swedish (Sweden)').waitFor({ timeout: 30_000 });
  const swedish = await commitsOf(`${SWEDISH}/${articleId}.md`);
  await page.waitForFunction((newest) => document.querySelector('.kz-history-list > li[data-commit]')?.dataset.commit === newest, swedish[0], { timeout: 30_000 });
  await page.waitForFunction((count) => document.querySelectorAll('.kz-history-list > li[data-commit]').length === count, swedish.length, { timeout: 30_000 });
  assert.deepEqual(await listed(), swedish, 'the translation\'s revisions, newest first');

  // Its older revision compared with the form: the translation's values on both sides.
  await revisions.nth(1).getByRole('button', { name: /^Compare the revision saved on .* with the form$/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Compare revisions' });
  await dialog.waitFor();
  const title = dialog.locator('.kz-history-field').filter({ has: page.getByRole('heading', { name: 'Name and address › Working name' }) });
  await title.waitFor();
  assert.match(await title.locator('del').first().textContent(), /Removed:\s*Gamla/);
  assert.match(await title.locator('ins').first().textContent(), /Added:\s*Nya/);
  assert.doesNotMatch(await title.textContent(), /lanterns/i, 'nothing of the original');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await dialog.waitFor({ state: 'hidden' });

  // Restored into the translation alone, without asking, since the translation holds no unsaved
  // changes; the original's are left as they were.
  await revisions.nth(1).getByRole('button', { name: /^Restore the revision saved on / }).click();
  await panel.getByText(/^The revision saved on .* is in the form/).waitFor({ timeout: 15_000 });
  assert.equal(await titleIn('sv-SE').inputValue(), 'Gamla lyktor', 'the translation restored');
  assert.equal(await page.getByRole('dialog', { name: 'Replace your unsaved changes?' }).count(), 0, 'nothing asked');
  assert.equal(await titleIn('en-GB').inputValue(), 'Unsaved lanterns', 'the original\'s unsaved change kept');

  // The preview beside the panel again: the History is the original's once more.
  await page.getByRole('radio', { name: 'Preview' }).last().click();
  await panel.getByText('Revisions in English (UK)').waitFor({ timeout: 30_000 });
  await page.waitForFunction((count) => document.querySelectorAll('.kz-history-list > li[data-commit]').length === count, english.length, { timeout: 30_000 });
  assert.deepEqual(await listed(), english);
});

test('asks nothing outside this copy of the site, breaks no policy and reports no error', () => {
  // The site holds none of the files the editor looks for here: the authors, and each language's
  // menus.
  const absent = ['authors/en-GB', 'menus/en-GB/main.json', 'menus/en-GB/social.json', 'menus/sv-SE/main.json', 'menus/sv-SE/social.json'].map((path) => `404 ${site.origin.git}/api/v1${repository()}/contents/${path}?ref=main`);
  assert.deepEqual([...new Set(errorsMet(session.seen))].sort(), absent);
  assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
});
