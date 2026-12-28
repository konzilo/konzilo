// A refusal or a warning in a language (ADR 0066, ADR 0027). Each carries its reason by
// its name in the core's catalogues, `refusal.image-alt` or `warning.image-narrow`, and
// the values that fill it, and is shown by them in the language the reader takes: the
// editor in its interface language, the command line and the build log in British
// English. A reason the site gives in words of its own, such as its components' check,
// has no name, and is shown in those words. A refusal of the body check has three parts
// beside its one sentence, for where there is room to tell it in full (partsIn()). A reason a
// site's check of a component gives by name (intake/component-checks.js) is by no name of the
// catalogues: it carries its texts with it, `texts`, the three parts as the site or its package
// declares them, { short, what, how }, each one text or texts by language, and is shown by them,
// the language's own or else the source language's, its one sentence what is wrong and then what
// to do. So whoever shows a refusal needs nothing of the site's but the refusal. What another version
// of Konzilo may read carries the texts of the catalogues' own reasons so too (carryingWords()).
//
// A value is given as it is, a text or a number; or as a text by name of its own,
// `{ name, values }`, in the same language; or as a label, one text or texts by language:
// `{ field }`, a field's or a dataset's, which names it as the editor shows it, and `{ label }`, a
// type's plural or a taxonomy's label, which describes and so starts with a small letter
// in the middle of a phrase, but in an abbreviation (ADR 0066); or as a moment,
// `{ moment }`, in the language's own form of a day and a time, in the time zone of
// whatever shows it; or as a language, `{ language }`, by its tag, named in the language as
// an editor meets it, `Swedish (Sweden)` (languageNameIn()); or as a number, `{ number }`, grouped
// as the language groups its digits, `100,000`, in Swedish `100 000`; or as a list, `{ and: [...] }`
// or `{ or: [...] }`, of such values.
//
// This module imports nothing but the catalogues, so that the editor's code in the
// browser shows a refusal as the intake and the build write it.

import { CATALOGUES, INTERFACE_LANGUAGES, interfaceLanguageTag, labelIn, labelInPhrase, languageNameIn, SOURCE_LANGUAGE, text } from './catalogues.js';

// The sign of a refusal, a red triangle, as the live preview's page draws it on a refused block
// and the structure field on a refused block's row: a drawing beside words, which says nothing
// by itself to a screen reader.
export const REFUSAL_SIGN = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M8 1.5 15 14H1z" fill="#c53030"/><path d="M8 6v4M8 11.7v.3" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>';

