// A design as it comes from outside, a zip or a design's file alone, read and checked whole before
// Konzilo keeps any of it (ADR 0100): the release it is made for, each value and setting, and each
// file it names, by what the file is and not what it is called.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import sharp from 'sharp';

import { readDesign } from '../src/design/read.js';
import { zipFiles } from '../src/design/zip.js';
import { wordsIn } from '../src/refusals.js';
import { working } from './lib/worked.js';

const RUNS = '0.45';
const FONT = readFileSync(new URL('../src/design/default/typefaces/MonaSansMono-VF.woff2', import.meta.url));
const MARK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>\n';
const raster = (width, height, format = 'png') => sharp({ create: { width, height, channels: 3, background: '#0f5c4d' } })[format]().toBuffer();

const json = (parts = {}) => JSON.stringify({ konzilo: RUNS, ...parts });
const zip = (parts, files = {}, folder = '') => zipFiles([
  { name: `${folder}design.json`, content: json(parts) },
  ...Object.entries(files).map(([name, content]) => ({ name: `${folder}${name}`, content })),
]);
const read = (bytes, options = {}) => readDesign(Buffer.from(bytes), { runs: RUNS, ...options });
const refusals = async (bytes, options) => (await read(bytes, options)).refusals.map((refusal) => wordsIn('en', refusal));

const TYPEFACE = { family: 'Quay', weight: '400', upright: 'typefaces/quay.woff2', license: 'typefaces/OFL.txt' };
const QUAY = { 'typefaces/quay.woff2': FONT, 'typefaces/OFL.txt': 'SIL Open Font License 1.1\n' };

test('reads a design\'s file alone, each value as it is written', async () => {
  const values = { '--kz-page-background-light': '#fdfcf7', '--kz-space-band': 'clamp(2rem,  5vw, 4rem)', '--kz-page-text-light': 'var(--kz-page-border-light)' };
  const { design, files } = await read(`\ufeff${json({ values, tool: { inputs: [1, { a: null }] } })}`);
  assert.deepEqual(design.values, values);
  assert.deepEqual(design.tool, { inputs: [1, { a: null }] });
  assert.equal(files.size, 0);
});

test('reads a zip, with the files the design names and no other', async () => {
  const given = { assets: { logo: 'logos/mark.svg', typefaces: [TYPEFACE] }, values: { '--kz-page-background-light': 'url("pictures/waves.svg")' } };
  const { design, files } = await read(zip(given, { ...QUAY, 'logos/mark.svg': MARK, 'pictures/waves.svg': MARK, 'DESIGN.md': '# Quay', 'unused.png': 'x' }));
  assert.deepEqual(design.assets, given.assets);
  assert.deepEqual([...files.keys()].sort(), ['logos/mark.svg', 'pictures/waves.svg', 'typefaces/OFL.txt', 'typefaces/quay.woff2']);
  assert.ok(files.get('typefaces/quay.woff2').equals(FONT));
});

test('takes a file by a plain name alone, and passes over one of any name that the design does not name', async () => {
  const other = { 'Läs mig först.txt': 'Hej', '.gitignore': '*.bak', 'http:/elsewhere.example/a.svg': MARK, 'bild å.svg': MARK };
  const { files } = await read(zip({ assets: { logo: 'mark.svg' } }, { 'mark.svg': MARK, ...other }, 'Min design (2)/'));
  assert.deepEqual([...files.keys()], ['mark.svg']);
  for (const address of ['http:/elsewhere.example/a.svg', 'bild å.svg']) {
    const [said, ...more] = await refusals(zip({ values: { '--kz-page-background-light': `url("${address}")` } }, other));
    assert.match(said, /, which is no path to a file of the design’s; .* with a to z, digits, hyphens, underscores and full stops alone in its names$/);
    assert.deepEqual(more, []);
  }
});

test('takes the paths from the design\'s file, wherever in the zip it lies', async () => {
  const { files } = await read(zip({ assets: { logo: 'mark.svg' } }, { 'mark.svg': MARK }, 'harbour/'));
  assert.deepEqual([...files.keys()], ['mark.svg']);
  // The nearest the top is the design's; an example further down is not.
  const nested = zipFiles([{ name: 'old/2025/design.json', content: '{}' }, { name: 'harbour/design.json', content: json() }]);
  assert.equal((await read(nested)).design.konzilo, RUNS);
});

