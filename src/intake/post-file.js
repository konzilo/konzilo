// A post's published file: its fields read from its source file against what its type
// declares, typed and in the order declared, with its body in the exact form. Derived
// fields stay derived: nothing in source sets `modified`, `oldAddresses` or a master.

import { isObject, MARKUP } from '../checks.js';
import { checkBody, readBody } from '../format/body.js';
import { canonicalAddress, madeSlug } from '../format/addresses.js';
import { LONGEST_SLUG } from '../format/slug.js';
import { embedOf } from '../format/embeds.js';
import { focalPointOf } from '../format/focal-point.js';
import { structuredDataProblems } from '../format/mapped-types.js';
import { momentOf } from '../format/moment.js';
import { NOT_FOUND } from '../format/not-found.js';
import { ownValue } from '../format/frontmatter.js';
import { check } from '../format/konzilo-components.js';
import { formulaReason } from '../format/mathml.js';
import { readPostList, SECOND_PAGED_LIST } from '../format/post-list.js';
import { isSource, OTHER_ANSWERS, SHOW } from '../format/redirects.js';
import rules from '../format/rules.json' with { type: 'json' };
import { isWithoutStorage } from '../format/tag-manager.js';
import { quoted, valueShown } from '../refusals.js';
import { declaredNames, postListModel, SCHEMA_TYPES, SEO_KEYS, SEO_PARTS, siteRules, sourceKeysOf, TEXT_FIELDS } from '../site-description.js';
import { sha256 } from './source.js';
import { fieldValued, notOffered, say, undeclaredIn } from './words.js';

// A slug: its own, or made from the title (madeSlug()), in lowercase letters, digits, hyphens
// and underscores, at most LONGEST_SLUG of them; anything else given is refused.
const SLUG = /^[a-z0-9_-]+$/;

// A post's slug, or { reason }.
export function slugOf(post) {
  const { slug } = post.fields;
  if (slug === undefined || slug === null || slug === '') {
    const made = madeSlug(post.title ?? '');
    return made === '' ? { reason: say('refusal.slug-empty') } : { slug: made };
  }
  if (typeof slug !== 'string' || !SLUG.test(slug)) return { reason: say('refusal.slug', { slug: String(slug) }) };
  return slug.length <= LONGEST_SLUG ? { slug } : { reason: say('refusal.slug-long', { count: slug.length, most: LONGEST_SLUG }) };
}

// A moment as a file writes it, to the second in UTC, or null for what is none.
export { momentOf };

const text = (value) => (value === undefined || value === null ? '' : typeof value === 'object' ? null : String(value));

// One frontmatter field's value: { yaml } to write it, {} to leave it out, or
// { reason }, each with any `warnings`, { part, reason }. `images(address, field)` gives a
// master's address, or { reason }. A field is named in a reason by its label, `named(name)`,
// as the form shows it. `type` is the post's.
function fieldValue(field, value, { images, terms, documents, posts }, named, type) {
  if (TEXT_FIELDS.includes(field.kind)) {
    const written = text(value)?.trim();
    if (written === undefined || written === null) return { reason: say('refusal.field-text', { field: named(field.name) }) };
    if (MARKUP.test(written)) return { reason: say('refusal.field-markup', { field: named(field.name) }) };
    if (written === '') return field.required ? { reason: say('refusal.field-required', { field: named(field.name) }) } : {};
    return { yaml: JSON.stringify(written) };
  }
  switch (field.kind) {
    case 'image':
      return featuredImage(field, value, images);
    case 'teaser':
      return teaserValue(field, value, images, named);
    case 'seo':
      return seoValue(value, images, type);
    case 'terms':
      return terms(field, value);
    case 'meta':
      return ownField(field, value, named);
    case 'document':
      return documents(field, value);
    case 'post':
      return posts(field, value);
    default:
      return {};
  }
}

function ownField(field, value, named) {
  const stored = text(value);
  if (stored === null) return { reason: say('refusal.field-value', { field: named(field.name) }) };
  const read = ownValue(stored, field);
  if (read.reason) return { reason: read.reason };
  if (read.value === undefined) return field.required ? { reason: say('refusal.field-required', { field: named(field.name) }) } : {};
  return { yaml: read.yaml };
}

// An image's focal point as its field gives it (focal-point.js): { focalPoint } to write beside its
// master and its alt text, {} where it has none, or { reason } where it is no such point.
function ownFocalPoint(image) {
  const point = focalPointOf(image.focalPoint);
  if (point === null) return {};
  return point.wrong ? { reason: say('refusal.focal-point') } : { focalPoint: point };
}

