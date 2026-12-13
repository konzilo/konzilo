// Where each block of a body is written: the lines of the Markdown a block of the structure
// field's tree stands on, by its path, and the block a line belongs to.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blockLines } from '../src/cms/structure/block-lines.js';
import { everyNode, parseBody, pathTo, writeBody } from '../src/cms/structure/model.js';

test('gives each block of a body the lines it is written on', () => {
  const written = blockLines('## Opening hours\n\nEvery day,\nfrom nine.\n\n::eyebrow[Welcome]');
  assert.deepEqual(written.blocks.map(({ key, line, end }) => [key, line, end]), [['0', 0, 0], ['1', 2, 3], ['2', 5, 5]]);
});

test('gives a container directive the lines it opens and closes on, and what it holds its own, a level in', () => {
  const written = blockLines('Before\n\n::::section{surface="raised"}\n\n## Every day\n\n:::section\n\nWithin\n\n:::\n\n::::\n\nAfter');
  assert.deepEqual(written.blocks.map(({ key, line, end, depth, kind, name }) => [key, line, end, depth, kind, name]), [
    ['0', 0, 0, 0, 'text', null],
    ['1', 2, 12, 0, 'container', 'section'],
    ['1.0', 4, 4, 1, 'text', null],
    ['1.1', 6, 10, 1, 'container', 'section'],
    ['1.1.0', 8, 8, 2, 'text', null],
    ['2', 14, 14, 0, 'text', null],
  ]);
  assert.deepEqual(written.directives.map(({ key }) => key), ['1', '1.1']);
});

test('gives each item of a list its lines, a line that goes on among them', () => {
  const written = blockLines('- One\n- Two\n  goes on\n- Three\n\n1. First\n2. Second');
  assert.deepEqual(written.blocks.map(({ key, line, end, kind }) => [key, line, end, kind]), [
    ['0', 0, 3, 'text'], ['0.0', 0, 0, 'item'], ['0.1', 1, 2, 'item'], ['0.2', 3, 3, 'item'],
    ['1', 5, 6, 'text'], ['1.0', 5, 5, 'item'], ['1.1', 6, 6, 'item'],
  ]);
});

test('gives a code block its lines through the blank ones, and reads no directive within it', () => {
  const written = blockLines(':::section\n\n```js\nconst a = 1;\n\n:::note\n```\n\n:::\n\n~~~\nnever closed\n\nto the end');
  assert.deepEqual(written.blocks.map(({ key, line, end, kind }) => [key, line, end, kind]), [
    ['0', 0, 8, 'container'], ['0.0', 2, 6, 'text'], ['1', 10, 13, 'text'],
  ]);
});

test('reads a fence that is never closed as the text it is, and a leaf directive by its name', () => {
  const written = blockLines(':::section\n\nText\n\n::eyebrow[Welcome]{tone="quiet"}');
  assert.deepEqual(written.blocks.map(({ key, line, end, kind, name }) => [key, line, end, kind, name]), [
    ['0', 0, 0, 'text', null], ['1', 2, 2, 'text', null], ['2', 4, 4, 'leaf', 'eyebrow'],
  ]);
  assert.deepEqual(written.directives, []);
});

// A body of the exact form, with every kind of block the tree has: nested directives, a leaf, lists
// of both kinds, code with a blank line and a fence of colons in it, a quote, a table and an image.
const BODY = [
  '## A heading',
  ':::::section{surface="raised"}\n\n::eyebrow[Opening _hours_]\n\n## Every day\n\n::::section\n\n- [ ] One\n- Two\n\n```\nlet a;\n\n:::not-a-directive\n```\n\n::::\n\n1. First\n2. Second\n3. Third\n\n:::::',
  '> A quote\n> on two lines',
  '| A | B |\n| - | - |\n| 1 | 2 |',
  '![A flow](/media/flow.webp "width=632")',
  ':::section\n\n:::',
  'A paragraph\non two lines',
].join('\n\n');

