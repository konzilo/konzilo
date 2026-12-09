// A post list in the body field (ADR 0039): the settings its dialog holds, read from the
// directive `::post-list{…}` alone on its line, written back in the format's order with each
// attribute at its default left out (content-format.md, *Post lists*), and the sentence the
// body shows of it in the interface language.
//
// `lists` is what the generated configuration gives the field: postListModel() of the site,
// with each type's label and plural, each taxonomy's label and folder, each field's label, and
// each presentation's label and its options' labels, in the interface language. Terms are kept
// by ID, as a source file holds them.

import { labelInPhrase } from '../../catalogues.js';
import { attributeList, directiveValue, directiveValueIn } from '../../format/body.js';
import { takesThis } from '../../format/post-list.js';
import { interfaceLanguage, languageTag, say } from '../interface-language.js';
import { wordsShown } from '../refusals.js';

const NAME = 'post-list';
const LIST_ATTRIBUTES = ['type', 'include', 'exclude', 'where', 'order', 'direction', 'offset', 'number', 'leaveOutThis', 'leaveOutShown', 'pages', 'firstPage', 'presentation', 'empty'];
const BOOLEANS = { leaveOutThis: true, leaveOutShown: true, pages: false, firstPage: false };
const INTEGERS = { offset: 0, number: 10 };
const LINE = /^::post-list(?:\{([^}\n]*)\})?$/u;
const CONDITION = /^([a-zA-Z][a-zA-Z0-9_]*)(!=|<=|>=|=|<|>)(.*)$/su;
const GROUP = /^([a-z][a-z0-9_]*):([^,]+(?:,[^,]+)*)$/u;
const TERM = /^[A-Za-z0-9_-]+$/u;

// A list's terms, `<taxonomy>:<ID>,<ID>`, taxonomies apart by a space, by taxonomy, or null.
function termsIn(value) {
  const groups = {};
  for (const group of value.split(' ').filter((part) => part !== '')) {
    const parts = GROUP.exec(group);
    if (!parts || Object.hasOwn(groups, parts[1])) return null;
    const ids = parts[2].split(',');
    if (!ids.every((id) => TERM.test(id))) return null;
    groups[parts[1]] = ids;
  }
  return groups;
}

const termsText = (groups) => Object.entries(groups).filter(([, ids]) => ids.length > 0).map(([taxonomy, ids]) => `${taxonomy}:${ids.join(',')}`).join(' ');

// A list's conditions, each { field, op, value }, its value out of the escapes of `;` and `%`,
// or null.
function conditionsIn(value) {
  const conditions = [];
  for (const written of value.split(';')) {
    const parts = CONDITION.exec(written);
    if (!parts) return null;
    conditions.push({ field: parts[1], op: parts[2], value: parts[3].replace(/%(3B|25)/giu, (escape) => (escape.toUpperCase() === '%3B' ? ';' : '%')) });
  }
  return conditions;
}

const conditionsText = (conditions) => conditions.map(({ field, op, value }) => `${field}${op}${value.replaceAll('%', '%25').replaceAll(';', '%3B')}`).join(';');

// The settings of a post list alone on its line, `line`, as its dialog holds them:
//
//   { type, include: { <taxonomy>: [<ID>] }, exclude, where: [{ field, op, value }], order,
//     direction, offset, number, leaveOutThis, leaveOutShown, pages, firstPage, presentation,
//     empty, options: { <option>: <text> } }
//
// a text left out undefined, and the options of a presentation in the order written. Null for
// what the dialog could not hold, which the field keeps as source for the check to speak of.
export function listSettings(line) {
  const parts = LINE.exec(line);
  if (!parts) return null;
  const list = attributeList(` ${parts[1] ?? ''}`);
  if (list === null) return null;
  const given = new Map();
  // Each attribute between double quotes, as the format writes it.
  for (const { name, value: written, quote } of list) {
    if (quote !== '"' || given.has(name)) return null;
    const value = directiveValueIn(written);
    if (value === null) return null;
    given.set(name, value);
  }
  const settings = { type: undefined, include: {}, exclude: {}, where: [], order: undefined, direction: undefined, ...INTEGERS, ...BOOLEANS, presentation: undefined, empty: undefined, options: {} };
  for (const [name, value] of given) {
    if (name === 'include' || name === 'exclude') {
      const groups = termsIn(value);
      if (groups === null) return null;
      settings[name] = groups;
    } else if (name === 'where') {
      const conditions = conditionsIn(value);
      if (conditions === null) return null;
      settings.where = conditions;
    } else if (Object.hasOwn(INTEGERS, name)) {
      if (!/^(0|[1-9][0-9]*)$/u.test(value)) return null;
      settings[name] = Number(value);
    } else if (Object.hasOwn(BOOLEANS, name)) {
      if (value !== 'true' && value !== 'false') return null;
      settings[name] = value === 'true';
    } else if (LIST_ATTRIBUTES.includes(name)) settings[name] = value;
    else settings.options[name] = value;
  }
  return settings;
}

