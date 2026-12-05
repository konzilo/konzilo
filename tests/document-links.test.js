// A link in body text to a document (ADR 0035): the page draws the document's type and size after
// it, from its facts file, `<span class="kn-content-file">PDF, 2.4 MB</span>`, the size in the
// page's language's decimal mark, so that a visitor knows what the link opens before opening it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { treeWithDocumentLabels, withDocumentLabels } from '../src/astro/document-links.js';
import { bodyTree } from '../src/astro/directives.js';
import { treeHtml } from './lib/tree-html.js';
import { documentSizeText, factsText, readFacts } from '../src/format/documents.js';

const NBSP = ' ';

describe('a document\'s size in words', () => {
  test('is in decimal units, one decimal below ten of them, in the language\'s decimal mark', () => {
    assert.equal(documentSizeText(2_400_000, 'en_GB'), `2.4${NBSP}MB`);
    assert.equal(documentSizeText(2_400_000, 'sv_SE'), `2,4${NBSP}MB`);
    assert.equal(documentSizeText(2_000_000, 'en_GB'), `2${NBSP}MB`, 'with no decimal of nothing');
    assert.equal(documentSizeText(48_700_000, 'sv_SE'), `49${NBSP}MB`);
    assert.equal(documentSizeText(340_499, 'en_GB'), `340${NBSP}kB`);
    assert.equal(documentSizeText(999_600, 'en_GB'), `1${NBSP}MB`, 'what rounds up to a thousand of one is one of the next');
    assert.equal(documentSizeText(512, 'en_GB'), `512${NBSP}B`);
    assert.equal(documentSizeText(1_250, 'sv-SE'), `1,3${NBSP}kB`, 'a language tag as well as a locale');
  });
});

// What reads a document's facts file raw, the build's, the dev server's and a body's link to it,
// reads it one way, as the intake writes it.
describe('a document\'s facts file, read raw', () => {
  const HASH = 'a'.repeat(64);
  const facts = { title: 'Annual report', type: 'pdf', size: 2_400_000, pages: 48, hash: HASH, cover: null };

  test('is read as the intake writes it', () => {
    assert.deepEqual(readFacts(factsText(facts)), facts);
    assert.deepEqual(readFacts(Buffer.from(factsText({ ...facts, title: { en_GB: 'Annual report', sv_SE: 'Årsredovisning' }, pages: null }))).title, { en_GB: 'Annual report', sv_SE: 'Årsredovisning' });
  });

  test('is none without a type the site takes, a size in whole bytes, or a SHA-256', () => {
    const written = JSON.parse(factsText(facts));
    for (const [what, value] of [['type', 'docx'], ['size', 2.5], ['size', -1], ['size', '2400000'], ['hash', HASH.toUpperCase()], ['hash', HASH.slice(1)], ['hash', undefined]]) {
      assert.equal(readFacts(JSON.stringify({ ...written, [what]: value })), null, `${what}: ${value}`);
    }
    for (const text of ['', 'not json', 'null', '[]']) assert.equal(readFacts(text), null, text);
  });

  test('of an image document says its type, with no pages and no cover, whatever it is given', () => {
    for (const type of ['jpeg', 'png', 'webp']) {
      const cover = { src: '../media/cover-a1b2c3d4e5.webp', alt: '' };
      assert.deepEqual(readFacts(factsText({ ...facts, type, cover })), { ...facts, type, pages: null, cover: null }, type);
    }
  });
});