test('a body taken through the tree and back has each block on the lines the tree writes it on', () => {
  const root = parseBody(BODY);
  assert.equal(writeBody(root), BODY, 'the body is of the exact form');
  const written = blockLines(BODY);
  const nodes = [...everyNode(root)];
  assert.deepEqual(written.blocks.map(({ key }) => key), nodes.map((node) => pathTo(root, node).join('.')), 'a block for each node, in the tree\'s order');
  for (const node of nodes) {
    const path = pathTo(root, node);
    const block = written.at(path);
    const lines = written.lines.slice(block.line, block.end + 1).join('\n');
    if (node.kind === 'item') {
      const list = written.at(path.slice(0, -1));
      assert.match(written.lines[list.line], /^(?:- |1\. )/, 'an item stands in a list');
      assert.equal(lines.replace(/^(?:- |\d+\. )/, ''), node.text, `the item at ${block.key}`);
    } else assert.equal(lines, writeBody({ children: [node] }), `the block at ${block.key}`);
    assert.equal(block.kind, node.kind === 'container' || node.kind === 'leaf' || node.kind === 'item' ? node.kind : 'text', `the kind at ${block.key}`);
    assert.equal(block.name, node.name ?? null, `the name at ${block.key}`);
  }
});

test('a body changed in the tree and written again has each block on its new lines', () => {
  const root = parseBody(BODY);
  const [, section] = root.children;
  section.children.unshift(section.children.pop());
  section.children[3].children.push(parseBody('::::section\n\n:::section\n\nDeep\n\n:::\n\n::::').children[0]);
  root.children.reverse();
  const text = writeBody(root);
  const written = blockLines(text);
  for (const node of everyNode(root)) {
    if (node.kind === 'item') continue;
    const block = written.at(pathTo(root, node));
    assert.equal(written.lines.slice(block.line, block.end + 1).join('\n'), writeBody({ children: [node] }), `the block at ${block.key}`);
  }
  assert.deepEqual(written.directives.map(({ key, depth }) => [key, depth]), [['1', 0], ['5', 0], ['5.3', 1], ['5.3.2', 2], ['5.3.2.0', 3]]);
});

test('finds the block a line is in, and the directive round it', () => {
  const written = blockLines('Before\n\n::::section\n\n## Every day\n\n:::section\n\n- One\n- Two\n\n:::\n\n::::\n\n\nAfter');
  const keyAt = (line) => written.blockAt(line)?.key ?? null;
  assert.deepEqual(written.lines.map((_, line) => keyAt(line)), ['0', null, '1', '1', '1.0', '1', '1.1', '1.1', '1.1.0.0', '1.1.0.1', '1.1', '1.1', '1', '1', null, null, '2']);
  assert.deepEqual(written.lines.map((_, line) => written.directiveAt(line)?.key ?? null), [null, null, '1', '1', '1', '1', '1.1', '1.1', '1.1', '1.1', '1.1', '1.1', '1', '1', null, null, null]);
});

test('finds, for a line in no block, the block that ends nearest above it, else the first below', () => {
  const written = blockLines('\n\nBefore\n\n:::section\n\n- One\n- Two\n\n:::\n\n\n- Last\n');
  assert.deepEqual(written.lines.map((_, line) => written.near(line).key), ['0', '0', '0', '0', '1', '1', '1.0.0', '1.0.1', '1', '1', '1', '1', '2.0', '2']);
  assert.equal(blockLines('').near(0), null);
  assert.equal(blockLines('\n\n').near(1), null);
});

test('finds a block by its path, as an array or as its key, or the nearest above it that is written', () => {
  const written = blockLines(':::section\n\nA paragraph\n\n:::');
  assert.equal(written.at([0, 0]).line, 2);
  assert.equal(written.at('0.0').line, 2);
  assert.equal(written.at([0, 0, 4]).key, '0.0');
  assert.equal(written.at([0, 7]).key, '0');
  assert.equal(written.at([3]), null);
  assert.equal(written.at([]), null);
});

test('says where each line begins in the text, and which line a place in the text is on', () => {
  const written = blockLines('One\n\nThree\nFour');
  assert.deepEqual([0, 1, 2, 3].map(written.offsetOf), [0, 4, 5, 11]);
  assert.deepEqual([0, 3, 4, 5, 10, 11, 15].map(written.lineAt), [0, 0, 1, 2, 2, 3, 3]);
});
