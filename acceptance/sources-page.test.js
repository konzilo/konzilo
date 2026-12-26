// The *Sources* page and the data sources on the *Publishing* page (ADR 0079), in a site in Compose
// that declares two data sources, with an Admin and an Editor signed in, in Chromium; the modules
// reach nothing, so that no run leaves this copy: an Editor sees a failing source and a stale one on
// the *Publishing* page, with the zone of their moments, and has no way to the *Sources* page, which
// an Admin's menu has; an Admin sets a secret setting, which is never shown back, runs the source at
// once and sees its success; a run that would withdraw one post and date the others ahead is held,
// and shows of each which it is, and to when; one that would withdraw most of the source's posts and
// remove most of a dataset's rows, as the last build published them, is held in its place, shows the
// posts by title and the rows by count, and the Admin's confirmation writes it, the focus on what
// the page says of it; and a source turned off offers no run, is not run at its interval and leaves
// the *Publishing* page, and its kept secret is removed.

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { errorsMet, reported } from './lib/editor.js';
import { keptSignIn, makeSite, sessionAs } from './lib/site.js';

const KEY = 'right-key-4711';
const TITLES = ['First report', 'Second report', 'Third report'];
const DAYS = ['2026-12-01', '2026-12-02', '2026-12-03'];

const MODULES = {
  // Writes three reports and three rows with the right key, dates two reports ahead and withdraws the
  // third once an Admin sets its mode to ahead, and withdraws and removes them all by withdraw.
  exchange: `export function read({ settings }) {
    if (settings.apiKey !== ${JSON.stringify(KEY)}) throw new Error('the key was refused');
    const titles = ${JSON.stringify(TITLES)};
    const days = ${JSON.stringify(DAYS)};
    if (settings.mode === 'withdraw') {
      return { posts: titles.map((_, at) => ({ key: 'r' + at, withdrawn: true })), rows: { prices: { remove: days.map((date) => ({ date })) } } };
    }
    const ahead = settings.mode === 'ahead';
    return {
      posts: titles.map((title, at) => (ahead && at === 2 ? { key: 'r2', withdrawn: true } : { key: 'r' + at, type: 'report', title, date: ahead ? '2099-01-01T12:00:00Z' : '2026-12-01T07:00:00Z', body: 'The text of ' + title + '.' })),
      rows: { prices: { put: days.map((date, at) => ({ date, close: at + 1 })) } },
    };
  }`,
  ticker: 'export function read() { throw new Error(\'the ticker is down\'); }',
};

