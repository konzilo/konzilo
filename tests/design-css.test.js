// The stylesheet a design becomes (ADR 0100): its values unchanged, byte for byte, its typefaces, and
// what its settings say in it; and the fixed stylesheet beside it, which makes a Surface of those
// values and holds none of its own.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { written } from '../scripts/surfaces-css.js';
import { SHADOWS, SURFACE_KINDS, SURFACE_ROLES, VALUE_NAMES } from '../src/design/format.js';
import { checkDesign, designCss, siteDesign, wholeDesign } from '../src/design/index.js';

const { transform } = createRequire(import.meta.url)('lightningcss');
const standard = JSON.parse(readFileSync(new URL('../src/design/default/design.json', import.meta.url), 'utf8'));
const surfaces = readFileSync(new URL('../src/design/css/surfaces.css', import.meta.url), 'utf8');

// A design of these parts, in which nothing is wrong, as its stylesheet.
function cssOf(parts, files = []) {
  const design = { konzilo: '0.45', ...parts };
  assert.deepEqual(checkDesign(design, files), []);
  return designCss(wholeDesign(design));
}
const parsed = (css) => transform({ filename: 'design.css', code: Buffer.from(css), minify: false });

test('a site draws in the default design, whole, with each of its files on disk', () => {
  const design = siteDesign('/a/site');
  assert.deepEqual(Object.keys(design.values), [...VALUE_NAMES]);
  for (const [name, value] of Object.entries(standard.values)) assert.equal(design.values[name], value, name);
  // It has no third brand colour, whose Surfaces are the primary's.
  assert.equal(design.values['--kz-brand-tertiary-text-muted-dark'], 'var(--kz-brand-text-muted-dark)');
  assert.deepEqual(design.settings, standard.settings);
  const { logo, 'logo-dark': dark, typefaces } = design.assets;
  assert.deepEqual([logo, dark], ['konzilo-default/logo.svg', 'konzilo-default/logo-dark.svg']);
  const paths = [logo, dark, ...typefaces.flatMap(({ upright, italic, license }) => [upright, italic, license].filter(Boolean))];
  assert.deepEqual(Object.keys(design.files).sort(), [...paths].sort());
  for (const file of Object.values(design.files)) assert.ok(existsSync(file), file);
});

test('a design takes what it leaves out from the default design, and a brand colour it lacks from its own primary', () => {
  const { values, settings } = wholeDesign({
    values: { '--kz-tint-background-light': 'peachpuff', '--kz-tint-secondary-text-light': 'navy' },
    settings: { header: { search: false }, footer: { upper: { cells: { b2: false } } } },
  });
  assert.equal(values['--kz-tint-background-light'], 'peachpuff');
  assert.equal(values['--kz-tint-background-dark'], standard.values['--kz-tint-background-dark']);
  // Not the default design's, which are its own second brand colour's.
  assert.equal(values['--kz-tint-secondary-background-light'], 'var(--kz-tint-background-light)');
  assert.equal(values['--kz-tint-secondary-text-light'], 'navy');
  assert.equal(values['--kz-accent-tertiary-opacity-dark'], 'var(--kz-accent-opacity-dark)');
  assert.deepEqual(settings.header, { ...standard.settings.header, search: false });
  assert.deepEqual(settings.footer.upper, { surface: 'brand', cells: { a1: true, b1: true, a2: true, b2: false } });
});

test('a design takes the default design\'s typefaces where a value names them, the formulas\' always, and its logos where it has none', () => {
  const families = (parts) => wholeDesign(parts).assets.typefaces.map(({ family, upright }) => [family, upright]);
  const own = { family: 'Own Sans', weight: '400', upright: 'own.woff2', license: 'OFL.txt' };
  const math = ['STIX Two Math', 'konzilo-default/typefaces/STIXTwoMath-Regular.woff2'];
  const mono = ['Mona Sans Mono', 'konzilo-default/typefaces/MonaSansMono-VF.woff2'];
  assert.deepEqual(families({ values: { '--kz-typeface-main': '"Own Sans", sans-serif' }, assets: { typefaces: [own] } }), [['Own Sans', 'own.woff2'], mono, math]);
  assert.deepEqual(families({ values: { '--kz-typeface-main': 'serif', '--kz-typeface-monospace': 'monospace' } }), [math]);
  assert.deepEqual(families({ assets: { typefaces: [{ ...own, family: 'Mona Sans Mono' }] } }), [['Mona Sans Mono', 'own.woff2'], ['Mona Sans', 'konzilo-default/typefaces/MonaSans-VF.woff2'], math]);
  assert.equal(wholeDesign({}).assets.logo, 'konzilo-default/logo.svg');
  const { logo, 'logo-dark': dark } = wholeDesign({ assets: { logo: 'own.svg' } }).assets;
  assert.deepEqual([logo, dark], ['own.svg', undefined]);
});