// The options a list of `presentation` writes, in their declared order, or as given where the
// site declares no such presentation. A yes-or-no is written only when yes.
function optionsOf(settings, lists) {
  const declared = lists.presentations?.[settings.presentation];
  const names = declared ? declared.options.map((option) => option.name) : Object.keys(settings.options);
  return names.filter((name) => settings.options[name] !== undefined && settings.options[name] !== '' && settings.options[name] !== 'false').map((name) => [name, settings.options[name]]);
}

// A list's attributes in the format's order, each [name, text], each at its default left out: a
// group without terms, a related list's direction, and the list with pages's first page alone.
export function listAttributes(settings, lists) {
  const written = [];
  const put = (name, value) => {
    if (value !== undefined && value !== '') written.push([name, value]);
  };
  put('type', settings.type);
  put('include', termsText(settings.include));
  put('exclude', termsText(settings.exclude));
  put('where', conditionsText(settings.where));
  put('order', settings.order);
  if (settings.order !== 'related') put('direction', settings.direction);
  for (const [name, value] of Object.entries(INTEGERS)) if (settings[name] !== value) put(name, String(settings[name]));
  for (const [name, value] of Object.entries(BOOLEANS)) {
    if (name === 'firstPage' && settings.pages) continue;
    if (settings[name] !== value) put(name, String(settings[name]));
  }
  put('presentation', settings.presentation);
  put('empty', settings.empty);
  written.push(...optionsOf(settings, lists));
  return written;
}

// A list's directive, its attributes as listAttributes() gives them.
export function listLine(settings, lists) {
  const written = listAttributes(settings, lists);
  return `::${NAME}${written.length === 0 ? '' : `{${written.map(([name, value]) => `${name}="${directiveValue(value)}"`).join(' ')}}`}`;
}

// A list's attributes as the directive's reader types them, for the list's own check
// (format/post-list.js): a whole number and a yes-or-no of the list's own as such.
export function listGiven(settings, lists) {
  return Object.fromEntries(listAttributes(settings, lists).map(([name, value]) => [name, Object.hasOwn(INTEGERS, name) ? Number(value) : Object.hasOwn(BOOLEANS, name) ? value === 'true' : value]));
}

// A list's settings before anything is chosen, each at its default.
export const newList = () => listSettings(`::${NAME}`);

// The settings without a term the source no longer holds, and a group left without terms with
// it: { settings, gone }, `gone` each { taxonomy, plural, id }, with the taxonomy's plural. `known` holds the terms of each
// taxonomy by its name, each { id, name }; a taxonomy whose terms are not known keeps its own.
export function withoutGone(settings, lists, known) {
  const taxonomies = lists.types?.[settings.type]?.taxonomies ?? [];
  const gone = [];
  const kept = (groups) => Object.fromEntries(Object.entries(groups).flatMap(([taxonomy, ids]) => {
    const terms = known[taxonomy];
    if (!terms) return [[taxonomy, ids]];
    const there = new Set(terms.map(({ id }) => id));
    const plural = taxonomies.find(({ name }) => name === taxonomy)?.plural ?? taxonomy;
    for (const id of ids) if (!there.has(id)) gone.push({ taxonomy, plural, id });
    const left = ids.filter((id) => there.has(id));
    return left.length === 0 ? [] : [[taxonomy, left]];
  }));
  return { settings: { ...settings, include: kept(settings.include), exclude: kept(settings.exclude) }, gone };
}

// What a condition on a field of the type `post`, `declared`, offers to name (ADR 0088): `this`, the
// post the list sits in, of the type `within`, where the field may choose it, or where the
// condition's `value` already names it, so that its refusal is shown; and `post`, one found by
// search.
export function postChoices(declared, within, value) {
  return takesThis(declared, within) || value === 'this' ? ['this', 'post'] : ['post'];
}

const inPhrase = (label) => labelInPhrase(label, interfaceLanguage());

const ORDINALS = { one: 'body.listOrdinalOne', two: 'body.listOrdinalTwo', few: 'body.listOrdinalFew', other: 'body.listOrdinalOther' };
const OPERATORS = { '=': 'body.listIs', '!=': 'body.listIsNot', '<': 'body.listBelow', '<=': 'body.listAtMost', '>': 'body.listAbove', '>=': 'body.listAtLeast' };
// A field of the type `post` that takes several posts has the post a condition names among them, or
// does not, and one that takes one post at most is that post, or is not (ADR 0088).
const AMONG = { '=': 'body.listAmong', '!=': 'body.listNotAmong' };
const DIRECTIONS = { ascending: 'body.listByAscending', descending: 'body.listByDescending' };

