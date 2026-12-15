// Golden output: the hand-written fixtures and the examples of content-format.md are what
// the intake writes, byte for byte, and each is a fixed point: read as a source file, it
// comes out as it went in. The end-to-end case is the published demo content: as source
// files, through the intake and the real seam, it comes back.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isDraft, readPost } from '../src/demo-content.js';
import { demoSource, sourceFrom } from '../src/demo-source.js';
import { imagesFrom } from '../src/intake/images.js';
import { intake } from '../src/intake/index.js';
import { videosToAsk } from '../src/intake/videos.js';
import { isComingFolder } from '../src/format/coming-version.js';
import { VIDEO_FACTS } from '../src/format/embeds.js';
import { siteDescription } from '../src/site-description.js';
import { BODY_HEAD, contentFormat, exampleFile, markedExamples, siteOf } from './lib/content-format.js';
import { everyElement, namedImages, NOW, pageFile, pagePath, pageSource, run, sourcePost, written } from './lib/intake.js';

const root = fileURLToPath(new URL('./fixtures/', import.meta.url));
const core = fileURLToPath(new URL('../', import.meta.url));

const elements = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();

describe('each fixture is what the intake writes, and a fixed point', () => {
  for (const element of elements) {
    for (const name of readdirSync(join(root, element)).filter((file) => file.endsWith('.md')).sort()) {
      test(`${element}/${name}`, () => {
        const body = readFileSync(join(root, element, name), 'utf8').replace(/\n$/, '');
        const first = run({ [pagePath]: pageSource(body) }, everyElement);
        assert.deepEqual(first.refusals, []);
        assert.equal(written(first)['pages/hello-world.md'], pageFile(body));
        const second = run({ [pagePath]: pageSource(body) }, everyElement, { ledger: first.ledger });
        assert.deepEqual(written(second), written(first), 'a build that changes nothing writes the same');
      });
    }
  }
});

// The document's whole files, as a content folder holds them, by site. Its ledger is what
// a build before this one left, so that derived fields come out as the document shows.
const document = contentFormat();
const marked = markedExamples(document);
const LEDGER = '.post-ids.json';

function documentFiles(name) {
  return marked.checked
    .filter((example) => siteOf(example) === name && example.attributes.file && !example.attributes['reader-only'] && !example.attributes.tour)
    .map(exampleFile);
}

