// The list groups of the editor's navigation (ADR 0092), as the editor draws them: each group with
// its heading in the interface language, holding what a person may open of its members in the
// group's own order, a group with nothing to open left out, heading and all.

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { inGroups, shownInGroups } from '../src/cms/list-groups.js';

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
