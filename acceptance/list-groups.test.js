// The editor's list of collections in its list groups (ADR 0092), each under a heading of its own:
// on a site shaped as the demo, in Sveltia on its test repository, the five groups Content,
// Inserts, Terms, Libraries and Settings, in that order, with their collections, each heading as
// small and muted as Sveltia's own label of a group, named for a screen reader as its group's name,
// no link and nothing to choose, in English and in Swedish, and a collection chosen by mouse and
// by keyboard across a group's end as before; and in a site in Compose, which has no type without
// an address, an Admin and an Editor each see its four groups, in English and in Swedish.
//
// The editor's own pages in Sveltia's page switcher in their list groups (ADR 0092): on a site
// shaped as the demo, after Sveltia's Contents and Assets, Publishing, Forms, Addresses and search,
// Data, Privacy and People, each a group of radio buttons named by its group's name, after a line,
// with its pages in order, each opened by mouse and by keyboard, in English and in Swedish, and on
// a small screen, Sveltia's menu, which lists them there, in the same groups under their headings;
// a site with no forms and no search without the Forms group and Searches without results; and in a
// site in Compose, an Admin and an Editor each see the groups of the pages they may open.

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

// The page switcher's runs, each by its name as a screen reader hears it, with the names of the
// pages it holds, in the order shown: Sveltia's own first, then each list group.
const switcherOf = (page) => page.getByRole('toolbar', { name: /^(?:global|globalt)$/i }).evaluate((toolbar) => [...toolbar.querySelectorAll('[role="radiogroup"]')]
  .map((group) => [group.getAttribute('aria-label'), [...group.querySelectorAll('[role="radio"]')].map((radio) => radio.getAttribute('aria-label'))]));

// The switcher of a site shaped as the demo, with a dataset and share links, on Sveltia's test
// repository, which has no assets, for a person who may open every page but Sources, which only a
// signed-in Admin is given.
const SWITCHER = [
  ['Switch Page', ['Contents']],
  ['Publishing', ['Publishing', 'Share links', 'Deleted']],
  ['Forms', ['Submissions', 'Mail', 'Personal data']],
  ['Addresses and search', ['Redirects', 'Addresses not found', 'Searches without results']],
  ['Data', ['Datasets', 'Feeds']],
  ['Privacy', ['Privacy texts', 'Consent records', 'Policy violations', 'Purge a passage']],
  ['People', ['Users']],
];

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

