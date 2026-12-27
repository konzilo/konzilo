// Every refusal the catalogues have words for of a design (ADR 0100): each has a case here, which
// makes it be given, by its name and values, and holds its words in each interface language. None
// comes from the intake's reading of a post, whose refusals intake-refusals.test.js holds alike, and
// one from its reading of the design's folder. A refusal of a design the catalogues gain needs its
// case here.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';

import { CATALOGUES } from '../src/catalogues.js';
import { checkDesign } from '../src/design/check.js';
import { readerApart } from '../src/design/read-apart.js';
import { checkedDesign, readDesign } from '../src/design/read.js';
import { designStore } from '../src/design/store.js';
import { MOST_FILES, zipFiles } from '../src/design/zip.js';
import { designIn } from '../src/intake/design.js';
import { reasonIn } from '../src/refusals.js';
import { sourceForgejo } from './lib/source-forgejo.js';

const VALUE = '--kz-page-text-light';
const MARK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>\n';
const FACE = { family: 'Quay', weight: '400', upright: 'quay.woff2', license: 'OFL.txt' };

// A design's own file, checked.
const checked = (parts, files = []) => async () => checkDesign({ konzilo: '0.45', ...parts }, files);
const value = (text) => checked({ values: { [VALUE]: text } });
const face = (own, files = ['quay.woff2', 'OFL.txt']) => checked({ assets: { typefaces: [{ ...FACE, ...own }] } }, files);

// A design as it comes, `parts` its file's and `files` those beside it.
const text = (parts) => JSON.stringify({ konzilo: '0.45', ...parts });
const read = (bytes) => async () => (await readDesign(Buffer.from(bytes), { runs: '0.45' })).refusals;
const brought = (parts, files) => async () => (await checkedDesign(Buffer.from(text(parts)), new Map(Object.entries(files).map(([name, content]) => [name, Buffer.from(content)])), { runs: '0.45' })).refusals;

// A zip of `files`, one of its bytes set, `at` from its last entry in the zip's own list of them, or
// from its end.
const zip = (...files) => zipFiles(files.map(([name, content = '']) => ({ name, content })));
function altered(bytes, at, ...set) {
  const from = bytes.lastIndexOf(Buffer.from('PK\x01\x02', 'latin1')) + at;
  set.forEach((byte, index) => bytes.writeUInt8(byte, from + index));
  return bytes;
}

