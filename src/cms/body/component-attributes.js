// A site's own component in the field, as text: its directive read from the source it was written
// as, where that is the exact form, the attributes written back as the intake writes them, and a value an attribute
// does not take refused in the site's own words. A component is as the editor's configuration
// gives it, its labels in the interface language (config.js); its attributes are held as the
// text of each value, by name, as a file holds them.

import { attributeList, DIRECTIVE_NAME, directiveValue, directiveValueIn } from '../../format/body.js';
import { say } from '../interface-language.js';

const NAME_AT = new RegExp(`^${DIRECTIVE_NAME.source}`, 'u');

// The number of colons a line starts with, a directive's fence.
export const colonsAt = (line) => /^:*/.exec(line)[0].length;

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

// A component's directive as the field holds it, from the whole source of a leaf's paragraph or of
// a container's opening fence: { attributes, label }, `label` where its label stands in the source,
// { start, end }, or null where it has none; or null where the source is not the exact form the
// field writes, as a form is not either (forms.js), which stays a kept block for the check to speak
// of. The exact form is a leaf's two colons, or a container's three or more, the name, a leaf's
// label where it takes one and nowhere else, and the attributes as attributesText() writes them:
// each between double quotes, declared, off its default and in the declared order, `{…}` left out
// where there are none. Spaces may end the line.
export function componentIn(source, component) {
  const fence = colonsAt(source);
  if (component.form === 'container' ? fence < 3 : fence !== 2) return null;
  const name = NAME_AT.exec(source.slice(fence))?.[0];
  if (name !== component.name) return null;
  let at = fence + name.length;
  let label = null;
  if (source[at] === '[') {
    const end = labelEnd(source, at + 1);
    if (end === -1) return null;
    label = { start: at + 1, end };
    at = end + 1;
  }
  if ((label !== null) !== (component.form === 'leaf' && component.body === 'text')) return null;
  const rest = source.slice(at).replace(/(?<![ \t])[ \t]+$/, '');
  const braces = /^\{([^}\n]*)\}$/.exec(rest);
  if (rest !== '' && braces === null) return null;
  const list = braces === null ? [] : attributeList(` ${braces[1]}`);
  if (list === null) return null;
  const attributes = {};
  for (const { name: key, value, quote } of list) {
    if (quote !== '"' || !Object.hasOwn(component.attributes, key) || Object.hasOwn(attributes, key)) return null;
    attributes[key] = directiveValueIn(value);
    if (attributes[key] === null) return null;
  }
  return attributesText(component, attributes) === rest ? { attributes, label } : null;
}

// Whether a value, as text, is its attribute's default, which a file leaves out.
export const atDefault = (setting, value) => Object.hasOwn(setting, 'default') && String(setting.default) === value;

// The attributes as a file writes them after a directive's name: `{…}`, in the order the
// component declares them, each off its default, or nothing where every one is at it.
export function attributesText(component, attributes) {
  const parts = [];
  for (const [name, setting] of Object.entries(component.attributes)) {
    if (!Object.hasOwn(attributes, name) || atDefault(setting, attributes[name])) continue;
    parts.push(`${name}="${directiveValue(attributes[name])}"`);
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
// `{value}` filled in, in Konzilo's for a setting of its own, by a name of the catalogues, and
// otherwise in the core's, which name the attribute by its label; or null where it takes it.
export function refusalOf(setting, value, name = '') {
  if (takes(setting, value)) return null;
  if (typeof setting.refusal === 'string') return setting.refusal.replaceAll('{value}', value);
  if (setting.refusal) return say(setting.refusal.name, { value });
  return say('refusal.directive-value', { attribute: setting.label ?? name, value });
}
