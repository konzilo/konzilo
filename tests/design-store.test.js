// The design of a site in its source repository (ADR 0100): imported as one save, with its logos and
// its icon put into the site's settings, exported as it stands, and the one before brought back.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { designStore } from '../src/design/store.js';
import { unzip, zipFiles } from '../src/design/zip.js';
import { wordsIn } from '../src/refusals.js';
import { sourceForgejo } from './lib/source-forgejo.js';

const FONT = readFileSync(new URL('../src/design/default/typefaces/MonaSansMono-VF.woff2', import.meta.url));
const mark = (color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path fill="${color}" d="M0 0h8v8H0z"/></svg>\n`;
const SETTINGS = { title: 'The Harbour', slogan: 'Lanterns', search: { site: false } };
const text = (value) => `${JSON.stringify(value, null, 2)}\n`;

const siteWith = (files = {}) => sourceForgejo({ 'settings.json': text(SETTINGS), 'pages/a1.md': '---\ntitle: A\n---\n', ...files });
const storeOf = (forgejo, options = {}) => designStore({ forgejo: 'http://forgejo', repository: 'harbour/source', token: 'secret', runs: '0.45', known: forgejo.known(), get: forgejo.get, pause: async () => {}, ...options });

// A design in one colour, with a logo of that colour, and what else it is given.
const design = (color, { logo = true, assets = {}, files = {}, ...parts } = {}) => zipFiles([
  { name: 'design.json', content: JSON.stringify({ konzilo: '0.45', values: { '--kz-page-background-light': color }, ...parts, assets: { ...(logo ? { logo: 'logos/mark.svg' } : {}), ...assets } }) },
  ...Object.entries({ ...(logo ? { 'logos/mark.svg': mark(color) } : {}), ...files }).map(([name, content]) => ({ name, content })),
]);
const TYPEFACE = { family: 'Quay', weight: '400', upright: 'typefaces/quay.woff2', license: 'typefaces/OFL.txt' };
const typeface = { assets: { typefaces: [TYPEFACE] }, files: { 'typefaces/quay.woff2': FONT, 'typefaces/OFL.txt': 'OFL 1.1\n' } };

const colorOf = (forgejo) => (forgejo.files()['design/design.json'] === undefined ? null : JSON.parse(forgejo.files()['design/design.json']).values['--kz-page-background-light']);
const settingsOf = (forgejo) => JSON.parse(forgejo.files()['settings.json']);
const shows = (forgejo, setting) => forgejo.files()[settingsOf(forgejo)[setting]?.src.slice(1)] ?? null;
const words = ({ refusals }) => refusals.map((refusal) => wordsIn('en', refusal));

test('an import is one save of the design, its files, and its logos and icon as the site\'s own images', async () => {
  const forgejo = siteWith();
  const values = { '--kz-page-background-light': '#fdfcf7', '--kz-space-band': 'clamp(2rem,  5vw, 4rem)', '--kz-space-column-gap': 'calc(var(--kz-space-band) / 2)' };
  const given = design('teal', { ...typeface, values, tool: { inputs: { density: 75 } }, assets: { ...typeface.assets, 'logo-dark': 'logos/dark.svg', icon: 'icon.svg' }, files: { ...typeface.files, 'logos/dark.svg': mark('white'), 'icon.svg': mark('gold') } });
  const { saved } = await storeOf(forgejo).importDesign(given, { file: 'harbour.zip', by: 'Ada Lind' });
  assert.deepEqual(saved.images, ['logo', 'logo-dark', 'icon']);
  assert.deepEqual(forgejo.log(), ['Import the design harbour.zip\n\nImported by Ada Lind', 'The first save']);

  const files = forgejo.files();
  assert.deepEqual(Object.keys(files).filter((path) => path.startsWith('design/')).sort(), ['design/design.json', 'design/saved.json', 'design/typefaces/OFL.txt', 'design/typefaces/quay.woff2']);
  assert.ok(forgejo.bytes('design/typefaces/quay.woff2').equals(FONT));
  assert.deepEqual(JSON.parse(files['design/design.json']), { konzilo: '0.45', values, assets: { typefaces: [TYPEFACE] }, tool: { inputs: { density: 75 } } });
  assert.deepEqual([shows(forgejo, 'logo'), shows(forgejo, 'logoDark'), shows(forgejo, 'icon')], [mark('teal'), mark('white'), mark('gold')]);
  assert.match(settingsOf(forgejo).logo.src, /^\/media\/logo-[0-9a-f]{10}\.svg$/);
  assert.match(settingsOf(forgejo).logoDark.src, /^\/media\/logo-dark-[0-9a-f]{10}\.svg$/);
  // The settings are otherwise as they were.
  const { logo, logoDark, icon, ...rest } = settingsOf(forgejo);
  assert.deepEqual(rest, SETTINGS);
  assert.equal(files['pages/a1.md'], '---\ntitle: A\n---\n');
});

test('a refused design saves nothing', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  assert.deepEqual(words(await store.importDesign(design('red; } body { display: none', { logo: false }))), ['the value ‘--kz-page-background-light’ holds ‘;’, which could end it or the rule it stands in; write one CSS value, and nothing after it']);
  assert.deepEqual(words(await store.importDesign(Buffer.from(JSON.stringify({ konzilo: '0.46' })))), ['the design is made for Konzilo 0.46, and this site runs 0.45; update Konzilo first']);
  assert.deepEqual(forgejo.log(), ['The first save']);
});

test('a second import replaces the whole design, its files and the logo included', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  await store.importDesign(design('teal', { ...typeface, settings: { header: { search: false } } }));
  await store.importDesign(design('plum', { logo: false, assets: { logo: 'mark.svg' }, files: { 'mark.svg': mark('plum') } }));
  assert.deepEqual(JSON.parse(forgejo.files()['design/design.json']), { konzilo: '0.45', values: { '--kz-page-background-light': 'plum' } });
  assert.deepEqual(Object.keys(forgejo.files()).filter((path) => path.startsWith('design/')).sort(), ['design/design.json', 'design/saved.json']);
  assert.equal(shows(forgejo, 'logo'), mark('plum'));
});

test('a design replaces the logo and the logo for dark ground together, and leaves what it has none of', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  await store.importDesign(design('teal', { assets: { 'logo-dark': 'dark.svg', icon: 'icon.svg' }, files: { 'dark.svg': mark('white'), 'icon.svg': mark('gold') } }));
  // One without a logo for dark ground would else show another design's there.
  await store.importDesign(design('plum'));
  assert.deepEqual([shows(forgejo, 'logo'), shows(forgejo, 'logoDark'), shows(forgejo, 'icon')], [mark('plum'), null, mark('gold')]);
  // One with no logo at all leaves the site its own.
  const { saved } = await store.importDesign(design('grey', { logo: false }));
  assert.deepEqual(saved.images, []);
  assert.deepEqual([colorOf(forgejo), shows(forgejo, 'logo'), shows(forgejo, 'icon')], ['grey', mark('plum'), mark('gold')]);
});

test('keeps the logo\'s alt text, which is the site\'s', async () => {
  const forgejo = siteWith({ 'settings.json': text({ title: 'The Harbour', logo: { src: '/media/own.svg', alt: 'The Harbour, home' } }), 'media/own.svg': mark('black') });
  const store = storeOf(forgejo);
  await store.importDesign(design('teal'));
  assert.equal(settingsOf(forgejo).logo.alt, 'The Harbour, home');
  assert.equal(shows(forgejo, 'logo'), mark('teal'));
  await store.previousDesign();
  assert.deepEqual(settingsOf(forgejo).logo, { src: '/media/own.svg', alt: 'The Harbour, home' });
});

test('an export holds the design as it is kept, the tool\'s choices with it, and the images that stand', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  await store.importDesign(design('teal', { ...typeface, tool: { inputs: { density: 75 } } }));
  // An Admin changes the logo in the editor.
  forgejo.push({ 'media/new-0123456789.svg': mark('navy'), 'settings.json': text({ ...settingsOf(forgejo), logo: { src: '/media/new-0123456789.svg' } }) });
  const { file, bytes } = await store.exportDesign();
  assert.equal(file, 'harbour-design.zip');
  const files = unzip(bytes);
  assert.deepEqual([...files.keys()], ['design.json', 'logo.svg', 'typefaces/quay.woff2', 'typefaces/OFL.txt']);
  assert.equal(files.get('logo.svg').toString('utf8'), mark('navy'));
  assert.deepEqual(JSON.parse(files.get('design.json')), { konzilo: '0.45', values: { '--kz-page-background-light': 'teal' }, assets: { logo: 'logo.svg', typefaces: [TYPEFACE] }, tool: { inputs: { density: 75 } } });
});

test('an export imported into another site leaves it the same files, byte for byte, and exports alike', async () => {
  const [one, other] = [siteWith(), siteWith({ 'pages/b2.md': 'x' })];
  other.push({ 'pages/b2.md': null }, { message: 'Another history' });
  await storeOf(one).importDesign(design('teal', { ...typeface, assets: { ...typeface.assets, 'logo-dark': 'dark.svg', icon: 'logo.svg' }, files: { ...typeface.files, 'dark.svg': mark('white'), 'logo.svg': mark('gold') } }));
  const exported = (await storeOf(one).exportDesign()).bytes;
  await storeOf(other).importDesign(Buffer.from(exported));
  // But what marks the import in the site's own history, which no export holds.
  const kept = ({ 'design/saved.json': _, ...files }) => files;
  assert.deepEqual(kept(other.files()), kept(one.files()));
  const again = (await storeOf(other).exportDesign()).bytes;
  assert.deepEqual([...unzip(again)], [...unzip(exported)]);
});

test('exports the default design of a site that has none, with no logo that is not the site\'s', async () => {
  const { bytes } = await storeOf(siteWith()).exportDesign();
  const files = unzip(bytes);
  const { assets, values } = JSON.parse(files.get('design.json'));
  assert.equal(Object.keys(values).length, 666);
  assert.deepEqual(Object.keys(assets), ['typefaces']);
  assert.ok(files.get('typefaces/MonaSansMono-VF.woff2').equals(FONT));
  const forgejo = siteWith();
  assert.ok((await storeOf(forgejo).importDesign(bytes)).saved);
});

test('gives an image of the site\'s a name of its own beside a file of the design\'s', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  await store.importDesign(design('teal', { values: { '--kz-page-background-light': 'url(logo.svg)' }, files: { 'logo.svg': mark('red') } }));
  const files = unzip((await store.exportDesign()).bytes);
  const { assets, values } = JSON.parse(files.get('design.json'));
  assert.equal(values['--kz-page-background-light'], 'url(logo.svg)');
  assert.equal(files.get('logo.svg').toString('utf8'), mark('red'));
  assert.equal(files.get(assets.logo).toString('utf8'), mark('teal'));
});

test('says that an image is gone rather than export a design without it', async () => {
  const forgejo = siteWith({ 'settings.json': text({ logo: { src: '/media/gone.svg' } }) });
  assert.deepEqual(words(await storeOf(forgejo).exportDesign()), ['the original of the image gone.svg is gone from the media library; upload it again, or choose another']);
});

test('the design before comes back as a save of its own, with its logo, and back again', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  await store.importDesign(design('teal', typeface), { file: 'teal.zip' });
  await store.importDesign(design('plum'), { file: 'plum.zip' });
  const { saved } = await store.previousDesign({ by: 'Ada Lind' });
  assert.equal(saved.file, 'teal.zip');
  assert.deepEqual([colorOf(forgejo), shows(forgejo, 'logo')], ['teal', mark('teal')]);
  assert.ok(forgejo.bytes('design/typefaces/quay.woff2').equals(FONT));
  assert.equal(forgejo.log()[0], 'Bring back the design teal.zip\n\nBrought back by Ada Lind');
  assert.equal((await store.previousDesign()).saved.file, 'plum.zip');
  assert.deepEqual([colorOf(forgejo), shows(forgejo, 'logo')], ['plum', mark('plum')]);
});

// Every import that saves something is a design of its own, whatever part of it differs.
const inPlum = { files: { 'logos/mark.svg': mark('plum') } };
const otherFace = readFileSync(new URL('../src/design/default/typefaces/STIXTwoMath-Regular.woff2', import.meta.url));
for (const [what, one, two, part] of [
  ['its logo', {}, inPlum, (forgejo) => shows(forgejo, 'logo')],
  ['the file of a typeface', typeface, { ...typeface, files: { ...typeface.files, 'typefaces/quay.woff2': otherFace } }, (forgejo) => forgejo.bytes('design/typefaces/quay.woff2').toString('base64')],
]) {
  test(`a design that differs from the one before only in ${what} is a design of its own`, async () => {
    const forgejo = siteWith();
    const store = storeOf(forgejo);
    await store.importDesign(design('gold'), { file: 'first.zip' });
    await store.importDesign(design('teal', one), { file: 'one.zip' });
    const before = part(forgejo);
    await store.importDesign(design('teal', two), { file: 'two.zip' });
    const after = part(forgejo);
    assert.notEqual(after, before);
    const { now, before: back } = await store.standingDesign();
    assert.deepEqual([now.file, back.file], ['two.zip', 'one.zip']);
    assert.equal((await store.previousDesign({ from: now.commit })).saved.file, 'one.zip');
    assert.deepEqual([colorOf(forgejo), part(forgejo)], ['teal', before]);
    assert.equal((await store.previousDesign()).saved.file, 'two.zip');
    assert.deepEqual([colorOf(forgejo), part(forgejo)], ['teal', after]);
  });
}

test('the design that stands, imported again over a logo an Admin chose, is undone by the design before', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  await store.importDesign(design('teal'), { file: 'teal.zip' });
  forgejo.push({ 'media/own.svg': mark('navy'), 'settings.json': text({ ...settingsOf(forgejo), logo: { src: '/media/own.svg' } }) });
  await store.importDesign(design('teal'), { file: 'again.zip' });
  assert.equal(shows(forgejo, 'logo'), mark('teal'));
  const { now, before } = await store.standingDesign();
  assert.deepEqual([now.file, before.file], ['again.zip', 'teal.zip']);
  await store.previousDesign();
  assert.deepEqual([colorOf(forgejo), shows(forgejo, 'logo')], ['teal', mark('navy')]);
});

test('before the first import stands Konzilo\'s default design, and before that nothing', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  assert.deepEqual(words(await store.previousDesign()), ['the site has had no other design to bring back']);
  await store.importDesign(design('teal'), { file: 'teal.zip' });
  assert.equal((await store.previousDesign()).saved.standard, true);
  assert.deepEqual([colorOf(forgejo), settingsOf(forgejo)], [null, SETTINGS]);
  assert.deepEqual(Object.keys(forgejo.files()).filter((path) => path.startsWith('design/')), []);
  assert.equal(forgejo.log()[0], 'Bring back Konzilo\'s default design');
  const { now, before } = await store.standingDesign();
  assert.deepEqual([now.standard, now.file, before.file], [true, null, 'teal.zip']);
  assert.deepEqual(words(await store.previousDesign({ from: before.commit })), ['the site’s design was changed meanwhile, so none was brought back; look at which stands now'], 'Konzilo\'s own is held to its save too');
  assert.match(now.at, /^2027-03-01T/);
  assert.equal((await store.previousDesign()).saved.file, 'teal.zip');
  assert.deepEqual([colorOf(forgejo), shows(forgejo, 'logo')], ['teal', mark('teal')]);
});

test('bringing the design before back leaves an image an Admin has chosen since', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  await store.importDesign(design('teal', { assets: { icon: 'icon.svg' }, files: { 'icon.svg': mark('gold') } }));
  await store.importDesign(design('plum', { assets: { icon: 'icon.svg' }, files: { 'icon.svg': mark('silver') } }));
  forgejo.push({ 'media/own.svg': mark('navy'), 'settings.json': text({ ...settingsOf(forgejo), logo: { src: '/media/own.svg' } }) });
  const { saved } = await store.previousDesign();
  assert.deepEqual(saved.images, ['icon']);
  assert.deepEqual([colorOf(forgejo), shows(forgejo, 'logo'), shows(forgejo, 'icon')], ['teal', mark('navy'), mark('gold')]);
  // Nor does the way back take it.
  await store.previousDesign();
  assert.deepEqual([colorOf(forgejo), shows(forgejo, 'logo'), shows(forgejo, 'icon')], ['plum', mark('navy'), mark('silver')]);
});

test('a logo comes back with the design before though its file has been deleted from the library since', async () => {
  const forgejo = siteWith({ 'settings.json': text({ ...SETTINGS, logo: { src: '/media/own.svg' } }), 'media/own.svg': mark('navy') });
  const store = storeOf(forgejo);
  await store.importDesign(design('teal'));
  forgejo.push({ 'media/own.svg': null });
  const { saved } = await store.previousDesign();
  assert.deepEqual([saved.images, saved.left, saved.kept], [['logo'], [], []]);
  assert.deepEqual([settingsOf(forgejo).logo.src, shows(forgejo, 'logo')], ['/media/own.svg', mark('navy')]);
});

test('a logo whose file is in no history any more stays away, and the site keeps both logos it has, and is told so', async () => {
  const forgejo = siteWith({ 'settings.json': text({ ...SETTINGS, logo: { src: '/media/own.svg' }, logoDark: { src: '/media/purged.svg' }, icon: { src: '/media/icon.svg' } }), 'media/own.svg': mark('navy'), 'media/icon.svg': mark('gold') });
  const store = storeOf(forgejo);
  const images = { assets: { 'logo-dark': 'dark.svg', icon: 'icon.svg' }, files: { 'dark.svg': mark('white'), 'icon.svg': mark('silver') } };
  await store.importDesign(design('teal', images));
  const { saved } = await store.previousDesign();
  assert.deepEqual([saved.standard, saved.images, saved.left, saved.kept], [true, ['icon'], ['logo-dark'], ['logo']]);
  assert.deepEqual([shows(forgejo, 'logo'), shows(forgejo, 'logoDark'), shows(forgejo, 'icon')], [mark('teal'), mark('white'), mark('gold')]);
  assert.equal(colorOf(forgejo), null);
});

test('says which design stands, and which would come back', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  assert.deepEqual(await store.standingDesign(), { now: { standard: true }, before: null, inUse: true });
  await store.importDesign(design('teal'), { file: 'teal.zip', by: 'Ada Lind' });
  const first = await store.standingDesign();
  assert.deepEqual([first.now.file, first.now.by, first.before], ['teal.zip', 'Ada Lind', { standard: true }]);
  assert.match(first.now.at, /^2027-03-01T/);
  await store.importDesign(design('plum'), { file: 'C:\\designs\\plum\n.zip' });
  const second = await store.standingDesign();
  assert.deepEqual([second.now.file, second.now.by, second.before], ['plum.zip', null, first.now]);
});

test('a design brought forward by a migration step is still the same design', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  await store.importDesign(design('teal'), { file: 'teal.zip' });
  await store.importDesign(design('plum'), { file: 'plum.zip' });
  const forward = { ...JSON.parse(forgejo.files()['design/design.json']), settings: {} };
  forgejo.push({ 'design/design.json': text(forward) }, { login: 'migrator', message: 'Bring the content forward' });
  assert.equal((await store.standingDesign()).now.file, 'plum.zip');
  assert.equal((await store.previousDesign()).saved.file, 'teal.zip');
  assert.equal(colorOf(forgejo), 'teal');
});

// The site takes an Admin's change to its design alone (ADR 0008), so another's push to it is no design
// the site has had, whatever the push says of itself.
describe('a design somebody else pushed', () => {
  const THEIRS = text({ konzilo: '0.45', values: { '--kz-page-background-light': 'crimson' } });
  const asEbba = { login: 'ebba', message: 'Import the design first.json' };
  const colorIn = (bytes) => JSON.parse(unzip(bytes).get('design.json')).values['--kz-page-background-light'];

  test('is neither the one that stands, nor the one an export gives, nor the one before', async () => {
    const forgejo = siteWith();
    const store = storeOf(forgejo);
    await store.importDesign(design('teal', typeface), { file: 'first.json' });
    const { now: first } = await store.standingDesign();
    forgejo.push({ 'design/design.json': THEIRS, 'design/typefaces/quay.woff2': null }, asEbba);
    assert.deepEqual((await store.standingDesign()).now.commit, first.commit);
    const { bytes } = await store.exportDesign();
    assert.equal(colorIn(bytes), 'teal');
    assert.ok(unzip(bytes).get('typefaces/quay.woff2').equals(FONT));

    await store.importDesign(design('plum'), { file: 'second.json' });
    assert.equal((await store.standingDesign()).before.commit, first.commit);
    assert.equal((await store.previousDesign()).saved.file, 'first.json');
    assert.equal(colorOf(forgejo), 'teal');
    assert.ok(forgejo.bytes('design/typefaces/quay.woff2').equals(FONT));
  });

  test('nor is one that nobody is known to have pushed', async () => {
    const forgejo = siteWith();
    forgejo.push({ 'design/design.json': THEIRS }, asEbba);
    const store = storeOf(forgejo, { known: forgejo.known({ pushersOf: async () => ({}) }) });
    assert.deepEqual(await store.standingDesign(), { now: { standard: true }, before: null, inUse: true });
    assert.deepEqual(words(await store.previousDesign()), ['the site has had no other design to bring back']);
  });

  test('is saved again by the Admin who imports the same one, so that the site takes it as theirs', async () => {
    const forgejo = siteWith();
    const store = storeOf(forgejo);
    await store.importDesign(design('teal', { logo: false }));
    forgejo.push({ 'design/design.json': JSON.stringify({ konzilo: '0.45', values: { '--kz-page-background-light': 'plum' } }, null, 2).concat('\n') }, asEbba);
    const { saved } = await store.importDesign(design('plum', { logo: false }), { file: 'plum.zip' });
    assert.notEqual(saved.commit, null);
    assert.equal((await store.standingDesign()).now.file, 'plum.zip');
  });

  test('or took away is taken away by the Admin who goes back to the default design', async () => {
    const forgejo = siteWith();
    const store = storeOf(forgejo);
    await store.importDesign(design('teal', { logo: false }));
    forgejo.push({ 'design/design.json': null, 'design/saved.json': null }, asEbba);
    assert.equal((await store.standingDesign()).now.standard, undefined);
    const { saved } = await store.previousDesign();
    assert.equal(saved.standard, true);
    assert.notEqual(saved.commit, null);
    assert.equal((await store.standingDesign()).now.standard, true);
    // And the way back is as before.
    await store.previousDesign();
    assert.equal(colorOf(forgejo), 'teal');
  });
});

// An import writes the settings with the design's logo in them, as an Admin's, so it would else make an
// Admin's change of whatever stood there.
describe('settings somebody else pushed', () => {
  const HELD = ['the site’s settings hold a change that is not known to be an Admin’s, so the site has not taken it; save the site settings as you want them, and try again'];
  const own = { 'settings.json': text({ ...SETTINGS, logo: { src: '/media/own.svg' } }), 'media/own.svg': mark('navy') };
  const pushed = (forgejo) => forgejo.push({ 'settings.json': text({ title: 'Theirs', logo: { src: '/media/theirs.svg' } }), 'media/theirs.svg': mark('crimson') }, { login: 'ebba' });

  test('are not saved as an Admin\'s with a design\'s logo, and a design with none is imported beside them', async () => {
    const forgejo = siteWith(own);
    const store = storeOf(forgejo);
    await store.importDesign(design('teal'));
    pushed(forgejo);
    assert.deepEqual(words(await store.importDesign(design('plum'))), HELD);
    assert.deepEqual(words(await store.previousDesign()), HELD);
    assert.equal(settingsOf(forgejo).title, 'Theirs');
    assert.deepEqual((await store.importDesign(design('grey', { logo: false }))).saved.images, []);
    // An Admin has looked at them.
    forgejo.push({ 'settings.json': text({ title: 'Ours', logo: { src: '/media/own.svg' } }) });
    assert.deepEqual((await store.importDesign(design('plum'))).saved.images, ['logo']);
    assert.equal(settingsOf(forgejo).title, 'Ours');
  });

  test('are not made where somebody else took them away', async () => {
    const forgejo = siteWith();
    forgejo.push({ 'settings.json': null }, { login: 'ebba' });
    assert.deepEqual(words(await storeOf(forgejo).importDesign(design('teal'))), HELD);
  });

  test('give an export no logo', async () => {
    const forgejo = siteWith(own);
    pushed(forgejo);
    assert.equal(String(unzip((await storeOf(forgejo).exportDesign()).bytes).get('logo.svg')), mark('navy'));
  });

  test('are the site\'s where it took them as they are, whoever saved them', async () => {
    const forgejo = siteWith(own);
    pushed(forgejo);
    const settings = createHash('sha256').update(forgejo.bytes('settings.json')).digest('hex');
    const store = storeOf(forgejo, { known: forgejo.known({ built: () => ({ settings }) }) });
    assert.equal(String(unzip((await store.exportDesign()).bytes).get('logo.svg')), mark('crimson'));
    assert.deepEqual((await store.importDesign(design('teal'))).saved.images, ['logo']);
  });
});

test('of two imports at the same moment one is whole after the other, never a mix', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  await Promise.all([store.importDesign(design('teal', typeface)), store.importDesign(design('plum', { assets: { icon: 'icon.svg' }, files: { 'icon.svg': mark('silver') } }))]);
  const last = colorOf(forgejo);
  assert.equal(shows(forgejo, 'logo'), mark(last));
  assert.deepEqual(Object.keys(forgejo.files()).filter((path) => path.startsWith('design/typefaces/')).length, last === 'teal' ? 2 : 0);
  assert.equal(forgejo.log().length, 3);
});

test('an import keeps what an Admin saves in the settings meanwhile, and its logo takes the place of theirs', async () => {
  const forgejo = siteWith();
  forgejo.before(1, () => forgejo.push({ 'media/own.svg': mark('navy'), 'settings.json': text({ ...SETTINGS, slogan: 'New words', logo: { src: '/media/own.svg' } }) }));
  assert.ok((await storeOf(forgejo).importDesign(design('teal'))).saved);
  assert.equal(settingsOf(forgejo).slogan, 'New words');
  assert.equal(shows(forgejo, 'logo'), mark('teal'));
});

test('brings no other design back than the one that was asked for', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  await store.importDesign(design('teal'));
  await store.importDesign(design('plum'));
  forgejo.before(1, () => forgejo.push({ 'design/design.json': text({ konzilo: '0.45', values: { '--kz-page-background-light': 'grey' } }) }));
  const changed = ['the site’s design was changed meanwhile, so none was brought back; look at which stands now'];
  assert.deepEqual(words(await store.previousDesign()), changed);
  assert.equal(colorOf(forgejo), 'grey');
  const { now } = await store.standingDesign();
  await store.previousDesign({ from: now.commit });
  assert.deepEqual(words(await store.previousDesign({ from: now.commit })), changed);
  assert.equal(colorOf(forgejo), 'plum');
});

test('an import of the design that stands saves nothing, and says so', async () => {
  const forgejo = siteWith();
  const store = storeOf(forgejo);
  await store.importDesign(design('teal'));
  const files = forgejo.files();
  assert.deepEqual((await store.importDesign(design('teal'))).saved, { commit: null, images: [] });
  assert.equal(forgejo.log().length, 2);
  // Nor does the site's own export, whose files are the design's by other names.
  assert.equal((await store.importDesign((await store.exportDesign()).bytes, { file: 'export.zip' })).saved.commit, null);
  assert.deepEqual(forgejo.files(), files);
});

test('saves nothing while an Admin purges the history', async () => {
  const forgejo = siteWith();
  assert.deepEqual(words(await storeOf(forgejo, { paused: () => true }).importDesign(design('teal'))), ['an Admin is purging something from the history for good, so no design can be saved until it is done; try again then']);
  assert.equal(forgejo.log().length, 1);
});

// A design may be 50 MB, and its files in one text of JSON would take several times that at once.
test('sends a large design to Forgejo a piece at a time', async () => {
  const forgejo = siteWith();
  const large = Buffer.concat([FONT, Buffer.alloc(1_000_001, 7)]);
  large.writeUInt32BE(large.length, 8);
  let longest = 0;
  const get = async (address, init) => {
    if (init?.method !== 'POST') return forgejo.get(address, init);
    const pieces = [];
    for await (const piece of typeof init.body === 'string' ? [init.body] : init.body) {
      longest = Math.max(longest, piece.length);
      pieces.push(piece);
    }
    return forgejo.get(address, { ...init, body: pieces.join('') });
  };
  const { saved } = await storeOf(forgejo, { get }).importDesign(design('teal', { ...typeface, files: { ...typeface.files, 'typefaces/quay.woff2': large } }));
  assert.ok(saved, 'taken');
  assert.ok(forgejo.bytes('design/typefaces/quay.woff2').equals(large));
  assert.ok(longest < 200_000, `${longest} at once`);
});

// Forgejo's answer to a save holds every file that was saved again, before the commit. A string longer
// than Node can hold stands for them: read whole, there would be no answer to take the commit from.
test('takes the commit from Forgejo\'s answer without holding the files that come back in it', async () => {
  const forgejo = siteWith();
  const get = async (address, init) => {
    const answer = await forgejo.get(address, init);
    if (init?.method !== 'POST') return answer;
    const { commit } = await answer.json();
    const some = Buffer.alloc(16 * 1024 * 1024, 'QUJD');
    async function* pieces() {
      yield Buffer.from('{"files":[{"path":"design/a \\"quoted\\" name \\\\","content":"');
      for (let sent = 0; sent < 600 * 1024 * 1024; sent += some.length) yield some;
      yield Buffer.from(`"},null],"commit":{"message":"Räksmörgås \\u00e9","sha":"${commit.sha.slice(0, 7)}`);
      yield Buffer.from(`${commit.sha.slice(7)}"}}`);
    }
    return new Response(ReadableStream.from(pieces()), { status: 201 });
  };
  const { saved } = await storeOf(forgejo, { get }).importDesign(design('teal'));
  assert.equal(saved.commit, forgejo.commits()[0]);
});

