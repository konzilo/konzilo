// What copying from another language's form writes into a form, on a site in several languages
// (ADR 0064): a field, a field group or the whole post, from the values Sveltia holds of each
// language, flat by key path, as Sveltia's own copy reads and writes them.
//
// A field is copied as Sveltia copies its own: one written in each language (`i18n` its own, as
// Sveltia reads a field's), never one the same in every language, and one that holds a post's
// words and pictures: Sveltia's text fields and its lists of them, and the core's text, body,
// structure and image, the main image with its alt text among them. A field that holds an address,
// the slug, a post's, which follows the title, or a term's, which follows its name, or the canonical
// address, is each translation's own and is not copied; nor is a status, a moment, a term or a
// choice. A field of a group of the core's is copied
// by itself, as the group's own fields are, and so is a field within an object of Sveltia's.

import { BODY_WIDGET } from '../body/widget.js';
import { GROUP_WIDGET } from '../groups/widget.js';
import { IMAGE_WIDGET } from '../image/widget.js';
import { TEXT_WIDGET } from '../parts/widgets.js';
import { STRUCTURE_WIDGET } from '../structure/widget.js';

const COPIED = new Set(['string', 'text', 'markdown', 'richtext', 'list', TEXT_WIDGET, BODY_WIDGET, STRUCTURE_WIDGET, IMAGE_WIDGET]);

// Whether a field is written in each language, by its own `i18n`, as Sveltia reads it.
const translated = (field) => field.i18n === true || field.i18n === 'translate';

// Whether a field of its own holds what copying takes: never an address, nor a slug, a term's
// among them, which is a plain text that names no address.
const copied = (field) => {
  const widget = field.widget ?? 'string';
  if (!COPIED.has(widget) || field.address || field.name === 'slug') return false;
  return widget !== 'list' || !(field.fields || field.field || field.types);
};

// Each field a copy may write, as { key, label, field }: its key path and its label, a field within
// another named by both.
function unitsOf(fields, prefix = '', within = null) {
  return fields.flatMap((field) => {
    const key = prefix ? `${prefix}.${field.name}` : field.name;
    const label = within ? `${within}: ${field.label}` : field.label;
    if (!translated(field)) return [];
    if (field.widget === GROUP_WIDGET) {
      if (field.field) return copied(field.field) ? [{ key, label: field.label, field: field.field }] : [];
      return (field.fields ?? []).filter(copied).map((member) => ({ key: `${key}.${member.name}`, label: member.label, field: member }));
    }
    if (field.widget === 'object' && Array.isArray(field.fields)) return unitsOf(field.fields, key, label);
    return copied(field) ? [{ key, label, field }] : [];
  });
}

const within = (path, key) => path === key || path.startsWith(`${key}.`);
// Sveltia's own marks on a list's items, which are not a value.
const marked = (path) => path.split('.').some((segment) => segment.startsWith('__sc_'));
const isEmpty = (value) => value === undefined || value === null || value === ''
  || (Array.isArray(value) && value.length === 0)
  || (typeof value === 'object' && Object.keys(value).length === 0);

// What a language holds of a field, its values by key path, the empty ones left out.
const held = (values, key) => Object.fromEntries(Object.entries(values ?? {})
  .filter(([path, value]) => within(path, key) && !marked(path) && !isEmpty(value))
  .sort(([one], [other]) => (one < other ? -1 : 1)));

/**
 * The fields a copy from one language into another would change.
 * @param {object} copy
 * @param {object[]} copy.fields the form's fields, as the configuration declares them
 * @param {Record<string, unknown>} copy.source the values of the language copied from, flat
 * @param {Record<string, unknown>} copy.target the values of the language copied into, flat
 * @param {string} [copy.keyPath] the field or group copied, or none for the whole post
 * @returns {Array<{ key: string, label: string, values: Record<string, unknown>, over: boolean }>}
 *   each field the copy would change, in the form's order: its key path, its label, what the source
 *   holds of it, and whether it holds something of its own in the target, which the copy writes over
 */
export function copyPlan({ fields, source, target, keyPath = '' }) {
  return unitsOf(fields ?? [])
    .filter(({ key }) => !keyPath || within(key, keyPath))
    .flatMap(({ key, label }) => {
      const values = held(source, key);
      if (Object.keys(values).length === 0) return [];
      const there = held(target, key);
      if (JSON.stringify(values) === JSON.stringify(there)) return [];
      return [{ key, label, values, over: Object.keys(there).length > 0 }];
    });
}

/**
 * Writes the fields of a plan into a language's values, `target`, each in place of all it held.
 * @param {Record<string, unknown>} target the values of the language copied into, flat, changed
 * @param {ReturnType<typeof copyPlan>} units the fields to write
 */
export function applyCopy(target, units) {
  for (const { key, values } of units) {
    for (const path of Object.keys(target)) if (within(path, key) && !Object.hasOwn(values, path)) delete target[path];
    for (const [path, value] of Object.entries(values)) target[path] = value !== null && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
  }
}
