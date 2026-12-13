// Which block is selected in a field, as the field tells the preview's pane of it.

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { SELECTED_EVENT } from '../src/cms/preview/paths.js';
import { selectedIn, tellSelected } from '../src/cms/preview/selected.js';

// The editor's window, which Node is not: what hears an event there.
const editor = new EventTarget();
globalThis.dispatchEvent = (event) => editor.dispatchEvent(event);
const heard = [];
editor.addEventListener(SELECTED_EVENT, ({ detail }) => heard.push(detail));
afterEach(() => {
  heard.length = 0;
  tellSelected(null);
  tellSelected(null, 'sv');
  tellSelected(null, 'en');
});

test('a field tells the block selected in it, by its path, or that none is', () => {
  tellSelected('2.1');
  tellSelected(null);
  assert.deepEqual(heard, [{ path: '2.1', locale: null }, { path: null, locale: null }]);
});

test('a pane that comes later finds the block selected in the field of its language', () => {
  tellSelected('2.1', 'sv');
  tellSelected('0', 'en');
  assert.equal(selectedIn('sv'), '2.1');
  assert.equal(selectedIn('en'), '0');
  assert.equal(selectedIn('fi'), null);
});

test('a pane with no language, as on a site in one language, finds the block last told of', () => {
  assert.equal(selectedIn(null), null);
  tellSelected('3', 'en');
  assert.equal(selectedIn(null), '3');
  tellSelected(null, 'en');
  assert.equal(selectedIn(null), null);
});
