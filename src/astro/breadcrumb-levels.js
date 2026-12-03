// The breadcrumbs of a page: the levels it sits at, from its address
// alone, which its structured data holds as a BreadcrumbList
// (structured-data.js) and Breadcrumbs.astro shows on screen:
//
// 1. the start page, named in the page's language (breadcrumbTexts()), or,
//    where an Admin chose a page as the start page, by that page's name in
//    breadcrumbs where it has one;
// 2. each shorter address the page's address starts with, `/a/` and
//    `/a/b/` for `/a/b/c/`, at which a post of the build answers, of any
//    type;
// 3. the page itself, a post, or, a term's page, named by the term's name,
//    or, a page of the site's own, by the title it is given.
//
// A post is named by its name in breadcrumbs (`breadcrumb`), else by the
// label of the menu entry that leads to it by its ID, not a link to its
// address, in the page's language: of the
// menus in the order the site description declares them, the first that has
// one, and in it the first; else by its title (breadcrumbOf() of
// article-parts.js, which the editor's field shows too).
//
// An address at which no post answers is left out: a type's prefix, a term
// or a list has no level of its own. On a site in several languages, the levels stay within the page's language: the first is the
// language's start page, the language's prefix is no level of its own, and
// each level above is a post in the page's language. So a page an editor makes at `/news/`
// is the level above every post below `/news/`, with no setting. The start
// page has no breadcrumbs, and nor has a page of the site's own that gives
// no title.
//
// The levels always hold the page itself; whether the breadcrumbs on screen
// end with it is endsWithItself()'s, which breadcrumbs.js marks.
//
// Free of Astro's own modules, so that Head's search-and-sharing.js and the
// tests read it too: it finds a post and a menu by its entry through the
// `getEntry` it is given, and the start page an Admin chose through the
// `getCollection`, each as Astro's from astro:content answers in a build
// (breadcrumbs.js).

import { SOURCE_LANGUAGE, textsOf } from '../catalogues.js';
import { breadcrumbOf } from '../format/article-parts.js';
import { nameIn, takesSteps } from '../format/addresses.js';
import { firstEntry, labelOf } from '../format/menus.js';
import { chosenStartPage, entryAddress as addressIn, menuEntry, pageLanguage, startAddress, typeAddress } from './languages.js';
import { taxonomyWithPages } from './term-pages.js';

// What a visitor reads of breadcrumbs, in the catalogues (ADR 0066) under
// `site.breadcrumbs.`: the start page's name, `home`, and the label of the
// navigation that holds them, `label`. A site gives texts of its own, by these
// names, to Breadcrumbs.astro as `texts` and to Head.astro as `breadcrumbTexts`.
const BREADCRUMB_TEXTS = 'site.breadcrumbs.';
const NAMES = Object.keys(textsOf(SOURCE_LANGUAGE, BREADCRUMB_TEXTS));

// The texts in the language of a site in `locale` (null for none), with
// those the site gives over them.
export function breadcrumbTexts(locale, given = {}) {
  for (const name of Object.keys(given)) {
    if (!NAMES.includes(name)) throw new Error(`Konzilo: breadcrumbs have no text called ${name}; their texts are ${NAMES.join(' and ')}`);
  }
  return Object.fromEntries(Object.entries(textsOf(locale, BREADCRUMB_TEXTS)).map(([name, text]) => [name, given[name] ?? text]));
}

// The levels of a page, from the start page to the page itself, each
// { name, path }, its name and its address from the site's root; none for
// the start page. `entry`: the entry the page shows, as Astro hands a
// template one, at its public address, a term at its page's, or null for a
// page of the site's own, at `path`, its path from the site's root, named
// `title`; a post's or a term's later page of a list has the
// levels of its first. `site`: the site description, as checked; `texts`:
// breadcrumbTexts() of the site; `getEntry` and `getCollection`: Astro's, from
// astro:content.
export async function breadcrumbLevels({ entry = null, path, title }, { site, texts, getEntry, getCollection }) {
  const type = entry === null ? null : typeOf(entry, site);
  const at = entry === null ? path : (await entryAddress(entry, type, site, getEntry)) ?? path;
  const languages = site.languages ?? [];
  const language = pageLanguage(at, languages);
  const home = startAddress(language, languages);
  if (at === '/' || at === home) return [];
  const labelAt = await menuLabels(site, language, getEntry);
  const own = { name: entry === null ? title : type === null ? entry.data.name : breadcrumbOf(entry.data, labelAt(at)), path: at };
  if (!own.name) return [];
  const segments = own.path.split('/').filter(Boolean);
  const above = [];
  // Below a language's prefix, which is no level of its own.
  const first = languages.length > 1 && home !== '/' && own.path.startsWith(home) ? 2 : 1;
  for (let count = first; count < segments.length; count += 1) {
    const address = `/${segments.slice(0, count).join('/')}/`;
    const found = await postAt(address, site, getEntry, language);
    if (found) above.push({ name: breadcrumbOf(found.data, labelAt(address)), path: address });
  }
  const chosen = await chosenStartPage(site, getCollection, language);
  return [{ name: chosen?.entry.data.breadcrumb || texts.home, path: home }, ...above, own];
}