describe('the Sources page', () => {
  let site;
  const sessions = {};
  let anna;
  let ebba;

  const credentialOf = (login) => `token ${JSON.parse(sessions[login]).token}`;
  const service = async (path, login = 'anna') => {
    const answer = await fetch(`${site.origin.admin}${path}`, { headers: { authorization: credentialOf(login) } });
    return { status: answer.status, body: await answer.json() };
  };
  const shownOf = async (name) => (await service('/_konzilo/sources')).body.sources.find((one) => one.name === name);
  // The Markdown files of a folder of the source repository, none where it has none.
  const reports = async () => {
    const token = site.state('instance-token');
    const answer = await fetch(`${site.origin.git}/api/v1/repos/${site.name}/source/contents/reports?ref=main`, { headers: { authorization: `token ${token}` } });
    return answer.ok ? (await answer.json()).filter(({ name }) => name.endsWith('.md')).map(({ name }) => name) : [];
  };
  const until = async (what, check, within = 240_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const found = await check();
      if (found) return found;
      assert.ok(Date.now() < deadline, `waited in vain for ${what}`);
      await new Promise((go) => setTimeout(go, 2000));
    }
  };
  const go = (page, hash) => page.evaluate((to) => {
    window.location.hash = to;
  }, hash);
  const pageOf = async (login) => {
    const session = await sessionAs('chromium', site, login);
    session.page.on('dialog', (dialog) => {
      session.dialogs = [...(session.dialogs ?? []), dialog.message()];
      return dialog.accept();
    });
    return session;
  };
  const exchangeOn = (page) => page.getByRole('region', { name: 'Exchange' });

  before(async () => {
    site = await makeSite({ name: `accept-sources-page-${process.pid}`, people: 'anna:admin,ebba:editor' });
    const file = join(site.directory, 'site-description.json');
    const description = JSON.parse(readFileSync(file, 'utf8'));
    description.datasets = {
      prices: { label: 'Prices', columns: [{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'close', type: 'number', required: true, label: 'Close' }], key: 'date', source: 'exchange' },
    };
    description.sources = {
      exchange: { label: 'Exchange', module: 'sources/exchange.js', types: ['report'], datasets: ['prices'], every: 1440, staleAfter: 1440, settings: { apiKey: { label: 'API key', secret: true }, mode: { label: 'Mode' } } },
      ticker: { label: 'Ticker', module: 'sources/ticker.js', types: ['report'], every: 1, staleAfter: 1 },
    };
    writeFileSync(file, `${JSON.stringify(description, null, 2)}\n`);
    mkdirSync(join(site.directory, 'sources'), { recursive: true });
    for (const [name, text] of Object.entries(MODULES)) writeFileSync(join(site.directory, 'sources', `${name}.js`), `${text}\n`);
    site.up('--build');
    for (const login of ['anna', 'ebba']) {
      sessions[login] = await keptSignIn(site, login);
    }
    anna = await pageOf('anna');
    ebba = await pageOf('ebba');
  }, { timeout: 1_200_000 });

  after(async () => {
    await anna?.browser.close();
    await ebba?.browser.close();
    site?.remove();
  });

  test('an Editor sees a failing source and a stale one on the Publishing page, and the Sources page is an Admin\'s', async () => {
    await go(ebba.page, '#/pages/publishing');
    // The page asks how publishing stands again by itself, every 15 seconds.
    const sources = ebba.page.locator('section[data-sources]');
    await sources.getByText('The data source Ticker failed on').waitFor({ timeout: 240_000 });
    assert.match(await sources.getByText('The data source Ticker failed on').textContent(), /the module threw an error: the ticker is down/);
    await sources.getByText('The data source Ticker is stale: it has had no success yet.').waitFor({ timeout: 120_000 });
    assert.match(await sources.getByText('The data source Exchange failed on').textContent(), /the key was refused/);
    await sources.getByText(/^The times are in your browser’s time zone, /).waitFor();

    await anna.page.getByRole('radio', { name: 'Sources', exact: true }).waitFor({ timeout: 30_000 });
    assert.equal(await ebba.page.getByRole('radio', { name: 'Sources', exact: true }).count(), 0, 'an Editor\'s menu has no way to the page');
    await go(ebba.page, '#/pages/sources');
    await new Promise((go) => setTimeout(go, 3000));
    assert.equal(await ebba.page.getByRole('button', { name: 'Run now' }).count(), 0);
    assert.equal((await service('/_konzilo/sources', 'ebba')).status, 403);
    // Which the editor asks for as it loads, to know whether its reader has the page.
    assert.deepEqual(errorsMet(ebba.seen), [`403 ${site.origin.admin}/_konzilo/sources`]);
  }, { timeout: 420_000 });

  test('an Admin sets a secret setting, which is never shown back, runs the source at once and sees its success', async () => {
    await anna.page.getByRole('radio', { name: 'Sources', exact: true }).click();
    const exchange = exchangeOn(anna.page);
    await exchange.waitFor({ timeout: 30_000 });
    await anna.page.getByText(/^The times are in your browser’s time zone, /).waitFor();
    await exchange.getByText('The last run failed on').waitFor({ timeout: 30_000 });
    assert.match(await exchange.getByText('The last run failed on').textContent(), /the key was refused/);
    await exchange.getByText('No value is kept.').waitFor();

    await exchange.getByLabel('API key').fill(KEY);
    await exchange.getByRole('button', { name: 'Save' }).click();
    await exchange.getByText('Saved.').waitFor({ timeout: 30_000 });
    assert.equal(await exchange.getByLabel('API key').inputValue(), '', 'the field is emptied');
    await exchange.getByText('A value is kept, and never shown. Leave this empty to keep it.').waitFor();
    assert.ok(!(await anna.page.content()).includes(KEY), 'nowhere in the page');
    assert.ok(!JSON.stringify((await service('/_konzilo/sources')).body).includes(KEY), 'nor in what the service answers');

    await exchange.getByRole('button', { name: 'Run now' }).click();
    await exchange.getByText('The run succeeded.').waitFor({ timeout: 180_000 });
    await exchange.getByText('Last success').waitFor();
    assert.equal(await exchange.getByText('The last run failed').count(), 0);
    await exchange.getByText('An earlier run failed on').waitFor();
    assert.equal((await until('the reports written', async () => ((await reports()).length === 3 ? reports() : null), 60_000)).length, 3);
  }, { timeout: 300_000 });

  test('a run that would take most of the source\'s posts off the site is held, shows each by title as withdrawn or dated ahead and the rows by count, and the Admin\'s confirmation writes it', async () => {
    // What a run removes is counted against what the last build published, so the reports are
    // published first.
    await until('the reports published', async () => {
      const files = (await reports()).map((name) => `reports/${name}`);
      const { posts = [] } = (await service('/_konzilo/status')).body;
      return files.length === 3 && files.every((file) => posts.find((post) => post.file === file)?.status === 'live');
    });
    const exchange = exchangeOn(anna.page);
    const held = exchange.getByRole('region', { name: 'Held back' });
    const ranAs = async (mode) => {
      await exchange.getByLabel('Mode').fill(mode);
      await exchange.getByLabel('API key').fill('');
      await exchange.getByRole('button', { name: 'Save' }).click();
      await exchange.getByText('Saved.').waitFor({ timeout: 30_000 });
      await exchange.getByRole('button', { name: 'Run now' }).click();
      await exchange.getByText('The run is held back. What it would remove is said below.').waitFor({ timeout: 180_000 });
      await held.getByText('The source has withdrawn 3 of its 3 posts, or dated them ahead:').waitFor();
    };
    await ranAs('ahead');
    const [third, ...others] = await held.getByRole('listitem').allTextContents();
    assert.equal(third, 'The source has withdrawn ‘Third report’.');
    assert.deepEqual(others.map((words) => words.replace(/at \d\d:\d\d/, 'at a time')), ['First report', 'Second report'].map((title) => `The source has given ‘${title}’ the date 1 January 2099 at a time, and it would be off the site until then.`));

    await ranAs('withdraw');
    await held.getByRole('listitem').filter({ hasText: 'Prices' }).waitFor();
    assert.deepEqual(await held.getByRole('listitem').allTextContents(), [...TITLES.map((title) => `The source has withdrawn ‘${title}’.`), 'Prices: it would remove 3 of the dataset’s 3 rows.']);
    assert.equal((await reports()).length, 3, 'nothing of it is written');

    await held.getByRole('button', { name: 'Confirm and write it' }).click();
    await anna.page.getByText('Written. The next build publishes it.').waitFor({ timeout: 60_000 });
    assert.equal(await anna.page.evaluate(() => document.activeElement?.textContent), 'Written. The next build publishes it.', 'the focus on what the page says of it');
    assert.equal(anna.dialogs.at(-1), 'Write the held run of Exchange? The next build then takes what is named under ‘Held back’ off the site, as it says there.');
    await until('the reports withdrawn', async () => (await reports()).length === 0, 60_000);
    assert.equal((await shownOf('exchange')).held, null);
    assert.equal(await exchange.getByRole('region', { name: 'Held back' }).count(), 0);
  }, { timeout: 300_000 });

  test('a source turned off offers no run, is not run at its interval, and leaves the Publishing page', async () => {
    const ticker = anna.page.getByRole('region', { name: 'Ticker' });
    await ticker.getByLabel('Run it at its interval').uncheck();
    await ticker.getByRole('button', { name: 'Save' }).click();
    await ticker.getByText('Turned off: it is not run, and its posts and rows stay as they are.').waitFor({ timeout: 30_000 });
    assert.equal(await ticker.getByRole('button', { name: 'Run now' }).count(), 0);
    const { runAt } = await shownOf('ticker');
    // The first start of a minute at which its interval of a minute has passed since it last ran,
    // when the duty would run it, and a moment for that run.
    const due = Math.ceil(((runAt ? new Date(runAt).getTime() : Date.now()) + 55_000) / 60_000) * 60_000 + 10_000;
    await new Promise((go) => setTimeout(go, Math.max(0, due - Date.now())));
    assert.equal((await shownOf('ticker')).runAt, runAt, 'not run at its interval of a minute');

    await go(ebba.page, '#/pages/publishing');
    await until('the ticker gone from the Publishing page', async () => (await ebba.page.getByText('The data source Ticker').count()) === 0, 60_000);

    const exchange = exchangeOn(anna.page);
    await exchange.getByLabel('Remove the kept value').check();
    await exchange.getByRole('button', { name: 'Save' }).click();
    await exchange.getByText('No value is kept.').waitFor({ timeout: 30_000 });
    assert.equal((await shownOf('exchange')).settings.find(({ name }) => name === 'apiKey').set, false);
  }, { timeout: 240_000 });

  test('asks nothing outside this copy of the site, breaks no policy and reports no error', () => {
    for (const session of [anna, ebba]) {
      assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
    }
  });
});
