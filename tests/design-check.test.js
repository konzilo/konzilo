// The check of a design before Konzilo takes it in (ADR 0100): each fault is a refusal by a name of
// the catalogues with its values, `{ name, values }`, so that a command and the editor say the same
// in either language, and none is found in Konzilo's own default design.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CATALOGUES } from '../src/catalogues.js';
import { checkDesign } from '../src/design/check.js';
import { wordsIn } from '../src/refusals.js';

const folder = fileURLToPath(new URL('../src/design/default/', import.meta.url));
const standard = () => JSON.parse(readFileSync(`${folder}design.json`, 'utf8'));
const standardFiles = readdirSync(folder, { recursive: true });

// A design of these parts alone, checked, each refusal in British English.
const refusals = (parts, files) => checkDesign({ konzilo: '0.45', ...parts }, files).map((refusal) => wordsIn('en', refusal));
const names = (parts, files) => checkDesign({ konzilo: '0.45', ...parts }, files).map(({ name }) => name);

test('finds no fault in the default design, nor in a design that changes one thing or nothing', () => {
  assert.deepEqual(checkDesign(standard(), standardFiles), []);
  assert.deepEqual(refusals({}), []);
  assert.deepEqual(refusals({ values: { '--kz-page-text-light': 'black' } }), []);
  assert.deepEqual(refusals({ values: { '--kz-typeface-heading': 'Georgia, serif', '--kz-space-band': 'calc(2 * var(--kz-space-plate))' }, settings: { header: { search: false } } }), []);
  assert.deepEqual(refusals({ $schema: 'schema.json', tool: { anything: [1, null] } }), []);
});

test('refuses what is no design, naming the part', () => {
  for (const given of [null, [], 'design', 1]) assert.deepEqual(checkDesign(given).map(({ name }) => name), ['refusal.design-shape'], JSON.stringify(given));
  assert.deepEqual(refusals({ values: [], settings: 'dark', assets: null, tool: 1 }), [
    'the design’s ‘values’ must be a JSON object; write it between { and }',
    'the design’s ‘settings’ must be a JSON object; write it between { and }',
    'the design’s ‘assets’ must be a JSON object; write it between { and }',
    'the design’s ‘tool’ must be a JSON object; write it between { and }',
  ]);
  assert.deepEqual(refusals({ colours: {} }), ['a design has no part ‘colours’; take it out, or keep it under ‘tool’, which Konzilo does not read']);
});

test('refuses a design that does not say which Konzilo it is made for', () => {
  assert.deepEqual(checkDesign({}).map(({ name }) => name), ['refusal.design-release']);
  for (const konzilo of ['0', '0.45.0', '1.2', 'v1', '01', 0.45, '']) assert.deepEqual(checkDesign({ konzilo }).map(({ name }) => name), ['refusal.design-release'], JSON.stringify(konzilo));
  for (const konzilo of ['0.45', '1', '12']) assert.deepEqual(checkDesign({ konzilo }), [], konzilo);
});

test('refuses a value Konzilo does not have, and one that is no single CSS value, naming it', () => {
  assert.deepEqual(refusals({ values: { '--kz-nothing': 'red', '--kz-background': 'red' } }), [
    'Konzilo has no value ‘--kz-nothing’; correct its name, or take it out',
    'Konzilo has no value ‘--kz-background’; correct its name, or take it out',
  ]);
  const value = (text) => refusals({ values: { '--kz-page-text-light': text } });
  assert.deepEqual(value('red; } body { display: none'), ['the value ‘--kz-page-text-light’ holds ‘;’, which could end it or the rule it stands in; write one CSS value, and nothing after it']);
  assert.deepEqual(value('rgb(0 0 0'), ['the value ‘--kz-page-text-light’ leaves a bracket open; close it']);
  assert.deepEqual(value('"black'), ['the value ‘--kz-page-text-light’ leaves a quotation mark open; close it']);
  assert.deepEqual(value('black /*'), ['the value ‘--kz-page-text-light’ leaves a comment open; close it']);
  assert.deepEqual(value('black\\'), ['the value ‘--kz-page-text-light’ ends in a backslash; take it out']);
  assert.deepEqual(value('url(a b)'), ['no browser can read the value ‘--kz-page-text-light’, ‘url(a b)’; write one CSS value']);
  for (const empty of ['', ' ', 'initial']) assert.deepEqual(value(empty), ['the value ‘--kz-page-text-light’ is empty; write one CSS value, or take it out, for the default design’s']);
  for (const other of [12, null, true, ['red']]) assert.deepEqual(value(other), ['the value ‘--kz-page-text-light’ must be a text; write it between quotation marks'], JSON.stringify(other));
});

