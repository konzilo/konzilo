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
// The line each block opens on, from 1, by its path as a refusal names it.
const OPENS = { 1: 1, '1.1': 3, '1.2': 5, '1.2.1': 5, '1.2.2': 6, '1.3': 8, '1.3.1': 10, 2: 16 };
const refusal = (path, line = OPENS[path] ?? 1, more = {}) => ({ locale: null, field: null, block: { path, name: 'x' }, line, reason: `at ${path}`, ...more });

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
    const found = refusedIn(root, { refusals: [refusal('1.2.1', 3)] });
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
  const refusals = [refusal('1', 1), refusal('1.1', 3), refusal('1.2.2', 6), refusal('1.2.2', 6, { attribute: 'x' }), refusal('2', 16)];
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

// The tree counts the blocks of a body line by line, and the site's reader reads Markdown, so a
// refusal is placed by its line with its path, and an act is done to the block so found.
describe('a refusal where the tree counts blocks otherwise than the site', () => {
  const sections = (above) => `${above}\n\n:::section{surface="loud"}\n\nFirst.\n\n:::\n\n:::section\n\nSecond.\n\n:::`;
  const raised = (path) => ({ act: 'set', path, attribute: 'surface', value: 'raised' });

  test('stands on the block the site refused, with its act done to that block, under a heading with a line of words straight under it', () => {
    const root = parseBody(sections('## Title\nWords under it.'));
    const one = refusal('3', 4, { attribute: 'surface', acts: [raised('3')] });
    const found = refusedIn(root, { refusals: [one] });
    assert.deepEqual([...found.told.keys()], [root.children[1]], 'the first section');
    assert.deepEqual([...found.lines], [[root.children[1], 'dashed']]);
    assert.deepEqual(found.acts.get(one), [raised('2')]);
  });

  test('stands on the block the page marks by where the refused block stands', () => {
    const root = parseBody(sections('## Title\nWords under it.'));
    const found = refusedIn(root, { refusals: [refusal('3.1', 6)], marked: [{ path: '3', count: 1, before: true }], open: new Set(root.children) });
    assert.deepEqual([...found.lines.keys()], [root.children[1].children[0], root.children[1]]);
  });

  test('stands on the block that holds its line, with no button, where the tree reads the refused block together with another', () => {
    const root = parseBody('## Title\nWords **under** it.\n\nAfter.');
    const one = refusal('2', 2, { acts: [{ act: 'unmark', path: '2', mark: 'strong' }] });
    const found = refusedIn(root, { refusals: [one] });
    assert.deepEqual([...found.told.keys()], [root.children[0]]);
    assert.deepEqual(found.acts.get(one), [null]);
  });

  test('goes by the lines of the text the tree was read from, where that is written otherwise than the tree writes', () => {
    const text = 'Words.\n\n\n\n:::section{surface="loud"}\n\n:::';
    const root = parseBody(text);
    const one = refusal('2', 5, { acts: [raised('2')] });
    const found = refusedIn(root, { text, refusals: [one] });
    assert.deepEqual([...found.told.keys()], [root.children[1]]);
    assert.deepEqual(found.acts.get(one), [raised('2')]);
  });

  test('counts a paragraph whose own field holds two blocks as the blocks it writes, until the tree gives each its row', () => {
    const root = parseBody(sections('First of all.'));
    root.children[0].text = 'First of all.\n\nAnd **then**.';
    const [first, then] = [refusal('3', 5, { acts: [raised('3')] }), refusal('2', 3, { acts: [{ act: 'unmark', path: '2', mark: 'strong' }] })];
    const found = refusedIn(root, { refusals: [first, then] });
    assert.deepEqual([...found.told.keys()], [root.children[1], root.children[0]]);
    assert.deepEqual(found.acts.get(first), [raised('2')], 'the first section, the second block of the tree');
    assert.deepEqual(found.acts.get(then), [null], 'a block the tree has no row of its own for yet');
  });

  test('adds a block at the place the site counted, as the tree counts it, past a text that holds two blocks', () => {
    const root = parseBody(':::section\n\nFirst.\n\nLast.\n\n:::');
    root.children[0].children[0].text = 'First.\n\nSecond.';
    const add = (at) => ({ act: 'add', path: '1', block: 'heading', at });
    const one = refusal('1', 1, { acts: [add(1), add(2), add(3), add(4)] });
    // The site counts First, Second and Last, and the tree a text and Last.
    assert.deepEqual(refusedIn(root, { refusals: [one] }).acts.get(one), [add(1), null, add(2), add(3)]);
  });
});
