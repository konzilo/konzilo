// A post's field of the type `post` (ADR 0088), in a site in Compose, in Chromium (ADR 0014): the
// site template's report given a field that chooses a page, `about`, which its page links to; an
// Admin finds the page by its title in the report's form, sees it offered and chosen by its name in
// breadcrumbs, with its title beside, on the chip too, where it describes the chip's name and its
// control to remove it to a screen reader, and saves the choice, which the source holds by the page's
// ID; the report's built page links to the page; and once an editor renames the
// page and changes its slug in its form, the report's page links to it under its new title and at
// its new address, with nothing of the report saved again.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { sourcePost } from '../tests/lib/intake.js';
import { makeSite, openEditor, runUnder, signIn } from './lib/site.js';

// Free of the product's ceilings, which are not what this file proves (ADR 0014).
runUnder('free');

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
  // Runs `steps` with the page of an editor signed in to the site's editor in Chromium, and checks
  // that it asked nothing outside and was refused nothing.
  const inEditor = async (steps) => {
    const session = await openEditor('chromium', site);
    try {
      await signIn(session, site);
      await session.page.getByText('Reports').first().waitFor({ timeout: 60_000 });
      await steps(session.page);
      assert.deepEqual(session.seen.outside, []);
      assert.deepEqual(session.seen.refused, []);
    } finally {
      await session.browser.close();
    }
  };
  // What Chromium tells a screen reader of the first element `selector` finds: { name, description }.
  const accessible = async (page, selector) => {
    const cdp = await page.context().newCDPSession(page);
    try {
      const { result } = await cdp.send('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)})` });
      const { nodes: [node] } = await cdp.send('Accessibility.getPartialAXTree', { objectId: result.objectId, fetchRelatives: false });
      return { name: node.name?.value ?? '', description: node.description?.value ?? '' };
    } finally {
      await cdp.detach();
    }
  };
  // Opens the form of the entry `id` of `collection`.
  const openEntry = (page, collection, id) => page.evaluate((hash) => {
    window.location.hash = hash;
  }, `#/collections/${collection}/entries/${id}`);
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
    await push(PAGE, sourcePost({ title: 'Harbour guide', breadcrumb: 'Guide', slug: 'harbour-guide', status: 'published' }, 'Where the boats are.'));
    await push(REPORT, sourcePost({ title: 'Harbour report', slug: 'harbour-report', status: 'published', date: '2026-01-01T10:00:00Z' }, 'The year at the harbour.'));
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('an editor finds a page by its title and chooses it by its name in breadcrumbs, its title beside, and the report links to it under its new title and address once an editor renames it', async () => {
    await inEditor(async (page) => {
      await openEntry(page, 'reports', REPORT_ID);
      const box = page.getByRole('combobox', { name: 'About' });
      await box.waitFor({ timeout: 60_000 });
      await box.fill('harbour gui');
      const option = page.locator('.konzilo-posts-option').filter({ hasText: 'Harbour guide' });
      await option.waitFor({ timeout: 30_000 });
      assert.equal(await option.locator('.konzilo-chips-title').textContent(), 'Guide', 'offered by its name in breadcrumbs');
      assert.match(await option.locator('.konzilo-chips-about').textContent(), /^Harbour guide · Page · /, 'with its title beside');
      await option.click();
      const chip = page.locator('.konzilo-posts-chip');
      await chip.waitFor();
      assert.equal(await chip.locator('.konzilo-chips-name').textContent(), 'Guide', 'the chip shows its name in breadcrumbs');
      const about = chip.locator('.konzilo-chips-about');
      assert.match(await about.textContent(), /^Harbour guide · Page · /, 'and its title beside');
      assert.ok(await about.isVisible(), 'on the chip, for the eye, a touch screen and the keyboard alike');
      const line = await about.textContent();
      assert.equal((await accessible(page, '.konzilo-posts-chip .konzilo-chips-name')).description, line, 'which describes the chip\'s name to a screen reader');
      assert.deepEqual(await accessible(page, '.konzilo-posts-chip .konzilo-chips-remove'), { name: 'Remove Guide', description: line }, 'and its control to remove it');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await until('the report saved with its choice', async () => /^about: "?p0p0p0p0p0p0"?$/m.test(await fileOf(REPORT)), 60_000);
    });

    assert.deepEqual(await until('the report linking to the page', async () => {
      const link = await aboutLink();
      return link?.text === 'Harbour guide' && link;
    }), { href: '/pages/harbour-guide/', text: 'Harbour guide' });

    const report = await fileOf(REPORT);
    await inEditor(async (page) => {
      await openEntry(page, 'pages', PAGE_ID);
      const title = page.getByRole('textbox', { name: 'Title', exact: true });
      await title.waitFor({ timeout: 60_000 });
      assert.equal(await title.inputValue(), 'Harbour guide');
      await title.fill('Harbour handbook');
      const slug = page.locator('[data-key-path="group-name.slug"]');
      await slug.getByRole('button', { name: 'Change', exact: true }).click();
      await slug.getByRole('textbox', { name: 'Slug' }).fill('harbour-handbook');
      await slug.getByRole('button', { name: 'Save', exact: true }).click();
      await slug.getByRole('button', { name: 'Change', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await until('the page saved under its new title and slug', async () => {
        const saved = await fileOf(PAGE);
        return /^title: "?Harbour handbook"?$/m.test(saved) && /^slug: "?harbour-handbook"?$/m.test(saved);
      }, 60_000);
    });
    assert.deepEqual(await until('the report linking to the renamed page', async () => {
      const link = await aboutLink();
      return link?.text === 'Harbour handbook' && link;
    }), { href: '/pages/harbour-handbook/', text: 'Harbour handbook' });
    assert.equal(await fileOf(REPORT), report, 'the report\'s source is as it was');
  }, { timeout: 600_000 });
});