test('refuses a zip without a design, or with several', async () => {
  assert.deepEqual(await refusals(zipFiles([{ name: 'mark.svg', content: MARK }])), ['the zip holds no design.json; pack the design’s file under that name, with the files it names beside it']);
  assert.deepEqual(await refusals(zipFiles([{ name: 'a/design.json', content: json() }, { name: 'b/design.json', content: json() }])), ['the zip holds several designs, ‘a/design.json’ and ‘b/design.json’; pack one alone']);
  assert.deepEqual(await refusals(Buffer.from('PK\x03\x04and no more', 'latin1')), ['the zip is damaged, or is only a part of one; export it, or download it, again']);
});

test('refuses what is no JSON, saying where', async () => {
  assert.deepEqual(await refusals('{\n  "konzilo": "0.45"\n  "values": {}\n}'), ['the design’s file cannot be read as JSON from line 3 on; correct it there']);
  assert.deepEqual(await refusals(MARK), ['this is no design; choose the design’s file, a JSON file, or the zip that Konzilo Design exports']);
  assert.deepEqual(await refusals(Buffer.from([0x7b, 0xff, 0x7d])), ['this is no design; choose the design’s file, a JSON file, or the zip that Konzilo Design exports']);
  assert.deepEqual(await refusals(''), ['this is no design; choose the design’s file, a JSON file, or the zip that Konzilo Design exports']);
  assert.deepEqual(await refusals('[]'), ['this is no design; choose the design’s file, a JSON file, or the zip that Konzilo Design exports']);
});

test('refuses a design\'s file nested without end, or larger than a design is, and throws at none', async () => {
  const nested = (depth, inner = '') => `${'['.repeat(depth)}${inner}${']'.repeat(depth)}`;
  const shape = ['this is no design; choose the design’s file, a JSON file, or the zip that Konzilo Design exports'];
  // The design is the first thing that holds another, and `tool` the second.
  assert.equal((await read(`{"konzilo":"0.45","tool":{"a":${nested(48)}}}`)).refusals, undefined);
  assert.deepEqual(await refusals(`{"konzilo":"0.45","tool":{"a":${nested(49)}}}`), shape);
  for (const parts of [`"tool":{"a":${nested(100_000)}}`, `"settings":{"header":{"identity":${nested(100_000)}}}`, `"values":{"--kz-space-band":${nested(100_000)}}`, `"assets":{"logo":${nested(100_000)}}`]) {
    assert.deepEqual(await refusals(`{"konzilo":"0.45",${parts}}`), shape);
  }
  assert.deepEqual(await refusals(nested(100_000)), shape);

  const large = ['the design’s file comes to more than 5 MB; take out what a design tool keeps under ‘tool’, which Konzilo does not read'];
  assert.deepEqual(await refusals(json({ tool: { a: 'a'.repeat(5_000_000) } })), large);
  // A small file that is a large one as Konzilo writes it, each part on a line of its own.
  assert.deepEqual(await refusals(`{"konzilo":"0.45","tool":{"a":${nested(40, `1${',1'.repeat(200_000)}`)}}}`), large);
  // Of many faults the first are told of, and how many more there are.
  const values = Object.fromEntries(Array.from({ length: 200_000 }, (_, index) => [`--kz-none-${index}`, '']));
  const { refusals: many } = await read(json({ values }));
  assert.equal(many.length, 201);
  assert.deepEqual(many.at(-1), { name: 'refusal.design-more', values: { more: { number: 199_800 } } });
});