// What a value gives as an image, as a featured image and a term's image hold one:
// { src, alt, focalPoint }, or its original's address alone.
export const imageGiven = (value) => (isObject(value) ? value : value ? { src: value } : {});

// An image a value gives (imageGiven()), its master made by `master(src)`, as masterFor()
// makes one: null for none, where its `src` is missing or empty; { withoutAlt: true } where
// it has no alt text; { reason } where its focal point is no such point or its original no
// image of the site's; else { alt, focalPoint, master }, the focal point where it has one and
// `master` what master() gave, with any warning.
export function readImage(value, master) {
  const given = imageGiven(value);
  if (!given.src) return null;
  const alt = text(given.alt)?.trim() ?? '';
  if (alt === '') return { withoutAlt: true };
  const point = ownFocalPoint(given);
  if (point.reason) return point;
  const made = master(given.src);
  if (made.reason) return { reason: made.reason };
  return { alt, ...point, master: made };
}

function featuredImage(field, value, images) {
  const image = readImage(value, (src) => images(src, field.name));
  if (image === null) return field.required ? { reason: say('refusal.image-required') } : {};
  if (image.withoutAlt) return { reason: say('refusal.image-alt') };
  if (image.reason) return image;
  const { master, ...written } = image;
  return { yaml: JSON.stringify({ src: master.src, ...written }), warning: master.warning };
}

// The search and sharing fields, from the source's three groups (seoSource()), as the
// content file's flat map, in SEO_KEYS's order. A sharing image comes with its alt text. A
// structured data type the post's type `type` does not offer is left out, with a warning, so
// that its type's own applies.
function seoValue(value, images, type) {
  if (value === undefined || value === null) return {};
  if (value.stale) return { reason: say('refusal.seo-shape') };
  const written = {};
  const warnings = [];
  for (const [part, keys] of Object.entries(SEO_PARTS)) {
    const inPart = value[part];
    if (inPart === undefined || inPart === null) continue;
    if (!isObject(inPart)) return { reason: say('refusal.seo-shape'), part };
    for (const [key, as] of Object.entries(keys)) {
      const one = inPart[key];
      const place = `${part}.${key}`;
      if (one === undefined || one === null || one === '' || one === false) continue;
      if (as === 'noindex' || as === 'nofollow') {
        if (one !== true) return { reason: say('refusal.seo-flag', { key: as }), part: place };
        written[as] = true;
      } else if (as === 'socialImage') {
        const image = isObject(one) ? one : { src: one };
        if (!image.src) continue;
        const alt = text(image.alt)?.trim() ?? '';
        if (alt === '') return { reason: say('refusal.seo-image-alt'), part: place };
        const point = ownFocalPoint(image);
        if (point.reason) return { ...point, part: place };
        const master = images(image.src, place);
        if (master.reason) return { ...master, part: place };
        written.socialImage = master.src;
        written.socialImageAlt = alt;
        if (point.focalPoint) written.socialImageFocalPoint = point.focalPoint;
        if (master.warning) warnings.push({ reason: master.warning });
      } else if (as === 'canonical') {
        const given = typeof one === 'string' ? one.trim() : one;
        const address = canonicalAddress(given);
        if (address === null) return { reason: say('refusal.seo-canonical', { address: valueShown(given) }), part: place };
        written.canonical = address;
      } else {
        const trimmed = text(one)?.trim();
        if (!trimmed) return { reason: say('refusal.seo-text', { key: as }), part: place };
        if (as === 'schema' && !SCHEMA_TYPES.includes(trimmed)) return { reason: say('refusal.seo-schema', { value: trimmed, types: { or: SCHEMA_TYPES.map(quoted) } }), part: place };
        if (as === 'schema' && !type.structuredDataTypes.includes(trimmed)) {
          warnings.push({ part: place, reason: notOffered(trimmed, type) });
          continue;
        }
        written[as] = trimmed;
      }
    }
  }
  const ordered = Object.fromEntries(SEO_KEYS.filter((key) => Object.hasOwn(written, key)).map((key) => [key, written[key]]));
  return Object.keys(ordered).length === 0 ? { warnings } : { yaml: JSON.stringify(ordered), warnings };
}

