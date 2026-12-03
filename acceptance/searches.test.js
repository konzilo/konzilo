// The log of searches without results (ADR 0053), in a site in Compose, with an Admin, an Editor
// and a Reviewer: real Caddy writes a line for each first page of a search with words, with the
// time, the words and the language of the search's filter alone, and the service folds the lines
// into its counts, asking real Typesense, by the search the route runs, whether the words find
// anything. Words that find something, a second page, a search by every post, words over 100
// characters and a POST are not counted, two searches whose words differ only in case and spaces
// are one entry, the first page is one however its number is written, the site being in one
// language a search's language changes nothing, and nothing of the visitor is in any file. On the
// *Searches without results* page, in each browser engine, an Admin or an Editor finds the words,
// downloads them as CSV and deletes an entry after a confirmation, focus going to *Cancel* as it
// opens, back to *Delete* as it is cancelled, and to the message once the entry is deleted. A
// Reviewer, and anyone signed out, is told nothing.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';

import { ENGINES, openEditor, seeded, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

const USER = 'sveltia-cms.user';
const PAGE = '/_konzilo/searches-without-results';
// What a visitor's browser sends that no file may hold.
const VISITOR = { 'User-Agent': 'the-visitors-browser/1.0', Referer: 'https://referrer.example/page' };
// Who reads the page in each engine: an Admin, and an Editor in one.
const READER = { chromium: 'anna', firefox: 'ebba', webkit: 'anna' };

describe('the log of searches without results', () => {
  let site;
  const sessions = {};
  const credentials = {};

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  // A search as the search page asks it, as a visitor's browser: { status, body }.
  const search = async (query, { method = 'GET' } = {}) => {
    const answer = await get(`${site.origin.site}/_konzilo/search?${new URLSearchParams(query)}`, { method, headers: VISITOR });
    const body = answer.headers.get('content-type')?.includes('json') ? await answer.json() : await answer.text();
    return { status: answer.status, body };
  };
  // The entries as the service lists them to whoever holds `credential`: { status, body }.
  const listed = async (credential) => {
    const answer = await get(`${site.origin.admin}${PAGE}`, { headers: credential ? { authorization: credential } : {} });
    return { status: answer.status, body: await answer.json() };
  };
  const countsOf = async () => Object.fromEntries((await listed(credentials.anna)).body.searches.map(({ words, count }) => [words, count]));
  const fileIn = (service, path) => site.compose('exec', '-T', service, 'cat', path);

  const pageOf = async (engine, login) => {
    const session = await openEditor(engine, site);
    await session.page.evaluate(([key, user]) => localStorage.setItem(key, user), [USER, sessions[login]]);
    await session.page.reload();
    await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
    await session.page.evaluate(() => {
      window.location.hash = '#/pages/searches-without-results';
    });
    return session;
  };

  before(async () => {
    site = await makeSite({ name: `accept-searches-${process.pid}`, people: 'anna:admin,ebba:editor,rut:reviewer' });
    site.up('--build');
    for (const login of ['anna', 'ebba']) {
      const session = await openEditor('chromium', site);
      try {
        await signIn(session, site, seeded(site, login));
        await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
        sessions[login] = await session.page.evaluate((key) => localStorage.getItem(key), USER);
        credentials[login] = `token ${JSON.parse(sessions[login]).token}`;
      } finally {
        await session.browser.close();
      }
    }
    // The Reviewer's own token, which Sveltia never holds, as it signs a Reviewer out, and which the
    // web server refuses to make, so made by Forgejo's own command.
    const made = site.compose('exec', '-T', 'forgejo', 'forgejo', 'admin', 'user', 'generate-access-token', '--username', 'rut', '--token-name', 'searches', '--scopes', 'read:repository,read:user,read:organization', '--raw').trim();
    assert.match(made, /^[0-9a-f]{40}$/);
    credentials.rut = `token ${made}`;
    // The first build has indexed the site once a search finds what is published.
    const deadline = Date.now() + 120_000;
    while (!((await search({ q: 'harbour' })).body?.found > 0)) {
      assert.ok(Date.now() < deadline, 'the site is indexed');
      await new Promise((go) => setTimeout(go, 1000));
    }
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('counts each first page of a search whose words find nothing, by its words alone, and writes nothing of the visitor', async () => {
    const longest = 'q'.repeat(100);
    for (const q of ['Quetzalcoatl nowhere', '  QUETZALCOATL   nowhere ']) assert.equal((await search({ q, page: '1' })).body.found, 0);
    assert.equal((await search({ q: 'quetzalcoatl nowhere', filter_by: 'type:=nothing' })).body.found, 0, 'whatever its type and terms');
    assert.equal((await search({ q: 'quetzalcoatl nowhere', page: '01', filter_by: 'language:=en_GB && type:=nothing' })).body.found, 0, 'whatever its language, on a site in one');
    // Words over 100 characters as sent, which are not once trimmed.
    await search({ q: `${' '.repeat(150)}padded   nowhere ` });
    assert.ok((await search({ q: 'harbour' })).body.found > 0);
    await search({ q: 'secondpagenowhere', page: '2' });
    await search({ q: '*', filter_by: '' });
    await search({ q: longest });
    await search({ q: `${longest}q` });
    await search({ q: 'q'.repeat(401) });
    assert.equal((await search({ q: 'postednowhere' }, { method: 'POST' })).status, 405);
    assert.deepEqual(await countsOf(), { 'quetzalcoatl nowhere': 4, 'padded nowhere': 1, [longest]: 1 });

    // The log holds the time, the words and the language of the filter alone, and neither it nor
    // the counts anything of the visitor: no address, browser or referrer.
    const log = fileIn('web', '/srv/searches/searches.log');
    const lines = log.split('\n').filter(Boolean).map((line) => JSON.parse(line));
    assert.ok(lines.length >= 8, log);
    for (const line of lines) assert.deepEqual(Object.keys(line).sort(), ['language', 'q', 'ts'], JSON.stringify(line));
    assert.deepEqual(lines.map(({ language }) => language).filter(Boolean), ['en_GB']);
    assert.ok(!lines.some(({ q }) => ['secondpagenowhere', '*', 'postednowhere', 'q'.repeat(401)].includes(q)), 'nor words over 400 characters as sent');
    const counts = fileIn('editors', '/searches/counts.json');
    for (const text of [log, counts]) {
      for (const secret of ['the-visitors-browser', 'referrer.example', '127.0.0.1', 'remote_ip', 'client_ip', 'postednowhere']) assert.ok(!text.includes(secret), secret);
    }
    assert.ok(!counts.includes('harbour'), 'words that find something are not counted');
    // Nor does the log of addresses not found hold a search.
    assert.doesNotMatch(fileIn('web', '/srv/not-found/not-found.log'), /quetzalcoatl/i);
  });

  test('is for Admins and Editors: a Reviewer, and anyone signed out, is told nothing', async () => {
    assert.equal((await listed(credentials.ebba)).status, 200);
    assert.deepEqual(await listed(credentials.rut), { status: 401, body: {} });
    assert.deepEqual(await listed(), { status: 401, body: {} });
    const deleted = await get(`${site.origin.admin}${PAGE}/deleted`, { method: 'POST', headers: { authorization: credentials.rut, 'content-type': 'application/json' }, body: JSON.stringify({ words: 'quetzalcoatl nowhere' }) });
    assert.equal(deleted.status, 401);
    const csv = await get(`${site.origin.admin}${PAGE}.csv?separator=comma`, { headers: { authorization: credentials.rut } });
    await csv.arrayBuffer();
    assert.equal(csv.status, 401);
  });

  for (const engine of Object.keys(ENGINES)) {
    describe(`${engine}, as ${READER[engine] === 'anna' ? 'an Admin' : 'an Editor'}`, () => {
      let session;
      const kept = `${engine} lanterns nowhere`;
      const gone = `${engine} a visitors name`;

      before(async () => {
        await search({ q: kept });
        await search({ q: kept });
        await search({ q: gone });
        session = await pageOf(engine, READER[engine]);
      }, { timeout: 300_000 });

      after(async () => {
        await session?.browser.close();
      });

      test('shows the words most searched first, downloads them as CSV, and deletes one after a confirmation', async () => {
        const { page } = session;
        const table = page.getByRole('table', { name: 'Searches without results, most searched first' });
        const row = (words) => table.locator(`tr[data-words="${words}"]`);
        await row(kept).waitFor({ timeout: 30_000 });
        const [count, last] = await row(kept).getByRole('cell').allTextContents();
        assert.equal(count, '2');
        assert.match(last, /\d{4}/);
        assert.equal(await row(gone).getByRole('cell').first().textContent(), '1');

        const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download as CSV' }).click()]);
        assert.match(file.suggestedFilename(), /^searches-without-results-\d{4}-\d\d-\d\d\.csv$/);
        const text = readFileSync(await file.path(), 'utf8');
        assert.match(text, /^\uFEFFWords[,;]Times searched[,;]Last searched \(UTC\)\r\n/);
        assert.match(text, new RegExp(`\\r\\n${kept}[,;]2[,;]\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d\\r\\n`));

        // The messages are there before they say anything, so that a screen reader hears them.
        assert.deepEqual(await page.evaluate(() => ['status', 'alert'].map((role) => [...document.querySelectorAll(`p[role="${role}"]`)].some((one) => one.textContent === ''))), [true, true]);

        // Delete…: asked first, and a cancel keeps it; focus never falls to the page.
        const focused = (check, ...given) => page.waitForFunction(check, given, { timeout: 10_000 });
        await row(gone).getByRole('button', { name: `Delete “${gone}”` }).click();
        await page.getByText(`Delete “${gone}”? Its count goes for good.`, { exact: false }).waitFor();
        await focused(() => document.activeElement?.textContent === 'Cancel');
        await page.getByRole('button', { name: 'Cancel' }).click();
        await focused(([name]) => document.activeElement?.getAttribute('aria-label') === name, `Delete “${gone}”`);
        await row(gone).getByRole('button', { name: `Delete “${gone}”` }).click();
        await page.getByRole('group', { name: `Delete “${gone}”` }).getByRole('button', { name: `Delete “${gone}”` }).click();
        await page.getByRole('status').filter({ hasText: `“${gone}” is deleted.` }).waitFor({ timeout: 30_000 });
        await focused(() => document.activeElement?.getAttribute('role') === 'status');
        await row(gone).waitFor({ state: 'detached' });
        await row(kept).waitFor();
        const counts = await countsOf();
        assert.equal(counts[gone], undefined);
        assert.equal(counts[kept], 2);
      });

      test('asks nothing outside this copy of the site, and breaks no policy', () => {
        assert.deepEqual(session.seen.outside, []);
        assert.deepEqual(session.seen.refused, []);
      });
    });
  }
});
