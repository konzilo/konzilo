// An article's authors (ADR 0062, ADR 0046): the terms of its field `authors`, of the
// built-in taxonomy of that name, in the order its editor gave them, which the intake
// keeps, for its structured data and for a template's byline.
//
// Each author is { entry, name, slug, path }: its term's entry, as Astro's getEntries()
// gives one; its name; its slug, its file's name below a language's folder on a site in
// several languages, in that language; and its page's address, a path from the site's
// root, in its language, where the authors taxonomy declares an address and the author has
// a page (term-pages.js), else null. A post of any other type than the built-in article has none.

import { AUTHORS, isArticle } from '../format/built-in-types.js';
import { termAddress } from './term-pages.js';

// The authors of `entry`, a post of the type `type`, as the site description `site` (as
// checked) reads it, by Astro's getEntries(); an author whose file the build has not got is
// left out.
export async function articleAuthors(entry, type, site, getEntries) {
  const references = isArticle(type) ? entry?.data?.[AUTHORS] ?? [] : [];
  if (references.length === 0) return [];
  const taxonomy = site.taxonomies?.[AUTHORS] ?? null;
  return (await getEntries(references)).filter(Boolean).map((term) => ({
    entry: term,
    name: term.data.name,
    slug: term.id.split('/').at(-1),
    path: termAddress(taxonomy, [term.id], site.languages ?? []),
  }));
}
