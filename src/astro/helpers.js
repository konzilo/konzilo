// The helpers, reached as `@konzilo/core/astro/helpers`: the common ways a
// site's templates work on their data.
//
//   import { longDate, longMoment, termPath, postalAddress, countryName, oneLine, legalPages, summary, ordered, countOf, builtInType, authorsOf, metaLine, optionLabel, linkAddress } from '@konzilo/core/astro/helpers';
//   <time datetime={article.data.date.toISOString()}>{longDate(article.data.date, Astro.url)}</time>
//   <time datetime={event.data.starts.toISOString()}>{longMoment(event.data.starts, Astro.url)}</time>
//   const authors = await authorsOf(article);
//   {authors.map((author) => <li>{author.url ? <a href={author.url}>{author.name}</a> : author.name}</li>)}
//   const line = await metaLine(article, Astro.url);
//   {line.map(({ text, url, datetime }) => (url ? <a href={url}>{text}</a> : datetime ? <time datetime={datetime}>{text}</time> : text))}
//   {builtInType(entry) !== 'canvas' && <header>…</header>}
//   <dd>{optionLabel(lamp, 'power', Astro.url)}</dd>
//   <p>{postalAddress(settings.search.publisher, Astro.url)}</p>
//   <dd>{countryName(office.data.country, Astro.url)}</dd>
//   <p>{summary(article.data.excerpt, 20)}</p>
//   <p>{countOf(categories)} categories</p>
//   {linkAddress(office.data.booking) && <a href={linkAddress(office.data.booking)}>Book a visit</a>}
//   {ordered(categories, (category) => category.data.name, { language: Astro.url, descending: true }).map(...)}
//
// A date's ISO form, `date.toISOString()`, is its data put in place, and
// needs no helper.

import { localeTextIn } from '../catalogues.js';
import { countryName as countryNameIn } from '../format/countries.js';
import { linkAddress as linkAddressOf } from '../format/link-address.js';
import { writeMetaLine } from '../meta-line.js';
import { articleAuthors } from './authors.js';
import { longDateIn, longMomentIn } from '../format/time-zone.js';
import { describedSite, pageLanguage, settingsEntry, siteTimeZone } from './languages.js';
import { metaLineValues } from './meta-line.js';
import { languageTagOf } from './public-site.js';

// The separator between a term's parents' names and its own in termPath().
export const TERM_SEPARATOR = ' › ';

// A date as a long date in a language, as Intl's `dateStyle: 'long'`
// writes it in the site's time zone: `3 February 2001` in British English,
// `3 februari 2001` in Swedish, `February 3, 2001` in American English.
// `language`: the page's address, Astro.url, whose language it takes, or a
// language tag such as `sv-SE`. A post's date and modified are the day they
// fall on in the site's zone; a field of type `date` is the day it holds
// (format/time-zone.js).
export function longDate(date, language) {
  return longDateIn(date, languageTagOf(language), siteTimeZone());
}

// A moment as its long date and its time of day in a language, as Intl's
// `dateStyle: 'long'` and `timeStyle: 'short'` write them in the site's time
// zone: `5 November 2026 at 18:30` in British English, `5 november 2026 kl.
// 18:30` in Swedish, `November 5, 2026 at 6:30 PM` in American English, the
// same whatever zone the build runs in. `language` as longDate() takes it. A
// field of type `moment` reaches a template as such a moment, and so do a
// post's date and modified.
export function longMoment(moment, language) {
  return longMomentIn(moment, languageTagOf(language), siteTimeZone());
}

// A term's name after its parents' names, the topmost first, each after
// TERM_SEPARATOR: `Food › Fruit` for Fruit below Food; a term without a
// parent by its name alone. `term`: an entry of a taxonomy's collection, as
// Astro's getEntries() gives one. `getEntry`: Astro's own from
// astro:content, by default; a parent the build has not got ends the path.
export async function termPath(term, { getEntry } = {}) {
  const lookUp = getEntry ?? (await import('astro:content')).getEntry;
  const names = [term.data.name];
  const seen = new Set([term.id]);
  for (let parent = term.data.parent; parent;) {
    const found = await lookUp(parent);
    if (!found || seen.has(found.id)) break;
    seen.add(found.id);
    names.unshift(found.data.name);
    parent = found.data.parent;
  }
  return names.join(TERM_SEPARATOR);
}

