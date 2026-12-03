// Term pages: where each term of a taxonomy whose description
// declares an address has its page, the site design's term page, which the
// integration puts at the taxonomy's address (index.js), and which the
// sitemap and each page's head know. The posts each page lists come from
// termPages() in post-lists.js.
//
// A term's page is at its taxonomy's address with `{slug}`, the term's
// slug, or `{path}`, the slugs of its parents from the top and its own, as
// a term's file and its `parent` give them: `/category/news/local/`. On a
// site in several languages a term has a page in each language whose folder
// holds its file, which the intake writes while a published post in that
// language holds it, under the language's prefix, at the taxonomy's address
// in that language and the term's slug there, its file's name:
// `/sv/kategori/nyheter/` and `/en/category/news/` (ADR 0042).

import { addressTemplate } from '../format/addresses.js';
import { entryLanguage, entryName } from './languages.js';

// The route of a taxonomy's terms' pages, as the integration injects it:
// its address with a rest parameter, `term`, in place of `{slug}` or
// `{path}`, so that a term's later pages are below its own page, at
// `<address>page/<n>/`.
export function termRoute(address) {
  return address.replace(/\{(slug|path)\}/, '[...term]').replace(/\/$/, '');
}

// The terms of a taxonomy with pages among `entries`, the entries of its
// collection as Astro's getCollection gives them, in `language`, one of the
// site's languages (languages.js), on a site in several: each { entry, path,
// address }, the term's path, its slugs from the top, and its page's
// address; a term whose parent the collection has not got has none. On a
// site in one language, or without `language`, the terms at the
// collection's root. A taxonomy without an address has none.
export function termsWithPages(taxonomy, entries, language = null) {
  const folder = language?.prefix ? `${language.tag}/` : '';
  const own = entries.filter((entry) => entry.id.startsWith(folder) && !entry.id.slice(folder.length).includes('/'));
  const byId = new Map(own.map((entry) => [entry.id, entry]));
  const slugOf = (entry) => entry.id.slice(folder.length);
  const template = taxonomy?.address == null ? null : addressTemplate(taxonomy, folder ? language : null);
  if (template === null) return [];
  const pathOf = (entry) => {
    const slugs = [slugOf(entry)];
    for (let next = entry; next.data.parent && slugs.length < 100;) {
      next = byId.get(next.data.parent.id ?? next.data.parent);
      if (!next) return null;
      slugs.unshift(slugOf(next));
    }
    return slugs.join('/');
  };
  return own.flatMap((entry) => {
    const path = pathOf(entry);
    return path === null ? [] : [{ entry, path, address: template.replace('{slug}', slugOf(entry)).replace('{path}', path) }];
  });
}

// The address of a term's page in its language, from the ids of its entry
// and of those above it, from the top, its own last, as Astro's collection
// names them, and the site's `languages`; null for a term of a taxonomy
// without an address, or in a folder of no language of the site's.
export function termAddress(taxonomy, ids, languages) {
  if (taxonomy?.address == null) return null;
  const several = languages.length > 1;
  const language = several ? entryLanguage(ids.at(-1), languages) : null;
  if (several ? language === null : ids.some((id) => id.includes('/'))) return null;
  const slugs = ids.map((id) => entryName(id, languages));
  return addressTemplate(taxonomy, language).replace('{slug}', slugs.at(-1)).replace('{path}', slugs.join('/'));
}

// The language each term's page of a taxonomy is built in, as the site
// description gives its `languages`: each on a site in several, and on any
// other the one page, with no language of its own.
export const termLanguages = (languages) => (languages.length > 1 ? languages : [null]);

// The terms below a term among `entries` (as termsWithPages() takes them),
// at any depth, by their ids: their posts are the term's too.
export function termsBelow(entry, entries) {
  const below = [];
  const under = (id) => entries.filter((one) => (one.data.parent?.id ?? one.data.parent) === id);
  for (let level = under(entry.id); level.length > 0 && below.length < 10_000; level = level.flatMap((one) => under(one.id))) {
    below.push(...level.map((one) => one.id).filter((id) => !below.includes(id) && id !== entry.id));
  }
  return below;
}

// The taxonomy of the site description `site` (as checked) whose terms an
// entry of a collection is, when it declares an address, or null.
export function taxonomyWithPages(site, entry) {
  return Object.values(site.taxonomies ?? {}).find((taxonomy) => taxonomy?.address != null && taxonomy.collection === entry?.collection) ?? null;
}
