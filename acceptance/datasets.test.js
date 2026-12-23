// The *Datasets* page (ADR 0077), in a site in Compose, in Chromium (ADR 0014), with an Admin, an
// Editor and a Reviewer among its people: the Editor opens a dataset editors write, sees a row the
// intake would refuse refused first with its row and column, adds a row, changes it, sets it
// scheduled at a moment in the browser's time zone, which is not the site's, and removes it, the
// focus where the form and the question put it, each save one commit of the source
// file pushed by the Editor; takes in a CSV file that replaces the rows, another that adds to them
// by key, and one that does not fit, refused before anything is saved, naming the row and the
// column; is refused a save over a version older than the latest, and one that would make the
// dataset larger than a dataset may be, what they typed staying; and makes one that is too large
// already, whose file Forgejo gives as empty, fit again. A dataset a data source writes opens read-only, naming the source; and a Reviewer has no way to the page.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { errorsMet, reported } from './lib/editor.js';
import { keptSignIn, makeSite, openEditor, seeded, sessionAs, signIn } from './lib/site.js';

const USER = 'sveltia-cms.user';
const FIGURES = 'datasets/figures.csv';
const PRICES = 'datasets/prices.csv';
const csv = (...lines) => `${lines.join('\n')}\n`;

describe('the Datasets page', () => {
  let site;
  let token;

  const repository = () => `/repos/${site.name}/source`;
  // The service's refusal of the sources to an Editor, which the editor asks for as it loads.
  const sourcesRefused = () => `403 ${site.origin.admin}/_konzilo/sources`;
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
  // A push from outside the editor, as `login`, of `text` to the file at `path`.
  const pushAs = async (login, path, text) => {
    const held = await fetch(`${site.origin.git}/api/v1${repository()}/contents/${path}`, { headers: { authorization: `token ${token}` } });
    const sha = held.ok ? (await held.json()).sha : undefined;
    await api(`${repository()}/contents/${path}?sudo=${login}`, {
      method: sha ? 'PUT' : 'POST',
      body: JSON.stringify({ content: Buffer.from(text).toString('base64'), ...(sha ? { sha } : {}), message: 'A push from outside the editor' }),
    });
  };
  // The commits that changed the file, newest first, each by the login of its author.
  const commitsOf = async (path) => (await api(`${repository()}/commits?path=${encodeURIComponent(path)}&limit=50&stat=false&files=false&verification=false`)).map((commit) => ({ sha: commit.sha, login: commit.author?.login ?? null, message: commit.commit.message.trim() }));

  const pageOf = async (login) => {
    // A browser in London, on a site in Stockholm.
    const session = await sessionAs('chromium', site, login, { timeZone: 'Europe/London' });
    await session.page.evaluate(() => {
      window.location.hash = '#/pages/datasets';
    });
    return session;
  };
  const opened = async (page, label) => {
    await page.getByRole('navigation', { name: 'Datasets' }).getByRole('button', { name: label }).click();
    await page.getByRole('heading', { level: 2, name: label }).waitFor({ timeout: 30_000 });
  };
  const told = (page, words) => page.locator('.konzilo-datasets-told').filter({ hasText: words }).waitFor({ timeout: 30_000 });

  before(async () => {
    site = await makeSite({ name: `accept-datasets-${process.pid}`, people: 'anna:admin,ebba:editor,rut:reviewer' });
    const described = join(site.directory, 'site-description.json');
    const description = JSON.parse(readFileSync(described, 'utf8'));
    description.timeZone = 'Europe/Stockholm';
    description.datasets = {
      figures: {
        label: 'Key figures',
        columns: [
          { name: 'quarter', type: 'string', required: true, label: 'Quarter' },
          { name: 'sales', type: 'number', required: true, label: 'Sales' },
        ],
        key: 'quarter',
      },
      prices: {
        label: 'Share prices',
        columns: [
          { name: 'date', type: 'date', required: true, label: 'Date' },
          { name: 'close', type: 'number', required: true, label: 'Closing price' },
        ],
        key: 'date',
        source: 'exchange',
      },
    };
    description.sources = { exchange: { label: 'The exchange', module: 'sources/exchange.js', datasets: ['prices'], every: 60, staleAfter: 120 } };
    writeFileSync(described, `${JSON.stringify(description, null, 2)}\n`);
    site.up('--build');
    token = site.state('instance-token');
    await pushAs('anna', FIGURES, csv('quarter,sales,_status,_date', '2026-Q1,10,published,', '2026-Q2,11,published,'));
    // The data source's own account, which the seed makes for the source declared above, and which
    // alone may change what the source writes (ADR 0079).
    await pushAs('source-exchange', PRICES, csv('date,close', '2026-11-02,112.5', '2026-11-03,113'));
    for (const login of ['anna', 'ebba']) await keptSignIn(site, login);
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('an Editor adds, changes, schedules and removes a row, each save one commit by the Editor, a row the intake would refuse refused first', async () => {
    const before = (await commitsOf(FIGURES)).length;
    const ebba = await pageOf('ebba');
    const { page } = ebba;
    try {
      await opened(page, 'Key figures');
      const table = page.getByRole('table', { name: 'The rows of Key figures, in key order' });
      await table.locator('tr[data-row="2026-Q2"]').waitFor();

      // The element with the focus, by its accessible label, its id or its words, once it is `wanted`
      // or after five seconds.
      const focused = async (wanted) => {
        const now = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.id || document.activeElement?.textContent);
        for (const until = Date.now() + 5000; Date.now() < until && await now() !== wanted;) await page.waitForTimeout(100);
        return now();
      };
      await page.getByRole('button', { name: 'Add a row…' }).click();
      const adding = page.getByRole('form', { name: 'A new row' });
      assert.equal(await focused('konzilo-datasets-cell-quarter'), 'konzilo-datasets-cell-quarter', 'the form opens at its first control');
      await adding.getByLabel('Quarter').fill('2026-Q3');
      await adding.getByLabel('Sales').fill('12,5');
      await adding.getByLabel('Status').selectOption('published');
      await adding.getByRole('button', { name: 'Save the row' }).click();
      await page.getByRole('alert').filter({ hasText: 'the row 2026-Q3, the column Sales: the site cannot publish ‘12,5’ as a number' }).waitFor({ timeout: 30_000 });
      assert.equal((await commitsOf(FIGURES)).length, before, 'nothing is saved');
      await adding.getByLabel('Sales').fill('12.5');
      await adding.getByRole('button', { name: 'Save the row' }).click();
      await told(page, 'The row 2026-Q3 is added.');
      await table.locator('tr[data-row="2026-Q3"]').waitFor();
      assert.equal(await focused('Add a row…'), 'Add a row…', 'a save gives the focus back to the button that opened the form');

      await table.getByRole('button', { name: 'Change the row 2026-Q3' }).click();
      const changing = page.getByRole('form', { name: 'The row as it is changed' });
      await changing.getByLabel('Sales').fill('13');
      await changing.getByRole('button', { name: 'Save the row' }).click();
      await told(page, 'The row 2026-Q3 is saved.');

      await table.getByRole('button', { name: 'Change the row 2026-Q3' }).click();
      await changing.getByRole('button', { name: 'Cancel' }).click();
      assert.equal(await focused('Change the row 2026-Q3'), 'Change the row 2026-Q3', 'Cancel gives the focus back to the button that opened the form');
      await table.getByRole('button', { name: 'Change the row 2026-Q3' }).click();
      await changing.getByLabel('Status').selectOption('scheduled');
      await changing.getByText('In your browser’s time zone, Europe/London, which is not the site’s, Europe/Stockholm.').waitFor();
      await changing.getByLabel('Goes out at').fill('2027-05-06T08:00');
      await changing.getByRole('button', { name: 'Save the row' }).click();
      await told(page, 'The row 2026-Q3 is saved.');
      await table.locator('tr[data-row="2026-Q3"]').filter({ hasText: 'Scheduled for 2027-05-06 08:00' }).waitFor();
      await page.getByText('The times are in your browser’s time zone, Europe/London, which is not the site’s, Europe/Stockholm.').waitFor();
      assert.equal((await fileOf(FIGURES)).text, csv('quarter,sales,_status,_date', '2026-Q1,10,published,', '2026-Q2,11,published,', '2026-Q3,13,scheduled,2027-05-06T07:00:00Z'));

      await table.getByRole('button', { name: 'Remove the row 2026-Q3' }).click();
      assert.equal(await focused('Keep it'), 'Keep it', 'the question puts the focus on the safe choice');
      await page.keyboard.press('Enter');
      assert.equal(await focused('Remove the row 2026-Q3'), 'Remove the row 2026-Q3', 'Keep it gives the focus back to the button that asked');
      await table.getByRole('button', { name: 'Remove the row 2026-Q3' }).click();
      await table.getByRole('group', { name: 'Remove the row 2026-Q3?' }).getByRole('button', { name: 'Remove the row' }).click();
      await told(page, 'The row 2026-Q3 is removed.');
      await table.locator('tr[data-row="2026-Q3"]').waitFor({ state: 'detached' });

      const all = await commitsOf(FIGURES);
      const commits = all.slice(0, all.length - before);
      assert.deepEqual(commits.map(({ login, message }) => [login, message]), [
        ['ebba', 'Remove the row 2026-Q3 from the dataset figures'],
        ['ebba', 'Change the row 2026-Q3 in the dataset figures'],
        ['ebba', 'Change the row 2026-Q3 in the dataset figures'],
        ['ebba', 'Add the row 2026-Q3 to the dataset figures'],
      ]);
      assert.deepEqual(reported(ebba.seen), { outside: [], refused: [], errors: [sourcesRefused()] });
    } finally {
      await ebba.browser.close();
    }
  });

  test('an Editor takes in a CSV file that replaces the rows, and one that adds to them by key, and one that does not fit is refused before saving, naming the row and the column', async () => {
    const ebba = await pageOf('ebba');
    const { page } = ebba;
    try {
      await opened(page, 'Key figures');
      const section = page.getByRole('region', { name: 'Take in a CSV file' });
      const file = (name, text) => section.getByLabel('CSV file').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });

      await section.getByLabel('replace every row').check();
      await section.getByLabel('Status').selectOption('published');
      await file('figures.csv', '﻿quarter;sales\r\n2025-Q4;9\r\n2026-Q1;10.5\r\n');
      await section.getByText('The file’s 2 rows would replace the dataset’s 2.').waitFor({ timeout: 30_000 });
      await section.getByRole('button', { name: 'Take in' }).click();
      await told(page, 'The rows are replaced by the file’s 2.');
      assert.equal((await fileOf(FIGURES)).text, csv('quarter,sales,_status,_date', '2025-Q4,9,published,', '2026-Q1,10.5,published,'));

      await section.getByLabel('are added, each replacing the row with its key').check();
      await file('more.csv', csv('quarter,sales,_status', '2026-Q1,10.75,published', '2026-Q2,11,draft'));
      await section.getByText('Of the file’s 2 rows, 1 would be added and 1 would replace a row with the same key.').waitFor({ timeout: 30_000 });
      await section.getByRole('button', { name: 'Take in' }).click();
      await told(page, 'The file is taken in: 1 row added and 1 replaced.');
      assert.equal((await fileOf(FIGURES)).text, csv('quarter,sales,_status,_date', '2025-Q4,9,published,', '2026-Q1,10.75,published,', '2026-Q2,11,draft,'));

      const count = (await commitsOf(FIGURES)).length;
      await file('wrong.csv', csv('quarter,sales', '2026-Q3,12', '2026-Q4,lots'));
      await page.getByRole('alert').filter({ hasText: 'The file wrong.csv cannot be taken in' }).filter({ hasText: 'the row 2026-Q4, the column Sales, line 3' }).waitFor({ timeout: 30_000 });
      assert.equal(await section.getByRole('button', { name: 'Take in' }).count(), 0);
      assert.equal((await commitsOf(FIGURES)).length, count, 'nothing is saved');

      const [latest, before] = await commitsOf(FIGURES);
      assert.deepEqual([latest.login, latest.message], ['ebba', 'Add rows to the dataset figures from CSV: 1 added, 1 replaced']);
      assert.deepEqual([before.login, before.message], ['ebba', 'Replace the rows of the dataset figures from CSV: 2 rows']);
      assert.deepEqual(reported(ebba.seen), { outside: [], refused: [], errors: [sourcesRefused()] });
    } finally {
      await ebba.browser.close();
    }
  });

  test('a save over a version older than the latest is refused, naming who saved it', async () => {
    const ebba = await pageOf('ebba');
    const { page } = ebba;
    try {
      await opened(page, 'Key figures');
      await page.getByRole('table', { name: 'The rows of Key figures, in key order' }).locator('tr[data-row="2025-Q4"]').waitFor();
      const meanwhile = csv('quarter,sales,_status,_date', '2025-Q4,9.5,published,');
      await pushAs('anna', FIGURES, meanwhile);
      const count = (await commitsOf(FIGURES)).length;
      await page.getByRole('button', { name: 'Add a row…' }).click();
      const adding = page.getByRole('form', { name: 'A new row' });
      await adding.getByLabel('Quarter').fill('2027-Q1');
      await adding.getByLabel('Sales').fill('14');
      await adding.getByRole('button', { name: 'Save the row' }).click();
      await page.getByRole('alert').filter({ hasText: /after this page read it, so your change was not saved/ }).waitFor({ timeout: 60_000 });
      assert.equal((await commitsOf(FIGURES)).length, count);
      assert.equal((await fileOf(FIGURES)).text, meanwhile);
      // The page now shows the dataset as it is.
      await page.getByRole('table', { name: 'The rows of Key figures, in key order' }).locator('tr[data-row="2025-Q4"]').filter({ hasText: '9.5' }).waitFor({ timeout: 30_000 });
      assert.deepEqual(reported(ebba.seen), { outside: [], refused: [], errors: [sourcesRefused()] });
    } finally {
      await ebba.browser.close();
    }
  });

  test('a dataset a data source writes opens read-only, naming the source', async () => {
    const anna = await pageOf('anna');
    const { page } = anna;
    try {
      await page.getByRole('navigation', { name: 'Datasets' }).getByText('(written by The exchange)').waitFor({ timeout: 30_000 });
      await opened(page, 'Share prices');
      await page.getByText('The data source ‘The exchange’ writes this dataset').waitFor();
      const table = page.getByRole('table', { name: 'The rows of Share prices, in key order' });
      await table.locator('tr[data-row="2026-11-03"]').waitFor();
      assert.equal(await page.getByRole('button', { name: 'Add a row…' }).count(), 0);
      assert.equal(await page.getByRole('region', { name: 'Take in a CSV file' }).count(), 0);
      assert.equal(await table.getByRole('button').count(), 0);
      assert.deepEqual(reported(anna.seen), { outside: [], refused: [], errors: [] });
    } finally {
      await anna.browser.close();
    }
  });

  test('a row more than a dataset may hold is refused, what was typed staying, and one too large for Forgejo\'s answer is read whole and made to fit', async () => {
    const quarters = (count, note = '') => csv('quarter,sales,_status,_date', ...Array.from({ length: count }, (_, at) => `Q${String(at + 1).padStart(6, '0')}${note},1,published,`));
    await pushAs('anna', FIGURES, quarters(100_000));
    const ebba = await pageOf('ebba');
    const { page } = ebba;
    try {
      await opened(page, 'Key figures');
      const table = page.getByRole('table', { name: 'The rows of Key figures, in key order' });
      await table.locator('tr[data-row="Q000001"]').waitFor({ timeout: 60_000 });
      const count = (await commitsOf(FIGURES)).length;
      await page.getByRole('button', { name: 'Add a row…' }).click();
      const adding = page.getByRole('form', { name: 'A new row' });
      await adding.getByLabel('Quarter').fill('2027-Q1');
      await adding.getByLabel('Sales').fill('14');
      await adding.getByRole('button', { name: 'Save the row' }).click();
      await page.getByRole('alert').filter({ hasText: 'the dataset would hold 100,001 rows, and a dataset holds at most 100,000; remove other rows to make room' }).waitFor({ timeout: 60_000 });
      assert.deepEqual([await adding.getByLabel('Quarter').inputValue(), await adding.getByLabel('Sales').inputValue()], ['2027-Q1', '14']);
      assert.equal((await commitsOf(FIGURES)).length, count, 'nothing is saved');

      const large = quarters(100_002, ` ${'x'.repeat(100)}`);
      assert.ok(Buffer.byteLength(large) > 10_485_760);
      await pushAs('anna', FIGURES, large);
      const given = await api(`${repository()}/contents/${FIGURES}`);
      assert.deepEqual([given.content || '', given.size], ['', Buffer.byteLength(large)], 'Forgejo gives it as empty, with its size');
      await page.reload();
      await opened(page, 'Key figures');
      await page.getByRole('alert').filter({ hasText: 'since the dataset holds 100,002 rows, and a dataset holds at most 100,000. Take in a CSV file that replaces the rows with fewer.' }).waitFor({ timeout: 60_000 });
      const [first] = await table.locator('tbody tr').all();
      await first.getByRole('button', { name: /^Remove the row/ }).click();
      await first.getByRole('button', { name: 'Remove the row', exact: true }).click();
      await told(page, 'The change is not saved: the dataset would hold 100,001 rows');
      assert.equal((await commitsOf(FIGURES)).length, count + 1, 'the push alone');

      const section = page.getByRole('region', { name: 'Take in a CSV file' });
      await section.getByLabel('replace every row').check();
      await section.getByLabel('CSV file').setInputFiles({ name: 'fewer.csv', mimeType: 'text/csv', buffer: Buffer.from(csv('quarter,sales,_status', '2026-Q1,10,published')) });
      await section.getByRole('button', { name: 'Take in' }).click({ timeout: 30_000 });
      await told(page, 'The rows are replaced by the file’s 1 row.');
      assert.equal((await fileOf(FIGURES)).text, csv('quarter,sales,_status,_date', '2026-Q1,10,published,'));
      assert.equal(await page.getByRole('alert').count(), 0);
      assert.deepEqual(reported(ebba.seen), { outside: [], refused: [], errors: [sourcesRefused(), sourcesRefused()] }, 'once for each load');
    } finally {
      await ebba.browser.close();
    }
  });

  test('a Reviewer has no way to the page', async () => {
    const session = await openEditor('chromium', site);
    try {
      await signIn(session, site, seeded(site, 'rut'));
      await session.page.getByText(/This account reads the site’s live preview only, and can save nothing here/).waitFor({ timeout: 60_000 });
      // The address of the page, once the editor has heard of it and drawn what it shows there.
      await session.page.evaluate((to) => new Promise((shown) => {
        window.addEventListener('hashchange', () => requestAnimationFrame(() => requestAnimationFrame(shown)), { once: true });
        window.location.hash = to;
      }), '#/pages/datasets');
      assert.equal(await session.page.locator('.konzilo-datasets').count(), 0);
      const held = await session.page.evaluate((key) => {
        try {
          return JSON.parse(localStorage.getItem(key))?.token ?? null;
        } catch {
          return null;
        }
      }, USER);
      assert.equal(held, null, 'the browser keeps no token of theirs');
      // Sveltia logs why it signs no one in. The editor looks each second for a sign-in to ask for the
      // sources by, so it may have asked by this one, and been refused, before Sveltia let it go.
      const asked = `401 ${site.origin.admin}/_konzilo/sources`;
      assert.deepEqual(errorsMet(session.seen).filter((one) => one !== asked), [`Error Not a collaborator of the repository globalThis.konziloLocalizedError: This account reads the site’s live preview only, and can save nothing here. The preview is at ${site.origin.preview}.`]);
      assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
    } finally {
      await session.browser.close();
    }
  });
});
