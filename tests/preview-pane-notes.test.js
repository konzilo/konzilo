// What the preview's pane says above the page of a draft the site refuses (ADR 0032), which
// collections' bodies are the structure field's, which tells each refusal in place, and which
// blocks the pane tells the page to mark once a draft is answered.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { marksTold, refusedWords, structuredCollections } from '../src/cms/preview/template.js';
import { STRUCTURE_WIDGET } from '../src/cms/structure/widget.js';

const marked = [{ path: '2', count: 1, before: true }];

test('a refused draft that is not drawn has the last good page named above it, or that there is none', () => {
  assert.equal(refusedWords({ address: '/a/', marked: [] }, false), 'preview.refused');
  assert.equal(refusedWords({ address: '/a/', marked: [] }, true), 'preview.refused');
  assert.equal(refusedWords({ address: null, marked: [] }, true), 'preview.refusedNoPage');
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

// The page is not drawn again for a draft that changes nothing it shows, so the pane tells it the
// blocks the preview answered as marked.
test('the pane tells the page the blocks an answer marks, each by its mark on the page, and none for a draft the site takes', () => {
  assert.deepEqual(marksTold({ phase: 'shown', refusals: [{}, {}, {}], marked: [{ path: '2', count: 2, before: true }, { path: '3.1', count: 1, before: false }] }), [{ block: '1', count: 2, before: true }, { block: '2.0', count: 1, before: false }]);
  assert.deepEqual(marksTold({ phase: 'shown', refusals: [], marked: [] }), []);
});

test('the pane tells the page nothing of a draft that is not drawn, whose last good page keeps the marks it has, nor before a draft is answered', () => {
  assert.equal(marksTold({ phase: 'shown', refusals: [{}], marked: [] }), null);
  assert.equal(marksTold({ phase: 'opening', refusals: [], marked: [] }), null);
  assert.equal(marksTold({ phase: 'off', refusals: [], marked }), null);
});
