// A data source from its settings to a published page (ADR 0087), in a site in Compose, in Chromium
// (ADR 0014), with a fictional source of the site's own, `distributor`, that reads a press release
// distributor's interface from a stand-in on the data sources' network, which the service's setting
// names, so that no run leaves this copy: an Admin sets its secret key on the *Sources* page and runs
// it at once; the build publishes its posts, its dataset's rows and the PDF one post attaches, and a
// page says how new the rows are; the History, as the service gives it at `/_konzilo/revisions` and
// not as the History screen shows it, names `source-distributor`; the post opens read-only to an
// Editor; a run that would withdraw most of its posts and remove most of its dataset's rows, which
// alone would stop the build (ADR 0028), is held until the Admin confirms it, is held again where the
// source has given the rows back meanwhile and removes them anew before a build has read any of it, and
// the build then takes them off without stopping; and a run that throws shows on the *Publishing* page to an Editor.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { errorsMet, reported } from './lib/editor.js';
import { keptSignIn, makeSite, sessionAs } from './lib/site.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const version = (key) => execFileSync(join(core, 'scripts/versions'), [key], { encoding: 'utf8' }).trim();

const KEY = 'distributor-key-4711';
const PDF = Buffer.from('%PDF-1.7\n% the year-end report\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const RELEASES = [
  { id: 'r1', title: 'Year-end report 2026', date: '2026-11-03T07:00:00Z', text: 'Net sales rose by **12 percent**.', pdf: '/files/year-end-report-2026.pdf' },
  { id: 'r2', title: 'Interim report Q3', date: '2026-10-20T07:00:00Z', text: 'The quarter in brief.' },
  { id: 'r3', title: 'Dividend proposal', date: '2026-10-01T07:00:00Z', text: 'The board proposes a dividend.' },
];
const PRICES = [{ date: '2026-11-02', close: 118.25 }, { date: '2026-11-03', close: 119.5 }, { date: '2026-11-04', close: 120.75 }];

// The site's own data source: the distributor's releases as reports, the PDF a release names as a
// document of the report's, the closing prices as the dataset's rows, and the prices the distributor
// has taken back as rows removed, by their date.
const MODULE = `const DISTRIBUTOR = 'http://distributor:8080';
export async function read({ settings, fetch }) {
  const headers = { authorization: 'Bearer ' + (settings.apiKey ?? '') };
  const asked = async (path) => {
    const answer = await fetch(DISTRIBUTOR + path, { headers });
    if (!answer.ok) throw new Error('the distributor answered ' + answer.status);
    return answer;
  };
  const { releases, prices, removed } = await (await asked('/releases')).json();
  const posts = [];
  for (const release of releases) {
    if (release.withdrawn) {
      posts.push({ key: release.id, withdrawn: true });
      continue;
    }
    const documents = [];
    if (release.pdf) {
      const bytes = Buffer.from(await (await asked(release.pdf)).arrayBuffer()).toString('base64');
      documents.push({ name: release.pdf.split('/').pop(), title: release.title, bytes });
    }
    posts.push({ key: release.id, type: 'report', title: release.title, date: release.date, fields: { documents }, body: release.text });
  }
  return { posts, rows: { 'share-price': { put: prices, remove: removed } }, state: { releases: releases.length } };
}
`;

// A page of the site's own that shows the dataset's rows and when the source last succeeded.
const PRICES_PAGE = `---
import { dataset, lastSuccess } from '@konzilo/core/astro';
const prices = await dataset('share-price', Astro.url);
const at = lastSuccess('distributor');
---
<html lang="en"><head><meta charset="utf-8"><title>Share price</title></head><body><main>
<table class="prices"><caption>{prices.label}</caption><tbody>{prices.rows.map((row) => <tr data-close={String(row.close)}><td>{row.close}</td></tr>)}</tbody></table>
{at && <p class="as-of" data-at={at.toISOString()}>Prices as of {at.toISOString()}</p>}
</main></body></html>
`;

