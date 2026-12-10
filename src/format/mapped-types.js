// The structured data types whose properties a type of the site's own maps from its fields
// (ADR 0089): `JobPosting`, `Event` and `LocalBusiness`, each offered alone. The site description
// names under the type's key `structuredData` which field gives which property, by the field's
// name, and a property of several parts part by part, each from a field, in the form Google's guide
// for the type gives it:
//
//   "structuredDataTypes": ["JobPosting"],
//   "structuredData": {
//     "validThrough": "lastDay",
//     "employmentType": "employment",
//     "jobLocation": { "office": "office" },
//     "baseSalary": { "currency": "currency", "minValue": "lowest", "maxValue": "highest", "unitText": "per" }
//   }
//
// What the core knows of each property is the rule data's `structuredDataProperties`, and of each
// part `structuredDataParts`: its kind, which says the fields that may give it, whether search
// engines require it, and the closed list of values a select's options name, each under its
// option's key `schema`. What the core fills itself, such as a job posting's title, is the rule
// data's too, and no field gives it.
//
// The editor never sees a schema.org word for it: a field mapped to a property search engines
// require is required in the form, and where one of several fields will do, a save with none of
// them is refused, naming each (structuredDataProblems()).
//
// This module imports nothing but the rule data and the kinds of fields, none of which reads a
// file, so that the description's checker, the intake, the build and the editor read it alike.

import { COUNTRY, isCountryCode } from './countries.js';
import { MOMENT } from './field-kinds.js';
import rules from './rules.json' with { type: 'json' };

// The key of a type that maps its fields to its structured data type's properties.
export const STRUCTURED_DATA = 'structuredData';

// The key of a select's option that names the schema.org value it stands for.
export const OPTION_SCHEMA = 'schema';

// The structured data types a type maps, by name, as the rule data gives them.
export const MAPPED = Object.freeze(rules.structuredDataProperties);

// Their names: a job posting, an event and an office, which a type of the site's own offers alone
// and no built-in type offers.
export const MAPPED_KINDS = Object.freeze(Object.keys(MAPPED));

// Whether a structured data type is one whose properties a type maps from its fields.
export const isMappedKind = (schema) => MAPPED_KINDS.includes(schema);

// The structured data types `JobPosting`, a vacancy, `Event`, and `LocalBusiness`, an office,
// which a place may be.
export const JOB_POSTING = 'JobPosting';
export const EVENT = 'Event';
export const OFFICE = 'LocalBusiness';

// Whether a type, as the site description reads it, is an office's: one that offers
// LocalBusiness, alone, its fields mapped.
export const isOfficeType = (type) => type?.structuredData?.schema === OFFICE;

// What a field must be to give a property or a part of each kind, as the site description reads
// it, by the kind's name: a text, a number, a yes or no, a day or a moment, a moment, a select
// whose options name their schema.org values, a country, by its two-letter code, a field shown as
// a country or a select whose every option's value is a code, a text of countries, a choice of
// offices, a choice of posts, or the core's featured image. `offices(field)` says whether a choice
// of posts chooses among offices alone.
const FIELD_KINDS = Object.freeze({
  text: { fits: (field) => field.kind === 'meta' && field.type === 'string', is: 'a text' },
  number: { fits: (field) => field.kind === 'meta' && (field.type === 'number' || field.type === 'integer'), is: 'a number' },
  flag: { fits: (field) => field.kind === 'meta' && field.type === 'boolean', is: 'a yes or no' },
  remote: { fits: (field) => field.kind === 'meta' && field.type === 'boolean', is: 'a yes or no' },
  day: { fits: (field) => field.type === 'date' || field.type === MOMENT, is: 'a date or a moment' },
  moment: { fits: (field) => field.type === MOMENT, is: `of the type ${MOMENT}` },
  choice: { fits: (field) => field.kind === 'meta' && field.type === 'string' && field.control === 'select', is: 'a select' },
  country: {
    fits: (field) => field.kind === 'meta' && field.type === 'string' && (field.control === COUNTRY || (field.control === 'select' && (field.options ?? []).every(isCountryCode))),
    is: 'a country, a field shown as a country or a select whose every option\'s value is a country\'s two-letter code, such as SE',
  },
  countries: { fits: (field) => field.kind === 'meta' && field.type === 'string' && field.control !== 'select', is: 'a text' },
  office: { fits: (field, offices) => field.kind === 'post' && offices(field), is: `a choice of posts among types that offer ${OFFICE} alone` },
  people: { fits: (field) => field.kind === 'post', is: 'a choice of posts' },
  image: { fits: (field) => field.kind === 'image', is: 'the featured image, image' },
});

// Whether a kind has parts, each mapped from a field of its own.
const partsOf = (kind) => rules.structuredDataParts[kind] ?? null;