test('refuses a value over a property that is no value of a design\'s', () => {
  assert.deepEqual(refusals({ values: { '--kz-page-text-light': 'var(--ink, black)' } }), ['the value ‘--kz-page-text-light’ is written over ‘--ink’, which is no value of a design; name one that is']);
  // What the core makes of the values is none, since it differs from one Surface to the next.
  assert.deepEqual(names({ values: { '--kz-page-fill-light': 'var(--kz-background)' } }), ['refusal.design-value-reference']);
});

test('refuses values that lead round to themselves, once for each ring, those the default design fills in among them', () => {
  assert.deepEqual(refusals({ values: { '--kz-page-text-light': 'var(--kz-page-text-light)' } }), ['the value ‘--kz-page-text-light’ is written over itself, so it has none; write it without']);
  assert.deepEqual(refusals({ values: { '--kz-layout-wide': 'calc(2 * var(--kz-layout-narrow))', '--kz-layout-narrow': 'min(60rem, var(--kz-layout-aside-min))', '--kz-layout-aside-min': 'var(--kz-layout-wide)', '--kz-space-band': 'var(--kz-layout-wide)' } }), [
    'the values ‘--kz-layout-wide’, ‘--kz-layout-narrow’ and ‘--kz-layout-aside-min’ are written over one another in a ring, so none has a value; write one of them without the others',
  ]);
  // The default design's headings take the body text's typefaces.
  assert.deepEqual(refusals({ values: { '--kz-typeface-main': 'var(--kz-typeface-heading)' } }), [
    'the values ‘--kz-typeface-main’ and ‘--kz-typeface-heading’ are written over one another in a ring, so none has a value; write one of them without the others',
  ]);
  assert.deepEqual(refusals({ values: { '--kz-tint-secondary-text-light': 'var(--kz-tint-text-light)', '--kz-tint-text-light': 'var(--kz-tint-tertiary-text-light)' } }), [
    'the values ‘--kz-tint-text-light’ and ‘--kz-tint-tertiary-text-light’ are written over one another in a ring, so none has a value; write one of them without the others',
  ]);
});

test('refuses an address that is no file of the design\'s, and takes one that is', () => {
  const fill = (text, files) => refusals({ values: { '--kz-page-fill-light': text } }, files);
  assert.deepEqual(fill('url("images/grain.svg") repeat, #fff', ['design.json', 'images/grain.svg']), []);
  for (const address of ['https://elsewhere.example/grain.svg', '//elsewhere.example/a', '/grain.svg', '../grain.svg', 'grain.svg?v=2', 'data:image/svg+xml,x', '#grain', 'images/other.svg']) {
    assert.deepEqual(fill(`url("${address}")`, ['design.json', 'images/grain.svg']), [`the value ‘--kz-page-fill-light’ leads to ‘${address}’, which is no file that came with the design; put the file beside the design, and name it by its path from there`], address);
  }
});

test('refuses a setting Konzilo does not have, and a word it does not know, naming those it does', () => {
  assert.deepEqual(refusals({ settings: { header: { language: true }, sidebar: {} } }), [
    'Konzilo has no setting ‘header.language’; correct its name, or take it out',
    'Konzilo has no setting ‘sidebar’; correct its name, or take it out',
  ]);
  assert.deepEqual(refusals({ settings: { header: { arrangement: 'D' } } }), ['the setting ‘header.arrangement’ cannot be ‘D’; choose ‘A’, ‘B’ or ‘C’']);
  assert.deepEqual(refusals({ settings: { header: { search: 'yes' } } }), ['the setting ‘header.search’ cannot be ‘yes’; choose ‘true’ or ‘false’']);
  assert.deepEqual(refusals({ settings: { footer: { upper: { cells: { a1: null } } } } }), ['the setting ‘footer.upper.cells.a1’ cannot be ‘null’; choose ‘true’ or ‘false’']);
  assert.deepEqual(refusals({ settings: { type: { lead: { 'features-from': '1003' } } } }), ['the setting ‘type.lead.features-from’ cannot be ‘1003’; write a width in rem, em or px, such as 48rem, or 0 for every window']);
  assert.deepEqual(refusals({ settings: { header: 'A' } }), ['the design’s ‘settings.header’ must be a JSON object; write it between { and }']);
});

