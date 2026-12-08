// A dataset from an editor's rows to a chart's page (ADR 0086), in a site in Compose, in Chromium
// (ADR 0014), with a fictional dataset of quarterly results and a chart, a component of the site's
// own whose attribute of the type `dataset` names it (ADR 0060): an Editor takes in a CSV file on the
// *Datasets* page and schedules one row (ADR 0077, ADR 0076); a post places the chart with
// `dataset="results"`; after the build its page shows the published rows and not the scheduled
// one, until its moment, and then that too, with nothing saved after; the History names the Editor
// for each save of the dataset's source file (ADR 0074); and a save that removes most of its rows
// stops the build until its code is given, the page keeping its rows meanwhile (ADR 0028).

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { sourcePost } from '../tests/lib/intake.js';
import { openEditor, seeded, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

const USER = 'sveltia-cms.user';
const ZONE = 'Europe/Stockholm';
const RESULTS = 'datasets/results.csv';
const POST = 'articles/a0a0a0a0a0a0.md';
const PAGE = '/quarterly-results/';
const csv = (...lines) => `${lines.join('\n')}\n`;

// The chart: it draws the dataset it is handed as a table, a row a line by its key.
const CHART = [
  '---',
  '// A chart of the acceptance suite\'s site, which draws the dataset it is handed as a table.',
  'const { dataset } = Astro.props;',
  '---',
  '<table class="chart" data-dataset={dataset.name}><caption>{dataset.label}</caption><tbody>{dataset.rows.map((row) => <tr data-row={row.quarter}><td>{row.revenue}</td></tr>)}</tbody></table>',
  '',
].join('\n');

// `at` as the browser's field for a moment takes it in the browser's time zone, here the site's,
// `YYYY-MM-DDTHH:MM`.
const inZone = (at) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
};