// A publisher's postal address on one line: its street, its
// postal code and locality, and its country, each that is filled, the
// postal code and locality with a space between, the parts with a comma.
// The country is named in the page's language, `Sverige` for `SE` on a
// Swedish page and `Sweden` on an English one; a country that is no code is
// shown as it is written. `publisher`: the publisher of the Search and
// sharing settings, as the site settings hold it. `language`: the page's
// address, Astro.url, whose language it takes, or a language tag such as
// `sv-SE`.
export function postalAddress(publisher, language) {
  const tag = languageTagOf(language);
  const given = publisher ?? {};
  const filled = (value) => (typeof value === 'string' ? value.trim() : '') !== '';
  const text = (value) => (filled(value) ? value.trim() : '');
  const locality = [text(given.postalCode), text(given.locality)].filter(Boolean).join(' ');
  return [text(given.street), locality, countryNameIn(text(given.country), tag)].filter(Boolean).join(', ');
}

// A country's name in the page's language by its two-letter code, as a field shown as a country
// holds it: `Sverige` for `SE` on a Swedish page, `Sweden` on an English one, as Intl names it. A
// value that is no code is given back as it is. `language` as postalAddress() takes it.
export function countryName(code, language) {
  return countryNameIn(code, languageTagOf(language));
}

// A text of lines on one line: each line trimmed, the empty ones left out,
// the rest after a comma and a space.
export function oneLine(text) {
  return String(text ?? '').split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean).join(', ');
}

// The address a field holds, for a link a template writes itself: the
// address without the space around it, and undefined where the field is
// empty or holds one a browser would run as code (`javascript:…`), so that
// Astro leaves the attribute out. No page of a site may have such an address:
// one ends the build, and with it every page's publishing, so a template
// hands each address from a field through this. The core's own parts do so
// themselves.
export const linkAddress = (address) => linkAddressOf(address);

// The legal pages a page links to: the privacy policy, the
// cookie policy and the accessibility statement the site settings choose,
// each { title, url }, in that order, each address once, since the cookie
// policy may be the privacy policy itself; one that is not chosen, or not
// published, is not there. `settings`: the site settings, as the
// collection `settings` types them.
export function legalPages(settings = {}) {
  const { privacyPolicy, cookiePolicy, accessibilityStatement } = settings?.legalPages ?? {};
  const pages = [];
  for (const page of [privacyPolicy, cookiePolicy, accessibilityStatement]) {
    if (!page || typeof page.url !== 'string' || page.url === '' || pages.some((shown) => shown.url === page.url)) continue;
    pages.push({ title: page.title, url: page.url });
  }
  return pages;
}

// How many words a summary shows by default.
export const SUMMARY_WORDS = 30;

// A text's first words, `words` of them, thirty by default, each after one
// space, and `…` after the last where the text has more; the text's words as
// they are where it has no more. A word is what lies between HTML's spaces
// (space, tab, line feed, form feed and carriage return).
export function summary(text, words = SUMMARY_WORDS) {
  const all = String(text ?? '').split(/[ \t\n\f\r]+/).filter(Boolean);
  return all.length > words ? `${all.slice(0, words).join(' ')}…` : all.join(' ');
}

// How many items a list holds, such as a post's categories or a menu's
// entries; none for no list.
export function countOf(list) {
  return [...(list ?? [])].length;
}

// A list's items in the order of a text of each, `by`, a function of an item
// or the name of its property, as the page's language orders text (Intl's
// Collator), the last first with `descending`; items whose texts are the
// same keep their order. `language`: the page's address, Astro.url, whose
// language it takes, or a language tag such as `sv-SE`.
export function ordered(items, by, { language, descending = false } = {}) {
  const collator = new Intl.Collator(languageTagOf(language));
  const textOf = typeof by === 'function' ? by : (item) => item?.[by];
  const sign = descending ? -1 : 1;
  return [...(items ?? [])].map((item, index) => ({ item, index, text: String(textOf(item) ?? '') }))
    .sort((one, other) => sign * collator.compare(one.text, other.text) || one.index - other.index)
    .map(({ item }) => item);
}

// The core's built-in type a post is (format/built-in-types.js), `canvas`, `page` or
// `article`, so that a layout can draw a canvas without the site's header and footer:
// null for a post of a type of the site's own, and for no post, as on a page of the
// site's own. `entry`: an entry of a type's collection, as Astro hands a template one.
// `site`: the site description as checked, the site's own by default.
export function builtInType(entry, { site = describedSite() } = {}) {
  if (!entry) return null;
  return Object.values(site.types).find((type) => type?.collection === entry.collection)?.builtIn ?? null;
}

