// The check of a design before Konzilo takes it in (ADR 0100): that it is written in the format, that
// each value is one CSS value, which can be written into a stylesheet unchanged without reaching
// outside its declaration, and that every file it names came with it. Each fault is a refusal by a
// name of the catalogues with its values (refusals.js), the whole design's at once, so that whoever
// made it can put everything right in one go.

import { quoted } from '../refusals.js';
import { readValue } from './css-value.js';
import { DESIGN_FOLDER, DESIGN_PATH, SAVED_PATH } from './files.js';
import { DESIGN_SCHEMA, ruleOf, SETTINGS, VALUE_NAMES } from './format.js';
import { dividesByLength } from './lengths.js';
import { refusal } from './refused.js';
import { FILLED_IN, wholeDesign } from './whole.js';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const shown = (value) => (typeof value === 'string' ? value : JSON.stringify(value) ?? String(value));

const parts = DESIGN_SCHEMA.properties;
const known = new Set(VALUE_NAMES);
const matches = (rule, value) => typeof value === 'string' && new RegExp(rule.pattern).test(value);

// The fault of a file the design names by a plain path, `missing` where it did not come: that the path
// is longer than a disk may take, which would stop the site's build; that it stands where Konzilo keeps
// a file of its own, or below one's name; or that it stands in the folder of those a design takes from
// the default design (whole.js). A disk may take a small and a large letter for the same.
const { maxLength: LONGEST_PATH } = DESIGN_SCHEMA.$defs.path;
const OWN_FILES = [DESIGN_PATH, SAVED_PATH].map((path) => path.slice(DESIGN_FOLDER.length + 1));
const KEPT = 'refusal.design-folder';
const fileRefusals = (path, files, missing) => {
  const plain = path.toLowerCase();
  if (path.length > LONGEST_PATH) return [refusal('refusal.design-path-long', { file: path, most: LONGEST_PATH })];
  if (OWN_FILES.some((name) => plain === name || plain.startsWith(`${name}/`))) return [refusal('refusal.design-kept', { file: path })];
  if (plain.startsWith(FILLED_IN)) return [refusal(KEPT, { folder: FILLED_IN.slice(0, -1) })];
  return files.has(path) ? [] : [missing];
};
// `found` with that fault once, however many files stand there.
const keptOnce = (found) => {
  const first = found.findIndex(({ name }) => name === KEPT);
  return found.filter(({ name }, index) => name !== KEPT || index === first);
};

// What a value leaves open, by what it is.
const OPEN = {
  bracket: 'refusal.design-value-bracket',
  string: 'refusal.design-value-string',
  comment: 'refusal.design-value-comment',
  escape: 'refusal.design-value-backslash',
};

function valueRefusals(name, value, files) {
  if (!known.has(name)) return [refusal('refusal.design-value-unknown', { value: name })];
  if (typeof value !== 'string') return [refusal('refusal.design-value-text', { value: name })];
  const { fault, properties, addresses } = readValue(value);
  if (fault?.kind === 'mark') return [refusal('refusal.design-value-mark', { value: name, mark: fault.mark })];
  if (fault?.kind === 'open') return [refusal(OPEN[fault.what], { value: name })];
  if (fault?.kind === 'long' || fault?.kind === 'deep') return [refusal(`refusal.design-value-${fault.kind}`, { value: name, most: { number: fault.most } })];
  if (fault?.kind === 'empty') return [refusal('refusal.design-value-empty', { value: name })];
  if (fault) return [refusal('refusal.design-value-unreadable', { value: name, given: value })];
  return [
    ...[...new Set(properties)].filter((one) => !known.has(one)).map((property) => refusal('refusal.design-value-reference', { value: name, property })),
    // A path that a browser reads as nothing else: what is no such path may lead off the site.
    ...[...new Set(addresses)].flatMap((address) => (matches(DESIGN_SCHEMA.$defs.path, address)
      ? fileRefusals(address, files, refusal('refusal.design-value-address', { value: name, address }))
      : [refusal('refusal.design-value-path', { value: name, address })])),
  ];
}

// The values that refer to one another in a circle, each circle the names in it, in the format's
// order: a browser gives none of them a value. They are looked for in the whole design, since a
// value the default design fills in may close one.
function ringsIn(values) {
  const refersTo = new Map(Object.entries(values).map(([name, value]) => [name, new Set(readValue(value).properties.filter((one) => Object.hasOwn(values, one)))]));
  // Each name's place in the order the search met them, and the first place it leads back to.
  const met = new Map();
  const path = [];
  const onPath = new Set();
  const rings = [];
  const search = (name) => {
    const place = met.size;
    met.set(name, place);
    path.push(name);
    onPath.add(name);
    let first = place;
    for (const next of refersTo.get(name)) {
      if (!met.has(next)) first = Math.min(first, search(next));
      else if (onPath.has(next)) first = Math.min(first, met.get(next));
    }
    if (first === place) {
      const ring = path.splice(path.indexOf(name));
      for (const one of ring) onPath.delete(one);
      if (ring.length > 1 || refersTo.get(name).has(name)) rings.push(VALUE_NAMES.filter((one) => ring.includes(one)));
    }
    return first;
  };
  for (const name of refersTo.keys()) if (!met.has(name)) search(name);
  return rings;
}