describe('a dataset from an editor\'s rows to a chart\'s page', () => {
  let site;
  let token;
  let ebba;

  const repository = () => `/repos/${site.name}/source`;
  const api = async (path, init = {}) => {
    const answer = await fetch(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    const text = await answer.text();
    return text ? JSON.parse(text) : null;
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
  const until = async (what, check, within = 180_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const found = await check();
      if (found) return found;
      assert.ok(Date.now() < deadline, `waited in vain for ${what}`);
      await new Promise((go) => setTimeout(go, 2000));
    }
  };
  // The build's record, as the builder keeps it, and the commit the source's branch is at.
  const record = () => JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json'));
  const head = async () => (await api(`${repository()}/branches/main`)).commit.id;
  // Once the last build has read the source as it stands now.
  const builtFromHead = async () => {
    const sha = await head();
    return until(`a build of ${sha.slice(0, 12)}`, () => record().source === sha && record());
  };
  // The keys of the rows the chart on the post's page shows, in their order, or null while the
  // page is not there.
  const chartRows = async () => {
    const answer = await fetch(`${site.origin.site}${PAGE}`);
    if (answer.status !== 200) return null;
    const page = await answer.text();
    const chart = /<table class="chart" data-dataset="results">[\s\S]*?<\/table>/.exec(page)?.[0];
    return chart === undefined ? null : [...chart.matchAll(/<tr data-row="([^"]+)"/g)].map(([, key]) => key);
  };
  const rowsBecome = (wanted, within) => until(`the chart showing ${wanted.join(', ')}`, async () => JSON.stringify(await chartRows()) === JSON.stringify(wanted), within);

  // The Editor's *Datasets* page, opened at the dataset.
  const datasetsPage = async () => {
    const session = await openEditor('chromium', site, { timeZone: ZONE });
    await session.page.evaluate(([key, user]) => localStorage.setItem(key, user), [USER, ebba]);
    await session.page.reload();
    await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
    await session.page.evaluate(() => {
      window.location.hash = '#/pages/datasets';
    });
    await session.page.getByRole('navigation', { name: 'Datasets' }).getByRole('button', { name: 'Quarterly results' }).click();
    await session.page.getByRole('heading', { level: 2, name: 'Quarterly results' }).waitFor({ timeout: 30_000 });
    return session;
  };
  const told = (page, words) => page.locator('.konzilo-datasets-told').filter({ hasText: words }).waitFor({ timeout: 30_000 });
  const takeIn = async (page, name, text, preview) => {
    const section = page.getByRole('region', { name: 'Take in a CSV file' });
    await section.getByLabel('replace every row').check();
    await section.getByLabel('Status').selectOption('published');
    await section.getByLabel('CSV file').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
    await section.getByText(preview).waitFor({ timeout: 30_000 });
    await section.getByRole('button', { name: 'Take in' }).click();
  };

  before(async () => {
    site = await makeSite({ name: `accept-dataset-path-${process.pid}`, people: 'anna:admin,ebba:editor' });
    const described = join(site.directory, 'site-description.json');
    const description = JSON.parse(readFileSync(described, 'utf8'));
    description.timeZone = ZONE;
    description.types.article.elements = [...description.types.article.elements, 'chart'];
    description.components = { chart: { label: 'Chart', form: 'leaf', body: 'none', attributes: { dataset: { type: 'dataset', label: 'Dataset', required: true } } } };
    description.datasets = {
      results: {
        label: 'Quarterly results',
        columns: [
          { name: 'quarter', type: 'string', required: true, label: 'Quarter' },
          { name: 'revenue', type: 'number', required: true, label: 'Revenue' },
        ],
        key: 'quarter',
      },
    };
    writeFileSync(described, `${JSON.stringify(description, null, 2)}\n`);
    writeFileSync(join(site.directory, 'src/components/Chart.astro'), CHART);
    const configured = join(site.directory, 'astro.config.mjs');
    const config = readFileSync(configured, 'utf8');
    const directives = "directives: { form: './src/components/Form.astro' }";
    assert.ok(config.includes(directives), 'the template gives its form component through directives');
    writeFileSync(configured, config.replace(directives, "directives: { form: './src/components/Form.astro', chart: './src/components/Chart.astro' }"));
    site.up('--build');
    token = site.state('instance-token');
    const session = await openEditor('chromium', site);
    try {
      await signIn(session, site, seeded(site, 'ebba'));
      await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      ebba = await session.page.evaluate((key) => localStorage.getItem(key), USER);
    } finally {
      await session.browser.close();
    }
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('a post\'s chart shows the rows an Editor took in, and a row the Editor scheduled only from its moment', async () => {
    const category = (await api(`${repository()}/contents/categories`))[0].name.replace(/\.json$/, '');
    await pushAs('ebba', POST, sourcePost({ title: 'Quarterly results', slug: 'quarterly-results', status: 'published', date: '2026-01-01T10:00:00Z', headline: 'Quarterly results', category: [category] }, 'The quarters in figures.\n\n::chart{dataset="results"}'));
    // A dataset with no source file yet is its header row alone.
    await rowsBecome([], 180_000);

    const quarters = ['2025-Q1', '2025-Q2', '2025-Q3', '2025-Q4', '2026-Q1', '2026-Q2'];
    // Far enough ahead for the builds of both saves to be done before it, on a whole minute.
    const at = new Date(Math.ceil((Date.now() + 210_000) / 60_000) * 60_000);
    const session = await datasetsPage();
    const { page } = session;
    try {
      await takeIn(page, 'results.csv', csv('quarter,revenue', ...quarters.map((quarter, index) => `${quarter},${100 + index}`)), 'The file’s 6 rows would replace the dataset’s 0.');
      await told(page, 'The rows are replaced by the file’s 6.');

      await page.getByRole('button', { name: 'Add a row…' }).click();
      const adding = page.getByRole('form', { name: 'A new row' });
      await adding.getByLabel('Quarter').fill('2026-Q3');
      await adding.getByLabel('Revenue').fill('107.5');
      await adding.getByLabel('Status').selectOption('scheduled');
      await adding.getByLabel('Goes out at').fill(inZone(at));
      await adding.getByRole('button', { name: 'Save the row' }).click();
      await told(page, 'The row 2026-Q3 is added.');
      assert.deepEqual(session.seen.outside, []);
      assert.deepEqual(session.seen.refused, []);
    } finally {
      await session.browser.close();
    }

    const built = await builtFromHead();
    assert.equal(built.reason, null);
    assert.equal(new Date(built.next).getTime(), at.getTime(), 'the scheduled row\'s moment brings the next build');
    assert.deepEqual(await chartRows(), quarters, 'the published rows, and not the scheduled one');
    assert.ok(Date.now() < at.getTime(), 'the row was still scheduled');

    // The clock looks at the start of each minute, and the build takes some seconds.
    await rowsBecome([...quarters, '2026-Q3'], at.getTime() - Date.now() + 120_000);
  }, { timeout: 600_000 });

  test('the History names the Editor for each save of the dataset', async () => {
    const credential = `token ${JSON.parse(ebba).token}`;
    const revisions = await until('the pushes in the History', async () => {
      const answer = await fetch(`${site.origin.admin}/_konzilo/revisions?path=${encodeURIComponent(RESULTS)}`, { headers: { authorization: credential } });
      assert.equal(answer.status, 200);
      const { revisions: listed } = await answer.json();
      return listed.length === 2 && listed.every(({ account }) => account) && listed;
    }, 60_000);
    assert.deepEqual(revisions.map(({ account }) => account.login), ['ebba', 'ebba']);
  });

  test('a save that removes most of the rows stops the build until its code is given', async () => {
    const all = ['2025-Q1', '2025-Q2', '2025-Q3', '2025-Q4', '2026-Q1', '2026-Q2', '2026-Q3'];
    assert.deepEqual(await chartRows(), all);
    const session = await datasetsPage();
    try {
      await takeIn(session.page, 'fewer.csv', csv('quarter,revenue', '2026-Q3,107.5', '2026-Q4,108'), 'The file’s 2 rows would replace the dataset’s 7.');
      await told(session.page, 'The rows are replaced by the file’s 2.');
    } finally {
      await session.browser.close();
    }

    const stopped = await builtFromHead();
    assert.equal(stopped.reason?.reason, 'the build would remove 6 of the 7 rows of the dataset ‘Quarterly results’, so it waits until the deletion is confirmed');
    assert.match(stopped.stopped?.code ?? '', /^[0-9a-f]{8}$/);
    assert.deepEqual(await chartRows(), all, 'the page keeps its rows while the build waits');

    site.compose('exec', '-T', 'builder', 'node', '/konzilo/bin/konzilo-confirm.js', stopped.stopped.code);
    await rowsBecome(['2026-Q3', '2026-Q4'], 120_000);
    // The release goes live a moment before the builder writes its record.
    await until('the record of the confirmed build', () => record().reason === null, 30_000);
  }, { timeout: 300_000 });
});