// A site's design in its source, and what is asked of it.
const site = (files, ask, options = {}) => async () => {
  const forgejo = sourceForgejo(files);
  const store = designStore({ forgejo: 'http://forgejo', repository: 'harbour/source', token: 'secret', runs: '0.45', known: forgejo.known(), get: forgejo.get, pause: async () => {}, ...options });
  return (await ask(store, forgejo)).refusals;
};
// A design's folder as somebody pushed it to the source, its files of these sizes, in bytes.
const pushed = (sizes) => async () => {
  const checkout = mkdtempSync(join(tmpdir(), `konzilo-design-folder-${process.pid}-`));
  try {
    mkdirSync(join(checkout, 'design'));
    for (const [name, size] of Object.entries(sizes)) {
      writeFileSync(join(checkout, 'design', name), '');
      truncateSync(join(checkout, 'design', name), size);
    }
    return (await designIn(checkout)).refusals;
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
};
const withLogo = () => zip(['design.json', text({ assets: { logo: 'mark.svg' } })], ['mark.svg', MARK]);
// A drawing with a style for each of its many parts, which its optimiser takes a while to compare.
const intricate = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><style>${Array.from({ length: 20_000 }, (_, at) => `.a${at}{fill:red}`).join('')}</style>${Array.from({ length: 20_000 }, (_, at) => `<path class="a${at}" d="M0 0L${at} 1L2 ${at}z"/>`).join('')}</svg>`;

// A picture of a few kilobytes that opens to 51 million pixels.
const vast = await sharp({ create: { width: 8500, height: 6000, channels: 3, background: '#7a8b9c' } }).png().toBuffer();
const unknown = (count) => read(text({ values: Object.fromEntries(Array.from({ length: count }, (_, at) => [`--kz-nothing-${at}`, 'red'])) }));

// Each refusal by the words' key in its area: what makes it, and the values it carries.
const cases = {
  'design-shape': [read('no design'), {}],
  'design-json': [read('{\n"konzilo" 1}'), { line: 2 }],
  'design-release': [checked({ konzilo: '0.45.1' }), {}],
  'design-large': [read(text({ tool: { kept: 'a'.repeat(5_000_000) } })), { most: 5 }],
  'design-heavy': [async () => (await readerApart({ within: 1_000 }).readDesign(zip(['design.json', text({ assets: { logo: 'mark.svg' } })], ['mark.svg', intricate]), { runs: '0.45' })).refusals, {}],
  'design-more': [unknown(250), { more: { number: 50 } }],
  'design-more-one': [unknown(201), {}],
  'design-newer': [read(text({ konzilo: '0.46' })), { needs: '0.46', runs: '0.45' }],
  'design-part': [checked({ colours: {} }), { part: 'colours' }],
  'design-object': [checked({ values: [] }), { part: 'values' }],
  'design-list': [checked({ assets: { typefaces: {} } }), { part: 'assets.typefaces' }],
  'design-value-unknown': [checked({ values: { '--kz-nothing': 'red' } }), { value: '--kz-nothing' }],
  'design-value-text': [value(12), { value: VALUE }],
  'design-value-empty': [value(''), { value: VALUE }],
  'design-value-mark': [value('red; } body { display: none'), { value: VALUE, mark: ';' }],
  'design-value-bracket': [value('rgb(0 0 0'), { value: VALUE }],
  'design-value-string': [value('"red'), { value: VALUE }],
  'design-value-comment': [value('red /*'), { value: VALUE }],
  'design-value-backslash': [value('red\\'), { value: VALUE }],
  'design-value-long': [value(`"${'a'.repeat(10_000)}"`), { value: VALUE, most: { number: 10_000 } }],
  'design-value-deep': [value(`${'('.repeat(101)}1px${')'.repeat(101)}`), { value: VALUE, most: { number: 100 } }],
  'design-value-unreadable': [value('url(a b)'), { value: VALUE, given: 'url(a b)' }],
  'design-value-reference': [value('var(--kz-nothing)'), { value: VALUE, property: '--kz-nothing' }],
  'design-value-address': [value('url(a.png)'), { value: VALUE, address: 'a.png' }],
  'design-value-path': [value('url("http:/example.com/a.png")'), { value: VALUE, address: 'http:/example.com/a.png' }],
  'design-value-itself': [value(`var(${VALUE})`), { value: VALUE }],
  'design-value-ring': [checked({ values: { [VALUE]: 'var(--kz-page-border-light)', '--kz-page-border-light': `var(${VALUE})` } }), null],
  'design-value-ratio': [checked({ values: { '--kz-space-band': 'calc(1rem * (100vw / 10rem))' } }), { value: '--kz-space-band' }],
  'design-setting-unknown': [checked({ settings: { header: { colour: 'red' } } }), { setting: 'header.colour' }],
  'design-setting-word': [checked({ settings: { tabs: { 'rule-place': 'beside' } } }), null],
  'design-setting-width': [checked({ settings: { type: { lead: { 'features-from': 'wide' } } } }), { setting: 'type.lead.features-from', given: 'wide' }],
  'design-asset-unknown': [checked({ assets: { photo: 'a.png' } }), { asset: 'photo' }],
  'design-asset-path': [checked({ assets: { logo: '../a.png' } }), { asset: 'logo', given: '../a.png' }],
  'design-asset-missing': [checked({ assets: { logo: 'a.png' } }), { asset: 'logo', given: 'a.png' }],
  'design-folder': [checked({ assets: { logo: 'konzilo-default/a.png' } }, ['konzilo-default/a.png']), { folder: 'konzilo-default' }],
  'design-kept': [checked({ assets: { logo: 'saved.json/a.png' } }, ['saved.json/a.png']), { file: 'saved.json/a.png' }],
  'design-path-long': [checked({ assets: { logo: `${'a'.repeat(200)}.png` } }), { file: `${'a'.repeat(200)}…`, most: 200 }],
  'design-typeface-lacks': [checked({ assets: { typefaces: [{ family: 'Quay', weight: '400', upright: 'quay.woff2' }] } }, ['quay.woff2']), { typeface: 'Quay', key: 'license' }],
  'design-typeface-unknown': [face({ source: 'x' }), { typeface: 'Quay', key: 'source' }],
  'design-typeface-value': [face({ weight: 'bold' }), { typeface: 'Quay', key: 'weight', given: 'bold' }],
  'design-typeface-font': [face({ upright: 'quay.ttf' }), { typeface: 'Quay', key: 'upright', given: 'quay.ttf' }],
  'design-typeface-missing': [face({}, ['OFL.txt']), { typeface: 'Quay', key: 'upright', given: 'quay.woff2' }],
  'design-image': [brought({ assets: { logo: 'a.svg' } }, { 'a.svg': 'no picture' }), null],
  'design-picture': [brought({ values: { [VALUE]: 'url(a.html)' } }, { 'a.html': MARK }), { file: 'a.html' }],
  'design-pixels': [brought({ assets: { logo: 'a.png' } }, { 'a.png': vast }), { file: 'a.png', pixels: { number: 51 }, most: 50 }],
  'design-drawing': [brought({ values: { [VALUE]: 'url(a.svg)' } }, { 'a.svg': MARK.replace('>', `><!--${'a'.repeat(2_000_000)}-->`) }), { file: 'a.svg', most: 2 }],
  'design-font': [brought({ assets: { typefaces: [FACE] } }, { 'quay.woff2': 'no font', 'OFL.txt': 'OFL' }), { file: 'quay.woff2' }],
  'design-license': [brought({ assets: { typefaces: [{ ...FACE, license: 'OFL.html' }] } }, { 'quay.woff2': 'no font', 'OFL.html': 'OFL' }), { file: 'OFL.html' }],
  'design-zip-damaged': [read(withLogo().subarray(0, 100)), {}],
  'design-zip-locked': [read(altered(zip(['design.json', '{}']), 8, 1)), {}],
  'design-zip-packing': [read(altered(zip(['design.json', '{}']), 10, 14)), { file: 'design.json' }],
  'design-zip-outside': [read(zip(['../design.json', '{}'])), { file: '../design.json' }],
  'design-zip-link': [read(altered(zip(['design.json', '{}']), 40, 0xff, 0xa1)), { file: 'design.json' }],
  'design-zip-twice': [read(zip(['design.json', '{}'], ['design.json', '{}'])), { file: 'design.json' }],
  'design-zip-many': [read(zip(...Array.from({ length: MOST_FILES + 1 }, (_, index) => [`${index}.txt`]))), { most: MOST_FILES }],
  'design-folder-large': [pushed({ 'design.json': 1, 'film.bin': 100_000_000 }), { folder: 'design', most: 100 }],
  'design-zip-large': [async () => read(zip(['a.txt', Buffer.alloc(50_000_001)]))(), { most: 50 }],
  'design-zip-none': [read(zip(['mark.svg', MARK])), { file: 'design.json' }],
  'design-zip-several': [read(zip(['a/design.json', '{}'], ['b/design.json', '{}'])), null],
  'design-settings': [site({ 'settings.json': '{' }, (store) => store.importDesign(withLogo())), {}],
  'design-purge': [site({}, (store) => store.importDesign(withLogo()), { paused: () => true }), {}],
  'design-held': [site({}, (store) => store.importDesign(withLogo()), { held: () => true }), {}],
  'design-settings-held': [site({}, (store, forgejo) => {
    forgejo.push({ 'settings.json': '{}' }, { login: 'ebba' });
    return store.importDesign(withLogo());
  }), {}],
  'design-first': [site({ 'settings.json': '{}' }, (store) => store.previousDesign()), {}],
  'design-moved': [site({ 'design/design.json': text({}) }, (store) => store.previousDesign({ from: 'another' })), {}],
};

const PLACEHOLDER = /\\\{\w+\\\}/g;
const asPattern = (words) => new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(PLACEHOLDER, '[\\s\\S]*')}$`);

