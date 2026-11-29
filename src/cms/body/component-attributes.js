// A site's own component in the field, as text: a leaf directive read from the source it was
// written as, the attributes written back as the intake writes them, and a value an attribute
// does not take refused in the site's own words. A component is as the editor's configuration
// gives it, its labels in the interface language (config.js); its attributes are held as the
// text of each value, by name, as a file holds them.

import { BASIC_ENTITIES } from '../../format/body.js';
import { say } from '../interface-language.js';

const NAME = /^[\p{L}\p{N}][\p{L}\p{N}_-]*/u;
const KEY = /^[A-Za-z_:][A-Za-z0-9_.:-]*/;
const UNQUOTED = /^[^\s"'=<>`}]+/;
const REFERENCE = /&(#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g;

// A value's character references read, or null where one is a name the intake reads by the
// reader's own table, which the field leaves to it.
function decoded(text) {
  let unknown = false;
  const value = text.replace(REFERENCE, (whole, name) => {
    if (name.startsWith('#')) {
      const code = /^#[xX]/.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
      if (code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
    } else if (Object.hasOwn(BASIC_ENTITIES, name)) return BASIC_ENTITIES[name];
    unknown = true;
    return whole;
  });
  return unknown ? null : value;
}

// The attributes of `{…}`, from just after its brace: { attributes, end }, `end` just after the
// closing brace, or null where it is not written as a component's attributes are: an id or a
// class, a name given twice, or no closing brace.
function attributesAt(source, from) {
  const attributes = {};
  let at = from;
  for (;;) {
    while (/\s/.test(source[at] ?? '')) at += 1;
    if (source[at] === '}') return { attributes, end: at + 1 };
    const key = KEY.exec(source.slice(at))?.[0];
    if (!key || Object.hasOwn(attributes, key)) return null;
    at += key.length;
    while (/[ \t]/.test(source[at] ?? '')) at += 1;
    if (source[at] !== '=') return null;
    at += 1;
    while (/[ \t]/.test(source[at] ?? '')) at += 1;
    let raw;
    if (source[at] === '"' || source[at] === "'") {
      const close = source.indexOf(source[at], at + 1);
      if (close === -1) return null;
      raw = source.slice(at + 1, close);
      at = close + 1;
      if (source[at] !== undefined && !/[\s}]/.test(source[at])) return null;
    } else {
      raw = UNQUOTED.exec(source.slice(at))?.[0];
      if (!raw) return null;
      at += raw.length;
    }
    const value = decoded(raw);
    if (value === null) return null;
    attributes[key] = value;
  }
}

// Where a label that starts at `from` ends, at its closing bracket, or -1: brackets nest, and a
// backslash escapes the character after it.
function labelEnd(source, from) {
  let depth = 0;
  for (let at = from; at < source.length; at += 1) {
    const character = source[at];
    if (character === '\\') at += 1;
    else if (character === '[') depth += 1;
    else if (character === ']') {
      if (depth === 0) return at;
      depth -= 1;
    } else if (character === '\n') return -1;
  }
  return -1;
}

// A leaf of `component` as the field holds it, from the whole source of its paragraph:
// { attributes, label }, `label` where its label stands in the source, { start, end }, or null
// where it has none, or null where the source is no such leaf the field can hold, which stays a
// kept block for the check to speak of: an attribute it does not declare, a label where it takes
// none, or anything after it on its line.
export function leafIn(source, component) {
  if (!source.startsWith('::')) return null;
  const name = NAME.exec(source.slice(2))?.[0];
  if (name !== component.name) return null;
  let at = 2 + name.length;
  let label = null;
  if (source[at] === '[') {
    const end = labelEnd(source, at + 1);
    if (end === -1) return null;
    label = { start: at + 1, end };
    at = end + 1;
  }
  if (label !== null && component.body !== 'text') return null;
  let attributes = {};
  if (source[at] === '{') {
    const read = attributesAt(source, at + 1);
    if (read === null) return null;
    ({ attributes } = read);
    at = read.end;
  }
  if (source.slice(at).trim() !== '') return null;
  if (Object.keys(attributes).some((key) => !Object.hasOwn(component.attributes, key))) return null;
  return { attributes, label };
}

// The opening fence of a container of `component` as the field holds it, from the whole source of
// its paragraph: { attributes, fence }, `fence` the number of its colons, or null where the source
// is no such opening the field can hold, which stays a kept block for the check to speak of: a
// label, an attribute it does not declare, or anything after it on its line.
export function containerIn(source, component) {
  const fence = /^:{3,}/.exec(source)?.[0].length;
  if (fence === undefined) return null;
  const opening = leafIn(`::${source.slice(fence)}`, { ...component, body: 'none' });
  return opening === null ? null : { attributes: opening.attributes, fence };
}

const written = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('}', '&#125;').replaceAll('\n', '&#10;').replaceAll('\r', '&#13;');

// Whether a value, as text, is its attribute's default, which a file leaves out.
export const atDefault = (setting, value) => Object.hasOwn(setting, 'default') && String(setting.default) === value;

// The attributes as a file writes them after a directive's name: `{…}`, in the order the
// component declares them, each off its default, or nothing where every one is at it.
export function attributesText(component, attributes) {
  const parts = [];
  for (const [name, setting] of Object.entries(component.attributes)) {
    if (!Object.hasOwn(attributes, name) || atDefault(setting, attributes[name])) continue;
    parts.push(`${name}="${written(attributes[name])}"`);
  }
  return parts.length > 0 ? `{${parts.join(' ')}}` : '';
}

// Whether an attribute takes a value, as text, as the intake types it.
function takes(setting, value) {
  if (setting.type === 'integer' && !/^-?(?:0|[1-9][0-9]*)$/.test(value)) return false;
  if (setting.type === 'boolean' && value !== 'true' && value !== 'false') return false;
  const typed = setting.type === 'integer' ? Number(value) : setting.type === 'boolean' ? value === 'true' : value;
  if (setting.values && !setting.values.includes(typed)) return false;
  return !setting.pattern || new RegExp(setting.pattern).test(value);
}

// Why an attribute does not take a value, as text, in the site's own words where it gives them,
// `{value}` filled in, and otherwise in the core's, which name the attribute by its label; or null
// where it takes it.
export function refusalOf(setting, value, name = '') {
  if (takes(setting, value)) return null;
  if (setting.refusal) return setting.refusal.replaceAll('{value}', value);
  return say('refusal.directive-value', { attribute: setting.label ?? name, value });
}

// A container as a file writes it, from what stands after its fence, its name and its attributes,
// and the blocks it holds as written: its fence one colon longer than the longest inside it, and
// a blank line after its opening fence and before its closing one, as the intake writes it.
export function containerText(head, inner) {
  const longest = Math.max(2, ...[...inner.matchAll(/^ *(:{3,})/gm)].map(([, fence]) => fence.length));
  const fence = ':'.repeat(longest + 1);
  return inner === '' ? `${fence}${head}\n${fence}` : `${fence}${head}\n\n${inner}\n\n${fence}`;
}