// A property's or a part's rule: its kind, and whether it is required.
const ruleOf = (schema, property) => MAPPED[schema]?.properties[property] ?? null;

// A type's mapping, as the site description declares it under `structuredData`, read for the
// structured data type `schema` it offers: each property with the field, or the parts' fields, that
// give it, as declared. `type` is the type as read, its fields among them; `types` every type, which
// a choice of offices chooses among. Pushes a problem for what is wrong, naming the type and the
// property, and gives null where the mapping is refused.
export function mappingOf(type, declared, schema, types, path, problems) {
  const before = problems.length;
  if (declared !== null && (typeof declared !== 'object' || Array.isArray(declared))) {
    problems.push(`${path}: must map the type's fields to the properties of its structured data type, each property by name`);
    return null;
  }
  const given = declared ?? {};
  const known = MAPPED[schema];
  const offices = (field) => (field.postTypes ?? []).length > 0 && field.postTypes.every((name) => types[name]?.structuredDataTypes?.[0] === OFFICE && types[name].structuredDataTypes.length === 1);
  const mappedKindOf = (name) => (types[name]?.structuredDataTypes ?? []).find(isMappedKind) ?? null;
  for (const [property, mapped] of Object.entries(given)) {
    const rule = ruleOf(schema, property);
    if (rule === null) {
      problems.push(`${path}.${property}: ${withArticle(schema)} has no property ${property} that a field gives; it takes ${listed(Object.keys(known.properties), 'and')}`);
      continue;
    }
    mappedOf(type, mapped, rule, { offices, mappedKindOf, online: rule.online === true }, `${path}.${property}`, problems);
  }
  for (const [property, rule] of Object.entries(known.properties)) {
    if (rule.required && !Object.hasOwn(given, property)) problems.push(`${path}: maps no field to ${property}, which search engines require of ${withArticle(schema)}`);
    if (rule.needs && Object.hasOwn(given, property) && !Object.hasOwn(given, rule.needs)) problems.push(`${path}: maps ${property} but not ${rule.needs}, which goes with it`);
  }
  if (problems.length > before) return null;
  return Object.freeze({ schema, properties: Object.freeze(structuredClone(given)) });
}

// A property's or a part's mapping checked against its rule: a field's name for a kind without
// parts, else an object of its parts, each mapped as its own rule says.
function mappedOf(type, mapped, rule, context, path, problems) {
  const parts = partsOf(rule.kind);
  if (parts === null) {
    fieldOf(type, mapped, rule, context, path, problems);
    return;
  }
  if (mapped === null || typeof mapped !== 'object' || Array.isArray(mapped)) {
    problems.push(`${path}: must map its parts, each by name, to the type's fields: ${listed(partNames(parts, context), 'and')}`);
    return;
  }
  for (const [part, given] of Object.entries(mapped)) {
    const partRule = Object.hasOwn(parts, part) && (parts[part].online !== true || context.online) ? parts[part] : null;
    if (partRule === null) {
      problems.push(`${path}.${part}: has no part ${part} that a field gives; it takes ${listed(partNames(parts, context), 'and')}`);
      continue;
    }
    mappedOf(type, given, partRule, context, `${path}.${part}`, problems);
  }
  for (const [part, partRule] of Object.entries(parts)) {
    if (partRule.needed && !Object.hasOwn(mapped, part)) problems.push(`${path}: maps no field to ${part}, which it needs`);
  }
  if (rule.kind === 'place' && givenFields(mapped).length === 0) problems.push(`${path}: maps neither an office, an address's place${context.online ? ' nor an online address' : ''}, one of which makes the place`);
  if (rule.kind === 'salary' && mapped.value === undefined && mapped.minValue === undefined) problems.push(`${path}: maps no field to value or minValue, one of which gives the amount`);
}

// The parts a kind has, as a mapping may name them.
const partNames = (parts, { online }) => Object.keys(parts).filter((part) => parts[part].online !== true || online);

