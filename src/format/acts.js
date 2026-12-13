// What would put a refusal right, as data: an act, one of a small closed set that a field knows
// how to do, each done to one block of the body, which it names by its path as the body check
// counts it (format/body.js). A check names acts and never hands the editor code to run, so
// whatever is no act of the set is refused (ADR 0027). This module imports nothing, so that the
// body check runs it in the browser as at the intake.
//
//   { act: 'set', path, attribute, value }   sets a setting of the directive at `path` to a value:
//                                            a text, a whole number, or true or false
//   { act: 'unset', path, attribute }        takes a setting of the directive at `path` out
//   { act: 'add', path, block, at }          adds a block to the container at `path`: `block` its
//                                            element's name in the rule data, `at` the place it
//                                            takes among the container's blocks, from 1, or
//                                            `start` or `end`; with `attributes`, its settings by
//                                            name, where the block is a directive that needs them
//   { act: 'level', path, level }            puts the heading at `path` on a level, 1 to 6
//   { act: 'unmark', path, mark }            takes every mark of one kind out of the text at
//                                            `path`, which keeps its words: one of MARKS

// The marks an act takes out of a text, by their names in the rule data: those that wrap words,
// which stay when the mark goes.
export const MARKS = Object.freeze(['strong', 'em', 's', 'sup', 'sub', 'a', 'code']);

const isText = (value) => typeof value === 'string' && value !== '';
const isValue = (value) => typeof value === 'string' || typeof value === 'boolean' || Number.isInteger(value);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isPlace = (value) => value === 'start' || value === 'end' || (Number.isInteger(value) && value >= 1);

// Each act of the set: what it holds beside `act` and `path`, each key with its test, and the
// keys it may leave out.
const ACTS = Object.freeze({
  set: { keys: { attribute: isText, value: isValue } },
  unset: { keys: { attribute: isText } },
  add: { keys: { block: isText, at: isPlace, attributes: (value) => isObject(value) && Object.values(value).every(isValue) }, optional: ['attributes'] },
  level: { keys: { level: (value) => Number.isInteger(value) && value >= 1 && value <= 6 } },
  unmark: { keys: { mark: (value) => MARKS.includes(value) } },
});

// The names of the acts.
export const ACT_NAMES = Object.freeze(Object.keys(ACTS));

// Why `act` is no act of the set, in words for a developer, or null for one that is: an object
// that names one of the acts, the block it is done to, and exactly what that act holds, each of
// its kind. Whatever else it holds, a function among them, makes it none.
export function actProblem(act) {
  if (!isObject(act)) return 'an act is an object';
  if (!Object.hasOwn(ACTS, act.act)) return `an act is one of ${ACT_NAMES.join(', ')}, not ${JSON.stringify(act.act) ?? typeof act.act}`;
  if (!isText(act.path)) return `the act ${act.act} names the block it is done to, by its path`;
  const { keys, optional = [] } = ACTS[act.act];
  for (const key of Object.keys(act)) {
    if (key !== 'act' && key !== 'path' && !Object.hasOwn(keys, key)) return `the act ${act.act} holds no ${key}`;
  }
  for (const [key, fits] of Object.entries(keys)) {
    if (!Object.hasOwn(act, key)) {
      if (!optional.includes(key)) return `the act ${act.act} lacks its ${key}`;
    } else if (!fits(act[key])) return `the act ${act.act} cannot take ${JSON.stringify(act[key]) ?? typeof act[key]} as its ${key}`;
  }
  return null;
}

// An act that sets a setting to a value, and one that takes a setting out, each done to the
// block the refusal it is given with stands on, until actsAt() names another.
export const setTo = (attribute, value) => ({ act: 'set', attribute, value });
export const takenOut = (attribute) => ({ act: 'unset', attribute });

// The acts a setting offers that has a value it does not take, or none where it needs one: set
// to each of `values`, those it may be set to, and then taken out, which puts nothing right
// where the directive needs the setting, `required`.
export const settingActs = (attribute, { values = [], required = false } = {}) => [...values.map((value) => setTo(attribute, value)), ...(required ? [] : [takenOut(attribute)])];

// An act that puts a heading on a level, and one that takes a mark out of a text.
export const onLevel = (level) => ({ act: 'level', level });
export const unmarked = (mark) => ({ act: 'unmark', mark });

// The level nearest `wanted` among `levels`, those a heading takes, the higher of two as near,
// which is the lower number; `wanted` itself where there are none.
export const nearestLevel = (levels, wanted) => [...levels].sort((one, other) => Math.abs(one - wanted) - Math.abs(other - wanted) || one - other)[0] ?? wanted;

// Acts as a refusal carries them: each with the path of the block it is done to, `path` where
// it names none of its own.
export const actsAt = (path, acts) => acts.map(({ act, path: own, ...rest }) => ({ act, path: own ?? path, ...rest }));