// The source's search, sharing and structured data groups, as seoValue() reads them, or
// nothing when it has none; a source with the single `seo` map these replaced, which
// would lose what it says without a word, { stale: true }.
export function seoSource(fields) {
  if (fields.seo !== undefined && fields.seo !== null) return { stale: true };
  const parts = Object.keys(SEO_PARTS).filter((part) => fields[part] !== undefined && fields[part] !== null);
  return parts.length === 0 ? undefined : Object.fromEntries(parts.map((part) => [part, fields[part]]));
}

// The teaser: its image with its alt text, its headline and its text, each only when given.
function teaserValue(field, value, images, named) {
  if (value === undefined || value === null) return {};
  if (!isObject(value)) return { reason: say('refusal.field-text', { field: named(field.name) }) };
  const written = {};
  let warning;
  const image = isObject(value.image) ? value.image : value.image ? { src: value.image } : null;
  if (image?.src) {
    const alt = text(image.alt)?.trim() ?? '';
    if (alt === '') return { reason: say('refusal.image-alt'), part: `${field.name}.image` };
    const point = ownFocalPoint(image);
    if (point.reason) return { ...point, part: `${field.name}.image` };
    const master = images(image.src, `${field.name}.image`);
    if (master.reason) return { ...master, part: `${field.name}.image` };
    written.image = { src: master.src, alt, ...point };
    warning = master.warning;
  }
  for (const key of ['headline', 'text']) {
    const one = text(value[key]);
    if (one === null) return { reason: say('refusal.field-text', { field: named(`${field.name}.${key}`) }), part: `${field.name}.${key}` };
    const trimmed = one.trim();
    if (MARKUP.test(trimmed)) return { reason: say('refusal.field-markup', { field: named(`${field.name}.${key}`) }), part: `${field.name}.${key}` };
    if (trimmed !== '') written[key] = trimmed;
  }
  return Object.keys(written).length === 0 ? {} : { yaml: JSON.stringify(written), warning };
}

// A post's other addresses as its source gives them, or { reason }.
export function otherAddressesIn(post) {
  const given = post.fields.otherAddresses;
  if (given === undefined || given === null) return { list: [] };
  if (!Array.isArray(given)) return { reason: say('refusal.other-shape') };
  const list = [];
  for (const entry of given) {
    const answer = /^\d+$/.test(String(entry?.answer)) ? Number(entry.answer) : entry?.answer ?? 301;
    if (!isSource(entry?.address)) return { reason: say('refusal.other-address', { address: String(entry?.address) }) };
    if (!OTHER_ANSWERS.includes(answer)) return { reason: say('refusal.other-answer', { address: entry.address, answer: String(answer) }) };
    if (answer === SHOW && entry.address.includes('?')) return { reason: say('refusal.other-show-query', { address: entry.address }) };
    list.push({ address: entry.address, answer });
  }
  return { list };
}

// The refusal of each kind of problem a type's mapped fields give a post (structuredDataProblems()
// of format/mapped-types.js): its name in the catalogues, and its values from the fields it names,
// each as the form names it, in the problem's order.
const MAPPED_REFUSALS = Object.freeze({
  'one-of': { name: 'refusal.field-one-of', values: (fields) => ({ fields: { or: fields } }) },
  required: { name: 'refusal.field-required', values: ([field]) => ({ field }) },
  order: { name: 'refusal.field-order', values: ([field, before]) => ({ field, before }) },
});

// The problems of a post's fields, and its lines of frontmatter, by a context
// `{ images(address, field), terms(field, value) }`. The derived ones, the date when
// the post has none of its own and `modified`, are handed in `derived` or left out. A date
// `derived.setDate` is the post's whatever its own, the moment of the publishing set it went out
// with (ADR 0084).
export function fieldsOf(post, context, derived = {}) {
  const lines = [];
  const problems = [];
  const warnings = [];
  const named = (name) => fieldValued(post.type, name);
  for (const field of post.type.fields) {
    const given = post.fields[field.name];
    if (field.kind === 'date') {
      const moment = derived.setDate ?? (given === undefined || given === null || given === '' ? derived.date : momentOf(given));
      if (moment === null) problems.push({ field: field.name, reason: say('refusal.field-moment', { field: named(field.name), value: String(given) }) });
      else lines.push([field.name, moment ?? '']);
      continue;
    }
    if (field.kind === 'modified') {
      lines.push([field.name, derived.modified ?? '']);
      continue;
    }
    const value = fieldValue(field, field.kind === 'seo' ? seoSource(post.fields) : given, context, named, post.type);
    if (value.reason) problems.push({ field: value.part ?? field.name, reason: value.reason });
    else if (value.yaml !== undefined) lines.push([field.name, value.yaml]);
    if (value.warning) warnings.push({ field: field.name, reason: value.warning });
    for (const { part, reason } of value.warnings ?? []) warnings.push({ field: part ?? field.name, reason });
  }
  // A job posting's or an event's place, where one of several fields gives it, and an event's end
  // before its start (ADR 0089).
  for (const { fields, kind } of structuredDataProblems(post.type.structuredData, post.fields)) {
    const refusal = MAPPED_REFUSALS[kind];
    problems.push({ field: fields[0], reason: say(refusal.name, refusal.values(fields.map(named))) });
  }
  for (const warning of undeclaredIn(post.fields, sourceKeysOf(post.type))) warnings.push(warning);
  return { lines, problems, warnings };
}