// A design comes from whoever has the file, and is read while the one who imports it waits.
test('reads a design four times as large in no more than its share of the time, whatever it holds', async () => {
  const nested = (depth) => json({ values: { '--kz-page-fill-light': `${'var(--kz-type-base,'.repeat(depth)}1px${')'.repeat(depth)}` } });
  // Many faults, and as many of the one that is told once.
  const many = (count) => json({ assets: { typefaces: [...Array(count).fill(1), ...Array(count).fill({ license: 'konzilo-default/a' })] } });
  const worked = async (bytes) => {
    const since = working();
    await read(bytes);
    return since();
  };
  for (const design of [nested, many]) {
    const [less, more] = [design(10_000), design(40_000)];
    let small = Infinity;
    for (let time = 0; time < 5; time += 1) small = Math.min(small, await worked(less));
    // Four times as much to read, and what no reading is without; a walk through all before it for each
    // thing read takes sixteen times as long, at its best too. What else the machine does may slow one
    // reading, and does not slow each of several.
    const took = [];
    do took.push(await worked(more)); while (took.at(-1) >= 8 * small + 100 && took.length < 5);
    assert.ok(took.at(-1) < 8 * small + 100, `${small} ms of work, and four times as much in ${took.join(', ')} ms`);
  }
  assert.deepEqual(await refusals(nested(10_000)), ['the value ‘--kz-page-fill-light’ is longer than 10,000 characters; write a shorter one']);
  assert.deepEqual(await refusals(nested(200)), ['the value ‘--kz-page-fill-light’ has more than 100 brackets inside one another; write it with fewer']);
});

test('refuses a design made for a newer release, naming the release it needs, and says nothing more of it', async () => {
  const newer = JSON.stringify({ konzilo: '0.46', values: { '--kz-of-tomorrow': 'red' } });
  assert.deepEqual(await refusals(newer), ['the design is made for Konzilo 0.46, and this site runs 0.45; update Konzilo first']);
  assert.deepEqual(await refusals(JSON.stringify({ konzilo: '1' })), ['the design is made for Konzilo 1, and this site runs 0.45; update Konzilo first']);
  assert.deepEqual(await refusals(JSON.stringify({ konzilo: '2' }), { runs: '1' }), ['the design is made for Konzilo 2, and this site runs 1; update Konzilo first']);
});

test('brings a design made for an older release forward, by each step after it, and names it by the one that runs', async () => {
  const older = JSON.stringify({ konzilo: '0.44', values: { '--kz-old-gap': '2rem' }, tool: { kept: true } });
  const steps = [
    { release: '0.44', forward: () => assert.fail('a step the design has behind it') },
    { release: '0.45', forward: ({ values: { '--kz-old-gap': gap, ...values }, ...rest }) => ({ ...rest, values: { ...values, '--kz-space-column-gap': gap } }) },
    { release: '1', forward: ({ values, ...rest }) => ({ ...rest, values: { ...values, '--kz-space-column-gap': `calc(${values['--kz-space-column-gap']} * 2)` } }) },
    { release: '2', forward: () => assert.fail('a step of a release to come') },
  ];
  const { design } = await read(older, { runs: '1', steps });
  assert.deepEqual(design, { konzilo: '1', values: { '--kz-space-column-gap': 'calc(2rem * 2)' }, tool: { kept: true } });
  assert.deepEqual((await read(older, { runs: '0.45', steps: [] })).refusals.map(({ name }) => name), ['refusal.design-value-unknown']);
});

test('names every fault at once, those of the design\'s file and those of its files', async () => {
  assert.deepEqual(await refusals(zip({ values: { '--kz-page-text-light': 'red; } body { display: none' }, assets: { logo: 'mark.svg', icon: 'icon.svg' } }, { 'mark.svg': MARK.replace('<path', '<script>1</script><path') })), [
    'the value ‘--kz-page-text-light’ holds ‘;’, which could end it or the rule it stands in; write one CSS value, and nothing after it',
    'the design names the file ‘icon.svg’ as its ‘icon’, but it did not come with it; put it beside the design',
    'the design’s ‘mark.svg’: the site cannot show this SVG, which holds a script; save it without that, and upload it again',
  ]);
});

test('checks the logos and the icon as the site\'s settings check theirs', async () => {
  const [small, wide, square] = [await raster(200, 200), await raster(900, 300), await raster(600, 600, 'webp')];
  assert.deepEqual(await refusals(zip({ assets: { icon: 'icon.png' } }, { 'icon.png': small })), ['the design’s ‘icon.png’: the site icon is 200 pixels wide, and must be at least 512, or an SVG; choose a larger one']);
  assert.deepEqual(await refusals(zip({ assets: { icon: 'icon.png' } }, { 'icon.png': wide })), ['the design’s ‘icon.png’: the site icon must be square; choose a square image']);
  assert.deepEqual(await refusals(zip({ assets: { logo: 'logo.png' } }, { 'logo.png': small }), { images: { smallestWidth: 400, displayWidth: null } }), ['the design’s ‘logo.png’: this image is 200 pixels wide, and the site takes none narrower than 400; choose a larger one']);
  assert.deepEqual(await refusals(zip({ assets: { 'logo-dark': 'logo.png' } }, { 'logo.png': 'no picture' })), ['the design’s ‘logo.png’: the site cannot use this file as an image; save it as a JPEG, PNG or WebP, and upload that']);
  assert.equal((await read(zip({ assets: { logo: 'logo.png', icon: 'icon.webp' } }, { 'logo.png': wide, 'icon.webp': square }))).files.size, 2);
});