const ringRefusals = (values) => ringsIn(values).map((ring) => (ring.length === 1
  ? refusal('refusal.design-value-itself', { value: ring[0] })
  : refusal('refusal.design-value-ring', { values: { and: ring.map(quoted) } })));

// The values that divide a length by a length, which Firefox reads as no value: each that does so
// itself, and none for naming one that does.
function ratioRefusals(values, own) {
  const divide = new Set(Object.keys(own).filter((name) => dividesByLength(values, name)));
  return [...divide].filter((name) => !readValue(own[name]).properties.some((one) => divide.has(one))).map((value) => refusal('refusal.design-value-ratio', { value }));
}

// The faults of what the design's values, each of which can be read, make together.
function togetherRefusals(values) {
  const whole = wholeDesign({ values }).values;
  const rings = ringRefusals(whole);
  return rings.length === 0 ? ratioRefusals(whole, values) : rings;
}

// The faults of a group of settings, its rule the schema's, at its path from the settings.
function settingRefusals(given, rule, at) {
  if (!isObject(given)) return [refusal('refusal.design-object', { part: ['settings', ...at].join('.') })];
  return Object.entries(given).flatMap(([key, value]) => {
    const path = [...at, key];
    const setting = path.join('.');
    if (!Object.hasOwn(rule.properties, key)) return [refusal('refusal.design-setting-unknown', { setting })];
    const own = SETTINGS.get(setting);
    if (own === undefined) return settingRefusals(value, rule.properties[key], path);
    if (own.pattern) return matches(own, value) ? [] : [refusal('refusal.design-setting-width', { setting, given: shown(value) })];
    const words = own.enum ?? [true, false];
    return words.includes(value) ? [] : [refusal('refusal.design-setting-word', { setting, given: shown(value), words: { or: words.map(quoted) } })];
  });
}

const TYPEFACES = 'assets.typefaces';
const typefaceRule = parts.assets.properties.typefaces.items;

function typefaceRefusals(given, index, files) {
  if (!isObject(given)) return [refusal('refusal.design-object', { part: `${TYPEFACES}.${index + 1}` })];
  const typeface = shown(given.family ?? index + 1);
  return [
    ...typefaceRule.required.filter((key) => !Object.hasOwn(given, key)).map((key) => refusal('refusal.design-typeface-lacks', { typeface, key })),
    ...Object.entries(given).flatMap(([key, value]) => {
      if (!Object.hasOwn(typefaceRule.properties, key)) return [refusal('refusal.design-typeface-unknown', { typeface, key })];
      const rule = ruleOf(typefaceRule.properties[key]);
      const about = { typeface, key, given: shown(value) };
      if (!matches(rule, value)) return [refusal(key === 'upright' || key === 'italic' ? 'refusal.design-typeface-font' : 'refusal.design-typeface-value', about)];
      const named = ['upright', 'italic', 'license'].includes(key);
      return named ? fileRefusals(value, files, refusal('refusal.design-typeface-missing', about)) : [];
    }),
  ];
}

function assetRefusals(assets, files) {
  return Object.entries(assets).flatMap(([key, value]) => {
    if (!Object.hasOwn(parts.assets.properties, key)) return [refusal('refusal.design-asset-unknown', { asset: key })];
    if (key === 'typefaces') {
      return Array.isArray(value) ? value.flatMap((one, index) => typefaceRefusals(one, index, files)) : [refusal('refusal.design-list', { part: TYPEFACES })];
    }
    if (!matches(ruleOf(parts.assets.properties[key]), value)) return [refusal('refusal.design-asset-path', { asset: key, given: shown(value) })];
    return fileRefusals(value, files, refusal('refusal.design-asset-missing', { asset: key, given: value }));
  });
}

/**
 * Every fault of a design.
 * @param {unknown} design The design, as its file's JSON gives it.
 * @param {Iterable<string>} [files] The files that came with it, each by its path from the design's
 *   file; none, for a design's file alone.
 * @returns {{ name: string, values: object }[]} A refusal for each, by a name of the catalogues, with
 *   the values that fill it in; none where Konzilo can take the design in. Whether the release it is
 *   made for is one Konzilo can read is not looked at here.
 */
export function checkDesign(design, files = []) {
  if (!isObject(design)) return [refusal('refusal.design-shape')];
  const came = new Set(files);
  const { konzilo, values = {}, settings = {}, assets = {} } = design;
  // What the values make together can be told only once each is read.
  const readable = isObject(values) ? Object.entries(values).flatMap(([name, value]) => valueRefusals(name, value, came)) : [refusal('refusal.design-object', { part: 'values' })];
  return keptOnce([
    ...(matches(parts.konzilo, konzilo) ? [] : [refusal('refusal.design-release')]),
    ...Object.keys(design).filter((key) => !Object.hasOwn(parts, key)).map((key) => refusal('refusal.design-part', { part: key })),
    ...(readable.length === 0 ? togetherRefusals(values) : readable),
    ...settingRefusals(settings, parts.settings, []),
    ...(isObject(assets) ? assetRefusals(assets, came) : [refusal('refusal.design-object', { part: 'assets' })]),
    ...(design.tool === undefined || isObject(design.tool) ? [] : [refusal('refusal.design-object', { part: 'tool' })]),
  ]);
}