test('the stylesheet holds each value of the default design byte for byte', () => {
  const css = designCss(siteDesign('/a/site'));
  for (const [name, value] of Object.entries(standard.values)) assert.ok(css.includes(` ${name}: ${value};`), name);
  parsed(css);
});

test('the stylesheet holds a design\'s own values byte for byte, fixed colours, formulas and values over others alike', () => {
  const values = {
    '--kz-page-text-light': 'RebeccaPurple', '--kz-page-background-light': 'oklch(0.98 0.01 90)', '--kz-page-text-dark': '#FFFFFF',
    '--kz-space-band': 'clamp( 2.0rem,1rem + 4.50vw , 6rem )', '--kz-space-plate': 'calc(var(--kz-space-band) / 2)',
    '--kz-typeface-main': "'Own Sans' , sans-serif", '--kz-type-body-features': '"tnum" on /* figures\n   alike */',
    '--kz-page-fill-light': 'url("images/grain.svg") repeat, linear-gradient(#ffffff,#fff)',
  };
  const css = cssOf({ values }, ['images/grain.svg']);
  for (const [name, value] of Object.entries(values)) assert.ok(css.includes(`\n  ${name}: ${value};\n`), name);
  parsed(css);
});

test('a text style\'s features come from the window its setting names', () => {
  const css = cssOf({ values: { '--kz-type-lead-features': '"ss01"', '--kz-type-body-features': '"tnum"' }, settings: { type: { lead: { 'features-from': '48rem' }, body: { 'features-from': '0' } } } });
  assert.ok(css.includes('\n  --kz-type-lead-features: normal;\n'));
  assert.ok(css.includes('@media (min-width: 48rem) {\n  :root { --kz-type-lead-features: "ss01"; }\n}'));
  assert.ok(css.includes('\n  --kz-type-body-features: "tnum";\n'));
  // The default design's own, for a style the design says nothing of.
  assert.ok(css.includes('@media (min-width: 34rem) {\n  :root { --kz-type-heading-4-features: "ss05", "ss07"; }\n}'));
});

test('a setting CSS reads is written as a property', () => {
  const settings = (given) => cssOf({ settings: given });
  const standardCss = settings({});
  for (const line of ['--kz-tabs-rule-place: above;', '--kz-page-band-line: false;', '--kz-section-picture-side: start;', '--kz-logos-colors: one;', '--kz-text-heading-1: var(--kz-text);', '--kz-frame-color: var(--kz-text);']) assert.ok(standardCss.includes(line), line);
  const other = settings({ tabs: { 'rule-place': 'below' }, page: { 'band-line': true }, section: { 'picture-side': 'corners' }, logos: { colors: 'own' }, type: { 'heading-1': { color: 'accent' } }, frame: { color: 'border' } });
  for (const line of ['--kz-tabs-rule-place: below;', '--kz-page-band-line: true;', '--kz-section-picture-side: corners;', '--kz-logos-colors: own;', '--kz-text-heading-1: var(--kz-accent);', '--kz-frame-color: var(--kz-border);']) assert.ok(other.includes(line), line);
});

test('a reading area has two columns from the window that has room for them', () => {
  assert.ok(designCss(siteDesign('/a/site')).includes('@media screen and (width >= 66.5775rem) {\n  :root { --kz-reading-columns: 2; }\n}'));
  const narrow = cssOf({ values: { '--kz-layout-wide': '40rem' } });
  assert.ok(narrow.includes('--kz-reading-columns: 1;'));
  assert.ok(!narrow.includes('--kz-reading-columns: 2;'));
});