test('says that Forgejo did not answer as it does, where it names no commit, and not that nothing was saved', async () => {
  const forgejo = siteWith();
  const get = async (address, init) => (init?.method === 'POST' ? new Response('<html>', { status: 201 }) : forgejo.get(address, init));
  await assert.rejects(storeOf(forgejo, { get }).importDesign(design('teal')), /Forgejo took the save of the design and named no commit/);
});

test('waits while a backup holds the saves, and says so where it goes on', async () => {
  const forgejo = siteWith();
  let looks = 0;
  const { saved } = await storeOf(forgejo, { held: () => (looks += 1) < 4 }).importDesign(design('teal'));
  assert.ok(saved.commit);
  assert.equal(looks, 4);
  assert.deepEqual(words(await storeOf(forgejo, { held: () => true }).importDesign(design('gold'))), ['a backup or an update of the site holds every save just now, and no design was saved; try again in a few minutes']);
  assert.equal(colorOf(forgejo), 'teal');
});

// Forgejo answers 403 where another push moved the branch between its own look and its push, as it does
// where the account may not save, and only its message tells the two apart.
test('makes a save again that another made at the same instant came before', async () => {
  const forgejo = siteWith();
  let turned = 0;
  const get = (address, init) => {
    if (init?.method !== 'POST' || (turned += 1) > 2) return forgejo.get(address, init);
    return new Response(JSON.stringify({ message: 'PushRejected Error: exit status 1 - remote: error: cannot lock ref \'refs/heads/main\': is at b0251a20 but expected 00adff14' }), { status: 403 });
  };
  assert.ok((await storeOf(forgejo, { get }).importDesign(design('teal'))).saved.commit);
  assert.equal(turned, 3);
});

test('gives up, saying why, where Forgejo will not take the save', async () => {
  const forgejo = siteWith();
  const get = (address, init) => (init?.method === 'POST' ? new Response('{}', { status: 403 }) : forgejo.get(address, init));
  await assert.rejects(storeOf(forgejo, { get }).importDesign(design('teal')), /Forgejo answered 403 to the save of the design/);
});

test('makes the settings where the site has none, and refuses those it cannot read', async () => {
  const forgejo = sourceForgejo({ 'pages/a1.md': 'x' });
  await storeOf(forgejo).importDesign(design('teal'));
  assert.equal(shows(forgejo, 'logo'), mark('teal'));
  const broken = siteWith({ 'settings.json': '{ "title": ' });
  assert.deepEqual(words(await storeOf(broken).importDesign(design('teal'))), ['the site’s settings cannot be read, and the site’s logo and icon are kept there; save the site settings again from the editing tool']);
  assert.equal(broken.log().length, 1);
});
