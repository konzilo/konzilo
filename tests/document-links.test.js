// A link in body text to a document (ADR 0035): the page draws the document's type and size after
// it, from its facts file, `<span class="kn-content-file">PDF, 2.4 MB</span>`, the size in the
// page's language's decimal mark, so that a visitor knows what the link opens before opening it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { withDocumentFiles } from '../src/astro/document-links.js';
import { documentSizeText } from '../src/format/documents.js';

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

describe('a link to a document in a body', () => {
  const FACTS = { 'annual-report': { title: 'Annual report', type: 'pdf', size: 2_400_000, pages: 48, hash: 'a'.repeat(64), cover: null } };
  const facts = (slug) => FACTS[slug] ?? null;
  const drawn = (html, locale = 'en_GB', base = '/') => withDocumentFiles(html, { locale, facts, base });

  test('is followed by the document\'s type and size', () => {
    assert.equal(drawn('<p>Read <a href="/documents/annual-report.pdf">the report</a>.</p>'), `<p>Read <a href="/documents/annual-report.pdf">the report</a> <span class="kn-content-file">PDF, 2.4${NBSP}MB</span>.</p>`);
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