describe('a link to a document in a body', () => {
  const FACTS = { 'annual-report': { title: 'Annual report', type: 'pdf', size: 2_400_000, pages: 48, hash: 'a'.repeat(64), cover: null } };
  const facts = (slug) => FACTS[slug] ?? null;
  const drawn = (html, locale = 'en_GB', base = '/') => withDocumentLabels(html, { locale, facts, base });

  test('is followed by the document\'s type and size', () => {
    assert.equal(drawn('<p>Read <a href="/documents/annual-report.pdf">the report</a>.</p>'), `<p>Read <a href="/documents/annual-report.pdf">the report</a> <span class="kn-content-file">PDF, 2.4${NBSP}MB</span>.</p>`);
  });

  test('to an image document is followed by its type, as a file\'s is, and only at its own type', () => {
    const images = { photo: { ...FACTS['annual-report'], type: 'jpeg', pages: null }, chart: { ...FACTS['annual-report'], type: 'webp', pages: null } };
    const labelled = (html) => withDocumentLabels(html, { locale: 'en_GB', facts: (slug) => images[slug] ?? null, base: '/' });
    assert.match(labelled('<p><a href="/documents/photo.jpeg">the photograph</a></p>'), new RegExp(`</a> <span class="kn-content-file">JPEG, 2.4${NBSP}MB</span>`));
    assert.match(labelled('<p><a href="/documents/chart.webp">the chart</a></p>'), /<span class="kn-content-file">WebP, /);
    assert.equal(labelled('<p><a href="/documents/photo.png">another type</a></p>'), '<p><a href="/documents/photo.png">another type</a></p>');
  });

  test('takes the page\'s language\'s decimal mark', () => {
    assert.match(drawn('<p><a href="/documents/annual-report.pdf">Årsredovisningen</a></p>', 'sv_SE'), new RegExp(`<span class="kn-content-file">PDF, 2,4${NBSP}MB</span>`));
  });

  test('is one whatever the link holds, and each link to it gets its own', () => {
    const html = '<p><a href="/documents/annual-report.pdf" rel="nofollow">the <strong>report</strong></a> and <a href="/documents/annual-report.pdf">again</a></p>';
    assert.equal(drawn(html).match(/kn-content-file/g).length, 2);
    assert.match(drawn(html), /<\/strong><\/a> <span class="kn-content-file">/);
  });

  test('is found below the site\'s base, as a share link\'s build has it', () => {
    assert.match(drawn('<p><a href="/share/abc/documents/annual-report.pdf">it</a></p>', 'en_GB', '/share/abc/'), /kn-content-file/);
  });

  test('leaves every other link, and one to a document with no facts, as it was', () => {
    for (const html of ['<p><a href="/documents/gone.pdf">gone</a></p>', '<p><a href="/blog/documents/annual-report.pdf">a path</a></p>', '<p><a href="https://example.com/documents/annual-report.pdf">elsewhere</a></p>', '<p><a href="/about/">about</a></p>', '<p>No link.</p>']) {
      assert.equal(drawn(html), html, html);
    }
  });
});

// A component's body as a tree (ADR 0068) holds the label as the page draws it, so that a
// component drawing its items' text from the tree draws it too.
describe('a link to a document in a component\'s tree', () => {
  const FACTS = { 'annual-report': { title: 'Annual report', type: 'pdf', size: 2_400_000, pages: 48, hash: 'a'.repeat(64), cover: null } };
  const options = { locale: 'en_GB', facts: (slug) => FACTS[slug] ?? null, base: '/' };

  test('is followed by the document\'s type and size, as in HTML, in a new tree', () => {
    const html = '<h2><a href="/documents/annual-report.pdf">Report</a></h2><p>Read <a href="/documents/annual-report.pdf">the <em>report</em></a> or <a href="/about/">about</a>.</p>';
    const tree = bodyTree(html);
    const before = treeHtml(tree);
    assert.equal(treeHtml(treeWithDocumentLabels(tree, options)), withDocumentLabels(html, options));
    assert.equal(treeHtml(tree), before, 'the tree given stays as it was');
  });

  test('is none at the top of a container\'s tree, whose slots are named by the index there, but is within its blocks', () => {
    const tree = bodyTree('<a href="/documents/annual-report.pdf">Loose</a><p><a href="/documents/annual-report.pdf">Within</a></p>');
    const labelled = treeWithDocumentLabels(tree, options, { top: false });
    assert.equal(labelled.children.length, tree.children.length);
    assert.equal(treeHtml(labelled), `<a href="/documents/annual-report.pdf">Loose</a><p><a href="/documents/annual-report.pdf">Within</a> <span class="kn-content-file">PDF, 2.4${NBSP}MB</span></p>`);
  });

  test('leaves a tree with no link to a document, and none at all, as it was', () => {
    const tree = bodyTree('<p><a href="/documents/gone.pdf">gone</a> and <a href="/about/">about</a></p>');
    assert.equal(treeWithDocumentLabels(tree, options), tree);
    assert.equal(treeWithDocumentLabels(null, options), null);
  });
});
