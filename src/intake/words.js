// A refusal and a warning: the same shape, data a program can show and a person can
// act on. What it is about, by what it names: a post by ID, type and title, the block
// by path and name, or the field; or a file with the entry or the setting in it. The
// reason by its name in the catalogues and the values that fill it, so that the editor
// shows it in its interface language (refusals.js); and the reason and a message that
// says the whole in British English, as the command line and the build log write them.
// One of a body carries what the body check gave of it too (run.js, inBody()): the
// setting of a directive it is about, `attribute`, where that is written, `written`,
// and what would put it right, `acts` (format/acts.js), which the message leaves out. One a
// site's check of a component gives by name carries its texts too, `texts`, beside its name and
// values, which it is shown by in place of the catalogues' (refusals.js).

import { CATALOGUES, INTERFACE_LANGUAGES, SOURCE_LANGUAGE, text } from '../catalogues.js';
import { isObject } from '../checks.js';
import { catalogueLabel } from '../format/built-in-types.js';
import { isOwnField } from '../format/field-kinds.js';
import { british, messageIn, quoted } from '../refusals.js';

// A reason by its name in the catalogues, `refusal.…` or `warning.…`, and the values
// that fill it (refusals.js). A name the catalogues lack is a fault in the core, so it
// throws, and the intake fails closed.
export function say(name, values = {}) {
  if (typeof CATALOGUES[SOURCE_LANGUAGE][name] !== 'string') throw new Error(`the catalogues have no words for ${name}`);
  return { name, values };
}

// The same with its words in every interface language beside its name, as a site's own reason carries
// its texts, so that whoever reads the last build's record can say it, also an earlier version of
// Konzilo that has no such name, where an update is undone (ADR 0013).
export const sayInFull = (name, values) => ({ ...say(name, values), texts: { what: catalogueLabel(name) } });

// Why a build made no release, shaped as a refusal is, with nothing to name but itself:
// its name in the catalogues, `failure.…`, its values, and its words in British English.
export function failure(name, values = {}) {
  const words = say(name, values);
  return Object.freeze({ ...words, reason: british(words) });
}

// A refusal or a warning for `{ post | file, block, field, entry, setting, line,
// reason }`, its reason given by say(), or in the site's own words, with whatever more
// it is given, such as a body's `attribute`, `written` and `acts`, kept as it is.
export function named(about) {
  const clean = Object.fromEntries(Object.entries(about).filter(([key, value]) => key !== 'reason' && value !== undefined && value !== null));
  const words = about.reason;
  const said = words !== null && typeof words === 'object' ? { name: words.name, values: words.values ?? {}, ...(words.texts ? { texts: words.texts } : {}) } : {};
  // A reason that waits says for what, as notAnAdmin() of unconfirmed.js gives it.
  const refusal = { ...clean, ...(words?.waits ?? {}), ...said, reason: british(words) };
  return { ...refusal, message: messageIn(SOURCE_LANGUAGE, refusal) };
}

// The label of each of the core's fields, by its name in the catalogues, as the form shows it;
// and of each part of the teaser and of search, sharing and structured data, by its group's and
// its own (cms/config.js).
const CORE_LABELS = Object.freeze({
  slug: 'form.slug',
  status: 'form.status',
  parent: 'form.parent',
  date: 'form.date',
  moment: 'form.moment',
  triggers: 'form.triggers',
  excerpt: 'form.excerpt',
  image: 'form.image',
  breadcrumb: 'form.breadcrumb',
  eyebrow: 'form.eyebrow',
  headline: 'form.headline',
  subheadline: 'form.subheadline',
  standfirst: 'form.standfirst',
  teaser: 'form.teaser',
  seo: 'form.search',
  otherAddresses: 'form.otherAddresses',
});
const PART_LABELS = Object.freeze({
  'teaser.image': ['form.teaser', 'form.file'],
  'teaser.headline': ['form.teaser', 'form.teaserHeadline'],
  'teaser.text': ['form.teaser', 'form.teaserText'],
  'search.title': ['form.search', 'form.seoTitle'],
  'search.description': ['form.search', 'form.seoDescription'],
  'search.canonical': ['form.search', 'form.seoCanonical'],
  'search.noindex': ['form.search', 'form.seoNoindex'],
  'search.nofollow': ['form.search', 'form.seoNofollow'],
  'sharing.image': ['form.sharing', 'form.seoSocialImage'],
  'sharing.title': ['form.sharing', 'form.seoSocialTitle'],
  'sharing.description': ['form.sharing', 'form.seoSocialDescription'],
  'structured.schema': ['form.structured', 'form.seoSchema'],
  search: ['form.search'],
  sharing: ['form.sharing'],
  structured: ['form.structured'],
});

// A field of a post's type by its label, as the form shows it: the site's own label, one text or
// by language, or the core's in each language its interface comes in (ADR 0066). A refusal or a
// warning names a field so, and the editor reads it in its interface language, the command line
// and the build log in British English. A name the form shows no field for is given as it is.
export function fieldLabel(type, name) {
  if (name === 'title') return catalogueLabel(type.fields.some((field) => field.kind === 'headline') ? 'form.workingName' : 'form.title');
  if (Object.hasOwn(PART_LABELS, name)) {
    const [group, part] = PART_LABELS[name];
    if (part === undefined) return catalogueLabel(group);
    return Object.fromEntries(INTERFACE_LANGUAGES.map((language) => [language, text(language, 'about.part', { group: text(language, group), part: text(language, part) })]));
  }
  const field = type.fields.find((one) => one.name === name);
  if (isOwnField(field)) return field.label;
  if (field?.kind === 'terms' && field.taxonomy) return field.most === 1 ? field.taxonomy.label : field.taxonomy.plural;
  return Object.hasOwn(CORE_LABELS, name) ? catalogueLabel(CORE_LABELS[name]) : name;
}

// A field as a refusal or a warning names where it is: its name, and its label.
export const fieldNamed = (type, name) => ({ name, label: fieldLabel(type, name) });

// A field as a value of a refusal's or a warning's reason: its label, which names it.
export const fieldValued = (type, name) => ({ field: fieldLabel(type, name) });

// A warning for each key of a source file's `given` that is not among `keys`, in the file's order,
// saying that the key's value stays in the file but is not published, which the readers see to by
// reading only the keys they declare (ADR 0027): `entry` and `setting` say where it is, where the
// key is not at the file's top.
export function undeclaredIn(given, keys, where = {}) {
  if (!isObject(given)) return [];
  return Object.keys(given).filter((key) => !keys.has(key)).map((key) => ({ ...where, reason: say('warning.key-undeclared', { key }) }));
}

// Why a structured data type a type does not offer, `value`, is left out, for the type's own:
// its default in the settings, or the one the settings give it for a post (ADR 0046).
export const notOffered = (value, type) => say('warning.schema-not-offered', { value, plural: { label: type.plural }, types: { or: [...type.structuredDataTypes].map(quoted) } });
