// The words a component and the page's frame write that are neither the site's content nor its
// settings: the breadcrumbs' name to a screen reader, a filtered list's count, the menu button's word. Each
// is the core's in the page's language, from the catalogues, or the site's own where it gives one in
// `konzilo({ texts })`.
//
// `texts` is a language's texts as siteTexts() gives them (../astro/site-texts.js), which a site's page
// has as pageTexts(Astro.url). Left out, or lacking one, the words are the catalogue's in `language`, a
// language tag or a locale, as where a design is drawn without a site.
//
// This module imports the catalogues alone, so that the browser may read it.

import { catalogueFor, text, textsOf } from '../catalogues.js';

/**
 * The words the components write, each a text: `breadcrumbs`, `contents`, `seeAlso`, `articleMenu`, `recommendedReading`,
 * `search`, `show`, `post`, `posts`, `count` and `countAll`, whose `{count}`, `{total}` and `{noun}` countText() fills,
 * the callout's `info`, `success`, `warning` and `error`, and `taxonomies`, what one term of a built-in taxonomy is
 * called, by the taxonomy's name.
 * @param {object} [texts]
 * @param {string} [language]
 */
export function componentWords(texts = {}, language = null) {
  const { category, topics, authors, ...words } = { ...textsOf(language, 'site.components.'), ...texts.components };
  return {
    ...words,
    breadcrumbs: text(catalogueFor(language), 'site.breadcrumbs.label'),
    recommendedReading: texts.recommendedReading ?? text(catalogueFor(language), 'site.recommendedReading'),
    search: texts.search?.submit ?? text(catalogueFor(language), 'site.search.submit'),
    taxonomies: { category, topics, authors },
  };
}

/**
 * The header's words, each a text: `skip`, the link that skips to the content; `menu`, the menu button's and the large
 * menu's name; `mainMenu`, the large menu's navigation; `linkMenu`, the bar's; `openSearch`, the magnifier; `search`, the
 * search button; `searchHeading`, the search panel's heading; `searchLabel`, its field; `closeSearch`, its close button;
 * `languages`, the languages moved into the large menu; and `language`, the globe, followed by the page's language.
 * @param {object} [texts]
 * @param {string} [language]
 */
export function headerWords(texts = {}, language = null) {
  const { skip, menu, mainMenu, linkMenu, openSearch, closeSearch, language: globe } = { ...textsOf(language, 'site.frame.'), ...texts.frame };
  const search = { ...textsOf(language, 'site.search.'), ...texts.search };
  return {
    skip, menu, mainMenu, linkMenu, openSearch, closeSearch, language: globe,
    search: search.submit,
    searchHeading: search.title,
    searchLabel: search.label,
    languages: texts.languageSwitcher ?? text(catalogueFor(language), 'site.languageSwitcher'),
  };
}

/**
 * What a filtered list says it shows: `count` posts of `total`, by the type's `label` and `plural`, which stand in the
 * middle of the sentence with a small first letter.
 * @param {{ count: string, countAll: string }} words
 * @param {number} count
 * @param {number} total
 * @param {{ label: string, plural: string }} type
 */
export function countText(words, count, total, { label, plural }) {
  const word = total === 1 ? label : plural;
  const values = { count, total, noun: word.charAt(0).toLowerCase() + word.slice(1) };
  return (total > count ? words.count : words.countAll).replace(/\{(count|total|noun)\}/g, (_, name) => String(values[name]));
}
