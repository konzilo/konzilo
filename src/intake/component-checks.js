// The site's own check of what its own components hold: the module of its files its site description
// names under `componentChecks`, by a path in the site repository (site-repository.js), which is never
// asked of Konzilo's, whose check runs without it (post-file.js). Its export
// `componentProblems(name, attributes, blocks)` gives, for one of the site's own components,
// the reasons the site cannot publish what it holds: `name` the directive's, `attributes` its
// values as written, and `blocks` the body check's model of a container's blocks
// (format/body.js). The intake refuses the post for each reason.
//
// A reason is one of two shapes (ADR 0060):
//
//   a text    words an editor reads, shown as they are whatever the language, on the component
//   an object { name, values, attribute, block, acts }, of which only `name` is needed:
//
//     name       the reason's name, lowercase letters, digits and hyphens, by which the
//                component declares its texts under `reasons`, a short name, what is wrong and
//                what to do, each by language (format/components.js)
//     values     what fills those texts at `{key}`, each a text or a number, one for every key
//                the texts hold, in whichever language
//     attribute  the setting the reason is about, by the attribute's name: one the component
//                declares, or one the block that `block` names declares, a directive
//     block      the block within the component it is about, by its place among `blocks`, from
//                1, and below it, after a `.`, its place among what that block holds: a
//                container's or a quote's blocks, a list's items, an item's own list's items,
//                at any depth, `2.1`. The refusal stands on that block, and `attribute` is
//                then a setting of that block's
//     acts       what would put it right, each an act of the closed set (format/acts.js),
//                done to the component, or to the block its `path` names as `block` names one,
//                and one that can be done to it: a setting set or taken out is one the block
//                declares, a directive's, set to a value it takes and taken out only where the
//                block does not need it; a level is put on a heading, and is one a heading
//                takes; a block is added to a container, which takes it, at `at` among the
//                blocks it holds, counted as `block` counts, no further than one past the
//                last, with settings it declares on values they take; and a mark is taken out
//                of a block that holds text
//
// Anything else is an error that names the component, since a reason the core cannot take would
// let through, or tell wrongly, what the site means to refuse, and an act that cannot be done
// would offer an editor what does nothing. What this gives the body check is the text as it is,
// or `{ name, values, texts, attribute, block, acts }`, the texts those the component declares
// for the name, which the refusal then carries to whoever shows it (refusals.js).

import { pathToFileURL } from 'node:url';

import { actProblem } from '../format/acts.js';
import { blocksHeldBy, blockWithin } from '../format/body.js';
import { isReasonName } from '../format/components.js';
import { PARTS, placeholdersIn } from '../refusals.js';
import { declaredNames, postListModel, siteRules } from '../site-description.js';
import { siteFile } from '../site-repository.js';

const REASON_KEYS = Object.freeze(['name', 'values', 'attribute', 'block', 'acts']);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isValue = (value) => typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
const shown = (value) => JSON.stringify(value) ?? typeof value;

// What a setting of each type takes: its test, and its name in an error.
const KINDS = Object.freeze({
  string: [(value) => typeof value === 'string', 'a text'],
  integer: [Number.isInteger, 'a whole number'],
  boolean: [(value) => typeof value === 'boolean', 'true or false'],
});

// The settings a directive takes, by name, each as the rule data declares an attribute: its own,
// and for one that takes the options of the presentation it names, as the post list does, those
// options too, by the presentation among `attributes`, the settings it is written with.
function settingsOf(directive, attributes, lists) {
  if (!directive.optionsOf) return directive.attributes;
  const options = lists.presentations[attributes?.[directive.optionsOf]]?.options ?? [];
  return { ...Object.fromEntries(options.map(({ name, type, options: values, required }) => [name, { type, ...(values ? { values } : {}), ...(required ? { required } : {}) }])), ...directive.attributes };
}

// What a setting takes where it does not take `value`, in words for an error, or null where it
// takes it: a value of its type, one of those it declares, or of the names the site declares for
// it, such as its forms, and one its pattern matches.
function takenInstead(setting, value, declared) {
  const [fits, kind] = KINDS[setting.type];
  if (!fits(value)) return kind;
  const choices = setting.values ?? (setting.declared ? declared[setting.declared] ?? [] : null);
  if (choices !== null && !choices.includes(value)) return choices.length === 0 ? `none, since the site declares no ${setting.declared}` : `one of ${choices.map(shown).join(', ')}`;
  return setting.pattern && !new RegExp(setting.pattern).test(String(value)) ? `${kind} that matches ${setting.pattern}` : null;
}

// The type of a list's item in the body check's model, which gives an item none, and the types of
// the blocks whose text is their own, which a mark is taken out of.
const ITEM_TYPE = undefined;
const TEXT_TYPES = Object.freeze(['paragraph', 'heading', ITEM_TYPE]);