// The directive that places the right to object to counting without storage (ADR 0049).
const OBJECTION = rules.elements['consent-objection'].directive.name;

// The check of what a component holds: Konzilo's own of Konzilo's, each of its reasons with the texts
// the component has for it, the site's over them among them; and `own`, the site's check of the site's
// (component-checks.js), or null.
function heldBy(site, own) {
  return (name, attributes, blocks) => {
    const component = site.components?.[name];
    if (!component?.builtIn) return own?.(name, attributes, blocks) ?? [];
    return check(name, attributes, blocks).map((reason) => ({ values: {}, ...reason, texts: component.reasons[reason.name] }));
  };
}

// What a body takes of the site: the reader, the rule data with Konzilo's components and the site's,
// and the checks, `components` the site's own of what its components hold (componentProblems()
// of the module its description names), or null. `list` is a post's own state: a
// second list with pages of its own is refused. The right to object is warned of on a
// site that counts no visits without storage before consent, where it shows nothing.
export function bodyHands(site, post, { reader, adminHost, listTerms, listChoices = null, link, image, components = null }) {
  const lists = postListModel(site);
  const attributes = rules.elements['post-list'].directive.attributes;
  const counts = site.consent.departures.some(isWithoutStorage);
  let paged = 0;
  return {
    reader,
    rules: siteRules(site),
    embedOf,
    adminHost,
    components: heldBy(site, components),
    elements: post.type.elements,
    declared: declaredNames(site),
    link,
    image,
    formula: formulaReason,
    directive(name, values) {
      if (name === OBJECTION) return { reasons: [], warnings: counts ? [] : [say('warning.consent-objection-none')], values };
      if (name !== 'post-list') return { reasons: [], warnings: [], values };
      const warnings = [];
      const given = { ...values };
      for (const key of ['include', 'exclude']) {
        if (given[key] === undefined) continue;
        const read = listTerms(given[key], warnings);
        if (read === '') delete given[key];
        else given[key] = read;
      }
      // A condition that names a post by its ID is written with the post's content file
      // (chosen-posts.js).
      const chosen = listChoices ? listChoices(given) : { where: given.where, problems: [], warnings: [] };
      if (given.where !== undefined) given.where = chosen.where;
      warnings.push(...chosen.warnings);
      const { problems, settings } = readPostList(given, lists, { attributes, within: post.notFound ? NOT_FOUND : post.type.name });
      problems.unshift(...chosen.problems);
      if (values.pages === true && (paged += 1) > 1) problems.push(SECOND_PAGED_LIST);
      const options = lists.presentations[values.presentation]?.options ?? [];
      const ordered = {};
      for (const key of Object.keys(attributes)) if (Object.hasOwn(settings, key)) ordered[key] = settings[key];
      for (const { name: option } of options) if (Object.hasOwn(settings, option) && settings[option] !== false) ordered[option] = settings[option];
      return { reasons: problems, warnings, values: ordered };
    },
  };
}

// A body's problems before anything is resolved.
export function bodyProblems(post, hands) {
  return readBody(post.body, hands).problems;
}

// A body in the exact form: { body, problems, warnings, embeds }.
export function writtenBody(post, hands) {
  return checkBody(post.body, hands);
}

// The bytes of a post's file: `---`, one key to a line, `---`, a blank line, the body
// and one final newline; the frontmatter alone when the body is empty.
export function fileText(lines, body) {
  const head = lines.map(([key, value]) => `${key}: ${value}`).join('\n');
  return body === '' ? `---\n${head}\n---\n` : `---\n${head}\n---\n\n${body}\n`;
}

// What says that a post's published version has not changed: the file without its
// `modified`, which a change of the file sets.
export function publishedHash(lines, body) {
  return sha256(fileText(lines.filter(([key]) => key !== 'modified'), body));
}