// Whether the breadcrumbs of a page that shows `entry`, as breadcrumbLevels()
// takes it, end with the page itself on screen: those of a term's page and of
// a page of the site's own do; a post's do where an editor has filled in its
// name in breadcrumbs, and otherwise as its type's setting `current` in the
// settings group `breadcrumbs` says, on by default for a hierarchical type,
// such as a page, and off for any other, whose long headline the page shows
// below. `settings`: the site settings in the page's language, as the
// collection `settings` types them, undefined before a first build has
// written them.
export function endsWithItself(entry, site, settings) {
  const type = entry === null ? null : typeOf(entry, site);
  if (type === null) return true;
  if (typeof entry.data.breadcrumb === 'string' && entry.data.breadcrumb.trim() !== '') return true;
  return settings?.breadcrumbs?.types?.[type.name]?.current ?? type.hierarchical === true;
}

// The post type whose collection holds an entry, or null for a term's.
function typeOf(entry, site) {
  return Object.values(site.types).find((declared) => declared?.collection === entry.collection) ?? null;
}

// The label of the menu entry that leads to the post at an address, in
// `language`: of the site's menus in the order its site description declares
// them, the first that has an entry that leads to it, and in it the first such
// entry; '' where none does. A menu's file gives an entry that leads to a post
// the post's ID, `post`, and its current address, `url`, labelled by its title
// where the entry has no label of its own; an entry that only links to an
// address leads to no post, though a post answers there, as the editor's
// field reads the menus too (menu-label.js).
async function menuLabels(site, language, getEntry) {
  const languages = site.languages ?? [];
  const menus = await Promise.all(Object.keys(site.menus ?? {}).map(async (menu) => (await getEntry('menus', menuEntry(menu, language, languages)))?.data.items ?? []));
  return (address) => labelOf(firstEntry(menus, (entry) => entry.post !== undefined && entry.url === address));
}

// The public address of the post an entry holds, of `type`, in its language, or of
// the page of the term it holds, `type` null, in a taxonomy with an address, its
// parents' slugs from `getEntry` for `{path}`; null for a type or a
// taxonomy without one.
async function entryAddress(entry, type, site, getEntry) {
  if (type !== null) return addressIn(type, entry, site.languages ?? []);
  const taxonomy = taxonomyWithPages(site, entry);
  if (taxonomy === null) return null;
  const slugs = [entry.id];
  for (let next = entry; taxonomy.address.includes('{path}') && next?.data.parent && slugs.length < 100;) {
    next = await getEntry(taxonomy.collection, next.data.parent.id ?? next.data.parent);
    if (next) slugs.unshift(next.id);
  }
  return taxonomy.address.replace('{slug}', entry.id).replace('{path}', slugs.join('/'));
}

// The entry of the post that answers at `address`, of the first type, in the
// site description's order, whose address it fits, or null; on a site in
// several languages, a post in `language`, at its prefix. A post found by the
// slug or path the address gives answers there only where its date and its
// term give it that address too.
async function postAt(address, site, getEntry, language) {
  const several = (site.languages ?? []).length > 1;
  for (const type of Object.values(site.types)) {
    const inLanguage = type ? typeAddress(type, several ? language.locale : site.language) : null;
    const declared = inLanguage === null ? null : several ? `/${language.prefix}${inLanguage}` : inLanguage;
    const name = declared === null ? null : nameIn(address, declared, (token) => takesSteps(token, type.fields));
    const found = name === null ? undefined : await getEntry(type.collection, several ? `${language.tag}/${name}` : name);
    if (found && addressIn(type, found, site.languages ?? []) === address) return found;
  }
  return null;
}