test('each typeface has its rules, its files named by their paths beside the stylesheet', () => {
  const css = designCss(siteDesign('/a/site'));
  assert.ok(css.includes('@font-face { font-family: "Mona Sans"; src: url("typefaces/MonaSans-VF.woff2") format("woff2"); font-weight: 200 900; font-stretch: 75% 125%; font-style: normal; font-display: swap; }'));
  assert.ok(css.includes('@font-face { font-family: "Mona Sans"; src: url("typefaces/MonaSans-Italic-VF.woff2") format("woff2"); font-weight: 200 900; font-stretch: 75% 125%; font-style: italic; font-display: swap; }'));
  assert.ok(css.includes('@font-face { font-family: "STIX Two Math"; src: url("typefaces/STIXTwoMath-Regular.woff2") format("woff2"); font-weight: 400; font-style: normal; font-display: swap; }'));
  assert.equal(css.match(/@font-face/g).length, 4);
  const slanted = cssOf({ assets: { typefaces: [{ family: 'Own Flex', weight: '100 1000', slant: '0deg 10deg', upright: 'own.woff2', license: 'OFL.txt' }] } }, ['own.woff2', 'OFL.txt']);
  assert.ok(slanted.includes('@font-face { font-family: "Own Flex"; src: url("own.woff2") format("woff2"); font-weight: 100 1000; font-style: oblique 0deg 10deg; font-display: swap; }'));
});

test('the fixed stylesheet makes every kind of Surface of the design\'s values, and holds no colour or shadow of its own', () => {
  const named = new Set([...surfaces.matchAll(/var\((--kz-[a-z0-9-]+)/g)].map(([, name]) => name));
  const isSurfaces = (name) => SURFACE_KINDS.some((kind) => [...SURFACE_ROLES, 'opacity'].some((role) => name === `--kz-${kind}-${role}-light` || name === `--kz-${kind}-${role}-dark`));
  assert.deepEqual(VALUE_NAMES.filter(isSurfaces).filter((name) => !named.has(name)), []);
  for (const shadow of SHADOWS) for (const ground of ['light', 'dark']) assert.ok(named.has(`--kz-shadow-${shadow}-${ground}`), `${shadow} on a ${ground} ground`);
  assert.doesNotMatch(surfaces, /#[0-9a-f]{3,8}\b|\brgb\((?!from var|0 0 0 \/)|\boklch\(|\d+px/i);
  parsed(surfaces);
});

test('every property the two stylesheets are written over is a value or one they declare, and every name is Konzilo\'s', () => {
  const css = `${designCss(siteDesign('/a/site'))}\n${surfaces}`;
  const declared = new Set([...css.matchAll(/(?<![\w(-])(--[\w-]+)\s*:/g)].map(([, name]) => name));
  // What a component says of itself, or a picture's of its place, with what holds where it does not.
  const given = new Set(['--kz-picture-image', '--kz-scrim-fade-direction', '--kz-scrim-fade-length', '--kz-header-height', '--kz-header-clear']);
  for (const [, name] of css.matchAll(/(?:var|style)\((--[\w-]+)/g)) assert.ok(declared.has(name) || given.has(name), name);
  for (const name of declared) assert.match(name, /^--kz-/);
  for (const [, name] of css.replace(/url\([^)]*\)|\/\*[^]*?\*\//g, '').matchAll(/\[(data-[\w-]+)/g)) assert.match(name, /^data-konzilo-/);
});

test('the fixed stylesheet ranks above the values, whichever is loaded first', () => {
  const statement = '@layer kz-design.values, kz-design.surfaces;';
  assert.ok(surfaces.includes(statement));
  assert.ok(designCss(siteDesign('/a/site')).includes(statement));
});

test('the fixed stylesheet is as its script writes it from the format', () => {
  assert.equal(surfaces, written(), 'run node scripts/surfaces-css.js');
});

test('a value told by the mode or the ground is the design\'s own to the letter, so that a style query for none finds it', () => {
  const own = cssOf({ settings: { frame: { color: 'own' } } }).split('\n').filter((line) => line.startsWith('  --kz-frame-'));
  const lines = [...surfaces.split('\n').filter((line) => /^ *--kz-/.test(line)), ...own];
  assert.ok(lines.some((line) => line.startsWith('  --kz-shadow-box: var(--kz-on-light, ')));
  // A space between two switches would stay in the value, or in a switch that is off and so in the value it tells.
  for (const line of lines) assert.doesNotMatch(line, /: var\(.*\)\s+var\(/);
});
