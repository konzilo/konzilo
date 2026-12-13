// The site's own check of what its components hold: the module its site description
// names under `componentChecks`, by a path in the site repository or a package specifier, found
// from the site repository as every reader finds it (site-repository.js). Its export
// `componentProblems(name, attributes, blocks)` gives, for one of the site's components,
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
//     values     what fills those texts at `{key}`, each a text or a number
//     attribute  the setting the reason is about, by the attribute's name
//     block      the block within the component it is about, by its place among `blocks`, from
//                1, and below it, after a `.`, its place among what that block holds: a
//                container's or a quote's blocks, a list's items, an item's own list's items,
//                at any depth, `2.1`. The refusal stands on that block, and `attribute` is
//                then a setting of that block's
//     acts       what would put it right, each an act of the closed set (format/acts.js),
//                done to the component, or to the block its `path` names as `block` names one;
//                an `add` puts its block, an element the site's bodies hold, at `at` among
//                the blocks the block it is done to holds, counted as `block` counts, no
//                further than one past the last
//
// Anything else is an error that names the component, since a reason the core cannot take would
// let through, or tell wrongly, what the site means to refuse. What this gives the body check
// is the text as it is, or `{ name, values, texts, attribute, block, acts }`, the texts those
// the component declares for the name, which the refusal then carries to whoever shows it
// (refusals.js).

import { pathToFileURL } from 'node:url';

import { actProblem } from '../format/acts.js';
import { blocksHeldBy, blockWithin } from '../format/body.js';
import { isReasonName } from '../format/components.js';
import { siteRules } from '../site-description.js';
import { siteFile } from '../site-repository.js';

const REASON_KEYS = Object.freeze(['name', 'values', 'attribute', 'block', 'acts']);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isValue = (value) => typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
const shown = (value) => JSON.stringify(value) ?? typeof value;

// Why an act of a reason is none the core can take, or null: an act of the closed set, done to
// the component or to a block it holds, and a block added one of `elements`, those the site's
// bodies hold, at a place its container has.
function actWithinProblem(act, blocks, elements) {
  if (!isObject(act)) return 'an act is an object';
  const { path, ...rest } = act;
  const block = path === undefined ? null : blockWithin(blocks, path);
  if (path !== undefined && block === null) return `the act ${shown(act.act)} is done to the block at ${shown(path)}, and the component holds no block there`;
  // The path the body check gives it is the block's own, which is one whatever it is.
  const problem = actProblem({ ...rest, path: '1' });
  if (problem) return problem;
  if (act.act !== 'add') return null;
  if (!Object.hasOwn(elements, act.block)) return `the act add adds a ${act.block}, which is no element the site's bodies hold`;
  const held = block === null ? blocks : blocksHeldBy(block);
  return Number.isInteger(act.at) && act.at > held.length + 1 ? `the act add puts a block at place ${act.at} among ${held.length}` : null;
}

// Why a reason is none the core can take, or null. `component` is the component as the site
// description declares it, `blocks` what the check was handed, and `elements` the elements of
// the rule data the site's bodies are read against.
function reasonProblem(reason, component, blocks, elements) {
  if (!isObject(reason)) return 'a reason is a text, or an object with its name';
  if (!isReasonName(reason.name)) return `a reason's name is lowercase letters, digits and hyphens, starting with a letter, not ${shown(reason.name)}`;
  const unknown = Object.keys(reason).find((key) => !REASON_KEYS.includes(key));
  if (unknown !== undefined) return `the reason ${reason.name} holds ${unknown}, and a reason holds ${REASON_KEYS.join(', ')}`;
  if (!Object.hasOwn(component.reasons, reason.name)) return `the component declares no texts for the reason ${reason.name}, under reasons`;
  if (reason.values !== undefined && !(isObject(reason.values) && Object.values(reason.values).every(isValue))) return `the values of the reason ${reason.name} are an object of texts and numbers`;
  if (reason.attribute !== undefined && (typeof reason.attribute !== 'string' || reason.attribute === '')) return `the attribute of the reason ${reason.name} is the name of a setting`;
  if (reason.block !== undefined && blockWithin(blocks, reason.block) === null) return `the reason ${reason.name} is about the block at ${shown(reason.block)}, and the component holds no block there`;
  if (reason.acts !== undefined && !Array.isArray(reason.acts)) return `the acts of the reason ${reason.name} are a list`;
  for (const act of reason.acts ?? []) {
    const problem = actWithinProblem(act, blocks, elements);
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
  const { elements } = siteRules(site);
  return (name, attributes, blocks) => {
    if (!Object.hasOwn(site.components, name)) return [];
    const component = site.components[name];
    const reasons = check(name, attributes, blocks);
    if (!Array.isArray(reasons)) throw new Error(`the site's componentProblems() gives no list of reasons for ${name}`);
    return reasons.map((reason) => {
      if (typeof reason === 'string') return reason;
      const problem = reasonProblem(reason, component, blocks, elements);
      if (problem) throw new Error(`the site's componentProblems() gives a reason for ${name} that the core cannot take: ${problem}`);
      const { name: said, values = {}, attribute, block, acts } = reason;
      return { name: said, values, texts: component.reasons[said], ...(attribute === undefined ? {} : { attribute }), ...(block === undefined ? {} : { block }), ...(acts === undefined ? {} : { acts }) };
    });
  };
}
