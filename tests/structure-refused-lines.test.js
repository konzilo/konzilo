// Where the structure field's Markdown marks a body's refusals (ADR 0065): the red line down the
// side of a container directive that has a refusal and of the one the page marks for a refused
// block it holds; the band behind a refused block that is no container directive, a leaf
// directive among them; and the block whose refusals are told under the text for the line the
// caret is on, the innermost refused block that line is in.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { bodyAfter } from '../src/cms/structure/acts.js';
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
// The line each block opens on, from 1, by its path as a refusal names it.
const OPENS = { 1: 1, '1.1': 3, '1.2': 5, '1.2.1': 5, '1.2.2': 6, '1.3': 8, '1.3.1': 10, 2: 17 };
const refusal = (path, line = OPENS[path] ?? 1, more = {}) => ({ locale: null, field: null, block: { path, name: 'x' }, line, reason: `at ${path}`, ...more });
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
    assert.deepEqual(drawn({ refusals: [refusal('2', 3)] }, 'Before.\n\n::toc{depth="9"}\n\nAfter.'), { rules: [], bands: [['1', 2, 2]] });
    // It is the component the page marks, so the directive round it has no red line for it.
    assert.deepEqual(drawn({ refusals: [refusal('1.1', 3)] }, ':::section\n\n::toc{depth="9"}\n\n:::'), { rules: [], bands: [['0.0', 2, 2]] });
  });

  test('is one for a block with several refusals, and they come in the body\'s order', () => {
    assert.deepEqual(drawn({ refusals: [refusal('2', 17), refusal('1.1', 3), refusal('1.1', 3, { attribute: 'x' })] }).bands, [['0.0', 2, 2], ['1', 16, 16]]);
  });

  test('lies behind the nearest block above that is written, where none is at the path, as for a table\'s cell', () => {
    assert.deepEqual(drawn({ refusals: [refusal('1.2.1', 3)] }, '| A | B |\n| - | - |\n| 1 | 2 |\n\nAfter.').bands, [['0', 0, 2]]);
  });

  test('lies behind the block written at the refusal\'s line where its path names no block of the page, as a footnote\'s text', () => {
    assert.deepEqual(drawn({ refusals: [refusal('footnote a', 5)] }, 'Words[^a].\n\nMore.\n\n[^a]: A note.').bands, [['2', 4, 4]]);
  });

  test('is none for a refusal of a block the text no longer holds', () => {
    assert.deepEqual(drawn({ refusals: [refusal('7', 40), refusal('footnote a', 40)] }), { rules: [], bands: [] });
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

// The field counts the blocks of a text line by line, and the site's reader reads Markdown: a
// line of words straight under a heading is a block of its own to the site, and a footnote's text
// none of the page's. A refusal names its block as the site counted.
describe('a refusal where the field counts blocks otherwise than the site', () => {
  const TOOLS = { components: { section: { name: 'section', element: 'section', label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', values: ['page', 'raised'], default: 'page' } } } }, levels: [2, 3, 4, 5, 6], words: { text: 'New text', heading: 'New heading', item: 'New item' } };
  const sections = (above) => `${above}\n\n:::section{surface="loud"}\n\nFirst.\n\n:::\n\n:::section\n\nSecond.\n\n:::`;
  const raised = (path) => ({ act: 'set', path, attribute: 'surface', value: 'raised' });
  // Where a refusal stands, the acts of it that have a button, and the text with the first done.
  const placed = (text, one) => {
    const { stands, acts } = refusedLines(blockLines(text), { refusals: [one] });
    const known = acts.get(one);
    return { on: stands.map(({ block }) => block.key), acts: known, after: known[0] ? bodyAfter(text, known[0], TOOLS) : null };
  };

  test('stands on the block the site refused, and its act is done to that block, under a heading with a line of words straight under it', () => {
    const text = sections('## Title\nWords under it.');
    const found = placed(text, refusal('3', 4, { attribute: 'surface', acts: [raised('3')] }));
    assert.deepEqual(found.on, ['1'], 'the first section, the second block as the field counts');
    assert.deepEqual(found.acts, [raised('2')]);
    assert.equal(found.after, text.replace('"loud"', '"raised"'));
    assert.deepEqual([...refusedLines(blockLines(text), { refusals: [refusal('3', 4)] }).rules], ['1']);
  });

  test('stands on the block the site refused under a list straight under a paragraph, and under a footnote\'s text', () => {
    assert.deepEqual(placed(sections('Words.\n- One\n- Two'), refusal('3', 5, { acts: [raised('3')] })).acts, [raised('2')]);
    const noted = sections('Words[^a].\n\n[^a]: A note.');
    const found = placed(noted, refusal('2', 5, { acts: [raised('2')] }));
    assert.deepEqual(found.on, ['2']);
    assert.equal(found.after, noted.replace('"loud"', '"raised"'));
  });

  test('stands on the block that holds its line, with no button, where the field reads the refused block together with another', () => {
    const text = '## A **bold** title\nWords **under** it.\n\nAfter.';
    const unmark = (path) => ({ act: 'unmark', path, mark: 'strong' });
    assert.deepEqual(placed(text, refusal('2', 2, { acts: [unmark('2')] })), { on: ['0'], acts: [null], after: null });
    assert.deepEqual(placed(text, refusal('1', 1, { acts: [unmark('1')] })), { on: ['0'], acts: [null], after: null }, 'the heading, which the field reads with the words under it');
    assert.deepEqual(placed('Words **here**\n- One', refusal('1', 1, { acts: [unmark('1')] })).acts, [null]);
  });

  test('has its button on a block of several lines that is one block to the site, wherever in it the refusal\'s line is', () => {
    const text = 'One line\\\nand **another**.';
    const found = placed(text, refusal('1', 2, { acts: [{ act: 'unmark', path: '1', mark: 'strong' }] }));
    assert.deepEqual(found.on, ['0']);
    assert.equal(found.after, 'One line\\\nand another.');
    assert.equal(placed('- One\n- Two **bold**\n  - within', refusal('1.2', 2, { acts: [{ act: 'unmark', path: '1.2', mark: 'strong' }] })).acts[0], null, 'an item that holds a list of its own');
  });

  test('knows a run of several lines for one block only where the first begins a paragraph and each of the others goes on with it', () => {
    const one = (text) => refusedLines(blockLines(text), { refusals: [refusal('1', 1, { acts: [{ act: 'unmark', path: '1', mark: 'strong' }] })] }).acts.values().next().value[0] !== null;
    assert.deepEqual(['Words **here**', 'Words **here**\\\nand on', '*Words* **here**\\\n**and** on', '[Words](/a/) **here**\\\n[and](/b/) on', '2026 **was**\\\n12 more'].map(one), [true, true, true, true, true]);
    assert.deepEqual(['---\nWords **here**', '[a]: /a/\nWords **here**', 'Words **here**\n===', 'Words **here**\n1. One', 'Words **here**\n* One', 'Words **here**\n| A |\n| - |', 'Words **here**\n> quoted', 'Words **here**\n::rule', '<pre>**a**', '$$', ' Words **here**', '[^a]: A **note**'].map(one), Array(12).fill(false));
  });

  test('does an act to a block round the refused one, and to one within it where each block on the way is one to the site', () => {
    const text = sections('## Title\nWords under it.').replace('First.', 'First.\n\n##### Deep');
    const level = (path) => ({ act: 'level', path, level: 2 });
    // The heading within the first section, refused, with an act done to the section round it.
    assert.deepEqual(placed(text, refusal('3.2', 8, { acts: [level('3.2'), raised('3')] })).acts, [level('2.2'), raised('2')]);
    // The section, refused, with an act done to the heading within it.
    assert.deepEqual(placed(text, refusal('3', 4, { acts: [level('3.2')] })).acts, [level('2.2')]);
    const merged = text.replace('First.\n\n#####', 'First.\n- One\n\n#####');
    assert.deepEqual(placed(merged, refusal('3', 4, { acts: [level('3.3'), raised('3')] })).acts, [null, raised('2')], 'the site counts a list the field reads with the words above it');
  });

  test('adds a block at a counted place only where the site counts every block before it as the field does', () => {
    const add = (path, at) => ({ act: 'add', path, block: 'heading', at });
    const text = ':::section\n\nFirst.\n\nSecond.\n\n:::';
    assert.deepEqual(placed(text, refusal('1', 1, { acts: [add('1', 1), add('1', 3), add('1', 'end')] })).acts, [add('1', 1), add('1', 3), add('1', 'end')]);
    const merged = ':::section\n\n## Title\nWords.\n\nSecond.\n\n:::';
    assert.deepEqual(placed(merged, refusal('1', 1, { acts: [add('1', 1), add('1', 3), add('1', 'start')] })).acts, [add('1', 1), null, add('1', 'start')]);
    assert.deepEqual(placed(text, refusal('1', 1, { acts: [add('1', 5)] })).acts, [null], 'a place past the blocks the field holds');
  });

  test('draws the line of the block the page marks by where the refused block is written', () => {
    const text = sections('## Title\nWords under it.').replace('First.', '## Within');
    const marks = refusedLines(blockLines(text), { refusals: [refusal('3.1', 6)], marked: [{ path: '3', count: 1, before: true }] });
    assert.deepEqual([...marks.rules], ['1']);
    assert.deepEqual(marks.bands.map(({ key }) => key), ['1.0']);
  });

  test('stands on the block at its path, with no button, where it carries no line the text holds a block on', () => {
    const text = sections('Words.');
    assert.deepEqual(placed(text, refusal('2', 40, { acts: [raised('2')] })), { on: ['1'], acts: [null], after: null });
    assert.deepEqual(placed(text, { ...refusal('2', 3, { acts: [raised('2')] }), line: undefined }).acts, [null]);
  });
});