// A moment, `1 January 2026 at 09:00 CET`, named with its time zone, since the command line
// is read on a server and the editor in a browser.
const MOMENT = { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' };

function valueIn(language, value) {
  if (value === null || typeof value !== 'object') return value;
  if (typeof value.name === 'string') return wordsIn(language, value);
  if (Object.hasOwn(value, 'field')) return labelIn(value.field, language);
  if (Object.hasOwn(value, 'label')) return labelInPhrase(value.label, language);
  if (Object.hasOwn(value, 'moment')) return new Date(value.moment).toLocaleString(interfaceLanguageTag(language), MOMENT);
  if (Object.hasOwn(value, 'language')) return languageNameIn(language, value.language);
  if (Object.hasOwn(value, 'number')) return new Intl.NumberFormat(interfaceLanguageTag(language)).format(value.number);
  const joint = Object.hasOwn(value, 'and') ? 'and' : Object.hasOwn(value, 'or') ? 'or' : null;
  if (joint === null) return String(value);
  const items = value[joint].map((one) => String(valueIn(language, one)));
  if (items.length < 2) return items.join('');
  return text(language, `about.${joint}`, { items: items.slice(0, -1).join(', '), last: items.at(-1) });
}

const valuesIn = (language, values) => Object.fromEntries(Object.entries(values ?? {}).map(([key, value]) => [key, valueIn(language, value)]));

// Whether a reason carries texts of its own, as one a site's check gives by name does.
const hasTexts = (about) => about?.texts !== null && typeof about?.texts === 'object';

// Whether these catalogues have a text by the name of `about`, a reason or a value of one.
const isKnown = (about) => typeof CATALOGUES[SOURCE_LANGUAGE][about?.name] === 'string';

// What JSON.stringify() asks of each value of what another version of Konzilo may read: each reason in
// it by a name of these catalogues, and each text by name among a reason's values, carries its words in
// every language of the interface, its one sentence, by which a version without that name shows it as
// this one does. So is the last build's record written, which an update that is undone leaves the
// version before, and so does a trial answer the version that made it (ADR 0013).
export const carryingWords = (_, value) => (isKnown(value) ? { ...value, texts: { what: Object.fromEntries(INTERFACE_LANGUAGES.map((language) => [language, CATALOGUES[language][value.name]])) } } : value);

// `value`, read of what was written so, without the words of each reason these catalogues have, which
// is shown by them; one of another version's that they lack keeps its own.
export function withoutWords(value) {
  if (value === null || typeof value !== 'object') return value;
  if (isKnown(value)) delete value.texts;
  for (const one of Object.values(value)) withoutWords(one);
  return value;
}

// Where a text a reason carries takes one of the reason's values: `{key}`.
const PLACEHOLDER = /\{(\w+)\}/g;

// The keys of the values such a text takes, in the order it takes them.
export const placeholdersIn = (words) => [...words.matchAll(PLACEHOLDER)].map(([, key]) => key);

// One of the texts a reason carries, in a language, or in the source language where it has none
// in that one, filled with the reason's values as a text of the catalogues is. A value the
// reason lacks leaves nothing, which the intake lets no reason through with
// (intake/component-checks.js).
function ownText(language, about, part) {
  const values = valuesIn(language, about.values);
  return String(labelIn(about.texts[part], language) ?? '').replace(PLACEHOLDER, (_, placeholder) => String(values[placeholder] ?? ''));
}

// Words in a language: a text by name, `{ name, values }`, with its values filled in that
// language, or words given as they are. A name the catalogues lack is a fault in the
// core, so it throws. A reason with texts of its own, `{ name, values, texts }`, is what is
// wrong and then what to do, by those.
export function wordsIn(language, words) {
  if (words === null || typeof words !== 'object') return words ?? '';
  if (hasTexts(words)) return ['what', 'how'].map((part) => ownText(language, words, part)).filter(Boolean).join(' ');
  return text(language, words.name, valuesIn(language, words.values));
}

// A refusal's or a warning's reason in a language: by its name and values, else its words.
export const reasonIn = (language, about) => (typeof about?.name === 'string' ? wordsIn(language, about) : about?.reason ?? '');

// The parts a refusal of the body check is told in where there is room for them, as in a
// block's form: a short name of a few words, what is wrong, and what to do. Each is a text of
// the catalogues by the refusal's name and the part's, `refusal.heading-level.short`, or, for a
// reason a site's check of a component gives by name, a text the component declares by the
// part's name (format/components.js).
export const PARTS = Object.freeze(['short', 'what', 'how']);

// A refusal in its three parts in a language, { short, what, how }, each filled with the
// refusal's values as its one sentence is; or null where the catalogues have no parts by its
// name, as for a refusal that stands on no block of a body, or where it has no name, as a
// reason in a site's own words, which are shown as its one sentence is (reasonIn()). A reason
// with texts of its own is told by those.
export function partsIn(language, about) {
  if (hasTexts(about)) return Object.fromEntries(PARTS.map((part) => [part, ownText(language, about, part)]));
  const name = about?.name;
  if (typeof name !== 'string' || !PARTS.every((part) => typeof CATALOGUES[SOURCE_LANGUAGE][`${name}.${part}`] === 'string')) return null;
  return Object.fromEntries(PARTS.map((part) => [part, wordsIn(language, { name: `${name}.${part}`, values: about.values })]));
}

// What a refusal or a warning names within its post or file, in a language: the block, the
// field, the entry, the setting, a dataset's row and column, and the line, each it has,
// `block 2.1 (list), line 9`. A block is named by its element's name, or by its label where it
// carries one, `{ path, name, label }`, as a component does whose name in the rule data is
// not the one it is written by, Konzilo's `block 3 (styled list)`. A field and a column are named by their
// label, `{ name, label }`, as the form shows a field; a row by the values of its key.
export function placeIn(language, { block, field, entry, setting, row, column, line } = {}) {
  return [
    block ? text(language, 'about.block', { path: block.path, name: block.label === undefined ? block.name : labelInPhrase(block.label, language) }) : null,
    field ? text(language, 'about.field', { field: typeof field === 'object' ? labelIn(field.label ?? field.name, language) : field }) : null,
    entry ? text(language, 'about.entry', { entry }) : null,
    setting ? text(language, 'about.setting', { setting }) : null,
    row ? text(language, 'about.row', { row }) : null,
    column ? text(language, 'about.column', { column: labelIn(column.label ?? column.name, language) }) : null,
    line ? text(language, 'about.line', { line }) : null,
  ].filter(Boolean).join(', ');
}

// What a refusal or a warning is about, in a language: its post, by type, title and ID, its
// dataset, by label and name, or its file.
export function subjectIn(language, { post, dataset, file }) {
  if (post) return text(language, 'about.post', { type: post.type, title: post.title, id: post.id });
  if (dataset) return text(language, 'about.dataset', { label: labelIn(dataset.label, language), name: dataset.name });
  return text(language, 'about.file', { file });
}

// The whole of a refusal or a warning in a language: what it is about, where, and why.
export function messageIn(language, about) {
  const place = placeIn(language, about);
  return `${subjectIn(language, about)}${place ? `, ${place}` : ''}: ${reasonIn(language, about)}`;
}

// Words in British English, as the command line and the build log write them.
export const british = (words) => wordsIn(SOURCE_LANGUAGE, words);

// A value as a text gives it, which places the marks round it in its language: a text as it is,
// anything else as JSON writes it.
export const valueShown = (value) => (typeof value === 'string' ? value : JSON.stringify(value));

// A value quoted in its language's marks, `‘small’`, in Swedish `”small”`, as each item of a list
// of allowed values is, by a text of its own, since an item of a list has no text round it.
export const quoted = (value) => ({ name: 'about.quoted', values: { value: valueShown(value) } });