// The name of a field a list orders or filters by, in a phrase.
function fieldName(type, field) {
  if (field === 'title') return say('body.listTitle');
  const label = type?.fields?.[field]?.label;
  return label === undefined ? field : inPhrase(label);
}

// A condition's value, as the sentence names it: a select's option by its label in the interface
// language, as the configuration gives it, a post a field of the type `post` chooses by its name,
// `post(id)`, its ID where it is not known, and `this` as this post; any other value as written.
function valueShown(type, field, value, post) {
  if (type?.fields?.[field]?.type === 'post') return value === 'this' ? say('body.listThisPost') : post(value) ?? value;
  const labels = type?.fields?.[field]?.optionLabels;
  return labels && Object.hasOwn(labels, value) ? labels[value] : value;
}

// What an option of the presentation is set to, as the sentence names it.
function optionShown(option, value) {
  if (option?.type === 'boolean') return value === 'true' ? say('body.listYes') : say('body.listNo');
  return value;
}

// A list as the body shows it, a sentence in the interface language, such as *10 articles in
// News and not in Sport, by title, from the 2nd, as Cards (Columns: 3).* `name(id)` gives a
// term's name, or null where it is not known, which names it by its ID, and `post(id)` a post's
// name in the same way, its name in breadcrumbs as the field of the type `post` shows it
// (postNames() of posts/choices.js), which a condition on such a field names.
export function listSentence(settings, lists, name, post = () => null) {
  const type = lists.types?.[settings.type];
  const tag = languageTag();
  const one = new Intl.PluralRules(tag).select(settings.number) === 'one';
  const kind = type ? inPhrase(one ? type.label ?? type.plural : type.plural) : settings.type ?? '';
  const clauses = [];
  const termNames = (ids) => ({ or: ids.map((id) => name(id) ?? id) });
  for (const ids of Object.values(settings.include)) if (ids.length > 0) clauses.push({ name: 'body.listIn', values: { terms: termNames(ids) } });
  for (const ids of Object.values(settings.exclude)) if (ids.length > 0) clauses.push({ name: 'body.listNotIn', values: { terms: termNames(ids) } });
  // The terms, joined by *and*, then the conditions on fields, which join their own.
  const narrowed = clauses.length === 0 ? [] : [wordsShown({ name: 'body.listTerms', values: { clauses: { and: clauses } } })];
  if (settings.where.length > 0) {
    const conditions = settings.where.map(({ field, op, value }) => {
      const declared = type?.fields?.[field];
      const among = declared?.type === 'post' && declared.most !== 1;
      return { name: (among ? AMONG : OPERATORS)[op], values: { field: fieldName(type, field), value: valueShown(type, field, value, post) } };
    });
    narrowed.push(wordsShown({ name: 'body.listWhere', values: { conditions: { and: conditions } } }));
  }
  const head = narrowed.length === 0 ? wordsShown({ name: 'body.listCount', values: { number: String(settings.number), kind } }) : wordsShown({ name: 'body.listCountWith', values: { number: String(settings.number), kind, clauses: narrowed.join(' ') } });

  const rest = [];
  if (settings.order === 'related') rest.push(say('body.listRelated'));
  else if (settings.order !== undefined || settings.direction !== undefined) {
    const field = fieldName(type, settings.order ?? (type?.fields?.date ? 'date' : 'title'));
    rest.push(say(DIRECTIONS[settings.direction] ?? 'body.listBy', { field }));
  }
  if (settings.offset > 0) {
    const ordinal = say(ORDINALS[new Intl.PluralRules(tag, { type: 'ordinal' }).select(settings.offset + 1)], { n: String(settings.offset + 1) });
    rest.push(say('body.listFrom', { ordinal }));
  }
  if (!settings.leaveOutThis) rest.push(say('body.listWithThis'));
  if (!settings.leaveOutShown) rest.push(say('body.listWithShown'));
  if (settings.pages) rest.push(say('body.listPages'));
  else if (settings.firstPage) rest.push(say('body.listFirstPage'));
  if (settings.presentation !== undefined) {
    const presentation = lists.presentations?.[settings.presentation];
    const label = presentation?.label ?? settings.presentation;
    const options = optionsOf(settings, lists).map(([option, value]) => {
      const declared = presentation?.options.find((one) => one.name === option);
      return say('body.listOption', { option: declared?.label ?? option, value: optionShown(declared, value) });
    });
    rest.push(options.length === 0 ? say('body.listAs', { presentation: label }) : say('body.listAsWith', { presentation: label, options: options.join(', ') }));
  }
  return say('body.listSentence', { list: [head, ...rest].join(', ') });
}
