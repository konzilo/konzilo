// Where the structure field's Markdown marks a body's refusals (ADR 0065): the red line down the
// side of a container directive that has a refusal and of the one the page marks for a refused
// block it holds; the band behind a refused block that is no container directive, a leaf
// directive among them; and the block whose refusals are told under the text for the line the
// caret is on, the innermost refused block that line is in.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { blockLines } from '../src/cms/structure/block-lines.js';
import { refusedLines } from '../src/cms/structure/refused-lines.js';

// A section that holds a heading, a list of two items and a section with a paragraph, and a
// paragraph after it, each line by its number from 0.
const LINES = [
  '::::section', //  0
  '', //             1
  '## Heading', //   2
  '', //             3
  '- One', //        4
  '- Two', //        5
  '', //             6
  ':::section', //   7
  '', //             8
  'Within.', //      9
  'More.', //       10
  '', //            11
  ':::', //         12
  '', //            13
  '::::', //        14
  '', //            15
  'After.', //      16
];
const refusal = (path, line = 1, more = {}) => ({ locale: null, field: null, block: { path, name: 'x' }, line, reason: `at ${path}`, ...more });
const found = (given, text = LINES.join('\n')) => refusedLines(blockLines(text), given);
const drawn = (given, text) => {
  const { rules, bands } = found(given, text);
  return { rules: [...rules], bands: bands.map(({ key, line, end }) => [key, line, end]) };
};

describe('the red line down the side of a directive in the Markdown', () => {
  test('stands on a container directive that has a refusal, which has no band of a block', () => {
    assert.deepEqual(drawn({ refusals: [refusal('1')] }), { rules: ['0'], bands: [] });
    assert.deepEqual(drawn({ refusals: [refusal('1.3')] }), { rules: ['0.2'], bands: [] });
  });

  test('stands on the directive that holds a refused block, the nearest round it, with none on a level between or beyond', () => {
    assert.deepEqual(drawn({ refusals: [refusal('1.1')] }).rules, ['0']);
    assert.deepEqual(drawn({ refusals: [refusal('1.3.1')] }).rules, ['0.2']);
    assert.deepEqual(drawn({ refusals: [refusal('1.2.2')] }).rules, ['0']);
  });

  test('stands on the directive the page marks, where the preview answers that it is one further out', () => {
    assert.deepEqual(drawn({ refusals: [refusal('1.3.1')], marked: [{ path: '1', count: 1, before: true }] }).rules, ['0']);
    assert.deepEqual(drawn({ refusals: [refusal('1.3')], marked: [{ path: '1', count: 1, before: true }] }).rules, ['0', '0.2']);
  });

  test('stands on none for a refused block at the top of the body, and for a body with no refusal', () => {
    assert.deepEqual(drawn({ refusals: [refusal('2')] }).rules, []);
    assert.deepEqual(drawn({ refusals: [] }), { rules: [], bands: [] });
    assert.deepEqual(drawn({}), { rules: [], bands: [] });
  });
});

describe('the band behind a refused block that is no container directive', () => {
  test('lies behind every line the block is written on', () => {
    assert.deepEqual(drawn({ refusals: [refusal('1.1')] }).bands, [['0.0', 2, 2]]);
    assert.deepEqual(drawn({ refusals: [refusal('1.3.1')] }).bands, [['0.2.0', 9, 10]]);
    assert.deepEqual(drawn({ refusals: [refusal('2')] }).bands, [['1', 16, 16]]);
  });

  test('lies behind a list\'s item, and behind the whole list where the list is refused', () => {
    assert.deepEqual(drawn({ refusals: [refusal('1.2.2')] }).bands, [['0.1.1', 5, 5]]);
    assert.deepEqual(drawn({ refusals: [refusal('1.2')] }).bands, [['0.1', 4, 5]]);
  });

  test('lies behind a refused leaf directive, which has no line down its side', () => {
    assert.deepEqual(drawn({ refusals: [refusal('2')] }, 'Before.\n\n::toc{depth="9"}\n\nAfter.'), { rules: [], bands: [['1', 2, 2]] });
    // It is the component the page marks, so the directive round it has no red line for it.
    assert.deepEqual(drawn({ refusals: [refusal('1.1')] }, ':::section\n\n::toc{depth="9"}\n\n:::'), { rules: [], bands: [['0.0', 2, 2]] });
  });

  test('is one for a block with several refusals, and they come in the body\'s order', () => {
    assert.deepEqual(drawn({ refusals: [refusal('2', 17), refusal('1.1', 3), refusal('1.1', 3, { attribute: 'x' })] }).bands, [['0.0', 2, 2], ['1', 16, 16]]);
  });

  test('lies behind the nearest block above that is written, where none is at the path, as for a table\'s cell', () => {
    assert.deepEqual(drawn({ refusals: [refusal('1.2.1')] }, '| A | B |\n| - | - |\n| 1 | 2 |\n\nAfter.').bands, [['0', 0, 2]]);
  });

  test('lies behind the block written at the refusal\'s line where its path names no block of the page, as a footnote\'s text', () => {
    assert.deepEqual(drawn({ refusals: [refusal('footnote a', 5)] }, 'Words[^a].\n\nMore.\n\n[^a]: A note.').bands, [['2', 4, 4]]);
  });

  test('is none for a refusal of a block the text no longer holds', () => {
    assert.deepEqual(drawn({ refusals: [refusal('7'), refusal('footnote a', 40)] }), { rules: [], bands: [] });
  });
});

describe('the block whose refusals are told for a line of the Markdown', () => {
  const refusals = [refusal('1', 1), refusal('1.1', 3), refusal('1.2.2', 6), refusal('1.2.2', 6, { attribute: 'x' }), refusal('2', 17)];
  const toldAt = (line, given = refusals) => {
    const told = found({ refusals: given }).at(line);
    return told === null ? null : [told.block.key, told.refusals.map((one) => one.attribute ?? one.block.path)];
  };

  test('is the refused block the line is written in, with every refusal of that block', () => {
    assert.deepEqual(toldAt(2), ['0.0', ['1.1']]);
    assert.deepEqual(toldAt(5), ['0.1.1', ['1.2.2', 'x']]);
    assert.deepEqual(toldAt(16), ['1', ['2']]);
  });

  test('is the innermost refused block round the line, where the block the line is in has none', () => {
    assert.deepEqual(toldAt(0), ['0', ['1']]);
    assert.deepEqual(toldAt(4), ['0', ['1']]);
    assert.deepEqual(toldAt(9), ['0', ['1']]);
    assert.deepEqual(toldAt(14), ['0', ['1']]);
    assert.deepEqual(toldAt(9, [refusal('1', 1), refusal('1.3', 8)]), ['0.2', ['1.3']]);
  });

  test('is none for a line in no refused block', () => {
    assert.equal(toldAt(15), null);
    assert.equal(toldAt(9, [refusal('2', 17)]), null);
    assert.equal(toldAt(0, []), null);
  });

  test('every block a refusal stands on is given with its refusals, down the page', () => {
    assert.deepEqual(found({ refusals }).stands.map(({ block, refusals: held }) => [block.key, block.line, held.length]), [['0', 0, 1], ['0.0', 2, 1], ['0.1.1', 5, 2], ['1', 16, 1]]);
  });
});
