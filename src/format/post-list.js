// A post list's and a directive's settings as a content file gives them,
// checked against what the site declares. Each problem is a reason by its name
// in the core's catalogues and the values that fill it (refusals.js), which the
// intake gives the editor and the build writes in British English. One about a
// single setting names it, `attribute`, and, where there is one plain way to
// put it right, what would, `acts`, each done to the list (acts.js); the body
// check says where the setting is written (body.js).

import { british, quoted, valueShown } from '../refusals.js';
import { setTo, takenOut } from './acts.js';
import { NOT_FOUND } from './not-found.js';

const said = (name, values = {}) => ({ name, values });

// A reason about one setting of the list, with its acts.
const about = (attribute, reason, acts = []) => ({ ...reason, attribute, ...(acts.length > 0 ? { acts } : {}) });

// A post's later pages follow one list, so a post holds at most one list with
// pages of its own.
export const SECOND_PAGED_LIST = about('pages', said('refusal.list-paged-twice'), [takenOut('pages')]);

// Why the site cannot publish an attribute that names something the site
// description declares (its `declared`, such as a form) with this value, or
// null when the site declares it: the attribute's `refusal`, `{value}` the
// value and `{declared}` what the site declares under that key, or `none`.
// `declared` is what the site declares, the names by the key
// (declaredNames() in site-description.js).
export function declaredProblem(attribute, value, declared) {
  const names = declared[attribute.declared] ?? [];
  if (names.includes(value)) return null;
  return british({ name: attribute.refusal.name, values: { value: String(value), declared: names.length === 0 ? { name: 'about.none' } : { and: names.map(quoted) } } });
}

// The post list: its settings, the directive's attributes as the content file
// gives them, each of its type, against what the
// site's lists may name (`lists`, postListModel() in site-description.js).
// `attributes` are the directive's own, with their defaults; the others are
// the options of its presentation. `within`: the type of the post the list
// sits in, by its name, where it is known, or NOT_FOUND in the body of the
// 404 page, which holds no terms; a list ordered as related there must be
// able to share a term with what it lists. Returns { problems,
// settings, query }: why the site cannot publish the list; the settings,
// typed; and the query the evaluator takes (post-lists.js).
//
// A list's terms are `<taxonomy>:<term>,<term>`, taxonomies apart by a
// space, each taxonomy one its type takes; its conditions are
// `<field><op><value>`, apart by `;`, each op `=`, `!=`, `<`, `<=`, `>` or
// `>=`, a `;` and a `%` in a text's value written as `%3B` and `%25`. A
// condition on a field of the type `post` names a post, by its ID in source
// and by its content file in a content file (intake/chosen-posts.js), or
// `this`, the post the list sits in, which must be of a type the field
// chooses among.
export function readPostList(given, lists, { attributes, within } = {}) {
  const problems = [];
  const settings = { ...given };
  const defaults = Object.fromEntries(Object.entries(attributes).filter(([, setting]) => Object.hasOwn(setting, 'default')).map(([name, setting]) => [name, setting.default]));
  const values = { ...defaults, ...given };
  const query = {
    type: values.type,
    include: {},
    exclude: {},
    where: [],
    order: undefined,
    direction: undefined,
    orderType: undefined,
    offset: values.offset,
    number: values.number,
    leaveOutThis: values.leaveOutThis,
    leaveOutShown: values.leaveOutShown,
  };

  const type = typeof values.type === 'string' && Object.hasOwn(lists.types, values.type) ? lists.types[values.type] : null;
  if (values.type !== undefined && !type) problems.push(about('type', said('refusal.list-type', { type: valueShown(values.type) }), Object.keys(lists.types).map((name) => setTo('type', name))));
  if (type) {
    for (const key of ['include', 'exclude']) {
      if (values[key] === undefined) continue;
      const read = listTerms(key, values[key], type, problems);
      if (!read) continue;
      query[key] = read.groups;
      if (read.text === '') delete settings[key];
      else settings[key] = read.text;
    }
    const holder = within === NOT_FOUND ? NOT_FOUND : typeof within === 'string' && Object.hasOwn(lists.types, within) ? lists.types[within] : null;
    if (values.where !== undefined) query.where = listConditions(values.where, type, problems, { lists, within: holder === null || holder === NOT_FOUND ? null : within });
    const order = listOrder(values, type, problems, holder);
    Object.assign(query, order);
  }
  // A list with pages of its own has its later pages, so it is never on the first page alone.
  if (values.pages === true && values.firstPage === true) problems.push(about('firstPage', said('refusal.list-first-page'), [takenOut('firstPage')]));

  const known = Object.keys(lists.presentations);
  const presentation = typeof values.presentation === 'string' && Object.hasOwn(lists.presentations, values.presentation) ? lists.presentations[values.presentation] : null;
  if (values.presentation !== undefined && !presentation) {
    const offered = known.length === 0 ? said('about.presentations-none') : said('about.presentations', { presentations: { and: known.map(quoted) } });
    problems.push(about('presentation', said('refusal.list-presentation', { presentation: valueShown(values.presentation), offered }), known.map((name) => setTo('presentation', name))));
  }
  if (presentation) {
    const options = new Map(presentation.options.map((option) => [option.name, option]));
    // What an option may be set to, each of its choices, and taking it out, where it is not needed.
    const choices = (option) => (option.options ?? []).map((choice) => setTo(option.name, choice));
    const out = (option) => (option.required ? [] : [takenOut(option.name)]);
    for (const [name, value] of Object.entries(given)) {
      if (Object.hasOwn(attributes, name)) continue;
      const option = options.get(name);
      if (!option) {
        if (value !== false) problems.push(about(name, said('refusal.list-option', { presentation: valueShown(values.presentation), option: valueShown(name) }), [takenOut(name)]));
        continue;
      }
      // A file holds each value as text, which the option's type reads.
      if (typeof value === 'string' && option.type !== 'string') {
        const typed = option.type === 'integer' ? (/^-?(0|[1-9][0-9]*)$/.test(value) ? Number(value) : undefined) : { true: true, false: false }[value];
        if (typed === undefined) {
          problems.push(about(name, said('refusal.list-option-value', { option: valueShown(name), value: valueShown(value) }), out(option)));
          continue;
        }
        settings[name] = typed;
      }
      if (option.options && !option.options.includes(value)) {
        problems.push(about(name, said('refusal.list-option-choice', { option: valueShown(name), choices: { or: option.options.map(quoted) }, value: valueShown(value) }), [...choices(option), ...out(option)]));
      }
    }
    for (const option of presentation.options) {
      if (option.required && (given[option.name] === undefined || given[option.name] === '')) {
        problems.push(about(option.name, said('refusal.list-option-required', { presentation: valueShown(values.presentation), option: valueShown(option.name) }), choices(option)));
      }
    }
  }
  return { problems, settings, query };
}

