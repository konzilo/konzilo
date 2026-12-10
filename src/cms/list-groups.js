// The list groups of the editor's navigation (ADR 0092): each a run of what it lists under a
// heading that names it, in an order the core gives, the same on every site. The configuration
// places each collection in its group (config.js, inGroups()); the editor draws the groups with
// what a person may open in each, a group with nothing left out, heading and all (shownInGroups()),
// through the core's patch of Sveltia's list, each group as Sveltia's own group of options, whose
// label names it for a screen reader too.

import { say } from './interface-language.js';

// Each group's heading in the interface language, by the group's name, named whole for the
// catalogues' test.
const HEADINGS = {
  content: 'listGroups.content',
  inserts: 'listGroups.inserts',
  terms: 'listGroups.terms',
  libraries: 'listGroups.libraries',
  settings: 'listGroups.settings',
};

// The groups of the list of collections, in their order: the post types with an address, those
// without, which a template places (inserts), the taxonomies, the image and the document library,
// and the site's settings with its menus.
export const COLLECTION_GROUPS = ['content', 'inserts', 'terms', 'libraries', 'settings'];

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