describe('the editor\'s own pages in the page switcher, on a site shaped as the demo, in chromium', () => {
  let site;
  let page;
  let seen;
  // A site shaped as the demo, its forms and its search left out where `plain`, with a dataset,
  // and with share links, which a site with a preview has.
  const configs = ({ plain = false } = {}) => {
    const declared = JSON.parse(readFileSync(`${core}site-template/files/site-description.json`, 'utf8'));
    if (plain) {
      delete declared.forms;
      delete declared.search;
    }
    declared.datasets = { figures: { label: 'Key figures', columns: [{ name: 'quarter', type: 'string', required: true, label: 'Quarter' }], key: 'quarter' } };
    const description = siteDescription(declared);
    const made = (language) => {
      const config = { ...cmsConfig(description, { ...where, language }), backend: { name: 'test-repo' } };
      config.konzilo.shares = true;
      return config;
    };
    return { 'config.json': made('en'), 'config.en.json': made('en'), 'config.sv.json': made('sv') };
  };

  before(async () => {
    site = await openFieldPage({ configs: configs() });
    ({ page, seen } = await site.newPage());
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();
    await page.getByRole('treeitem', { name: 'Articles' }).waitFor();
  }, { timeout: 180_000 });

  after(() => site?.close());

  test('shows the pages after Contents in the six groups, in order, each named for a screen reader', async () => {
    assert.deepEqual(await switcherOf(page), SWITCHER);
    const toolbar = page.getByRole('toolbar', { name: 'Global', exact: true });
    await toolbar.getByRole('radiogroup', { name: 'Addresses and search', exact: true }).getByRole('radio', { name: 'Addresses not found' }).waitFor();
    assert.deepEqual(seen.errors, []);
  });

  test('draws a line before each group, as Sveltia draws its own, and nothing between a group\'s pages', async () => {
    const lines = await page.getByRole('toolbar', { name: 'Global', exact: true }).evaluate((toolbar) => [...toolbar.querySelectorAll('[role="radiogroup"]')].slice(1).map((group) => {
      const line = group.previousElementSibling;
      const box = line.getBoundingClientRect();
      const before = group.getBoundingClientRect();
      return { within: group.querySelectorAll('[role="separator"]').length, separator: line.getAttribute('role'), vertical: line.getAttribute('aria-orientation'), width: box.width, height: box.height, beside: box.right <= before.left, colour: getComputedStyle(line).backgroundColor };
    }));
    const border = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = 'var(--sui-secondary-border-color)';
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    });
    assert.equal(lines.length, 6);
    for (const line of lines) {
      assert.equal(line.within, 0);
      assert.equal(line.separator, 'separator');
      assert.equal(line.vertical, 'vertical');
      assert.equal(line.width, 1);
      assert.ok(line.height >= 16, `the line is ${line.height} px tall`);
      assert.ok(line.beside);
      assert.equal(line.colour, border);
    }
  });

  test('opens a page by mouse, and by keyboard: the arrows within a group, Tab to the next group, and Sveltia\'s keys', async () => {
    const toolbar = page.getByRole('toolbar', { name: 'Global', exact: true });
    await toolbar.getByRole('radio', { name: 'Mail' }).click();
    await page.waitForFunction(() => window.location.hash === '#/pages/mail');
    assert.equal(await toolbar.getByRole('radio', { name: 'Mail' }).getAttribute('aria-checked'), 'true');
    await toolbar.getByRole('radio', { name: 'Mail' }).focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => window.location.hash === '#/pages/personal-data');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Redirects');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.location.hash === '#/pages/redirects');
    await page.keyboard.press('Alt+3');
    await page.waitForFunction(() => window.location.hash === '#/pages/shares');
    await page.keyboard.press('Alt+1');
    await page.waitForFunction(() => window.location.hash.startsWith('#/collections'));
  });

  test('lists the pages in the same groups, each under its heading, in Sveltia\'s menu on a small screen', async () => {
    const small = await site.newPage({ viewport: { width: 600, height: 900 } });
    try {
      await small.page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await small.page.evaluate(() => {
        window.location.hash = '#/menu';
      });
      await small.page.getByRole('menu', { name: 'People', exact: true }).waitFor();
      const sections = await small.page.evaluate(() => [...document.querySelectorAll('section')]
        .filter((section) => section.querySelector(':scope > [role="menu"]'))
        .map((section) => [section.querySelector('h3').textContent.trim(), section.querySelector('[role="menu"]').getAttribute('aria-label'), [...section.querySelectorAll('[role="menuitem"]')].map((item) => item.querySelector('.label').textContent.trim())]));
      const groups = SWITCHER.slice(1);
      assert.deepEqual(sections.slice(0, groups.length).map(([heading, name, items]) => [heading, items]), groups);
      assert.deepEqual(sections.slice(0, groups.length).map(([heading, name]) => name), groups.map(([heading]) => heading));
      await small.page.getByRole('menu', { name: 'Forms', exact: true }).getByRole('menuitem', { name: 'Mail' }).click();
      await small.page.waitForFunction(() => window.location.hash === '#/pages/mail');
    } finally {
      await small.context.close();
    }
  });

  test('names the groups in Swedish where the editor is in Swedish', async () => {
    await page.evaluate(() => localStorage.setItem('sveltia-cms.prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.prefs') ?? '{}'), locale: 'sv' })));
    await page.reload();
    await page.getByRole('radiogroup', { name: 'Personer', exact: true }).waitFor();
    assert.deepEqual((await switcherOf(page)).slice(1).map(([name]) => name), ['Publicering', 'Formulär', 'Adresser och sök', 'Data', 'Integritet', 'Personer']);
  });

  test('shows no Forms group, and no Searches without results, on a site with no forms and no search', async () => {
    const plain = await openFieldPage({ configs: configs({ plain: true }) });
    try {
      const { page: other } = await plain.newPage();
      await other.getByRole('button', { name: 'Work with Test Repository' }).click();
      await other.getByRole('treeitem', { name: 'Articles' }).waitFor();
      assert.deepEqual(await switcherOf(other), SWITCHER
        .filter(([name]) => name !== 'Forms')
        .map(([name, pages]) => [name, pages.filter((one) => one !== 'Searches without results')]));
    } finally {
      await plain.close();
    }
  }, { timeout: 180_000 });
});

describe('the list of collections in a site in Compose, for an Admin and an Editor', () => {
  let site;

  before(async () => {
    site = await makeSite({ name: `accept-list-groups-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
  }, { timeout: 900_000 });

  after(() => site?.remove());

  for (const login of ['anna', 'ebba']) {
    test(`shows ${login === 'anna' ? 'an Admin' : 'an Editor'} the site's four groups, with no Inserts, and the groups of its pages, in English and in Swedish`, async () => {
      const session = await openEditor('chromium', site);
      try {
        await signIn(session, site, seeded(site, login));
        const { page } = session;
        await page.getByRole('treeitem', { name: 'Articles' }).waitFor({ timeout: 60_000 });
        const english = await groupsOf(page);
        assert.deepEqual(english.map(([heading]) => heading), ['Content', 'Terms', 'Libraries', 'Settings']);
        assert.deepEqual(english.find(([heading]) => heading === 'Terms')[1], ['Authors', 'Categories', 'Topics']);
        // The site declares no dataset and no data source, so Data holds Feeds alone.
        const pages = await switcherOf(page);
        assert.equal(pages[0][1][0], 'Contents');
        assert.deepEqual(pages.slice(1), SWITCHER.slice(1).map(([name, held]) => [name, held.filter((one) => one !== 'Datasets')]));
        await page.evaluate(() => localStorage.setItem('sveltia-cms.prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.prefs') ?? '{}'), locale: 'sv' })));
        await page.reload();
        await page.getByRole('treeitem', { name: 'Artiklar' }).waitFor({ timeout: 60_000 });
        assert.deepEqual((await groupsOf(page)).map(([heading]) => heading), ['Innehåll', 'Termer', 'Bibliotek', 'Inställningar']);
        assert.deepEqual((await switcherOf(page)).slice(1).map(([name]) => name), ['Publicering', 'Formulär', 'Adresser och sök', 'Data', 'Integritet', 'Personer']);
        assert.deepEqual(session.seen.outside, []);
        assert.deepEqual(session.seen.errors, []);
      } finally {
        await session.browser.close();
      }
    }, { timeout: 300_000 });
  }
});