test('every refusal of a design in the catalogues has its case, and every case its words in each language', () => {
  const covered = Object.keys(cases).map((key) => `refusal.${key}`).sort();
  for (const catalogue of Object.values(CATALOGUES)) assert.deepEqual(Object.keys(catalogue).filter((name) => name.startsWith('refusal.design-')).sort(), covered);
});

for (const [key, [make, values]] of Object.entries(cases)) {
  const name = `refusal.${key}`;
  test(`${key}: ${(CATALOGUES.en[name] ?? '').slice(0, 70)}`, async () => {
    const given = await make();
    const found = given.find((one) => one.name === name);
    assert.ok(found, `not among ${JSON.stringify(given)}`);
    if (values !== null) assert.deepEqual(found.values, values);
    assert.deepEqual(JSON.parse(JSON.stringify(found)), found, 'it travels as JSON');
    for (const [language, catalogue] of Object.entries(CATALOGUES)) {
      const words = reasonIn(language, found);
      assert.match(words, asPattern(catalogue[name]));
      assert.doesNotMatch(words, /undefined|\[object|\{\w+\}/, 'every value it needs is there');
    }
  });
}

test('gives no refusal of a design by a name the catalogues lack', () => {
  const code = ['check', 'read', 'read-apart', 'store', 'zip'].map((module) => readFileSync(new URL(`../src/design/${module}.js`, import.meta.url), 'utf8')).join('\n');
  assert.deepEqual([...new Set([...code.matchAll(/'(refusal\.[a-z-]+)'/g)].map(([, name]) => name))].filter((name) => CATALOGUES.en[name] === undefined), []);
});
