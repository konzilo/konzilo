// A table's note in the site's search: the index takes its text as the body's, after the table's,
// as a reader reads the page (ADR 0021).

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { searchDocuments } from '../src/search.js';

const site = { language: 'en_GB', images: { smallestWidth: 400, displayWidth: 1280 }, search: { address: '/search/' }, types: { article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph', 'table'] } } };
const BODY = '<figure>\n<table>\n<caption>What we packed</caption>\n<thead>\n<tr><th>Item</th></tr>\n</thead>\n<tbody>\n<tr><td>Tent</td></tr>\n</tbody>\n</table>\n<figcaption>Source: the <em>packing</em> list</figcaption>\n</figure>\n\nAfter.';

test("holds a table's note in the body, after the table's text", () => {
  const content = mkdtempSync(join(tmpdir(), `konzilo-search-note-${process.pid}-`));
  try {
    mkdirSync(join(content, 'articles'));
    writeFileSync(join(content, 'articles/packed.md'), `---\ntitle: "Packed"\ndate: 2026-10-01T08:00:00Z\nheadline: "Packed"\nauthors: []\ncategory: []\ntopics: []\n---\n\n${BODY}\n`);
    const { documents } = searchDocuments({ site, content });
    assert.equal(documents[0].body, 'What we packed Item Tent Source: the packing list After.');
  } finally {
    rmSync(content, { recursive: true, force: true });
  }
});