describe('a data source from its settings to a published page', () => {
  let site;
  let token;
  let standIn;
  const sessions = {};
  let anna;
  let ebba;

  const repository = () => `/repos/${site.name}/source`;
  const api = async (path) => {
    const answer = await fetch(`${site.origin.git}/api/v1${path}`, { headers: { authorization: `token ${token}` } });
    return answer.ok ? answer.json() : null;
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
  const credentialOf = (login) => `token ${JSON.parse(sessions[login]).token}`;
  const service = async (path, login = 'anna') => {
    const answer = await fetch(`${site.origin.admin}${path}`, { headers: { authorization: credentialOf(login) } });
    return { status: answer.status, body: await answer.json() };
  };
  const pageOf = async (address) => {
    const answer = await fetch(`${site.origin.site}${address}`);
    return { status: answer.status, text: answer.status === 200 ? await answer.text() : null };
  };
  // The build's record, as the builder keeps it, and the commit the source's branch is at.
  const record = () => JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json'));
  const builtFromHead = async () => {
    const sha = (await api(`${repository()}/branches/main`)).commit.id;
    return until(`a build of ${sha.slice(0, 12)}`, () => record().source === sha && record());
  };
  // The source file of the post the source wrote for its release `item`, by its path.
  const sourceFileOf = async (item) => {
    for (const { path, name } of await api(`${repository()}/contents/reports?ref=main`) ?? []) {
      if (!name.endsWith('.md')) continue;
      const text = Buffer.from((await api(`${repository()}/contents/${path}?ref=main`)).content, 'base64').toString();
      if (text.includes(`"name":"distributor","item":"${item}"`)) return path;
    }
    return null;
  };
  const releasesAre = (releases, { prices = PRICES, removed = [] } = {}) => writeFileSync(join(standIn, 'releases.json'), JSON.stringify({ releases, prices, removed }));
  const closesOn = (text) => [...text.matchAll(/<tr data-close="([^"]+)"/g)].map(([, close]) => Number(close));
  const go = (page, hash) => page.evaluate((to) => {
    window.location.hash = to;
  }, hash);
  const editorOf = async (login) => {
    const session = await sessionAs('chromium', site, login);
    session.page.on('dialog', (dialog) => {
      session.dialogs = [...(session.dialogs ?? []), dialog.message()];
      return dialog.accept();
    });
    return session;
  };
  const distributorOn = (page) => page.getByRole('region', { name: 'Distributor' });

  before(async () => {
    site = await makeSite({ name: `accept-source-path-${process.pid}`, people: 'anna:admin,ebba:editor' });
    standIn = join(site.directory, 'distributor');
    mkdirSync(join(standIn, 'files'), { recursive: true });
    copyFileSync(join(core, 'acceptance/lib/distributor-stand-in.mjs'), join(standIn, 'serve.mjs'));
    writeFileSync(join(standIn, 'key'), `${KEY}\n`);
    writeFileSync(join(standIn, 'files', 'year-end-report-2026.pdf'), PDF);
    releasesAre(RELEASES);
    writeFileSync(join(site.directory, 'compose.override.yaml'), [
      'services:',
      '  distributor:',
      `    image: node:${version('NODE_RELEASE')}-bookworm-slim@sha256:${version('NODE_DIGEST')}`,
      '    command: ["node", "/stand-in/serve.mjs"]',
      '    volumes:',
      '      - ./distributor:/stand-in:ro',
      // On the data sources' network, whose addresses are private, by the name the setting names.
      '    networks:',
      '      - sources',
      '',
    ].join('\n'));
    site.set('KONZILO_SOURCE_PRIVATE_HOSTS', 'distributor');

    const file = join(site.directory, 'site-description.json');
    const description = JSON.parse(readFileSync(file, 'utf8'));
    description.datasets = {
      'share-price': { label: 'Share price', columns: [{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'close', type: 'number', required: true, label: 'Close' }], key: 'date', source: 'distributor' },
    };
    description.sources = {
      distributor: { label: 'Distributor', module: 'sources/distributor.js', types: ['report'], datasets: ['share-price'], every: 1440, staleAfter: 1440, settings: { apiKey: { label: 'API key', secret: true } } },
    };
    writeFileSync(file, `${JSON.stringify(description, null, 2)}\n`);
    mkdirSync(join(site.directory, 'sources'), { recursive: true });
    writeFileSync(join(site.directory, 'sources/distributor.js'), MODULE);
    writeFileSync(join(site.directory, 'src/pages/prices.astro'), PRICES_PAGE);
    site.up('--build');
    token = site.state('instance-token');
    for (const login of ['anna', 'ebba']) {
      sessions[login] = await keptSignIn(site, login);
    }
    anna = await editorOf('anna');
    ebba = await editorOf('ebba');
  }, { timeout: 1_200_000 });

  after(async () => {
    await anna?.browser.close();
    await ebba?.browser.close();
    site?.remove();
  });

  test('an Admin sets its secret key and runs it at once, and the build publishes its posts, its rows and its PDF', async () => {
    // The service runs it at its first minute, with no key, which the distributor refuses.
    await until('the first run', async () => (await service('/_konzilo/sources')).body.sources[0].runAt, 180_000);
    await go(anna.page, '#/pages/sources');
    const distributor = distributorOn(anna.page);
    await distributor.waitFor({ timeout: 30_000 });
    await distributor.getByText('The last run failed on').waitFor({ timeout: 30_000 });
    assert.match(await distributor.getByText('The last run failed on').textContent(), /the distributor answered 401/);

    await distributor.getByLabel('API key').fill(KEY);
    await distributor.getByRole('button', { name: 'Save' }).click();
    await distributor.getByText('Saved.').waitFor({ timeout: 30_000 });
    assert.ok(!JSON.stringify((await service('/_konzilo/sources')).body).includes(KEY), 'the key is never shown back');
    await distributor.getByRole('button', { name: 'Run now' }).click();
    await distributor.getByText('The run succeeded.').waitFor({ timeout: 180_000 });

    const report = await until('the year-end report on the site', async () => (await pageOf('/reports/year-end-report-2026/')).text, 300_000);
    assert.match(report, /Net sales rose by <strong>12 percent<\/strong>\./);
    const address = /<a href="(\/documents\/[^"]+\.pdf)">Year-end report 2026<\/a>/.exec(report)?.[1];
    assert.ok(address, 'the report links its PDF');
    const pdf = await fetch(`${site.origin.site}${address}`);
    assert.equal(pdf.status, 200);
    assert.match(pdf.headers.get('content-type'), /^application\/pdf/);
    assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), PDF);
    for (const address of ['/reports/interim-report-q3/', '/reports/dividend-proposal/']) {
      await until(`${address} on the site`, async () => (await pageOf(address)).status === 200, 120_000);
    }

    const { successAt } = (await service('/_konzilo/sources')).body.sources[0];
    assert.ok(successAt, 'the source\'s last success');
    const prices = await until('the prices page as of the success', async () => {
      const { text } = await pageOf('/prices/');
      return text && /data-at="([^"]+)"/.exec(text)?.[1] === successAt && text;
    }, 120_000);
    assert.deepEqual(closesOn(prices), PRICES.map(({ close }) => close), 'the rows, by key');
  }, { timeout: 720_000 });

  test('the History the service gives names the source\'s own account, and its post opens read-only to an Editor', async () => {
    const path = await sourceFileOf('r1');
    assert.ok(path, 'the report\'s source file');
    const revisions = await until('the push in the History', async () => {
      const { status, body } = await service(`/_konzilo/revisions?path=${encodeURIComponent(path)}`);
      assert.equal(status, 200);
      return body.revisions.length > 0 && body.revisions.every(({ account }) => account) && body.revisions;
    }, 60_000);
    assert.deepEqual(revisions.map(({ account }) => account.login), ['source-distributor']);

    const { page } = ebba;
    // Sveltia reads the entries as it loads, and this one came after.
    await page.reload();
    await page.getByText('Articles').first().waitFor({ timeout: 60_000 });
    await go(page, `#/collections/reports/entries/${path.replace(/^reports\/|\.md$/g, '')}`);
    await page.getByText('This post comes from the data source Distributor, and only that source changes it.').first().waitFor({ timeout: 30_000 });
    assert.equal(await page.getByRole('button', { name: 'Save', exact: true }).count(), 0, 'no Save');
    // The service refuses anyone the form's lock, by which the form knows whose it is, and nothing
    // else: the editor asks for the sources for an Admin alone.
    assert.deepEqual(errorsMet(ebba.seen), [`403 ${site.origin.admin}/_konzilo/locks/${encodeURIComponent(path.replace(/\.md$/, ''))}`]);
    await go(page, '#/collections/reports');
  }, { timeout: 180_000 });

  test('a run that would withdraw most of its posts and remove most of its rows is held until the Admin confirms it, and the build takes them off', async () => {
    // Two of the site's posts would not stop the build, but two of the dataset's three rows would,
    // so the build passes only with the Admin's yes.
    const [kept] = PRICES.slice(-1);
    releasesAre(RELEASES.map((release) => (release.id === 'r1' ? release : { id: release.id, withdrawn: true })), { prices: [kept], removed: PRICES.slice(0, -1).map(({ date }) => ({ date })) });
    const distributor = distributorOn(anna.page);
    await distributor.getByRole('button', { name: 'Run now' }).click();
    await distributor.getByText('The run is held back. What it would remove is said below.').waitFor({ timeout: 180_000 });
    const held = distributor.getByRole('region', { name: 'Held back' });
    await held.getByText('The source has withdrawn 2 of its 3 posts, or dated them ahead:').waitFor();
    assert.deepEqual((await held.getByRole('list').first().getByRole('listitem').allTextContents()).sort(), ['The source has withdrawn ‘Dividend proposal’.', 'The source has withdrawn ‘Interim report Q3’.']);
    await held.getByText('Share price: it would remove 2 of the dataset’s 3 rows.').waitFor();
    assert.ok(await sourceFileOf('r2'), 'nothing of it is written');

    // No build reads any of this until all of it is written.
    site.compose('stop', 'builder');
    await held.getByRole('button', { name: 'Confirm and write it' }).click();
    await anna.page.getByText('Written. The next build publishes it.').waitFor({ timeout: 60_000 });
    assert.match(anna.dialogs.at(-1), /^Write the held run of Distributor\?/);
    const pricesHeld = async () => Buffer.from((await api(`${repository()}/contents/datasets/share-price.csv?ref=main`)).content, 'base64').toString().trim().split('\n').length - 1;
    assert.equal(await pricesHeld(), 1);
    // The Admin's yes was to that removal alone.
    const left = RELEASES.filter(({ id }) => id === 'r1');
    releasesAre(left);
    await distributor.getByRole('button', { name: 'Run now' }).click();
    await until('the rows given back', async () => await pricesHeld() === 3, 60_000);
    releasesAre(left, { prices: [kept], removed: PRICES.slice(0, -1).map(({ date }) => ({ date })) });
    await distributor.getByRole('button', { name: 'Run now' }).click();
    await held.getByText('Share price: it would remove 2 of the dataset’s 3 rows.').waitFor({ timeout: 180_000 });
    assert.equal(await pricesHeld(), 3, 'nothing of it is written');
    await held.getByRole('button', { name: 'Confirm and write it' }).click();
    await until('the rows removed again', async () => await pricesHeld() === 1, 60_000);
    site.compose('start', 'builder');
    await until('the withdrawn posts gone from the source', async () => (await sourceFileOf('r2')) === null && (await sourceFileOf('r3')) === null, 60_000);

    const built = await builtFromHead();
    assert.equal(built.reason, null, 'the Admin\'s confirmation is the build\'s yes');
    for (const address of ['/reports/interim-report-q3/', '/reports/dividend-proposal/']) assert.notEqual((await pageOf(address)).status, 200, address);
    assert.equal((await pageOf('/reports/year-end-report-2026/')).status, 200, 'the post not withdrawn stays');
    assert.deepEqual(closesOn((await pageOf('/prices/')).text), [kept.close], 'the rows removed are gone from the page');
  }, { timeout: 600_000 });

  test('a run that throws shows on the Publishing page to an Editor', async () => {
    writeFileSync(join(standIn, 'down'), '');
    try {
      const distributor = distributorOn(anna.page);
      await distributor.getByRole('button', { name: 'Run now' }).click();
      await distributor.getByText('The run failed: the module threw an error: the distributor answered 503').waitFor({ timeout: 180_000 });

      await go(ebba.page, '#/pages/publishing');
      // The page asks how publishing stands again by itself, every 15 seconds.
      const failed = ebba.page.locator('section[data-sources]').getByText('The data source Distributor failed on');
      await failed.waitFor({ timeout: 120_000 });
      assert.match(await failed.textContent(), /the module threw an error: the distributor answered 503/);
    } finally {
      rmSync(join(standIn, 'down'), { force: true });
    }
  }, { timeout: 360_000 });

  test('asks nothing outside this copy of the site, breaks no policy and reports no error', () => {
    for (const session of [anna, ebba]) {
      assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
    }
  });
});