describe('the examples of content-format.md', () => {
  const site = siteDescription(marked.site);

  test('its whole files, as source files, come back byte for byte', () => {
    const published = documentFiles('');
    const expected = Object.fromEntries(published.map(({ path, contents }) => [path, contents]));
    const source = sourceFrom(site, published.filter(({ path }) => path !== LEDGER && path !== 'consent.json').map(({ path, contents }) => ({ path, content: contents })));
    // The originals the document's masters are made from.
    const named = [...new Set(published.flatMap(({ contents }) => [...contents.matchAll(/media\/([a-z0-9-]+\.(?:webp|svg))/g)].map(([, one]) => one)))];
    const files = [...source.map(({ path, content }) => ({ path, contents: content })), ...named.map((one) => ({ path: `media/${one}`, contents: 'an original' }))];
    const ledger = JSON.parse(expected[LEDGER]);
    const result = intake({ files, site, now: NOW, ledger, images: namedImages(), changes: {} });
    assert.deepEqual(result.refusals, []);
    const got = written(result);
    for (const [path, contents] of Object.entries(expected)) assert.equal(got[path], contents, path);
  });

  test('a site in several languages', () => {
    const languages = siteDescription(marked.sites.languages);
    const published = documentFiles('languages');
    const source = sourceFrom(languages, published.map(({ path, contents }) => ({ path, content: contents })));
    const result = intake({ files: source.map(({ path, content }) => ({ path, contents: content })), site: languages, now: NOW, images: namedImages() });
    assert.deepEqual(result.refusals, []);
    const got = written(result);
    for (const { path, contents } of published) assert.equal(got[path], contents, path);
  });

  test('a type of the site\'s own that takes a built-in taxonomy', () => {
    const events = siteDescription(marked.sites.events);
    const published = documentFiles('events');
    assert.ok(published.some(({ path }) => path.startsWith('events/')) && published.some(({ path }) => path.startsWith('topics/')));
    const source = sourceFrom(events, published.map(({ path, contents }) => ({ path, content: contents })));
    const result = intake({ files: source.map(({ path, content }) => ({ path, contents: content })), site: events, now: NOW, images: namedImages() });
    assert.deepEqual(result.refusals, []);
    const got = written(result);
    for (const { path, contents } of published) assert.equal(got[path], contents, path);
  });

  // A dataset's source file, with each row's state, gives the content file the document shows,
  // byte for byte, with the rows on the site's way alone.
  test('a site\'s datasets', () => {
    const datasets = siteDescription(marked.sites.datasets);
    const published = documentFiles('datasets');
    const paths = Object.keys(datasets.datasets).map((name) => `datasets/${name}.csv`).sort();
    assert.deepEqual(published.map(({ path }) => path).sort(), paths);
    assert.deepEqual(marked.sources.datasets.map(({ path }) => path).sort(), paths);
    const result = intake({ files: marked.sources.datasets, site: datasets, now: NOW, images: namedImages() });
    assert.deepEqual(result.refusals, []);
    const got = written(result);
    for (const { path, contents } of published) assert.equal(got[path], contents, path);
  });

  // A document's facts and the report that names it, from the document library's entries and the
  // seam's facts of their originals, as their LFS pointers give them.
  test('a type of the site\'s own whose posts name documents', () => {
    const reports = siteDescription(marked.sites.documents);
    const published = documentFiles('documents');
    assert.ok(published.some(({ path }) => path.startsWith('reports/')) && published.some(({ path }) => path.startsWith('documents/')));
    const facts = JSON.parse(published.find(({ path }) => path === 'documents/annual-report-2026.json').contents);
    const chart = JSON.parse(published.find(({ path }) => path === 'documents/price-chart-2026.json').contents);
    const files = [
      { path: 'document-library/d0c000000001.json', contents: JSON.stringify({ title: facts.title, slug: 'annual-report-2026', file: '/documents/annual-report-2026-5e2b7c0d91.pdf', pages: facts.pages, cover: { src: '/media/annual-report-2026-cover-a1b2c3d4e5.webp' } }) },
      { path: 'document-library/d0c000000002.json', contents: JSON.stringify({ title: 'Annex', slug: 'annual-report-2026-annex', file: '/documents/annex-0011223344.pdf', pages: 2 }) },
      { path: 'document-library/d0c000000003.json', contents: JSON.stringify({ title: chart.title, slug: 'price-chart-2026', file: '/documents/share-price-9a4c1e7b3d.png' }) },
      { path: 'reports/aaaaaaaaaaaa.md', contents: sourcePost({ title: 'Annual report', slug: 'annual-report', status: 'published', date: NOW.toISOString(), file: 'd0c000000001', annexes: ['d0c000000002', 'd0c000000003'] }, 'The year in figures.') },
    ];
    const pdf = Buffer.from('%PDF-1.7\n');
    const png = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1');
    const documents = (path) => {
      if (path.includes('share-price')) return { hash: chart.hash, size: chart.size, head: () => png, contents: () => png };
      return { hash: path.includes('annual') ? facts.hash : 'b'.repeat(64), size: path.includes('annual') ? facts.size : 1024, head: () => pdf, contents: () => pdf };
    };
    const result = intake({ files, site: reports, now: NOW, images: namedImages(), documents });
    assert.deepEqual(result.refusals, []);
    const got = written(result);
    for (const { path, contents } of published) assert.equal(got[path], contents, path);
  });

  test('its tour of every element', () => {
    const tour = marked.checked.find((one) => one.attributes.tour);
    const { path, contents } = exampleFile(tour);
    const body = contents.replace(/^---\n[\s\S]*?\n---\n\n/, '').replace(/\n$/, '');
    const result = run({ [pagePath]: sourcePost({ title: 'A tour of every element', slug: 'a-tour', status: 'published' }, body) }, site);
    assert.deepEqual(result.refusals, []);
    assert.equal(written(result)[path], contents);
  });

  for (const example of marked.checked.filter((one) => one.attributes.body && !one.attributes['reader-only'])) {
    test(`the body at line ${example.line}`, () => {
      const { path, contents } = exampleFile(example);
      const body = contents.slice(BODY_HEAD.length).replace(/\n$/, '');
      const of = siteOf(example) === '' ? site : siteDescription(marked.sites[siteOf(example)]);
      const result = run({ [pagePath]: sourcePost({ title: 'Example', slug: 'example', status: 'published' }, body), ...(of === site ? { 'categories/newsnewsnews.json': { name: 'News', slug: 'news' } } : {}) }, of);
      assert.deepEqual(result.refusals, []);
      assert.equal(written(result)[path], contents);
    });
  }
});