// The block a reason is about or an act is done to, by its place, the component itself where
// `place` is undefined, as an error names it, `said`, with what can be done to it: its
// `settings`, by name, where it is a directive, else null; whether it is a `heading`; whether it
// holds `text` a mark is taken out of, as a paragraph, a heading, a list's item and a leaf with a
// text do; and, where it is a container, the blocks it `holds` and the elements it `takes`, else
// null. The last argument is what the check is held to, { component, blocks, elements, declared,
// lists } (reasonProblem()).
function blockAt(place, { component, blocks, elements, lists }) {
  const block = place === undefined ? null : blockWithin(blocks, place);
  const rule = block === null ? elements[component.element] : block.type === 'directive' ? elements[block.element] : null;
  const directive = rule?.directive ?? null;
  const container = directive?.body === 'blocks';
  return {
    said: place === undefined ? 'the component' : `the block at ${shown(place)}`,
    settings: directive === null ? null : settingsOf(directive, block?.attributes, lists),
    heading: block?.type === 'heading',
    text: directive === null ? TEXT_TYPES.includes(block.type) : directive.body === 'text',
    holds: container ? (block === null ? blocks : blocksHeldBy(block)) : null,
    takes: container ? rule.inner : null,
  };
}

// Why each act cannot be done to the block it is done to, `to`, or null: a setting set or taken
// out is one the block declares, set to a value it takes, and taken out only where the block
// does not need it; a level is one a heading takes, put on a heading; a block is added to a
// container that takes it, no further than one past the last block it holds, with the settings
// it declares, each on a value it takes; and a mark is taken out of a block that holds text.
const CANNOT_BE_DONE = Object.freeze({
  set({ attribute, value }, to, { declared }) {
    if (to.settings === null) return `the act set is done to ${to.said}, which is no directive and has no settings`;
    if (!Object.hasOwn(to.settings, attribute)) return `the act set sets ${attribute}, which ${to.said} does not declare`;
    const instead = takenInstead(to.settings[attribute], value, declared);
    return instead === null ? null : `the act set sets ${attribute} to ${shown(value)}, and the setting takes ${instead}`;
  },
  unset({ attribute }, to) {
    if (to.settings === null) return `the act unset is done to ${to.said}, which is no directive and has no settings`;
    if (!Object.hasOwn(to.settings, attribute)) return `the act unset takes out ${attribute}, which ${to.said} does not declare`;
    return to.settings[attribute].required ? `the act unset takes out ${attribute}, which ${to.said} needs` : null;
  },
  level({ level }, to, { elements }) {
    if (!to.heading) return `the act level is done to ${to.said}, which is no heading`;
    const { levels } = elements.heading;
    return levels.includes(level) ? null : `the act level puts a heading on level ${level}, and a heading takes one of ${levels.join(', ')}`;
  },
  add({ block, at, attributes = {} }, to, { elements, declared, lists }) {
    if (to.holds === null) return `the act add is done to ${to.said}, which is no container and holds no blocks`;
    if (!to.takes.includes(block)) return `the act add adds a ${block}, which is no block ${to.said} takes`;
    if (Number.isInteger(at) && at > to.holds.length + 1) return `the act add puts a block at place ${at} among ${to.holds.length}`;
    const directive = elements[block].directive ?? null;
    const settings = directive === null ? null : settingsOf(directive, attributes, lists);
    for (const [name, value] of Object.entries(attributes)) {
      if (settings === null) return `the act add gives the ${block} it adds settings, and it is no directive and has none`;
      if (!Object.hasOwn(settings, name)) return `the act add gives the ${block} it adds the setting ${name}, which it does not declare`;
      const instead = takenInstead(settings[name], value, declared);
      if (instead !== null) return `the act add gives the ${block} it adds the setting ${name} on ${shown(value)}, and the setting takes ${instead}`;
    }
    return null;
  },
  unmark(act, to) {
    return to.text ? null : `the act unmark is done to ${to.said}, which holds no text`;
  },
});

// Why an act of a reason is none the core can take, or null: an act of the closed set, done to
// the component or to a block it holds, which can be done to that block (CANNOT_BE_DONE).
// `heldTo`: what the check is held to (reasonProblem()).
function actWithinProblem(act, heldTo) {
  if (!isObject(act)) return 'an act is an object';
  const { path, ...rest } = act;
  if (path !== undefined && blockWithin(heldTo.blocks, path) === null) return `the act ${shown(act.act)} is done to the block at ${shown(path)}, and the component holds no block there`;
  // The path the body check gives it is the block's own, which is one whatever it is.
  return actProblem({ ...rest, path: '1' }) ?? CANNOT_BE_DONE[act.act](act, blockAt(path, heldTo), heldTo);
}

