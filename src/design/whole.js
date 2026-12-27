// A design whole: what it leaves out filled in from Konzilo's default design (ADR 0100), so that
// whatever draws a site finds every value and every setting there is.

import standard from './default/design.json' with { type: 'json' };
import { VALUE_NAMES } from './format.js';

// Konzilo's default design, as its file has it.
export { standard as DEFAULT_DESIGN };

// The typeface of formulas, which every design has, named or not.
const FORMULAS = 'STIX Two Math';

// The default design's files stand below this folder among the files of a design that takes some of
// them. The check refuses a design whose own files stand there (check.js), so that no two have the
// same path.
export const FILLED_IN = 'konzilo-default/';

// A colour of a second or third brand colour, `--kz-tint-secondary-…`, and what comes round the rank.
const RANKED = /^(--kz-(?:tint|brand|accent))-(?:secondary|tertiary)(-.+)$/;

// Every value there is, a missing one the default design's; but a missing one of a second or third
// brand colour is the design's own of the primary, since the default design's would give a design in
// one colour another's.
function wholeValues(values = {}) {
  return Object.fromEntries(VALUE_NAMES.map((name) => {
    if (Object.hasOwn(values, name)) return [name, values[name]];
    const ranked = RANKED.exec(name);
    return [name, ranked === null ? standard.values[name] : `var(${ranked[1]}${ranked[2]})`];
  }));
}

const isGroup = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const wholeSettings = (settings, all) => Object.fromEntries(Object.entries(all).map(([key, given]) => {
  const own = settings?.[key];
  return [key, isGroup(given) ? wholeSettings(own, given) : own ?? given];
}));

// A path of the default design's in a design that fills it in.
const filledIn = (path) => `${FILLED_IN}${path}`;
const FILES_OF_A_TYPEFACE = ['upright', 'italic', 'license'];
const filledInTypeface = (typeface) => ({ ...typeface, ...Object.fromEntries(FILES_OF_A_TYPEFACE.filter((key) => typeface[key] !== undefined).map((key) => [key, filledIn(typeface[key])])) });

// The families a value of font-family names, in small letters, as a browser compares them.
const familiesIn = (stack) => stack.split(',').map((one) => one.trim().replace(/^(["'])(.*)\1$/s, '$2').toLowerCase());

// The default design's logos, below that folder in the default design itself too: a site that has it as
// a design of its own, from an export, has no logo in it, and is drawn alike.
const LOGOS = { logo: filledIn(standard.assets.logo), 'logo-dark': filledIn(standard.assets['logo-dark']) };

// The design's own assets, with the default design's typefaces that a value names or a formula takes
// and the design does not bring, and the default design's logos where it has none.
function wholeAssets(assets = {}, values) {
  const named = new Set(Object.entries(values).filter(([name]) => name.startsWith('--kz-typeface-')).flatMap(([, stack]) => familiesIn(stack)));
  const own = assets.typefaces ?? [];
  const brought = new Set(own.map(({ family }) => family.toLowerCase()));
  const taken = standard.assets.typefaces.filter(({ family }) => !brought.has(family.toLowerCase()) && (family === FORMULAS || named.has(family.toLowerCase())));
  const logos = assets.logo === undefined && assets['logo-dark'] === undefined ? LOGOS : {};
  return { ...assets, ...logos, typefaces: [...own, ...taken.map(filledInTypeface)] };
}

/**
 * A design whole.
 * @param {{ values?: object, settings?: object, assets?: object }} design A design in which
 *   checkDesign() finds no fault.
 * @returns {{ values: object, settings: object, assets: object }} Every value and every setting there
 *   is, each the design's own where it has one, and its assets, those of the default design's it takes
 *   named by their paths below `konzilo-default/`. The default design's own file is whole already but
 *   for a third brand colour, and its logos are named there as in any design.
 */
export function wholeDesign(design) {
  const values = wholeValues(design.values);
  return {
    values,
    settings: wholeSettings(design.settings, standard.settings),
    assets: design === standard ? { ...standard.assets, ...LOGOS } : wholeAssets(design.assets, values),
  };
}
