// The list groups of the editor's navigation (ADR 0092), as the editor draws them: each group with
// its heading in the interface language, holding what a person may open of its members in the
// group's own order, a group with nothing to open left out, heading and all.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { inGroups, menuPages, PAGE_GROUPS, shownInGroups, switcherPages } from '../src/cms/list-groups.js';

afterEach(() => useInterfaceLanguage('en'));

const GROUPS = [
  { name: 'content', members: ['pages', 'articles'] },
  { name: 'inserts', members: ['bands'] },
  { name: 'terms', members: ['authors', 'topics'] },
  { name: 'libraries', members: ['image-library', 'document-library'] },
  { name: 'settings', members: ['settings', 'menus'] },
];
const shown = (...names) => names.map((name) => ({ name, label: name }));

test('names each group by its heading in the interface language, English and Swedish', () => {
  const every = shown('pages', 'articles', 'bands', 'authors', 'topics', 'image-library', 'document-library', 'settings', 'menus');
  assert.deepEqual(shownInGroups(GROUPS, every).map(({ heading }) => heading), ['Content', 'Inserts', 'Terms', 'Libraries', 'Settings']);
  useInterfaceLanguage('sv');
  assert.deepEqual(shownInGroups(GROUPS, every).map(({ heading }) => heading), ['Innehåll', 'Inslag', 'Termer', 'Bibliotek', 'Inställningar']);
});

test('holds in each group the items shown of its members, in the group\'s order, whatever order they are shown in', () => {
  const groups = shownInGroups(GROUPS, shown('menus', 'topics', 'articles', 'pages', 'settings', 'authors', 'bands', 'document-library', 'image-library'));
  assert.deepEqual(groups.map(({ name, items }) => [name, items.map((item) => item.name)]), [
    ['content', ['pages', 'articles']],
    ['inserts', ['bands']],
    ['terms', ['authors', 'topics']],
    ['libraries', ['image-library', 'document-library']],
    ['settings', ['settings', 'menus']],
  ]);
});

test('leaves out a group with nothing shown in it, heading and all, and a member not shown', () => {
  const groups = shownInGroups(GROUPS, shown('pages', 'authors', 'image-library', 'document-library'));
  assert.deepEqual(groups.map(({ name, items }) => [name, items.map((item) => item.name)]), [['content', ['pages']], ['terms', ['authors']], ['libraries', ['image-library', 'document-library']]]);
});

test('reads what is shown by the key it is given, such as a page\'s id', () => {
  const pages = [{ id: 'menus', label: 'Menus' }];
  assert.deepEqual(shownInGroups(GROUPS, pages, (page) => page.id), [{ name: 'settings', heading: 'Settings', items: pages }]);
});

test('places items in groups by the order of the groups, each group\'s in the order placed, a group with none left out', () => {
  assert.deepEqual(inGroups(['a', 'b', 'c'], [['c', 1], ['a', 2], ['c', 3]]), [{ name: 'a', items: [2] }, { name: 'c', items: [1, 3] }]);
});

// The page switcher's items as Sveltia gives them: its own pages, then each custom page, `pages/<id>`.
const switcherItem = (key) => ({ key, label: key, icon: 'x', link: `/${key}`, selected: false });
const EVERY_PAGE = ['publishing', 'deleted', 'purge-passage', 'not-found', 'searches-without-results', 'redirects', 'datasets', 'feeds', 'sources', 'submissions', 'mail', 'personal-data', 'consent-records', 'violations', 'users', 'privacy-texts', 'shares'];