// The first of a reason's texts that holds a value the reason does not give, `{key}` where
// `values` has no such key, in any language the text is given in, as an error says it; or null.
function unfilled(texts, values) {
  for (const part of PARTS) {
    for (const [language, text] of typeof texts[part] === 'string' ? [[null, texts[part]]] : Object.entries(texts[part])) {
      const lacking = placeholdersIn(text).find((key) => !Object.hasOwn(values, key));
      if (lacking !== undefined) return `{${lacking}}, which its text ${part} holds${language === null ? '' : ` in ${language}`}`;
    }
  }
  return null;
}

// Why a reason is none the core can take, or null. `heldTo` is what the check is held to:
// `component`, the component as the site description declares it, `blocks`, what the check was
// handed, `elements`, those of the rule data the site's bodies are read against, `declared`, the
// names the site declares that a setting may name, and `lists`, what its post lists may name.
function reasonProblem(reason, heldTo) {
  const { component, blocks } = heldTo;
  if (!isObject(reason)) return 'a reason is a text, or an object with its name';
  if (!isReasonName(reason.name)) return `a reason's name is lowercase letters, digits and hyphens, starting with a letter, not ${shown(reason.name)}`;
  const unknown = Object.keys(reason).find((key) => !REASON_KEYS.includes(key));
  if (unknown !== undefined) return `the reason ${reason.name} holds ${unknown}, and a reason holds ${REASON_KEYS.join(', ')}`;
  if (!Object.hasOwn(component.reasons, reason.name)) return `the component declares no texts for the reason ${reason.name}, under reasons`;
  if (reason.values !== undefined && !(isObject(reason.values) && Object.values(reason.values).every(isValue))) return `the values of the reason ${reason.name} are an object of texts and numbers`;
  const lacking = unfilled(component.reasons[reason.name], reason.values ?? {});
  if (lacking !== null) return `the reason ${reason.name} gives no value for ${lacking}`;
  if (reason.attribute !== undefined && (typeof reason.attribute !== 'string' || reason.attribute === '')) return `the attribute of the reason ${reason.name} is the name of a setting`;
  if (reason.block !== undefined && blockWithin(blocks, reason.block) === null) return `the reason ${reason.name} is about the block at ${shown(reason.block)}, and the component holds no block there`;
  if (reason.attribute !== undefined) {
    const about = blockAt(reason.block, heldTo);
    if (about.settings === null) return `the reason ${reason.name} is about the setting ${reason.attribute} of ${about.said}, which is no directive and has no settings`;
    if (!Object.hasOwn(about.settings, reason.attribute)) return `the reason ${reason.name} is about the setting ${reason.attribute}, which ${about.said} does not declare`;
  }
  if (reason.acts !== undefined && !Array.isArray(reason.acts)) return `the acts of the reason ${reason.name} are a list`;
  for (const act of reason.acts ?? []) {
    const problem = actWithinProblem(act, heldTo);
    if (problem) return `the reason ${reason.name} has an act the core cannot take: ${problem}`;
  }
  return null;
}

// The check for the body's hands, or null for a site that names none, from the site
// repository at `folder`. Throws when the module cannot be found or read or has no such
// function, since a check that is not there would let through what the site means to refuse.
export async function componentChecksOf(site, folder) {
  if (!site.componentChecks) return null;
  let module;
  try {
    module = await import(pathToFileURL(siteFile(site.componentChecks, folder)).href);
  } catch (error) {
    throw new Error(`the site's componentChecks, ${site.componentChecks}, cannot be read: ${error.message}`);
  }
  const check = module.componentProblems;
  if (typeof check !== 'function') throw new Error(`the site's componentChecks, ${site.componentChecks}, exports no function componentProblems(name, attributes, blocks)`);
  const held = { elements: siteRules(site).elements, declared: declaredNames(site), lists: postListModel(site) };
  return (name, attributes, blocks) => {
    if (!Object.hasOwn(site.components, name) || site.components[name].builtIn) return [];
    const component = site.components[name];
    const reasons = check(name, attributes, blocks);
    if (!Array.isArray(reasons)) throw new Error(`the site's componentProblems() gives no list of reasons for ${name}`);
    return reasons.map((reason) => {
      if (typeof reason === 'string') return reason;
      const problem = reasonProblem(reason, { ...held, component, blocks });
      if (problem) throw new Error(`the site's componentProblems() gives a reason for ${name} that the core cannot take: ${problem}`);
      const { name: said, values = {}, attribute, block, acts } = reason;
      return { name: said, values, texts: component.reasons[said], ...(attribute === undefined ? {} : { attribute }), ...(block === undefined ? {} : { block }), ...(acts === undefined ? {} : { acts }) };
    });
  };
}