describe('the published demo content, as source files, through the intake and the real seam', () => {
  const site = siteDescription(JSON.parse(readFileSync(join(core, 'site-template/files/site-description.json'), 'utf8')));
  const demo = join(core, 'site-template/demo-content');
  const walk = (folder) => readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
  // A draft of the demo content publishes nothing, so nothing gives it back, and neither does a
  // coming version of a post, a draft or one that waits for a moment after the seeding.
  const drafted = (path) => path.endsWith('.md') && isDraft(readPost(readFileSync(path, 'utf8')).fields);
  const coming = (path) => isComingFolder(relative(demo, path).split('/')[0]);
  const expected = new Map(walk(demo).filter((path) => !drafted(path) && !coming(path)).map((path) => [relative(demo, path), readFileSync(path)]));

  const source = demoSource(site, demo).map(({ path, content }) => ({ path, contents: content }));
  // The services of the demo's videos answer what its content keeps of them, as they answered when
  // it was kept (ADR 0090).
  const kept = new Map([...expected].filter(([path]) => path.endsWith('.md')).flatMap(([, bytes]) => readPost(bytes.toString('utf8')).fields[VIDEO_FACTS] ?? []).map(({ address, ...facts }) => [address, facts]));
  const asked = new Map(videosToAsk({ files: source, site, ledger: null }).map(({ key, source: hash, videos }) => [key, { source: hash, videos: Object.fromEntries(videos.map(({ address }) => [address, kept.get(address) ?? { refused: true }])) }]));
  const once = async () => intake({
    files: source,
    site,
    videos: (key) => asked.get(key) ?? null,
    // The day the demo's registry says it last changed.
    now: new Date('2026-11-03T12:00:00Z'),
    images: await imagesFrom(source.filter(({ path }) => path.startsWith('media/'))),
  });

  test('gives back every file but a draft and a coming version, byte for byte where the format decides the bytes', async () => {
    const result = await once();
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(result.warnings, []);
    const got = new Map(result.files.map(({ path, contents }) => [path, Buffer.from(contents)]));
    // A demo site has no history of builds, so its folder holds no ledger.
    got.delete(LEDGER);
    assert.deepEqual([...got.keys()].sort(), [...expected.keys()].sort());
    for (const [path, bytes] of expected) {
      // A raster is re-encoded from its original, and the demo's originals are its masters,
      // so its bytes cannot come back, and a real original gives bytes of its own. Its name
      // holds its original's hash, which is what the content files hold on to, and that
      // does. An SVG is its own fixed point, and comes back.
      if (path.endsWith('.webp')) continue;
      assert.ok(got.get(path).equals(bytes), path);
    }
  });

  // A master made into an original would be a new original with a hash of its own, so the
  // text is held to its fixed point with images named by the hash they already hold.
  test('is a fixed point: the result, read as source files, gives the result', () => {
    const images = namedImages();
    const first = intake({ files: source, site, now: NOW, images });
    const again = sourceFrom(site, first.files.filter(({ path }) => path !== LEDGER && path !== 'consent.json').map(({ path, contents }) => ({ path, content: contents })));
    const second = intake({ files: again.map(({ path, content }) => ({ path, contents: content })), site, now: NOW, images });
    assert.deepEqual(second.refusals, []);
    const text = (result) => result.files.filter(({ path }) => path !== LEDGER && !path.startsWith('media/')).map(({ path, contents }) => [path, contents]);
    assert.deepEqual(text(second), text(first));
  });
});
