// A filtered list with no script: the keys that pair a control with a post, and the stylesheet's rule a row of controls
// and alternative a value. How the browser filters by them is held by tests/design/visitor-filters.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FILTER_GROUPS, FILTER_VALUES, filterKeys, itemMatches } from '../src/design/render/visitor-filters.js';

test('each control\'s key is its row\'s place and its value\'s, and a post carries the keys of its values', () => {
  const keys = filterKeys([
    { name: 'topics', options: [{ value: 'walks' }, { value: 'notes' }, { value: 'tools' }] },
    { name: 'category', options: [{ value: '' }, { value: '2026' }, { value: '2025' }] },
  ]);
  assert.deepEqual([...keys.get('topics')], [['walks', '1-1'], ['notes', '1-2'], ['tools', '1-3']]);
  assert.deepEqual([...keys.get('category')], [['2026', '2-1'], ['2025', '2-2']], 'a control for every value has no key');
  assert.equal(itemMatches(keys, { topics: ['tools', 'walks'], category: '2025' }), '1-1 1-3 2-2');
  assert.equal(itemMatches(keys, { topics: 'unknown', colour: ['red'] }), '');
  assert.equal(itemMatches(keys), '');
  const many = (count) => ({ name: 'many', options: Array.from({ length: count }, (_, i) => ({ value: `v${i}` })) });
  assert.doesNotThrow(() => filterKeys([many(FILTER_VALUES)]));
  assert.throws(() => filterKeys([many(FILTER_VALUES + 1)]), RangeError);
  assert.throws(() => filterKeys(Array.from({ length: FILTER_GROUPS + 1 }, (_, i) => ({ name: `g${i}`, options: [] }))), RangeError);
});

test('the stylesheet holds one rule a row and one alternative a value, up to the limits', () => {
  const css = readFileSync(new URL('../src/design/css/visitor-filters.css', import.meta.url), 'utf8');
  for (let g = 1; g <= FILTER_GROUPS; g++) {
    assert.ok(css.includes(`:has(> .kz-visitor-filters [data-konzilo-match^="${g}-"]:checked) [data-konzilo-item]:not(`), `group ${g}`);
    for (let v = 1; v <= FILTER_VALUES; v++) assert.ok(css.includes(`:has(> .kz-visitor-filters [data-konzilo-match="${g}-${v}"]:checked) [data-konzilo-matches~="${g}-${v}"]`), `${g}-${v}`);
  }
  assert.ok(!css.includes(`"${FILTER_GROUPS + 1}-`) && !css.includes(`-${FILTER_VALUES + 1}"`), 'nothing past the limits');
});