// A list's terms to include or to exclude: { groups, text }, the slugs by
// taxonomy and the setting as the file holds it, or null after a problem.
function listTerms(key, value, type, problems) {
  const malformed = () => {
    problems.push(about(key, said('refusal.list-terms', { setting: valueShown(key), value: valueShown(value) })));
    return null;
  };
  if (typeof value !== 'string') return malformed();
  const groups = {};
  const written = [];
  for (const group of value.split(' ').filter((part) => part !== '')) {
    const parts = /^([a-z][a-z0-9_]*):([^,]+(?:,[^,]+)*)$/.exec(group);
    if (!parts) return malformed();
    const [, name, list] = parts;
    const taxonomy = type.taxonomies.find((one) => one.name === name);
    if (!taxonomy) {
      problems.push(about(key, said('refusal.list-taxonomy', { plural: { label: type.plural }, taxonomy: valueShown(name) })));
      return null;
    }
    if (Object.hasOwn(groups, name)) {
      problems.push(about(key, said('refusal.list-taxonomy-twice', { setting: valueShown(key), taxonomy: valueShown(name) })));
      return null;
    }
    const slugs = [];
    for (const one of list.split(',')) {
      if (!/^[a-z0-9_-]+$/.test(one)) return malformed();
      slugs.push(one);
    }
    if (slugs.length === 0) continue;
    groups[name] = slugs;
    written.push(`${name}:${slugs.join(',')}`);
  }
  return { groups, text: written.join(' ') };
}

const ORDERED_FIELDS = ['number', 'integer', 'date'];

// A list's conditions, each { field, op, value, type }, typed as its field. `within`: the name of
// the type of the post the list sits in, where it is known, which `this` names.
function listConditions(value, type, problems, { lists, within }) {
  const conditions = [];
  if (typeof value !== 'string') return conditions;
  for (const written of value.split(';')) {
    const parts = /^([a-zA-Z][a-zA-Z0-9_]*)(!=|<=|>=|=|<|>)(.*)$/s.exec(written);
    if (!parts) {
      problems.push(about('where', said('refusal.list-where', { value: valueShown(written) })));
      continue;
    }
    const [, field, op, text] = parts;
    if (!Object.hasOwn(type.fields, field)) {
      problems.push(about('where', said('refusal.list-where-field', { plural: { label: type.plural }, field: valueShown(field) })));
      continue;
    }
    const declared = type.fields[field];
    if (!ORDERED_FIELDS.includes(declared.type) && !['=', '!='].includes(op)) {
      problems.push(about('where', said('refusal.list-where-operator', { field: valueShown(field), operator: op })));
      continue;
    }
    const typed = declared.type === 'post' ? choiceValue(field, declared, text, { lists, within }) : conditionValue(field, declared, text);
    if (typed.reason) problems.push(about('where', typed.reason));
    else conditions.push({ field, op, value: typed.value, type: declared.type });
  }
  return conditions;
}