test('shows the editor\'s own pages in the switcher in six groups, after Sveltia\'s own pages, each group\'s pages in its order', () => {
  const { rest, groups } = switcherPages([switcherItem('collections'), switcherItem('assets'), ...EVERY_PAGE.map((id) => switcherItem(`pages/${id}`))]);
  assert.deepEqual(rest.map(({ key }) => key), ['collections', 'assets']);
  assert.deepEqual(groups.map(({ heading, items }) => [heading, items.map(({ key }) => key.slice('pages/'.length))]), [
    ['Publishing', ['publishing', 'shares', 'deleted']],
    ['Forms', ['submissions', 'mail', 'personal-data']],
    ['Addresses and search', ['redirects', 'not-found', 'searches-without-results']],
    ['Data', ['datasets', 'feeds', 'sources']],
    ['Privacy', ['privacy-texts', 'consent-records', 'violations', 'purge-passage']],
    ['People', ['users']],
  ]);
  useInterfaceLanguage('sv');
  assert.deepEqual(switcherPages(EVERY_PAGE.map((id) => switcherItem(`pages/${id}`))).groups.map(({ heading }) => heading), ['Publicering', 'Formulär', 'Adresser och sök', 'Data', 'Integritet', 'Personer']);
});

test('gives the first nine pages of the switcher, in the order shown, Sveltia\'s keys Alt+1 to Alt+9, and the rest none', () => {
  const { rest, groups } = switcherPages([switcherItem('collections'), switcherItem('assets'), ...EVERY_PAGE.map((id) => switcherItem(`pages/${id}`))]);
  const shown = [...rest, ...groups.flatMap(({ items }) => items)];
  assert.deepEqual(shown.slice(0, 10).map(({ key, shortcut }) => [key, shortcut]), [
    ['collections', 'Alt+1'], ['assets', 'Alt+2'], ['pages/publishing', 'Alt+3'], ['pages/shares', 'Alt+4'], ['pages/deleted', 'Alt+5'],
    ['pages/submissions', 'Alt+6'], ['pages/mail', 'Alt+7'], ['pages/personal-data', 'Alt+8'], ['pages/redirects', 'Alt+9'], ['pages/not-found', undefined],
  ]);
});

test('leaves out of the switcher a group with no page a person may open, and keeps Sveltia\'s own pages and a page in no group with them', () => {
  // A site with no forms, no search, no dataset, and an Editor, who has no Sources.
  const { rest, groups } = switcherPages(['collections', 'pages/publishing', 'pages/deleted', 'pages/redirects', 'pages/not-found', 'pages/feeds', 'pages/elsewhere', 'menu'].map(switcherItem));
  assert.deepEqual(rest.map(({ key }) => key), ['collections', 'pages/elsewhere', 'menu']);
  assert.deepEqual(groups.map(({ name, items }) => [name, items.map(({ key }) => key)]), [
    ['publishing', ['pages/publishing', 'pages/deleted']],
    ['addresses', ['pages/redirects', 'pages/not-found']],
    ['data', ['pages/feeds']],
  ]);
});

test('lists the custom pages of Sveltia\'s menu in the same groups, each under its heading, a page in no group under Sveltia\'s own heading first', () => {
  const pages = ['users', 'elsewhere', 'mail', 'publishing'].map((id) => ({ id, label: id }));
  assert.deepEqual(menuPages(pages, 'Custom Pages').map(({ heading, items }) => [heading, items.map(({ id }) => id)]), [
    ['Custom Pages', ['elsewhere']],
    ['Publishing', ['publishing']],
    ['Forms', ['mail']],
    ['People', ['users']],
  ]);
  assert.deepEqual(menuPages(pages.filter(({ id }) => id !== 'elsewhere'), 'Custom Pages').map(({ heading }) => heading), ['Publishing', 'Forms', 'People']);
});

test('places every page the editor registers in one group of its kind, and names no page it does not register', () => {
  const folder = new URL('../src/cms/', import.meta.url);
  const registered = readdirSync(folder, { recursive: true })
    .filter((path) => path.endsWith('.js'))
    .flatMap((path) => [...readFileSync(new URL(path, folder), 'utf8').matchAll(/registerCustomPage\(\{ id: '([^']+)'/g)].map(([, id]) => id));
  const placed = PAGE_GROUPS.flatMap(({ members }) => members);
  assert.deepEqual([...registered].sort(), [...placed].sort());
  assert.equal(new Set(placed).size, placed.length);
});
