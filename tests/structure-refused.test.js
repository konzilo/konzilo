// Where the structure field's tree marks a body's refusals (ADR 0065): the line round the block a
// refusal is about and round the component the page marks for it, with none between the two; on
// the deepest open level of a block folded away; whole on the one that is selected; and the
// refusals each row's mark stands for, which add up to those the body has.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { parseBody } from '../src/cms/structure/model.js';
import { refusedIn } from '../src/cms/structure/refused.js';

// A section that holds a heading, a list of two items and a section with a paragraph, and a
// paragraph after it.
const BODY = '::::section\n\n## Heading\n\n- One\n- Two\n\n:::section\n\nWithin.\n\n:::\n\n::::\n\nAfter.';
const refusal = (path, line = 1, more = {}) => ({ locale: null, field: null, block: { path, name: 'x' }, line, reason: `at ${path}`, ...more });

// The tree with every level open, but those named by their paths from 0.
const tree = (folded = []) => {
  const root = parseBody(BODY);
  const at = (path) => path.split('.').reduce((node, step) => node.children[Number(step)], root);
  const open = new Set(['0', '0.1', '0.2'].filter((path) => !folded.includes(path)).map(at));
  return { root, at, open };
};
// Each line as [the node's path from 0, how it is drawn], in the tree's order.
const linesOf = ({ root, at, open }, { refusals, marked, selected = null }) => {
  const found = refusedIn(root, { refusals, marked, open, selected: selected === null ? null : at(selected) });
  return ['0', '0.0', '0.1', '0.1.0', '0.1.1', '0.2', '0.2.0', '1'].filter((path) => found.lines.has(at(path))).map((path) => [path, found.lines.get(at(path))]);
};

describe('the line round a refused block in the tree', () => {
  test('stands on the block and on the component it stands in, with none on a level between them', () => {
    assert.deepEqual(linesOf(tree(), { refusals: [refusal('1.2.2')] }), [['0', 'dashed'], ['0.1.1', 'dashed']]);
    assert.deepEqual(linesOf(tree(), { refusals: [refusal('1.1')] }), [['0', 'dashed'], ['0.0', 'dashed']]);
  });

  test('stands on a refused component alone, and on a block at the top of the body that stands in none', () => {
    assert.deepEqual(linesOf(tree(), { refusals: [refusal('1.3')] }), [['0.2', 'dashed']]);
    assert.deepEqual(linesOf(tree(), { refusals: [refusal('2')] }), [['1', 'dashed']]);
  });

  test('stands on the component the page marks, where the preview answers that it is one further out', () => {
    assert.deepEqual(linesOf(tree(), { refusals: [refusal('1.3.1')] }), [['0.2', 'dashed'], ['0.2.0', 'dashed']]);
    assert.deepEqual(linesOf(tree(), { refusals: [refusal('1.3.1')], marked: [{ path: '1', count: 1, before: true }] }), [['0', 'dashed'], ['0.2.0', 'dashed']]);
  });

  test('stands on the deepest open level of a block folded away, and goes inwards as the levels are opened', () => {
    const refusals = [refusal('1.2.2')];
    assert.deepEqual(linesOf(tree(['0']), { refusals }), [['0', 'dashed']]);
    assert.deepEqual(linesOf(tree(['0.1']), { refusals }), [['0', 'dashed'], ['0.1', 'dashed']]);
    assert.deepEqual(linesOf(tree(), { refusals }), [['0', 'dashed'], ['0.1.1', 'dashed']]);
    // A level open within a folded one is not in sight.
    const within = tree(['0']);
    assert.deepEqual(linesOf(within, { refusals: [refusal('1.3.1')] }), [['0', 'dashed']]);
  });

  test('is whole on the one that is selected, and dashed on the others', () => {
    const refusals = [refusal('1.1'), refusal('2')];
    assert.deepEqual(linesOf(tree(), { refusals, selected: '0.0' }), [['0', 'dashed'], ['0.0', 'whole'], ['1', 'dashed']]);
    assert.deepEqual(linesOf(tree(), { refusals, selected: '0' }), [['0', 'whole'], ['0.0', 'dashed'], ['1', 'dashed']]);
    assert.deepEqual(linesOf(tree(), { refusals, selected: '1' }), [['0', 'dashed'], ['0.0', 'dashed'], ['1', 'whole']]);
  });

  test('is on no block without a refusal, selected or not', () => {
    assert.deepEqual(linesOf(tree(), { refusals: [refusal('2')], selected: '0.2' }), [['1', 'dashed']]);
    assert.deepEqual(linesOf(tree(), { refusals: [], selected: '0' }), []);
  });

  test('stands on the nearest block above where the tree holds none at the path, as for a table\'s cell', () => {
    const root = parseBody('| A | B |\n| - | - |\n| 1 | 2 |\n\nAfter.');
    const found = refusedIn(root, { refusals: [refusal('1.2.1')] });
    assert.deepEqual([...found.lines], [[root.children[0], 'dashed']]);
    assert.deepEqual([...found.told.get(root.children[0])].map(({ reason }) => reason), ['at 1.2.1']);
  });

  test('stands on the block written at the refusal\'s line where its path names no block of the page, as a footnote\'s text', () => {
    const root = parseBody('Words[^a].\n\nMore.\n\n[^a]: A note.');
    const found = refusedIn(root, { refusals: [refusal('footnote a', 5)] });
    assert.deepEqual([...found.lines], [[root.children[2], 'dashed']]);
  });
});

describe('the marks on the tree\'s rows', () => {
  const refusals = [refusal('1', 1), refusal('1.1', 3), refusal('1.2.2', 6), refusal('1.2.2', 6, { attribute: 'x' }), refusal('2', 14)];
  const marksOf = (shown) => {
    const found = refusedIn(shown.root, { refusals, open: shown.open });
    return ['0', '0.0', '0.1', '0.1.0', '0.1.1', '0.2', '0.2.0', '1'].filter((path) => found.marks.has(shown.at(path))).map((path) => [path, found.marks.get(shown.at(path)).map((one) => one.block.path)]);
  };

  test('stand on each refused block\'s row, with every refusal of the block', () => {
    assert.deepEqual(marksOf(tree()), [['0', ['1']], ['0.0', ['1.1']], ['0.1.1', ['1.2.2', '1.2.2']], ['1', ['2']]]);
  });

  test('stand on the deepest open level of a block folded away, and add up to the refusals the body has', () => {
    assert.deepEqual(marksOf(tree(['0.1'])), [['0', ['1']], ['0.0', ['1.1']], ['0.1', ['1.2.2', '1.2.2']], ['1', ['2']]]);
    assert.deepEqual(marksOf(tree(['0'])), [['0', ['1', '1.1', '1.2.2', '1.2.2']], ['1', ['2']]]);
    for (const folded of [[], ['0'], ['0.1'], ['0.2'], ['0', '0.1']]) assert.equal(marksOf(tree(folded)).reduce((sum, [, held]) => sum + held.length, 0), refusals.length);
  });

  test('each block is told its own refusals, folded away or not', () => {
    const shown = tree(['0']);
    const found = refusedIn(shown.root, { refusals, open: shown.open });
    assert.deepEqual(found.told.get(shown.at('0.1.1')).map((one) => one.attribute ?? null), [null, 'x']);
    assert.deepEqual(found.told.get(shown.at('0')).map((one) => one.block.path), ['1']);
    assert.equal(found.told.has(shown.at('0.1')), false);
  });
});
