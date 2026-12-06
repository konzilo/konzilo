// A post's field of the type `post` (ADR 0088), in a site in Compose, in Chromium (ADR 0014): the
// site template's report given a field that chooses a page, `about`, which its page links to; an
// Admin finds the page by its title in the report's form and saves the choice, which the source
// holds by the page's ID; the report's built page links to the page; and once the page is renamed
// and its slug changed, the report's page links to it under its new title and at its new address,
// with nothing of the report saved again.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { sourcePost } from '../tests/lib/intake.js';
import { openEditor, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

const PAGE_ID = 'p0p0p0p0p0p0';
const PAGE = `pages/${PAGE_ID}.md`;
const REPORT_ID = 'r0r0r0r0r0r0';
const REPORT = `reports/${REPORT_ID}.md`;

describe('a field that chooses a post', () => {
  let site;
  let token;

  const repository = () => `/repos/${site.name}/source`;
  const api = async (path, init = {}) => {
    const answer = await fetch(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    const text = await answer.text();
    return text ? JSON.parse(text) : null;
  };
  // A push from outside the editor of `text` to the file at `path`.
  const push = async (path, text) => {
    const held = await fetch(`${site.origin.git}/api/v1${repository()}/contents/${path}`, { headers: { authorization: `token ${token}` } });
    const sha = held.ok ? (await held.json()).sha : undefined;
    await api(`${repository()}/contents/${path}`, { method: sha ? 'PUT' : 'POST', body: JSON.stringify({ content: Buffer.from(text).toString('base64'), ...(sha ? { sha } : {}), message: 'A push from outside the editor' }) });
  };
  const fileOf = async (path) => Buffer.from((await api(`${repository()}/contents/${path}`)).content, 'base64').toString('utf8');
  const until = async (what, check, within = 240_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const found = await check();
      if (found) return found;
      assert.ok(Date.now() < deadline, `waited in vain for ${what}`);
      await new Promise((go) => setTimeout(go, 2000));
    }
  };
  // The link the report's page gives to what it is about, { href, text }, or null while there is
  // none.
  const aboutLink = async () => {
    const answer = await fetch(`${site.origin.site}/reports/harbour-report/`);
    if (answer.status !== 200) return null;
    const found = /<a class="about" href="([^"]*)">([^<]*)<\/a>/.exec(await answer.text());
    return found ? { href: found[1], text: found[2] } : null;
  };

  before(async () => {
    site = await makeSite({ name: `accept-chosen-${process.pid}` });
    const described = join(site.directory, 'site-description.json');
    const description = JSON.parse(readFileSync(described, 'utf8'));
    description.types.report.fields.about = { label: 'About', type: 'post', control: 'post', postTypes: ['page'], most: 1 };
    writeFileSync(described, `${JSON.stringify(description, null, 2)}\n`);
    const template = join(site.directory, 'src/pages/[...report].astro');
    const page = readFileSync(template, 'utf8');
    const heading = '<h1>{report.data.title}</h1>';
    assert.ok(page.includes(heading), 'the report\'s page has its heading');
    writeFileSync(template, page.replace(heading, `${heading}\n    {report.data.about && <p><a class="about" href={report.data.about.url}>{report.data.about.title}</a></p>}`));
    site.up('--build');
    token = site.state('instance-token');
    await push(PAGE, sourcePost({ title: 'Harbour guide', slug: 'harbour-guide', status: 'published' }, 'Where the boats are.'));
    await push(REPORT, sourcePost({ title: 'Harbour report', slug: 'harbour-report', status: 'published', date: '2026-01-01T10:00:00Z' }, 'The year at the harbour.'));
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('an editor chooses a page by its title, and the report links to it under its new title and address once it is renamed', async () => {
    const session = await openEditor('chromium', site);
    const { page } = session;
    try {
      await signIn(session, site);
      await page.getByText('Reports').first().waitFor({ timeout: 60_000 });
      await page.evaluate((hash) => {
        window.location.hash = hash;
      }, `#/collections/reports/entries/${REPORT_ID}`);
      const box = page.getByRole('combobox', { name: 'About' });
      await box.waitFor({ timeout: 60_000 });
      await box.fill('harbour gui');
      const option = page.locator('.konzilo-posts-option').filter({ hasText: 'Harbour guide' });
      await option.waitFor({ timeout: 30_000 });
      assert.match(await option.textContent(), /Page · /);
      await option.click();
      await page.locator('.konzilo-posts-chip').filter({ hasText: 'Harbour guide' }).waitFor();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await until('the report saved with its choice', async () => /^about: "?p0p0p0p0p0p0"?$/m.test(await fileOf(REPORT)), 60_000);
      assert.deepEqual(session.seen.outside, []);
      assert.deepEqual(session.seen.refused, []);
    } finally {
      await session.browser.close();
    }

    assert.deepEqual(await until('the report linking to the page', async () => {
      const link = await aboutLink();
      return link?.text === 'Harbour guide' && link;
    }), { href: '/pages/harbour-guide/', text: 'Harbour guide' });

    const report = await fileOf(REPORT);
    await push(PAGE, sourcePost({ title: 'Harbour handbook', slug: 'harbour-handbook', status: 'published' }, 'Where the boats are.'));
    assert.deepEqual(await until('the report linking to the renamed page', async () => {
      const link = await aboutLink();
      return link?.text === 'Harbour handbook' && link;
    }), { href: '/pages/harbour-handbook/', text: 'Harbour handbook' });
    assert.equal(await fileOf(REPORT), report, 'the report\'s source is as it was');
  }, { timeout: 600_000 });
});
