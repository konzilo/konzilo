// The format of a design (ADR 0100), read from its schema, `schema.json`, which any tool reads too: the
// names of the values a design may hold, the settings it may make, and the kinds of Surface it
// colours. The schema says what each is for.
//
// This module imports nothing but the schema, so that code in the browser may read it.

import schema from './schema.json' with { type: 'json' };

export { schema as DESIGN_SCHEMA };

const { values, settings } = schema.properties;

// The lists of a pattern's name, `^--kz-(tint|brand)-(text|border)-(light|dark)$`: each its words, in
// the order the name has them. The schema writes its patterns in this form alone.
const listsOf = (pattern) => [...pattern.matchAll(/\(([^)]*)\)/g)].map(([, words]) => words.split('|'));

// Every name a pattern stands for.
function namesOf(pattern) {
  const lists = listsOf(pattern);
  const parts = pattern.slice(1, -1).split(/\([^)]*\)/);
  return lists.reduce((names, words, index) => names.flatMap((name) => words.map((word) => `${name}${word}${parts[index + 1]}`)), [parts[0]]);
}

// The name of every value a design may hold, a custom property's each.
export const VALUE_NAMES = Object.freeze([...Object.keys(values.properties), ...Object.keys(values.patternProperties).flatMap(namesOf)]);

const listsTitled = (title) => listsOf(Object.entries(values.patternProperties).find(([, rule]) => rule.title === title)[0]);

// The kinds of Surface, the roles a colour has on one, and the modes a page is in. A Surface's colour
// is the value `--kz-<kind>-<role>-<mode>`, and its opacity `--kz-<kind>-opacity-<mode>`.
export const [SURFACE_KINDS, SURFACE_ROLES, MODES] = listsTitled('A Surface\'s colour').map((words) => Object.freeze(words));

// The shadows. One is the value `--kz-shadow-<shadow>-<ground>`, on a light or a dark ground.
export const [SHADOWS] = listsTitled('A shadow').map((words) => Object.freeze(words));

// The text styles, and the parts of one's type. A part is the value `--kz-type-<style>-<part>`.
export const [TEXT_STYLES, TYPE_PARTS] = listsTitled('A text style\'s type').map((words) => Object.freeze(words));

// The rule a part of the schema gives, one it refers to written out.
export const ruleOf = ({ $ref: reference, ...rule }) => (reference === undefined ? rule : { ...schema.$defs[reference.slice('#/$defs/'.length)], ...rule });

const settingsOf = (group, at) => Object.entries(group.properties).flatMap(([key, given]) => {
  const rule = ruleOf(given);
  return rule.type === 'object' ? settingsOf(rule, [...at, key]) : [[[...at, key].join('.'), rule]];
});

// Every setting a design may make, by its path, `header.search-surface`, with its rule in the schema.
export const SETTINGS = new Map(settingsOf(settings, []));
