// The editor's list of collections in its list groups (ADR 0092), each under a heading of its own:
// on a site shaped as the demo, in Sveltia on its test repository, the five groups Content,
// Inserts, Terms, Libraries and Settings, in that order, with their collections, each heading as
// small and muted as Sveltia's own label of a group, named for a screen reader as its group's name,
// no link and nothing to choose, in English and in Swedish, and a collection chosen by mouse and
// by keyboard across a group's end as before; and in a site in Compose, which has no type without
// an address, an Admin and an Editor each see its four groups, in English and in Swedish.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cmsConfig } from '../src/cms/config.js';
import { siteDescription } from '../src/site-description.js';
import { openEditor, seeded, signIn } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';
import { makeSite } from './lib/site.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const where = { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' };

// Each group of the list, by its name as a screen reader hears it, with the names of the
// collections it holds, in the order shown.
const groupsOf = (page) => page.getByRole('tree', { name: /^(?:collection list|samlingslista)$/i }).evaluate((tree) => [...tree.querySelectorAll('[role="group"]')]
  .map((group) => [document.getElementById(group.getAttribute('aria-labelledby')).textContent.trim(), [...group.querySelectorAll('[role="treeitem"]')].map((item) => item.querySelector('.row .label').textContent.trim())]));

// The headings as they stand, each with the words of a group, in English and in Swedish.
const ENGLISH = ['Content', 'Inserts', 'Terms', 'Libraries', 'Settings'];
const SWEDISH = ['Innehåll', 'Inslag', 'Termer', 'Bibliotek', 'Inställningar'];

describe('the list of collections on a site shaped as the demo, in chromium', () => {
  let site;
  let page;
  let seen;

  before(async () => {
    const declared = JSON.parse(readFileSync(`${core}site-template/files/site-description.json`, 'utf8'));
    const { article, page: pages, canvas, report } = declared.types;
    const insert = (label, plural, collection) => ({ label, plural, collection, elements: ['paragraph'] });
    declared.types = { page: pages, canvas, band: insert('Band', 'Bands', 'bands'), article, office: insert('Office', 'Offices', 'offices'), report };
    const description = siteDescription(declared);
    const made = (language) => ({ ...cmsConfig(description, { ...where, language }), backend: { name: 'test-repo' } });
    site = await openFieldPage({ configs: { 'config.json': made('en'), 'config.en.json': made('en'), 'config.sv.json': made('sv') } });
    ({ page, seen } = await site.newPage());
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();
    await page.getByRole('treeitem', { name: 'Articles' }).waitFor();
  }, { timeout: 180_000 });

  after(() => site?.close());

  test('shows the five groups in order, each under its heading, with its collections', async () => {
    assert.deepEqual(await groupsOf(page), [
      ['Content', ['Pages', 'Canvases', 'Articles', 'Reports']],
      ['Inserts', ['Bands', 'Offices']],
      ['Terms', ['Authors', 'Categories', 'Topics']],
      ['Libraries', ['Image library', 'Document library']],
      ['Settings', ['Site settings', 'Menus']],
    ]);
    // Each a group a screen reader hears by its heading.
    for (const heading of ENGLISH) await page.getByRole('tree', { name: 'Collection List', exact: true }).getByRole('group', { name: heading, exact: true }).waitFor();
    assert.deepEqual(seen.errors, []);
  });

  test('draws each heading small and muted, as Sveltia labels a group, and as no link nor anything to choose', async () => {
    const tree = page.getByRole('tree', { name: 'Collection List', exact: true });
    const heading = tree.getByText('Inserts', { exact: true });
    assert.equal(await tree.getByRole('treeitem', { name: 'Inserts' }).count(), 0);
    assert.equal(await tree.getByRole('link', { name: 'Inserts' }).count(), 0);
    const look = (locator) => locator.evaluate((element) => {
      const style = getComputedStyle(element);
      return { size: Number.parseFloat(style.fontSize), colour: style.color };
    });
    const muted = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = 'var(--sui-secondary-foreground-color)';
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    });
    const label = await look(heading);
    const item = await look(tree.getByRole('treeitem', { name: 'Bands' }));
    assert.ok(label.size < item.size, `the heading, ${label.size} px, is smaller than a collection's name, ${item.size} px`);
    assert.equal(label.colour, muted);
    // Clicking it chooses nothing.
    const was = await page.evaluate(() => window.location.hash);
    await heading.click();
    assert.equal(await page.evaluate(() => window.location.hash), was);
  });

  test('opens a collection chosen by mouse, and by keyboard from one group into the next', async () => {
    const tree = page.getByRole('tree', { name: 'Collection List', exact: true });
    await tree.getByRole('treeitem', { name: 'Offices' }).click();
    await page.waitForFunction(() => window.location.hash === '#/collections/offices');
    await tree.getByRole('treeitem', { name: 'Offices' }).focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => window.location.hash === '#/collections/authors');
    assert.equal(await tree.getByRole('treeitem', { name: 'Authors' }).getAttribute('aria-selected'), 'true');
    await page.keyboard.press('ArrowUp');
    await page.waitForFunction(() => window.location.hash === '#/collections/offices');
    await page.keyboard.press('End');
    await page.waitForFunction(() => window.location.hash === '#/collections/menus');
    await page.keyboard.press('Home');
    await page.waitForFunction(() => window.location.hash === '#/collections/pages');
  });

  test('names the groups in Swedish where the editor is in Swedish', async () => {
    await page.evaluate(() => localStorage.setItem('sveltia-cms.prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.prefs') ?? '{}'), locale: 'sv' })));
    await page.reload();
    await page.getByRole('treeitem', { name: 'Artiklar' }).waitFor();
    assert.deepEqual((await groupsOf(page)).map(([heading]) => heading), SWEDISH);
    await page.getByRole('tree', { name: 'Samlingslista' }).getByRole('group', { name: 'Inslag', exact: true }).getByRole('treeitem', { name: 'Band' }).waitFor();
  });
});

describe('the list of collections in a site in Compose, for an Admin and an Editor', () => {
  let site;

  before(async () => {
    site = await makeSite({ name: `accept-list-groups-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
  }, { timeout: 900_000 });

  after(() => site?.remove());

  for (const login of ['anna', 'ebba']) {
    test(`shows ${login === 'anna' ? 'an Admin' : 'an Editor'} the site's four groups, with no Inserts, in English and in Swedish`, async () => {
      const session = await openEditor('chromium', site);
      try {
        await signIn(session, site, seeded(site, login));
        const { page } = session;
        await page.getByRole('treeitem', { name: 'Articles' }).waitFor({ timeout: 60_000 });
        const english = await groupsOf(page);
        assert.deepEqual(english.map(([heading]) => heading), ['Content', 'Terms', 'Libraries', 'Settings']);
        assert.deepEqual(english.find(([heading]) => heading === 'Terms')[1], ['Authors', 'Categories', 'Topics']);
        await page.evaluate(() => localStorage.setItem('sveltia-cms.prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.prefs') ?? '{}'), locale: 'sv' })));
        await page.reload();
        await page.getByRole('treeitem', { name: 'Artiklar' }).waitFor({ timeout: 60_000 });
        assert.deepEqual((await groupsOf(page)).map(([heading]) => heading), ['Innehåll', 'Termer', 'Bibliotek', 'Inställningar']);
        assert.deepEqual(session.seen.outside, []);
        assert.deepEqual(session.seen.errors, []);
      } finally {
        await session.browser.close();
      }
    }, { timeout: 300_000 });
  }
});