// An article's authors, for its byline, in the order its editor gave them, the first
// author first (authors.js): each { name, url, slug, entry }, its name, its page's address
// below the site's base, which a preview's build moves, where the authors taxonomy
// declares one, else null, its slug, and its term's entry, which holds its biography as
// `data.description`. None for a post of a type of the site's own. `entry`: an entry of a
// type's collection, as Astro hands a template one. `site`: the site description as
// checked, the site's own by default; `getEntries`: Astro's own from astro:content, by
// default.
export async function authorsOf(entry, { site = describedSite(), getEntries } = {}) {
  const type = Object.values(site.types).find((declared) => declared?.collection === entry?.collection);
  const read = getEntries ?? (await import('astro:content')).getEntries;
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/$/, '');
  return (await articleAuthors(entry, type, site, read)).map(({ name, path, slug, entry: term }) => ({ name, url: path === null ? null : `${base}${path}`, slug, entry: term }));
}

// A post's meta line, the line between its standfirst and its body, written by its type's
// format in the language of the page: the format an Admin sets per type and language in
// the settings group `metaLine` (meta-line.js). Its pieces in order, each
// { text, variable, url, datetime }: `text` what a visitor reads; `variable` the name of
// the variable it shows, null for the format's own words; `url` the page it links to, an
// author's or the category's, else null; and `datetime` the moment of a date, else null.
// None for a type without a format. `language`: the page's address, Astro.url, whose
// language and settings it takes, or a language tag such as `sv-SE`, whose language's
// settings it takes, the main language's for a tag of no language of the site's. `site`:
// the site description as checked, the site's own by default; `settings`: the site
// settings of the page's language, by default those of `language`; `getEntries`,
// `getEntry` and `getCollection`: Astro's own from astro:content, by default.
export async function metaLine(entry, language, { site = describedSite(), settings, getEntries, getEntry, getCollection } = {}) {
  const tag = languageTagOf(language);
  const type = Object.values(site.types).find((declared) => declared?.collection === entry?.collection);
  if (!type) return [];
  const astro = getEntries && getEntry && getCollection ? null : await import('astro:content');
  const content = { getEntries: getEntries ?? astro.getEntries, getEntry: getEntry ?? astro.getEntry, getCollection: getCollection ?? astro.getCollection };
  const base = import.meta.env?.BASE_URL ?? '/';
  const given = settings ?? (await content.getEntry({ collection: 'settings', id: settingsEntry(languageIn(language, site.languages, base), site.languages) }))?.data;
  const format = given?.metaLine?.types?.[type.name]?.format;
  if (typeof format !== 'string') return [];
  const values = await metaLineValues(entry, type, { site, base: base.replace(/\/$/, ''), day: (date) => longDateIn(date, tag, site.timeZone), ...content });
  return writeMetaLine(format, values, tag);
}

// The label of the option a post's select holds, in the language of the page, as the site
// description gives the select's options (content-format.md): an option given as a string is its
// own label in every language, and one given as a value with labels by locale is its label in the
// page's language. The post's `data` keeps the value, which a template compares and filters on.
// Null for a post that holds no value, and a stored value outside the options comes back as
// written. `entry`: an entry of a type's collection, as Astro hands a
// template one; `field`: the name of a field of the site's own of its type shown as a select;
// `language`: the page's address, Astro.url, whose language it takes, or a language tag such as
// `sv-SE`, the main language's for a tag of no language of the site's. `site`: the site
// description as checked, the site's own by default. A name that is no such select throws.
export function optionLabel(entry, field, language, { site = describedSite() } = {}) {
  const type = Object.values(site.types).find((declared) => declared?.collection === entry?.collection);
  if (!type) throw new Error('Konzilo: optionLabel() takes a post of one of the site\'s types, as Astro hands a template one');
  const select = type.fields.find((one) => one.name === field && one.optionLabels);
  if (!select) throw new Error(`Konzilo: optionLabel(): the type ${type.name} has no select named ${field}`);
  if (!(language instanceof URL) && (typeof language !== 'string' || language === '')) {
    throw new Error('Konzilo: optionLabel() takes the page\'s language as its address, Astro.url, or a language tag, such as sv-SE');
  }
  const value = entry.data?.[field];
  if (value === undefined || value === null) return null;
  if (!Object.hasOwn(select.optionLabels, value)) return value;
  const base = import.meta.env?.BASE_URL ?? '/';
  return localeTextIn(select.optionLabels[value], languageIn(language, site.languages, base)?.locale ?? null);
}

// The language among the site's `languages` of a page's address, Astro.url, below the site's
// `base`, or of a language tag; the main language for a tag of no language of the site's.
function languageIn(language, languages, base) {
  if (language instanceof URL) return pageLanguage(language.pathname, languages, base);
  return languages.find((one) => one.tag.toLowerCase() === language.toLowerCase()) ?? languages[0] ?? null;
}