test('refuses a picture that does not go on to its end', async () => {
  const noise = await sharp({ create: { width: 900, height: 600, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).png().toBuffer();
  for (const format of ['png', 'jpg', 'webp']) {
    const whole = await sharp(noise).toFormat(format).toBuffer();
    const name = `a.${format}`;
    for (const parts of [{ assets: { logo: name } }, { values: { '--kz-page-background-light': `url(${name})` } }]) {
      assert.deepEqual(await refusals(zip(parts, { [name]: whole.subarray(0, whole.length / 2) })), [`the design’s ‘${name}’: the image’s file is not whole, or is damaged; save the image again from where it came, and upload that`]);
      assert.equal((await read(zip(parts, { [name]: whole }))).files.size, 1);
    }
  }
});

test('refuses a font that is none, and a licence that a browser would run', async () => {
  const typeface = (own) => ({ assets: { typefaces: [{ ...TYPEFACE, ...own }] } });
  assert.deepEqual(await refusals(zip(typeface(), { ...QUAY, 'typefaces/quay.woff2': '<html>' })), ['the design’s ‘typefaces/quay.woff2’ is no whole WOFF2 font; export the design again, or save the font as WOFF2']);
  assert.deepEqual(await refusals(zip(typeface(), { ...QUAY, 'typefaces/quay.woff2': FONT.subarray(0, 4000) })), ['the design’s ‘typefaces/quay.woff2’ is no whole WOFF2 font; export the design again, or save the font as WOFF2']);
  const words = (file) => `the design’s ‘${file}’ cannot stand as a licence; give it as plain text, in a file whose name ends in .txt or .md`;
  assert.deepEqual(await refusals(zip(typeface({ license: 'OFL.html' }), { ...QUAY, 'OFL.html': '<script>1</script>' })), [words('OFL.html')]);
  assert.deepEqual(await refusals(zip(typeface(), { ...QUAY, 'typefaces/OFL.txt': Buffer.from([0, 1, 2, 255]) })), [words('typefaces/OFL.txt')]);
  assert.equal((await read(zip(typeface({ license: 'typefaces/LICENSE' }), { ...QUAY, 'typefaces/LICENSE': 'OFL' }))).files.size, 2);
});

test('takes a value\'s address to a picture alone, by its bytes and its name', async () => {
  const picture = (path) => ({ values: { '--kz-page-background-light': `url(${path})` } });
  const words = (file) => `the design’s ‘${file}’ is no picture by its name and its contents; name an SVG, PNG, JPEG or WebP file, with the ending its kind has`;
  const png = await raster(4, 4);
  assert.deepEqual(await refusals(zip(picture('page.html'), { 'page.html': png })), [words('page.html')]);
  assert.deepEqual(await refusals(zip(picture('a.svg'), { 'a.svg': png })), [words('a.svg')]);
  assert.deepEqual(await refusals(zip(picture('a.svg'), { 'a.svg': MARK.replace('<path', '<path onload="x()"') })), ['the design’s ‘a.svg’: the site cannot show this SVG, which holds the event handler onload; save it without that, and upload it again']);
  assert.equal((await read(zip(picture('a.png'), { 'a.png': png }))).files.size, 1);
});

test('refuses a value that divides a length by a length, which Firefox reads as none', async () => {
  assert.deepEqual(await refusals(json({ values: { '--kz-space-band': 'calc(1rem * (100vw / 10rem))', '--kz-space-column-gap': 'calc(var(--kz-space-band) / 2)' } })), ['the value ‘--kz-space-band’ divides a length by a length, which not every browser does; write tan(atan2(100vw, 1rem)) in the place of 100vw / 1rem']);
});
