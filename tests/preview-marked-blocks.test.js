// Which block of a body the live preview's page marks for a refusal, and how the marks add up.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { isWithin, markedBlocks, markedFor, markOfPath, pathOfMark } from '../src/cms/preview/marked-blocks.js';

// A body with a section second, a card third within it, a list fourth within the section, and a
// leaf fifth at the top.
const components = new Set(['2', '2.3', '5']);
const isComponent = (path) => components.has(path);

describe('the block the page marks for a refusal', () => {
  test('is the component the refusal stands on', () => {
    assert.equal(markedFor('2', isComponent), '2');
    assert.equal(markedFor('2.3', isComponent), '2.3');
    assert.equal(markedFor('5', isComponent), '5');
  });

  test('is the nearest component the refused block stands in', () => {
    assert.equal(markedFor('2.1', isComponent), '2');
    assert.equal(markedFor('2.3.2', isComponent), '2.3');
    assert.equal(markedFor('2.3.2.1', isComponent), '2.3');
    assert.equal(markedFor('2.4.2', isComponent), '2');
  });

  test('is the block at the top of the body where the refused block stands in no component', () => {
    assert.equal(markedFor('1', isComponent), '1');
    assert.equal(markedFor('4.2', isComponent), '4');
    assert.equal(markedFor('3.2.1', isComponent), '3');
  });

  test('is none for what stands on no block of the body, such as a footnote\'s text', () => {
    assert.equal(markedFor('footnote 1', isComponent), null);
    assert.equal(markedFor('', isComponent), null);
    assert.equal(markedFor(undefined, isComponent), null);
  });
});

describe('the blocks the page marks', () => {
  test('are one for each refused component, each with how many refusals it holds, in the body\'s order', () => {
    assert.deepEqual(markedBlocks(['5', '2.3.1', '1', '2.3'], isComponent), [
      { path: '1', count: 1 },
      { path: '2.3', count: 2 },
      { path: '5', count: 1 },
    ]);
  });

  test('are the outer alone where a component and one it stands in are both marked, counting both', () => {
    assert.deepEqual(markedBlocks(['2.3', '2', '2.3.1'], isComponent), [{ path: '2', count: 3 }]);
    assert.deepEqual(markedBlocks(['2', '2.3'], isComponent), [{ path: '2', count: 2 }]);
  });

  test('add up to the refusals that stand on a block, and leave out one that stands on none', () => {
    const marked = markedBlocks(['1', '2.1', 'footnote 1', '10', '2.3'], isComponent);
    assert.deepEqual(marked.map(({ path }) => path), ['1', '2', '10']);
    assert.equal(marked.reduce((sum, { count }) => sum + count, 0), 4);
  });
});

describe('a path and the page\'s mark', () => {
  test('differ by one at each step, the path counting from 1 and the mark from 0', () => {
    assert.equal(markOfPath('2.1'), '1.0');
    assert.equal(pathOfMark('1.0'), '2.1');
    assert.equal(markOfPath('12'), '11');
  });

  test('a block is within itself and within each block it stands in, and in no other', () => {
    assert.ok(isWithin('2', '2'));
    assert.ok(isWithin('2.3.1', '2'));
    assert.equal(isWithin('21', '2'), false);
    assert.equal(isWithin('2', '2.3'), false);
  });
});
