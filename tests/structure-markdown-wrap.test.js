// Whether the structure field's Markdown wraps its long lines: the editor's own choice, kept in
// the browser, and on at first.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepWrapping, wrapsLines } from '../src/cms/structure/markdown.js';

const storageOf = (held = {}) => ({
  held,
  getItem: (name) => held[name] ?? null,
  setItem(name, value) {
    held[name] = String(value);
  },
});
const failing = {
  getItem() {
    throw new Error('the browser keeps nothing');
  },
  setItem() {
    throw new Error('the browser keeps nothing');
  },
};

test('long lines wrap at first, where the browser holds no choice', () => {
  assert.equal(wrapsLines(storageOf()), true);
});

test('the choice is kept in the browser, under a name of the core\'s own, and read from it', () => {
  const storage = storageOf();
  keepWrapping(false, storage);
  assert.deepEqual(storage.held, { 'konzilo.markdown-wrap': 'off' });
  assert.equal(wrapsLines(storage), false);
  assert.equal(wrapsLines(storageOf({ 'konzilo.markdown-wrap': 'off' })), false, 'as another load of the editor reads it');
  keepWrapping(true, storage);
  assert.deepEqual(storage.held, { 'konzilo.markdown-wrap': 'on' });
  assert.equal(wrapsLines(storage), true);
});

test('where the browser keeps nothing, the choice lasts as long as the page does', () => {
  keepWrapping(false, failing);
  assert.equal(wrapsLines(failing), false);
  keepWrapping(true, failing);
  assert.equal(wrapsLines(failing), true);
});
