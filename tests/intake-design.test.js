// The site's design on its way from the source repository to the content folder, which the site is
// built from (ADR 0100): it goes there whole, one the site cannot be drawn in is refused and the last
// one stays, and only an Admin's change to it is taken.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { demoSource } from '../src/demo-source.js';
import { drawnDesign, heldDesign, servedDesign } from '../src/astro/drawn-design.js';
import { storedFiles } from '../src/design/files.js';
import { siteDesign, wholeDesign } from '../src/design/index.js';
import { checkedDesign } from '../src/design/read.js';
import { runningRelease } from '../src/design/steps.js';
import { designStore } from '../src/design/store.js';
import { unzip } from '../src/design/zip.js';
import { sourceFilesIn, writeContent } from '../src/intake/content-folder.js';
import { designIn } from '../src/intake/design.js';
import { siteDescription } from '../src/site-description.js';
import { run, sourcePost, written } from './lib/intake.js';
import { sourceForgejo } from './lib/source-forgejo.js';

const description = {
  language: 'en_GB',
  images: { smallestWidth: 10, displayWidth: 10 },
  types: { story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'] } },
};
const FONT = readFileSync(new URL('../src/design/default/typefaces/MonaSansMono-VF.woff2', import.meta.url));
const VALUE = '--kz-page-text-light';
// Made for the release that runs, whichever it is, so that the intake brings it no further.
const design = (value = '#123456', more = {}) => `${JSON.stringify({ konzilo: runningRelease(), values: { [VALUE]: value }, ...more }, null, 2)}\n`;
const FACE = { family: 'Quay', weight: '400', upright: 'typefaces/quay.woff2', license: 'typefaces/OFL.txt' };
const withFace = { 'design/design.json': design('#123456', { assets: { typefaces: [FACE] } }), 'design/typefaces/quay.woff2': FONT, 'design/typefaces/OFL.txt': 'The licence.\n' };
const FILES = ['design/design.json', 'design/typefaces/OFL.txt', 'design/typefaces/quay.woff2'];

describe('the site\'s design', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-intake-design-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const newFolder = (files = {}) => {
    const root = join(folder, String(count += 1));
    mkdirSync(root, { recursive: true });
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), contents);
    }
    return root;
  };
  // A run over a checkout of `files`, as the command makes one.
  const taken = async (files, options = {}) => {
    const checkout = newFolder(files);
    return run(Object.fromEntries(sourceFilesIn(checkout).map(({ path, contents }) => [path, contents])), description, { design: await designIn(checkout), ...options });
  };
  const ofDesign = (result) => Object.keys(written(result)).filter((path) => path.startsWith('design/'));

  test('goes to the content folder with every file it names, byte for byte, and with none it does not', async () => {
    const result = await taken({ ...withFace, 'design/notes.txt': 'Not the design\'s.' });
    assert.deepEqual(ofDesign(result), FILES);
    assert.deepEqual(result.refusals, []);
    assert.ok(FONT.equals(written(result)['design/typefaces/quay.woff2']));
    assert.equal(String(written(result)['design/design.json']), withFace['design/design.json']);
  });

  test('is no text the intake reads as a source file', () => {
    assert.deepEqual(sourceFilesIn(newFolder({ ...withFace, 'settings.json': '{}' })).map(({ path }) => path), ['settings.json']);
  });

  test('is none where the source holds none, and leaves the content folder with it', async () => {
    const content = newFolder();
    const site = siteDescription(description);
    const first = await taken(withFace);
    writeContent(content, site, first);
    assert.ok(existsSync(join(content, 'design/typefaces/quay.woff2')));
    const second = await taken({}, { ledger: first.ledger });
    assert.deepEqual(writeContent(content, site, second).removed, FILES);
    assert.equal(existsSync(join(content, 'design')), false);
  });

  test('is written with its file last, so that what reads it finds every file it names', async () => {
    const { written: paths } = writeContent(newFolder(), siteDescription(description), await taken(withFace));
    assert.deepEqual(paths.filter((path) => path.startsWith('design/')), [...FILES.slice(1), FILES[0]]);
  });

  test('one with a fault is refused by name, and the last one stays', async () => {
    const content = newFolder();
    const site = siteDescription(description);
    const first = await taken(withFace);
    writeContent(content, site, first);
    const broken = await taken({ ...withFace, 'design/design.json': design('red;') }, { ledger: first.ledger });
    assert.deepEqual(broken.refusals.map(({ file, name }) => [file, name]), [['design/design.json', 'refusal.design-value-mark']]);
    assert.deepEqual(ofDesign(broken), []);
    assert.deepEqual(writeContent(content, site, broken).removed, []);
    assert.equal(readFileSync(join(content, 'design/design.json'), 'utf8'), withFace['design/design.json']);
    // And it stays for as long as the fault does.
    const again = await taken({ 'design/design.json': design('red;') }, { ledger: broken.ledger });
    assert.deepEqual(again.keep, FILES);
  });

  // Whoever may push can put a file there, and what is made of it goes before the check of who did.
  test('one that takes too long to look through, or whose folder is larger than a design may be, is refused, and the last one stays', async () => {
    const first = await taken(withFace);
    const parts = 9_000;
    const intricate = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><style>${Array.from({ length: parts }, (_, at) => `.a${at}{fill:red}`).join('')}</style>${Array.from({ length: parts }, (_, at) => `<path class="a${at}" d="M0 0L${at} 1L2 ${at}z"/>`).join('')}</svg>`;
    let turns = 0;
    const turning = setInterval(() => { turns += 1; }, 20);
    const slow = await designIn(newFolder({ 'design/design.json': design('#123456', { assets: { logo: 'mark.svg' } }), 'design/mark.svg': intricate }), { within: 1_500 });
    clearInterval(turning);
    assert.ok(turns > 30, `only ${turns} turns: the run stood still`);
    assert.deepEqual(slow.refusals.map(({ name }) => name), ['refusal.design-heavy']);
    const large = newFolder(withFace);
    writeFileSync(join(large, 'design/film.bin'), '');
    // More than a buffer holds, and none of it on the disk.
    truncateSync(join(large, 'design/film.bin'), 12 * 1024 ** 3);
    for (const [given, name] of [[slow, 'refusal.design-heavy'], [await designIn(large), 'refusal.design-folder-large']]) {
      const held = run({}, description, { design: given, ledger: first.ledger });
      assert.deepEqual([held.refusals.map((one) => one.name), held.keep], [[name], FILES]);
    }
    const editors = { 'design/design.json': { by: 'editor@example.com', admin: false } };
    assert.deepEqual(run({}, description, { design: slow, ledger: first.ledger, changes: editors }).refusals.map(({ name }) => name), ['refusal.admin-file']);
  });

  test('a fault of the design\'s takes nothing from the posts beside it', async () => {
    const result = await taken({ 'design/design.json': '{', 'articles/aaaaaaaaaaaa.md': sourcePost({ title: 'A', slug: 'a', status: 'published' }, 'Text.') });
    assert.deepEqual(result.refusals.map(({ name }) => name), ['refusal.design-json']);
    assert.ok(Object.hasOwn(written(result), 'articles/a.md'));
  });

  test('is an Admin\'s alone to change, to add to and to take away', async () => {
    const editor = { by: 'editor@example.com', admin: false };
    const first = await taken(withFace);
    const theirs = (result) => result.refusals.map(({ file, name }) => [file, name]);
    const held = [['design/design.json', 'refusal.admin-file']];
    const changed = await taken({ ...withFace, 'design/design.json': design('#654321', { assets: { typefaces: [FACE] } }) }, { ledger: first.ledger, changes: { 'design/design.json': editor } });
    assert.deepEqual(theirs(changed), held);
    assert.deepEqual(changed.keep, FILES);
    const swapped = await taken({ ...withFace, 'design/typefaces/OFL.txt': 'Another.\n' }, { ledger: first.ledger, changes: { 'design/typefaces/OFL.txt': editor } });
    assert.deepEqual(theirs(swapped), [['design/typefaces/OFL.txt', 'refusal.admin-file']]);
    const gone = await taken({}, { ledger: first.ledger, changes: { 'design/design.json': editor } });
    assert.deepEqual(theirs(gone), held);
    assert.deepEqual(gone.keep, FILES);
    assert.deepEqual(theirs(await taken(withFace, { ledger: first.ledger, changes: { 'design/design.json': editor } })), [], 'as it was last accepted, whoever touched it');
    assert.deepEqual(theirs(await taken(withFace, { changes: { 'design/design.json': { by: 'admin@example.com', admin: true } } })), []);
  });

  test('one an Admin took away does not come back by another\'s hand', async () => {
    const editor = { by: 'editor@example.com', admin: false };
    const first = await taken(withFace);
    const gone = await taken({}, { ledger: first.ledger, changes: { 'design/design.json': { by: 'admin@example.com', admin: true } } });
    assert.deepEqual(gone.refusals, []);
    const back = await taken(withFace, { ledger: gone.ledger, changes: { 'design/design.json': editor } });
    assert.deepEqual(back.refusals.map(({ name }) => name), ['refusal.admin-file']);
    assert.deepEqual(back.keep, []);
  });

  test('a change no one is known to have made waits, and says so of the design alone', async () => {
    const waiting = await taken(withFace, { changes: { 'design/design.json': { admin: false, unconfirmed: 'c0ffee' } } });
    assert.deepEqual(waiting.refusals, []);
    assert.deepEqual(waiting.unconfirmed, [{ file: 'design/design.json', commit: 'c0ffee' }]);
  });

  // Konzilo's own demo content, on a site as `konzilo new-site` makes one.
  test('leaves every post as it was, whichever design the site has', async () => {
    const template = new URL('../site-template/', import.meta.url);
    const site = JSON.parse(readFileSync(new URL('files/site-description.json', template), 'utf8'));
    const now = new Date('2026-12-01T08:00:00Z');
    const demo = Object.fromEntries(demoSource(siteDescription(site), fileURLToPath(new URL('demo-content', template)), { now }).map(({ path, content }) => [path, content]));
    const drawnIn = async (files) => run(demo, site, { now, design: files === null ? null : await designIn(newFolder(files)) });
    // Every file but the design's own and the ledger, which remembers it.
    const beside = ({ files }) => files.filter(({ path }) => !path.startsWith('design/') && path !== '.post-ids.json');
    const [none, ...others] = [await drawnIn(null), await drawnIn(withFace), await drawnIn({ 'design/design.json': design('clamp(1rem, 2vw, 3rem)') })];
    assert.deepEqual(none.refusals, []);
    assert.ok(none.files.some(({ path }) => path.startsWith('articles/')), 'the demo has articles');
    for (const other of others) {
      assert.deepEqual([other.refusals, other.warnings], [none.refusals, none.warnings]);
      assert.ok(ofDesign(other).length > 0);
      assert.deepEqual(beside(other), beside(none));
    }
  });

  test('is what the site is drawn in, whole, and Konzilo\'s own where the site has none', async () => {
    const root = newFolder();
    writeContent(join(root, 'content'), siteDescription(description), await taken(withFace));
    const drawn = siteDesign(root);
    const whole = wholeDesign(JSON.parse(withFace['design/design.json']));
    assert.deepEqual({ ...drawn, files: undefined }, { ...whole, files: undefined });
    assert.equal(drawn.values[VALUE], '#123456');
    assert.equal(drawn.files['typefaces/quay.woff2'], join(root, 'content/design/typefaces/quay.woff2'));
    for (const [path, file] of Object.entries(drawn.files)) assert.ok(statSync(file).isFile(), path);
    assert.ok(drawn.files['konzilo-default/typefaces/STIXTwoMath-Regular.woff2'].endsWith('/src/design/default/typefaces/STIXTwoMath-Regular.woff2'));
    assert.equal(siteDesign(newFolder()).assets.logo, 'konzilo-default/logo.svg');
  });

  test('is served alike, byte for byte and at the same addresses, where a site has the default design as its own, from an export', async () => {
    const forgejo = sourceForgejo({ 'settings.json': '{"title": "The Harbour"}' });
    const { bytes } = await designStore({ forgejo: 'http://forgejo', repository: 'harbour/source', token: 'secret', known: forgejo.known(), get: forgejo.get }).exportDesign();
    const [[, file], ...files] = unzip(bytes);
    const imported = await checkedDesign(file, new Map(files));
    const root = newFolder();
    writeContent(join(root, 'content'), siteDescription(description), await taken(Object.fromEntries(storedFiles(imported.design, imported.files))));
    assert.ok(existsSync(join(root, 'content/design/design.json')));
    const [own, none] = [root, newFolder()].map((one) => servedDesign(drawnDesign(one)));
    assert.equal(own.stylesheet, none.stylesheet);
    assert.deepEqual([...own.files.keys()], [...none.files.keys()]);
    for (const [address, read] of own.files) assert.ok(read().equals(none.files.get(address)()), address);
  });

  test('serves a picture a value leads to at an address that holds in every stylesheet, on the site and in a preview below a base', () => {
    const fill = String.raw`url("marks/pict\75 re.svg") center / cover, clamp(1rem,  2vw, 3rem)`;
    const root = newFolder({ 'content/design/design.json': design(fill), 'content/design/marks/picture.svg': '<svg/>' });
    for (const base of ['/', '/_konzilo/preview/']) {
      const { folder: at, stylesheet, files } = servedDesign(drawnDesign(root), '_astro', base);
      const css = files.get(stylesheet)().toString();
      assert.ok(files.has(`${at}marks/picture.svg`));
      const value = `${VALUE}: url("${base.slice(0, -1)}${at}marks/picture.svg") center / cover, clamp(1rem,  2vw, 3rem);`;
      assert.ok(css.includes(value), css.split('\n').find((line) => line.includes(VALUE)));
      assert.ok(heldDesign(drawnDesign(root), { folder: at }, base).includes(value));
    }
  });

  // What the build says it has taken, as the store of the site's design asks of it.
  test('is the design before of whoever saved it, once the site has taken it, though they are an Admin no more', async () => {
    const forgejo = sourceForgejo({ 'settings.json': '{"title": "The Harbour"}' });
    const by = (login) => ({ by: login, admin: ['ada', 'bo'].includes(login) });
    let build = null;
    const built = async (login) => {
      const files = Object.fromEntries(['settings.json', ...Object.keys(forgejo.files()).filter((path) => path.startsWith('design/'))].map((path) => [path, forgejo.bytes(path)]));
      build = await taken(files, { ledger: build?.ledger ?? null, changes: { 'design/design.json': by(login), 'design/saved.json': by(login), 'settings.json': by('ada') } });
      return build.refusals.map(({ name }) => name);
    };
    const asBo = (color) => forgejo.push({ 'design/design.json': design(color), 'design/saved.json': `"${color}"` }, { login: 'bo', message: `Import the design ${color}.zip` });
    const store = () => designStore({ forgejo: 'http://forgejo', repository: 'harbour/source', token: 'secret', runs: runningRelease(), known: forgejo.known({ built: () => build?.design ?? null }), get: forgejo.get, pause: async () => {} });
    const standing = async () => {
      const { now, before, inUse } = await store().standingDesign();
      return [now.file ?? null, before?.file ?? null, inUse];
    };
    // While Bo was an Admin.
    const teal = asBo('teal');
    assert.deepEqual(await built('bo'), []);
    // And after: what the site took stands, and what Bo pushes now is as any other's, the same design too.
    assert.deepEqual(await standing(), ['teal.zip', null, true]);
    assert.equal((await store().standingDesign()).before.standard, true);
    forgejo.push({ 'design/design.json': design('plum') }, { login: 'bo', message: 'Import the design plum.zip' });
    assert.deepEqual(await standing(), ['teal.zip', null, true]);
    await store().importDesign(Buffer.from(design('gold')), { file: 'gold.zip' });
    assert.deepEqual(await standing(), ['gold.zip', 'teal.zip', false], 'the site is not drawn in it yet');
    assert.deepEqual(await built('ada'), []);
    assert.deepEqual(await standing(), ['gold.zip', 'teal.zip', true]);
    forgejo.push({ 'design/design.json': design('teal') }, { login: 'ebba', message: 'Import the design teal.zip' });
    assert.deepEqual(await standing(), ['gold.zip', 'teal.zip', true], 'a design taken from one is not another\'s to put back');
    assert.equal((await store().standingDesign()).before.commit, teal);
    // Neither the ledger nor the build's record says who saved it.
    assert.equal(build.design.settings, createHash('sha256').update(forgejo.bytes('settings.json')).digest('hex'));
    assert.deepEqual(build.design.taken, build.ledger.design.taken);
    assert.equal(build.design.taken.length, 2);
    assert.ok(build.design.taken.every((one) => /^[0-9a-f]{64}$/.test(one)));
    const { saved } = await store().previousDesign();
    assert.equal(saved.file, 'teal.zip');
  });

  test('leads to a picture however its address is written, in a stylesheet of its own and in one a page holds', () => {
    for (const written of ['url(marks/picture.svg)', String.raw`url("marks/pict\75 re.svg")`, 'image-set("marks/picture.svg" 1x)', '-webkit-image-set(url(marks/picture.svg) 1x)']) {
      const drawn = drawnDesign(newFolder({ 'content/design/design.json': design(`${written} repeat, #FFF`), 'content/design/marks/picture.svg': '<svg/>' }));
      const { folder: at, stylesheet, files } = servedDesign(drawn, '_astro', '/below/');
      for (const css of [files.get(stylesheet)().toString(), heldDesign(drawn, { folder: at }, '/below/')]) {
        const [, value] = new RegExp(`${VALUE}: (.*);`).exec(css);
        assert.ok(value.includes(`"/below${at}marks/picture.svg"`) && value.endsWith(' repeat, #FFF'), `${written}: ${value}`);
      }
    }
  });

  test('leads a picture a value names to its file', async () => {
    const root = newFolder({ 'content/design/design.json': design('url("marks/a.svg")'), 'content/design/marks/a.svg': '<svg/>' });
    assert.equal(siteDesign(root).files['marks/a.svg'], join(root, 'content/design/marks/a.svg'));
  });
});
