// How a form's blocks part into items (src/format/konzilo-components/items.js): seriesItems() with readings of its own, each rule of the
// file's head comment as a case. A block here is a word: `## One` a heading, `picture 1` a picture, `eyebrow 1` an eyebrow,
// anything else a block of words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seriesItems } from '../src/format/konzilo-components/items.js';

const levelOf = (block) => block.match(/^(#+) /)?.[1].length ?? null;
const kindOf = (block) => block.match(/^(picture|eyebrow) /)?.[1] ?? null;
// The items as [heading, before, after], and the intro, of blocks written in one string, a comma between each two.
const parts = (written, leading = true) => {
  const { intro, items } = seriesItems(written.split(', '), { levelOf, kindOf, leading });
  return { intro, items: items.map(({ heading, before, blocks }) => [heading, before, blocks]) };
};

test('every heading at the level of the first begins an item, and what stands before the first is the intro', () => {
  assert.deepEqual(parts('Words, ## One, text, ### Deeper, ## Two', false), {
    intro: ['Words'],
    items: [['## One', [], ['text', '### Deeper']], ['## Two', [], []]],
  });
  assert.deepEqual(parts('Words, more', false), { intro: ['Words', 'more'], items: [] });
});

test('without leading, a picture before a heading stays with the item before it', () => {
  assert.deepEqual(parts('picture 1, ## One, text, picture 2, ## Two', false).items, [
    ['## One', [], ['text', 'picture 2']],
    ['## Two', [], []],
  ]);
});

test('each card\'s pictures and eyebrows are its own, written right after its heading or right before it', () => {
  assert.deepEqual(parts('## One, picture 1, eyebrow 1, text, ## Two, picture 2').items, [
    ['## One', [], ['picture 1', 'eyebrow 1', 'text']],
    ['## Two', [], ['picture 2']],
  ]);
  assert.deepEqual(parts('Intro, picture 1, eyebrow 1, ## One, text, picture 2, ## Two').items, [
    ['## One', ['picture 1', 'eyebrow 1'], ['text']],
    ['## Two', ['picture 2'], []],
  ]);
});

test('three cards with each picture before its heading each get their own', () => {
  assert.deepEqual(parts('picture 1, ## One, text, picture 2, ## Two, text, picture 3, ## Three, text').items, [
    ['## One', ['picture 1'], ['text']],
    ['## Two', ['picture 2'], ['text']],
    ['## Three', ['picture 3'], ['text']],
  ]);
  // So with eyebrows too, and with cards that hold nothing but their pictures.
  assert.deepEqual(parts('eyebrow 1, picture 1, ## One, eyebrow 2, picture 2, ## Two, text, eyebrow 3, picture 3, ## Three').items, [
    ['## One', ['eyebrow 1', 'picture 1'], []],
    ['## Two', ['eyebrow 2', 'picture 2'], ['text']],
    ['## Three', ['eyebrow 3', 'picture 3'], []],
  ]);
  assert.deepEqual(parts('picture 1, ## One, picture 2, ## Two, picture 3, ## Three, picture 4, ## Four').items, [
    ['## One', ['picture 1'], []],
    ['## Two', ['picture 2'], []],
    ['## Three', ['picture 3'], []],
    ['## Four', ['picture 4'], []],
  ]);
});

test('a card whose blocks are all a run written right after its own heading keeps it', () => {
  assert.deepEqual(parts('## One, picture 1, ## Two, text').items, [
    ['## One', [], ['picture 1']],
    ['## Two', [], ['text']],
  ]);
  assert.deepEqual(parts('## One, picture 1, ## Two, picture 2, ## Three, text').items, [
    ['## One', [], ['picture 1']],
    ['## Two', [], ['picture 2']],
    ['## Three', [], ['text']],
  ]);
});

test('a card with a block of that kind after its heading keeps the run before it where it was', () => {
  assert.deepEqual(parts('## One, text, picture 1, ## Two, picture 2, text').items, [
    ['## One', [], ['text', 'picture 1']],
    ['## Two', [], ['picture 2', 'text']],
  ]);
  // A block of another kind is no bar: the eyebrow before moves, to stand with the picture after.
  assert.deepEqual(parts('## One, text, eyebrow 2, ## Two, picture 2, text').items, [
    ['## One', [], ['text']],
    ['## Two', ['eyebrow 2'], ['picture 2', 'text']],
  ]);
  // The last card's run is its own, after its heading, and bars the run before it.
  assert.deepEqual(parts('picture 1, ## One, text, picture 2, ## Two, text, picture 3').items, [
    ['## One', ['picture 1'], ['text', 'picture 2']],
    ['## Two', [], ['text', 'picture 3']],
  ]);
  // A run the card after refuses stays, and bars the run before it in its turn.
  assert.deepEqual(parts('picture 1, ## One, text, picture 2, ## Two, text, picture 3, ## Three, picture 4, text').items, [
    ['## One', ['picture 1'], ['text', 'picture 2']],
    ['## Two', [], ['text', 'picture 3']],
    ['## Three', [], ['picture 4', 'text']],
  ]);
});
