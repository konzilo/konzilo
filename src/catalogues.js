// The core's texts that its editors and visitors read, in catalogues (ADR 0066): one per
// language, `catalogues/<language>.json`, each text by a stable name, such as `form.title`,
// with named placeholders, `{to}`. British English, `en`, is the source, and each other
// catalogue a translation of it that holds exactly its names (tests/catalogues.test.js).
// A language is added by translating en.json into a file of its own and naming it below.
//
// The editor's interface takes one of these languages, its interface language, chosen
// apart from the language of the site's content (cms/interface-language.js). What visitors
// read, the texts named `site.…`, takes the content's language instead.
//
// This module imports nothing but its catalogues, so that the editor's code in the
// browser reads it as the intake and the build do.

import en from './catalogues/en.json' with { type: 'json' };
import sv from './catalogues/sv.json' with { type: 'json' };

// The language every text is first written in, and the one a language without a
// catalogue takes.
export const SOURCE_LANGUAGE = 'en';

export const CATALOGUES = Object.freeze({ en, sv });

// The languages the core's interface comes in, by their catalogues' names.
export const INTERFACE_LANGUAGES = Object.freeze(Object.keys(CATALOGUES));

// The language subtag of a language, a locale or a language tag (`sv`, `sv_SE`, `sv-FI`),
// in small letters, or null for what is no text.
export function languageSubtag(language) {
  return typeof language === 'string' ? language.split(/[_-]/)[0].toLowerCase() : null;
}

// The catalogue for a language, a locale or a language tag (`sv`, `sv_SE`, `sv-FI`),
// by its name: its language subtag's, else British English's.
export function catalogueFor(language) {
  const subtag = languageSubtag(language);
  return Object.hasOwn(CATALOGUES, subtag) ? subtag : SOURCE_LANGUAGE;
}

// The language tag of an interface language, as Sveltia and the browser take it:
// the source's is British English's, en-GB.
export function interfaceLanguageTag(language) {
  return language === SOURCE_LANGUAGE ? 'en-GB' : language;
}

// A language, by a tag or a locale, `en-GB` or `en_GB`, named in an interface language as Sveltia's
// switcher of a pane names it, one way wherever an editor meets it: the language and its region,
// `English (UK)`, in Swedish `engelska (Storbritannien)`, which tells two variants of one language
// apart alike for every language. Standing alone, `alone`, as an option or a cell, it starts with
// a capital, as the switcher has it. What names no language is given as it is.
const NAMED = { type: 'language', languageDisplay: 'standard', style: 'short' };
export function languageNameIn(language, tag, { alone = false } = {}) {
  const locale = interfaceLanguageTag(language);
  let name;
  try {
    name = new Intl.DisplayNames([locale], NAMED).of(tag.replaceAll('_', '-'));
  } catch {
    return tag;
  }
  if (!name) return tag;
  return alone ? `${name[0].toLocaleUpperCase(locale)}${name.slice(1)}` : name;
}

// A text by its name in a catalogue, by the catalogue's name, as written: the
// catalogue's own, else British English's. A name the source does not have is a
// fault in the core, so it throws.
function written(language, name) {
  const found = (Object.hasOwn(CATALOGUES, language) ? CATALOGUES[language][name] : undefined) ?? CATALOGUES[SOURCE_LANGUAGE][name];
  if (typeof found !== 'string') throw new Error(`the core's catalogues have no text ${name}`);
  return found;
}

// A text in a language, its placeholders filled from `values`: the language's own,
// else British English's. A name the source does not have throws.
export function text(language, name, values = {}) {
  return written(language, name).replace(/\{(\w+)\}/g, (_, placeholder) => String(values[placeholder] ?? ''));
}

// A text in a language as its parts in order: each run of its words, and each value from `values`
// where the text places it, which need not be text, a control a form draws among them, so that each
// language places it where its own word order has it. A placeholder without a value is left out.
export function textParts(language, name, values = {}) {
  return written(language, name).split(/\{(\w+)\}/).map((part, at) => (at % 2 === 1 ? values[part] ?? '' : part)).filter((part) => part !== '');
}

// The texts of an area, such as `site.search.`, in a language, a locale or a language tag,
// each by its name after the area, as the catalogue writes it: the caller fills its
// placeholders. Its language's catalogue's (catalogueFor()), else British English's.
export function textsOf(language, area) {
  return Object.fromEntries(Object.keys(CATALOGUES[SOURCE_LANGUAGE])
    .filter((name) => name.startsWith(area))
    .map((name) => [name.slice(area.length), written(catalogueFor(language), name)]));
}

// Whether a value of the core's data is a text of the catalogues by its name, `{ text }`,
// with `values` for its placeholders where the data fills them: a setting's default that
// visitors read, or a fact of a service.
export function isCatalogueText(value) {
  return value !== null && typeof value === 'object' && typeof value.text === 'string'
    && Object.keys(value).every((key) => key === 'text' || key === 'values');
}

// A value of the core's data in a language, a locale or a language tag: a text of the
// catalogues, `{ text, values }`, in its language's catalogue (catalogueFor()), its
// placeholders filled from `values` where it gives them and left as written where it does
// not; any other value as it is. A name the source does not have throws, as text() does.
export function inCatalogue(value, language) {
  if (!isCatalogueText(value)) return value;
  return value.values ? text(catalogueFor(language), value.text, value.values) : written(catalogueFor(language), value.text);
}

// A site's own label, as its site description gives it, in a language, a locale or a
// language tag: one text for every language, or texts by interface language, British
// English among them, of which the language's, else British English.
export function labelIn(label, language) {
  if (label === null || typeof label !== 'object') return label;
  const subtag = languageSubtag(language);
  return Object.hasOwn(label, subtag) ? label[subtag] : label[SOURCE_LANGUAGE];
}

// A text a site gives visitors, such as a form's, as its site description gives it, in a language,
// a locale or a language tag: one text for every language, or texts by locale, in the site's
// order, the main language's first, of which that locale's, else the first of that language's,
// else the main language's. What is no text by locale, such as a list of a label's parts, is given
// as it is.
export function localeTextIn(given, language) {
  if (given === null || typeof given !== 'object' || Array.isArray(given)) return given;
  const locales = Object.keys(given);
  const locale = typeof language === 'string' ? language.replaceAll('-', '_') : null;
  const subtag = languageSubtag(language);
  const chosen = locales.includes(locale) ? locale : (locales.find((one) => languageSubtag(one) === subtag) ?? locales[0]);
  return given[chosen];
}

// A site's own label in the middle of a phrase, in a language, as labelIn() gives it: its first
// letter lowered, but in an abbreviation, such as FAQ, which keeps its capitals.
export function labelInPhrase(label, language) {
  const given = String(labelIn(label, language) ?? '');
  return /^\p{Lu}\p{Lu}/u.test(given) ? given : `${given.charAt(0).toLocaleLowerCase(catalogueFor(language))}${given.slice(1)}`;
}