test('refuses an asset that is not there, or not named by a path within the design', () => {
  assert.deepEqual(refusals({ assets: { logo: 'logo.svg' } }, ['logo.svg']), []);
  assert.deepEqual(refusals({ assets: { logo: 'logo.svg' } }), ['the design names the file ‘logo.svg’ as its ‘logo’, but it did not come with it; put it beside the design']);
  for (const logo of ['../logo.svg', '/logo.svg', 'a/../logo.svg', 'https://elsewhere.example/logo.svg', 'logo.gif', '.logo.svg', 'a\\logo.svg', 'data:image/png;base64,x', '', 3]) {
    assert.deepEqual(names({ assets: { logo } }, [String(logo)]), ['refusal.design-asset-path'], String(logo));
  }
  assert.deepEqual(refusals({ assets: { logo: 'logo.gif' } }), ['the design’s ‘logo’ cannot be ‘logo.gif’; name an SVG, PNG, JPEG or WebP file by its path from the design, with a to z, digits, hyphens, underscores and full stops alone in its names']);
  assert.deepEqual(refusals({ assets: { favicon: 'icon.svg' } }, ['icon.svg']), ['a design has no asset ‘favicon’; correct its name, or take it out']);
});

test('refuses a typeface without its files, its family or its licence', () => {
  const face = { family: 'Own Sans', weight: '400', upright: 'own.woff2', license: 'OFL.txt' };
  const typefaces = (...given) => refusals({ assets: { typefaces: given } }, ['own.woff2', 'OFL.txt']);
  assert.deepEqual(typefaces(face, { ...face, weight: '200 900', stretch: '75% 125%', slant: '0deg 10deg', italic: 'own.woff2' }), []);
  const { license, ...unlicensed } = face;
  assert.deepEqual(typefaces(unlicensed), ['the typeface ‘Own Sans’ lacks its ‘license’; give it']);
  assert.deepEqual(typefaces({ ...face, upright: 'own.ttf' }), ['the typeface ‘Own Sans’ cannot have ‘own.ttf’ as its ‘upright’; name a WOFF2 file by its path from the design, with a to z, digits, hyphens, underscores and full stops alone in its names']);
  assert.deepEqual(typefaces({ ...face, italic: 'italic.woff2' }), ['the design names the file ‘italic.woff2’ as the ‘italic’ of ‘Own Sans’, but it did not come with it; put it beside the design']);
  assert.deepEqual(typefaces({ ...face, weight: 'bold' }), ['the typeface ‘Own Sans’ cannot have ‘bold’ as its ‘weight’; correct it']);
  assert.deepEqual(typefaces({ ...face, family: 'Own "Sans' }), ['the typeface ‘Own "Sans’ cannot have ‘Own "Sans’ as its ‘family’; correct it']);
  assert.deepEqual(typefaces({ ...face, source: 'x' }), ['the typeface ‘Own Sans’ has no ‘source’; take it out']);
  assert.deepEqual(typefaces('own.woff2'), ['the design’s ‘assets.typefaces.1’ must be a JSON object; write it between { and }']);
  assert.deepEqual(refusals({ assets: { typefaces: {} } }), ['the design’s ‘assets.typefaces’ must be a JSON list; write it between [ and ]']);
});

test('names every fault of a design at once', () => {
  assert.deepEqual(checkDesign({ konzilo: 'x', values: { '--kz-a': 'red', '--kz-page-text-light': 'a;b' }, settings: { tabs: { 'rule-place': 'beside' } }, assets: { icon: 'icon.svg' } }).map(({ name }) => name), [
    'refusal.design-release', 'refusal.design-value-unknown', 'refusal.design-value-mark', 'refusal.design-setting-word', 'refusal.design-asset-missing',
  ]);
});

test('every refusal the check gives has its text in each language, and every text of a design\'s is one it gives', () => {
  const code = readFileSync(new URL('../src/design/check.js', import.meta.url), 'utf8');
  const given = new Set([...code.matchAll(/'(refusal\.design-[a-z-]+)'/g)].map(([, name]) => name));
  for (const catalogue of Object.values(CATALOGUES)) assert.deepEqual(Object.keys(catalogue).filter((name) => name.startsWith('refusal.design-')).sort(), [...given].sort());
});
