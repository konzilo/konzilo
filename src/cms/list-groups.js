// The list groups of the editor's navigation (ADR 0092): each a run of what it lists under a
// heading that names it, in an order the core gives, the same on every site. The configuration
// places each collection in its group (config.js, inGroups()); the editor draws the groups with
// what a person may open in each, a group with nothing left out, heading and all (shownInGroups()),
// through the core's patch of Sveltia's list, each group as Sveltia's own group of options, whose
// label names it for a screen reader too. The editor's own pages stand in groups of their own,
// PAGE_GROUPS, in Sveltia's page switcher (switcherPages()), whose keyboard runs across them
// (switcherKeys()), and in its menu (menuPages()). A collection in no group is in neither the list
// nor Sveltia's menu to create nor its search (listedIn()).

import { say } from './interface-language.js';

// Each group's heading in the interface language, `listGroups.<group>` in the catalogues.
const headingOf = (name) => say(`listGroups.${name}`);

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
  { name: 'addresses-and-searches', members: ['redirects', 'not-found', 'searches-without-results'] },
  { name: 'data', members: ['datasets', 'feeds', 'sources'] },
  { name: 'privacy', members: ['privacy-texts', 'consent-records', 'violations', 'purge-passage'] },
  { name: 'appearance', members: ['design'] },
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
    .map(({ name, members }) => ({ name, heading: headingOf(name), items: members.filter((key) => byKey.has(key)).map((key) => byKey.get(key)) }))
    .filter(({ items }) => items.length > 0);
}

// Whether the navigation shows a collection, by its name: one that stands in a list group of
// `groups`, [{ name, members }]. A collection in none, such as a type's coming versions' (ADR
// 0098), is left out of the list, and of Sveltia's menu to create and its search, which the core's
// patches of them ask.
export function listedIn(groups) {
  const listed = new Set(groups.flatMap(({ members }) => members));
  return (name) => listed.has(name);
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

// Where a key `key` takes the focus in a run of `count` pages, from the page at `at`, by WAI-ARIA's
// toolbar (the Authoring Practices): an arrow on to the next page or back to the one before, round
// from either end to the other, as Sveltia's radio group goes, the left and the right arrow the
// other way round where the run is written right to left; Home and End to the first and the last.
// -1 for a key that is not the run's.
export function pageStep(key, at, count, { rtl = false } = {}) {
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  const on = ['ArrowDown', rtl ? 'ArrowLeft' : 'ArrowRight'];
  const back = ['ArrowUp', rtl ? 'ArrowRight' : 'ArrowLeft'];
  if (on.includes(key)) return (at + 1) % count;
  if (back.includes(key)) return (at - 1 + count) % count;
  return -1;
}

// The keyboard of Sveltia's page switcher, `switcher`, the element that holds its run and the list
// groups after it, each a group of radio buttons: one stop of the Tab key for all of it, the page
// open or else the first, and the arrow keys, Home and End through every page of every group, as
// one toolbar's (pageStep()), each page opened as it is reached, as a radio button is chosen. The
// keys are taken before the group a page stands in sees them, and the stop is set again whenever
// Sveltia's own groups set theirs, each its own.
export function switcherKeys(switcher) {
  const radios = () => [...switcher.querySelectorAll('[role="radio"]')].filter((radio) => !radio.matches('[aria-disabled="true"], [aria-hidden="true"]'));
  switcher.addEventListener('keydown', (event) => {
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    const pages = radios();
    const at = pages.findIndex((radio) => radio === event.target);
    if (at === -1) return;
    const to = pageStep(event.key, at, pages.length, { rtl: getComputedStyle(event.target).direction === 'rtl' });
    if (to === -1) return;
    event.preventDefault();
    event.stopPropagation();
    if (to === at) return;
    pages[to].focus();
    pages[to].click();
  }, { capture: true });
  const oneStop = () => {
    const pages = radios();
    const stop = pages.find((radio) => radio.contains(document.activeElement))
      ?? pages.find((radio) => radio.getAttribute('aria-checked') === 'true')
      ?? pages[0];
    for (const radio of switcher.querySelectorAll('[role="radio"]')) {
      const index = String(radio === stop ? 0 : -1);
      if (radio.getAttribute('tabindex') !== index) radio.setAttribute('tabindex', index);
    }
  };
  new MutationObserver(oneStop).observe(switcher, { subtree: true, childList: true, attributes: true, attributeFilter: ['tabindex', 'aria-checked', 'aria-disabled', 'aria-hidden'] });
  oneStop();
}
