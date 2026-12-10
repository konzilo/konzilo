// The list groups of the editor's navigation (ADR 0092): each a run of what it lists under a
// heading that names it, in an order the core gives, the same on every site. The configuration
// places each collection in its group (config.js, inGroups()); the editor draws the groups with
// what a person may open in each, a group with nothing left out, heading and all (shownInGroups()),
// through the core's patch of Sveltia's list, each group as Sveltia's own group of options, whose
// label names it for a screen reader too. The editor's own pages stand in groups of their own,
// PAGE_GROUPS, in Sveltia's page switcher (switcherPages()) and in its menu (menuPages()).

import { say } from './interface-language.js';

// Each group's heading in the interface language, by the group's name, named whole for the
// catalogues' test.
const HEADINGS = {
  content: 'listGroups.content',
  inserts: 'listGroups.inserts',
  terms: 'listGroups.terms',
  libraries: 'listGroups.libraries',
  settings: 'listGroups.settings',
  publishing: 'listGroups.publishing',
  forms: 'listGroups.forms',
  addresses: 'listGroups.addresses',
  data: 'listGroups.data',
  privacy: 'listGroups.privacy',
  people: 'listGroups.people',
};

// The groups of the list of collections, in their order: the post types with an address, those
// without, which a template places (inserts), the taxonomies, the image and the document library,
// and the site's settings with its menus.
export const COLLECTION_GROUPS = ['content', 'inserts', 'terms', 'libraries', 'settings'];

// The groups of the editor's own pages, in their order, each with its pages, by the id each is
// registered with (CMS.registerCustomPage), in theirs. A page the editor registers stands in the
// group of its kind here, which a test holds.
export const PAGE_GROUPS = [
  { name: 'publishing', members: ['publishing', 'shares', 'deleted'] },
  { name: 'forms', members: ['submissions', 'mail', 'personal-data'] },
  { name: 'addresses', members: ['redirects', 'not-found', 'searches-without-results'] },
  { name: 'data', members: ['datasets', 'feeds', 'sources'] },
  { name: 'privacy', members: ['privacy-texts', 'consent-records', 'violations', 'purge-passage'] },
  { name: 'people', members: ['users'] },
];

const GROUPED_PAGES = new Set(PAGE_GROUPS.flatMap(({ members }) => members));

// What is `placed`, each as [group, item], in the groups of `order`, each group's in the order it
// was placed in: [{ name, items }], a group with none left out.
export const inGroups = (order, placed) => order
  .map((name) => ({ name, items: placed.filter(([group]) => group === name).map(([, item]) => item) }))
  .filter(({ items }) => items.length > 0);

// The groups as the editor draws them: `groups`, [{ name, members }], each member named by its
// key; `shown`, what a person may open, each named by `keyOf`. Each group with its heading, and the
// shown items it holds in its own order: [{ name, heading, items }], a group with none left out.
export function shownInGroups(groups, shown, keyOf = (item) => item.name) {
  const byKey = new Map(shown.map((item) => [keyOf(item), item]));
  return groups
    .map(({ name, members }) => ({ name, heading: say(HEADINGS[name]), items: members.filter((key) => byKey.has(key)).map((key) => byKey.get(key)) }))
    .filter(({ items }) => items.length > 0);
}

// The pages of Sveltia's page switcher, `items`, as it gives them: its own, and each custom page
// keyed `pages/<id>`. Sveltia's own pages, and a page in no group, in the run that comes first,
// `rest`, in Sveltia's order; then the editor's pages in their `groups`, as shownInGroups() gives
// them. Each item with the key Sveltia gives the first nine in the order shown, `shortcut`.
export function switcherPages(items) {
  const pageOf = (item) => (item.key.startsWith('pages/') ? item.key.slice('pages/'.length) : null);
  const rest = items.filter((item) => !GROUPED_PAGES.has(pageOf(item)));
  const groups = shownInGroups(PAGE_GROUPS, items, pageOf);
  let at = 0;
  const numbered = (item) => {
    at += 1;
    return { ...item, shortcut: at <= 9 ? `Alt+${at}` : undefined };
  };
  return {
    rest: rest.map(numbered),
    groups: groups.map((group) => ({ ...group, items: group.items.map(numbered) })),
  };
}

// The custom pages Sveltia's menu lists, `pages`, as it holds them, each by its id, where the
// switcher has no room for them: a page in no group under Sveltia's own heading, `heading`, first,
// then the editor's pages in their groups, as shownInGroups() gives them.
export function menuPages(pages, heading) {
  const rest = pages.filter(({ id }) => !GROUPED_PAGES.has(id));
  return [
    ...(rest.length === 0 ? [] : [{ name: 'rest', heading, items: rest }]),
    ...shownInGroups(PAGE_GROUPS, pages, (page) => page.id),
  ];
}