// A condition's value, as its field's type reads it: { value } or { reason }.
function conditionValue(field, { type, options }, text) {
  const not = (what) => ({ reason: said('refusal.list-where-value', { field: valueShown(field), kind: said(`about.kind-${what}`), value: valueShown(text) }) });
  switch (type) {
    case 'number':
      return /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(text) ? { value: Number(text) } : not('number');
    case 'integer':
      return /^-?(0|[1-9][0-9]*)$/.test(text) ? { value: Number(text) } : not('integer');
    case 'boolean':
      return text === 'true' || text === 'false' ? { value: text === 'true' } : not('boolean');
    case 'date': {
      const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
      const valid = day && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text;
      return valid ? { value: text } : not('date');
    }
    case 'choice': {
      const value = conditionText(text);
      return options.includes(value) ? { value } : { reason: said('refusal.list-where-choice', { field: valueShown(field), choices: { or: options.map(quoted) }, value: valueShown(value) }) };
    }
    default:
      return { value: conditionText(text) };
  }
}

// Whether a condition on a field of the type `post`, `declared`, may name `this`, the post the list
// sits in, of the type `within`, null where it is not known: not where the field does not choose
// among that type.
export function takesThis({ postTypes }, within) {
  return within === null || postTypes.includes(within);
}

// A condition's value on a field of the type `post`: the post it names, as a text, or `this`, the
// post the list sits in, which a post of a type the field does not choose among cannot be.
function choiceValue(field, declared, text, { lists, within }) {
  const { postTypes } = declared;
  if (text === '') return { reason: said('refusal.list-where-post', { field: valueShown(field), value: text }) };
  if (text === 'this' && !takesThis(declared, within)) {
    const plural = (name) => ({ label: lists.types[name]?.plural ?? name });
    return { reason: said('refusal.list-where-this', { field: valueShown(field), types: { or: postTypes.map(plural) }, plural: plural(within) }) };
  }
  return { value: conditionText(text) };
}

// A text's value in a condition, with `;` and `%` as `%3B` and `%25`.
function conditionText(text) {
  return text.replace(/%(3B|25)/gi, (escape) => (escape.toUpperCase() === '%3B' ? ';' : '%'));
}

// A list's order and direction, each as it is or as it falls by default:
// newest first for a type with a date, else by title; ascending, but for a
// date or a modified date, newest first. { order, direction, orderType }.
// A list ordered as related ranks by the terms of its type's `ranks` that its
// posts share with the post it sits in, of the type `post` where it is known,
// so in a post whose type takes none of them it would list nothing, and in
// the 404 page, `post` NOT_FOUND, which holds no terms, nothing either.
function listOrder(values, type, problems, post) {
  const order = values.order ?? (Object.hasOwn(type.fields, 'date') ? 'date' : 'title');
  if (order === 'related') {
    if (type.ranks.length === 0) problems.push(about('order', said('refusal.list-related', { plural: { label: type.plural } })));
    else if (post === NOT_FOUND) problems.push(about('order', said('refusal.list-related-not-found')));
    else if (post && !post.taxonomies.some(({ name }) => type.ranks.includes(name))) {
      problems.push(about('order', said('refusal.list-related-post', { plural: { label: type.plural }, posts: { label: post.plural }, taxonomies: { or: type.ranks.map(quoted) } })));
    }
    if (values.direction !== undefined) problems.push(about('direction', said('refusal.list-related-direction'), [takenOut('direction')]));
    return { order, direction: 'descending', orderType: undefined };
  }
  if (order !== 'title' && !Object.hasOwn(type.fields, order)) {
    problems.push(about('order', said('refusal.list-order', { plural: { label: type.plural }, field: valueShown(order) })));
    return {};
  }
  const direction = values.direction ?? (order === 'date' || order === 'modified' ? 'descending' : 'ascending');
  return { order, direction, orderType: order === 'title' ? undefined : type.fields[order].type };
}
