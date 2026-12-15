// What the preview's pane says above the page of a draft the site refuses (ADR 0032), and which
// collections' bodies are the structure field's, which tells each refusal in place.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { refusedWords, structuredCollections } from '../src/cms/preview/template.js';
import { STRUCTURE_WIDGET } from '../src/cms/structure/widget.js';

const marked = [{ path: '2', count: 1, before: true }];

test('a refused draft that is not drawn has the last good page named above it, or that there is none', () => {
  assert.equal(refusedWords({ address: '/a/', marked: [] }, false), 'preview.refused');
  assert.equal(refusedWords({ address: '/a/', marked: [] }, true), 'preview.refused');
  assert.equal(refusedWords({ address: null, marked: [] }, true), 'preview.refusedNoPage');
});

// A refused coming version leaves its post as it is, which is the page below it (ADR 0098).
test('a refused coming version that is not drawn has its post\'s page, without it, named above it', () => {
  assert.equal(refusedWords({ address: '/a/', marked: [] }, false, true), 'preview.refusedVersion');
  assert.equal(refusedWords({ address: null, marked: [] }, false, true), 'preview.refusedNoPage');
  assert.equal(refusedWords({ address: '/a/', marked }, false, true), 'preview.refusedMarked');
  assert.equal(refusedWords({ address: '/a/', marked }, true, true), null);
});

test('a draft drawn with its refused blocks marked has no note in a body of the structure field, and one that says what to change in any other', () => {
  assert.equal(refusedWords({ address: '/a/', marked }, true), null);
  assert.equal(refusedWords({ address: '/a/', marked }, false), 'preview.refusedMarked');
});

test('a collection\'s body is the structure field\'s where its type chooses that field', () => {
  const collections = [
    { name: 'pages', fields: [{ name: 'title', widget: 'string' }, { name: 'body', widget: STRUCTURE_WIDGET }] },
    { name: 'articles', fields: [{ name: 'body', widget: 'konzilo-body' }] },
    { name: 'settings', files: [] },
  ];
  assert.deepEqual([...structuredCollections({ collections })], ['pages']);
  assert.deepEqual([...structuredCollections({})], []);
});