// A field that gives a property or a part, by its name among the type's fields, of the kind its
// rule asks for; a select's options each name their schema.org value among those the rule lists;
// and a choice of people, an event's performers, chooses among no type that is given a job
// posting, an event or an office, whose posts are no people.
function fieldOf(type, name, rule, { offices, mappedKindOf }, path, problems) {
  const field = typeof name === 'string' ? type.fields.find((one) => one.name === name) : undefined;
  if (field === undefined) {
    problems.push(`${path}: ${JSON.stringify(name)} is not a field of ${type.name}; name the field that gives it`);
    return;
  }
  const kind = FIELD_KINDS[rule.kind];
  if (!kind.fits(field, offices)) {
    problems.push(`${path}: the field ${name} must be ${kind.is}`);
    return;
  }
  if (rule.kind === 'people') {
    for (const chosen of field.postTypes ?? []) {
      const schema = mappedKindOf(chosen);
      if (schema !== null) problems.push(`${path}: the field ${name} chooses among ${chosen}, which offers ${schema}; a performer is a person, so name types that offer none of ${listed(MAPPED_KINDS, 'and')}`);
    }
    return;
  }
  if (rule.kind !== 'choice') return;
  const schemas = field.optionSchemas ?? {};
  const missing = (field.options ?? []).filter((option) => !rule.values.includes(schemas[option]));
  if (missing.length > 0) problems.push(`${path}: each option of the field ${name} names under "${OPTION_SCHEMA}" the value it stands for, one of ${listed(rule.values, 'or')}, and ${listed(missing.map((one) => JSON.stringify(one)), 'and')} ${missing.length === 1 ? 'does' : 'do'} not`);
}

// The fields of a place's mapping that make it given, where an editor fills one in: an office
// chosen, an address's place or an online address.
function givenFields(place) {
  return [place.office, place.address?.addressLocality, place.url].filter((name) => typeof name === 'string');
}

// The groups of fields a post of a type with `mapping` (mappingOf()) fills in at least one of: a
// required property's field, or the fields any of which gives it, such as a place's office, its
// address's place or its online address. A job posting that maps remote work needs its place or
// that it is remote. A group of one field is that field required.
export function requiredGroups(mapping) {
  if (mapping === null || mapping === undefined) return [];
  const { schema, properties } = mapping;
  const groups = [];
  for (const [property, rule] of Object.entries(MAPPED[schema].properties)) {
    if (!rule.required || !Object.hasOwn(properties, property)) continue;
    const mapped = properties[property];
    const group = rule.kind === 'place' ? givenFields(mapped) : rule.kind === 'address' ? [mapped.addressLocality] : [mapped];
    // A property that another stands in for, as remote work does for a job's place.
    for (const [other, otherRule] of Object.entries(MAPPED[schema].properties)) {
      if (otherRule.instead === property && Object.hasOwn(properties, other)) group.push(properties[other]);
    }
    groups.push(group);
  }
  return groups;
}

// What refuses a post's save beyond each field's own check, by a type's `mapping`, from the values
// `given` its source file holds by field name: a group of several fields with none filled in; the
// countries of a job posting that is remote, left empty; and a moment before the one it comes after,
// an event's end before its start. Each { fields }, the fields it names, the first the one it stands
// at: `{ fields, kind: 'one-of' }`, `{ fields, kind: 'required' }` or `{ fields, kind: 'order' }`,
// the later field first. A value that is no moment is the field's own check's to refuse.
export function structuredDataProblems(mapping, given) {
  if (mapping === null || mapping === undefined) return [];
  const problems = [];
  for (const group of requiredGroups(mapping)) {
    if (group.length > 1 && !group.some((name) => filled(given[name]))) problems.push({ fields: group, kind: 'one-of' });
  }
  const { schema, properties } = mapping;
  for (const [property, rule] of Object.entries(MAPPED[schema].properties)) {
    if (rule.kind !== 'remote' || !Object.hasOwn(properties, property) || given[properties[property]] !== true) continue;
    const countries = properties[rule.needs];
    if (!filled(given[countries])) problems.push({ fields: [countries], kind: 'required' });
  }
  for (const [property, rule] of Object.entries(MAPPED[schema].properties)) {
    if (!rule.after || !Object.hasOwn(properties, property) || !Object.hasOwn(properties, rule.after)) continue;
    const [later, earlier] = [properties[property], properties[rule.after]];
    if (timeOf(given[later]) < timeOf(given[earlier])) problems.push({ fields: [later, earlier], kind: 'order' });
  }
  return problems;
}

// A moment's time in milliseconds, as a source file gives it, a Date or a text; NaN for none, which
// compares as before and after nothing.
function timeOf(value) {
  if (value instanceof Date) return value.valueOf();
  return typeof value === 'string' && value.trim() !== '' ? Date.parse(value) : Number.NaN;
}

// Whether a field's value in a source file is filled in: a text with more than spaces, a number, a
// yes, a day, a chosen post or posts.
function filled(value) {
  if (value === undefined || value === null || value === false) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

// A structured data type's name after `a` or `an`, as it is read aloud: an Event, a JobPosting.
export const withArticle = (name) => `${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name}`;

// Words in a list, `a, b and c` or `a, b or c` by `joint`, in British English, as the checker's
// other lists for the site's developer are written.
const listed = (words, joint) => new Intl.ListFormat('en-GB', { type: joint === 'or' ? 'disjunction' : 'conjunction' }).format(words);
