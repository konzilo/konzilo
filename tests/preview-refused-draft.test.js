// A refused draft's body as the live preview draws it: each block the page marks written as it
// last went through, or as a stand-in, and the rest as the form holds it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { reader } from '../src/intake/reader.js';
import { bodyBlocks, drawnAround, STAND_IN } from '../src/preview/refused-draft.js';

const tree = (source) => reader.tree(source, { math: true });
const refusalAt = (path, more = {}) => ({ field: null, block: { path, name: 'section' }, name: 'refusal.directive-value', values: {}, reason: 'it cannot', ...more });

// A site that refuses each block that holds the word `bad`, by the path of the block, and takes
// everything else.
const refusesBad = (source) => {
  const found = [];
  const look = (blocks) => {
    for (const block of blocks) {
      const own = block.children.length > 0 ? block.text.split('\n')[0] : block.text;
      if (own.includes('bad')) found.push(refusalAt(block.path, { line: block.line }));
      look(block.children);
    }
  };
  look(bodyBlocks(source, tree).children);
  return found;
};
const drawn = (body, before = null, check = refusesBad) => drawnAround({ body, refusals: check(body), before, tree, check: async (shown) => check(shown) });

describe('a body\'s blocks', () => {
  test('are counted as the body check counts them, a footnote\'s text apart, with what each container holds', () => {
    const { children } = bodyBlocks('Words.\n\n::::section{surface="dark"}\n\nMore.\n\n:::card\nIn it.\n:::\n\n::leaf{x="1"}\n\n::::\n\n[^1]: A note.\n\n- one\n- two', tree);
    assert.deepEqual(children.map(({ path, name, component, line }) => [path, name, component, line]), [['1', 'paragraph', false, 1], ['2', 'section', true, 3], ['3', 'list', false, 17]]);
    assert.deepEqual(children[1].children.map(({ path, name, component }) => [path, name, component]), [['2.1', 'paragraph', false], ['2.2', 'card', true], ['2.3', 'leaf', true]]);
    assert.equal(children[1].children[1].text, ':::card\nIn it.\n:::');
    assert.deepEqual(children[2].children, []);
  });
});

describe('a refused draft, drawn', () => {
  test('has a stand-in where a component that never went through stands, and the rest as the form holds it', async () => {
    const shown = await drawn('One.\n\n:::section{tone="bad"}\n\nIn it.\n\n:::\n\nThree, changed.');
    assert.equal(shown.body, `One.\n\n${STAND_IN}\n\nThree, changed.`);
    assert.deepEqual(shown.marked, [{ path: '2', count: 1, before: false }]);
    assert.equal(shown.refusals.length, 1);
  });

  test('has a component as it last went through, while what is written beside it follows the form', async () => {
    const before = 'One.\n\n:::section{tone="calm"}\n\nIn it.\n\n:::\n\nThree.';
    const shown = await drawn('One.\n\n:::section{tone="bad"}\n\nIn it, and more.\n\n:::\n\nThree, changed.', before);
    assert.equal(shown.body, 'One.\n\n:::section{tone="calm"}\n\nIn it.\n\n:::\n\nThree, changed.');
    assert.deepEqual(shown.marked, [{ path: '2', count: 1, before: true }]);
  });

  test('knows a refused component by what it was, where a block is added above it or taken out', async () => {
    const before = 'One.\n\n:::section{tone="calm"}\n\nIn it.\n\n:::\n\nThree.';
    const added = await drawn('Zero.\n\nOne.\n\n:::section{tone="bad"}\n\nIn it.\n\n:::\n\nThree.', before);
    assert.equal(added.body, 'Zero.\n\nOne.\n\n:::section{tone="calm"}\n\nIn it.\n\n:::\n\nThree.');
    assert.deepEqual(added.marked, [{ path: '3', count: 1, before: true }]);
    const gone = await drawn(':::section{tone="bad"}\n\nIn it.\n\n:::\n\nThree.', before);
    assert.deepEqual(gone.marked, [{ path: '1', count: 1, before: true }]);
  });

  test('knows a refused component whose fence has grown, as one given a component to hold, among as many of its kind as before', async () => {
    const before = ':::section{tone="calm"}\n\nFirst.\n\n:::\n\n:::section\n\nSecond.\n\n:::\n\nLast.';
    const check = (source) => (source.includes('tone="bad"') ? [refusalAt('1.1', { block: { path: '1.1', name: 'card' } }), refusalAt('1')] : []);
    const shown = await drawn('::::section{tone="calm"}\n\n:::card{tone="bad"}\nIn it.\n:::\n\n::::\n\n:::section\n\nSecond, changed.\n\n:::', before, check);
    assert.equal(shown.body, ':::section{tone="calm"}\n\nFirst.\n\n:::\n\n:::section\n\nSecond, changed.\n\n:::');
    assert.deepEqual(shown.marked, [{ path: '1', count: 2, before: true }]);
  });

  test('knows a refused component among more of its kind than before, a new one written after it, by the words they share', async () => {
    const section = (words, setting = '') => `:::section${setting}\n\n${words}\n\n:::`;
    const before = [section('First words.', '{tone="calm"}'), section('Second words.')].join('\n\n');
    const shown = await drawn([section('First words, written on.', '{tone="bad"}'), section('Second words, changed.'), section('Third words.', '{tone="bad too"}')].join('\n\n'), before);
    assert.equal(shown.body, [section('First words.', '{tone="calm"}'), section('Second words, changed.'), STAND_IN].join('\n\n'));
    assert.deepEqual(shown.marked, [{ path: '1', count: 1, before: true }, { path: '3', count: 1, before: false }]);
  });

  test('knows a component written on at length, and takes a new one of few words for new, whatever words it shares with another', async () => {
    const section = (words, setting = '') => `:::section${setting}\n\n${words}\n\n:::`;
    const lines = Array.from({ length: 160 }, (_, at) => `Line ${at + 1}.`).join('\n\n');
    const before = [section('First words.', '{tone="calm"}'), section('Second words.')].join('\n\n');
    const shown = await drawn([section('First words, written on.', '{tone="bad"}'), section(`Second words, changed.\n\n${lines}`), section('Third words.', '{tone="bad too"}')].join('\n\n'), before);
    assert.deepEqual(shown.marked, [{ path: '1', count: 1, before: true }, { path: '3', count: 1, before: false }]);
  });

  test('takes a new component beside a refused one for new, and never for the one that went through', async () => {
    const before = 'One.\n\n:::section{tone="calm"}\n\nIn it, with words enough to tell it by.\n\n:::';
    const shown = await drawn('One.\n\n:::section{tone="bad"}\n\n:::\n\n:::section{tone="bad"}\n\nIn it, with words enough to tell it by.\n\n:::', before);
    assert.deepEqual(shown.marked, [{ path: '2', count: 1, before: false }, { path: '3', count: 1, before: true }]);
  });

  test('marks the nearest component a refused block stands in, and keeps what else its container holds as written', async () => {
    const before = '::::section\n\n:::card\nGood.\n:::\n\nBeside.\n\n::::';
    const shown = await drawn('::::section\n\n:::card\nA bad word.\n:::\n\nBeside, changed.\n\n::::', before, (source) => refusesBad(source).map((one) => (one.block.path === '1.1' ? refusalAt('1.1.1', { block: { path: '1.1.1', name: 'paragraph' } }) : one)));
    assert.equal(shown.body, '::::section\n\n:::card\nGood.\n:::\n\nBeside, changed.\n\n::::');
    assert.deepEqual(shown.marked, [{ path: '1.1', count: 1, before: true }]);
  });

  test('marks the outer alone where a component and one it stands in are both refused, counting both', async () => {
    const before = '::::section{tone="calm"}\n\n:::card{tone="calm"}\nGood.\n:::\n\n::::';
    const check = (source) => (source.includes('section{tone="bad"}') ? [refusalAt('1'), refusalAt('1.1', { block: { path: '1.1', name: 'card' } })] : []);
    const shown = await drawn('::::section{tone="bad"}\n\n:::card{tone="bad"}\nGood.\n:::\n\n::::', before, check);
    assert.equal(shown.body, before);
    assert.deepEqual(shown.marked, [{ path: '1', count: 2, before: true }]);
  });

  test('marks the block at the top of the body for a refusal that stands in no component', async () => {
    const shown = await drawn('One.\n\n- item\n- a bad item\n\nThree.', 'One.\n\n- item\n- an item\n\nThree.', (source) => (source.includes('bad') ? [refusalAt('2.2', { block: { path: '2.2', name: 'list' } })] : []));
    assert.equal(shown.body, 'One.\n\n- item\n- an item\n\nThree.');
    assert.deepEqual(shown.marked, [{ path: '2', count: 1, before: true }]);
  });

  test('gives a last look the site no longer takes where it stands up for the stand-in', async () => {
    const before = 'One.\n\n:::section{tone="calm"}\n\n:::';
    const check = (source) => (source.includes(':::section') ? [refusalAt('2')] : []);
    const shown = await drawn('One.\n\n:::section{tone="bad"}\n\n:::', before, check);
    assert.equal(shown.body, `One.\n\n${STAND_IN}`);
    assert.deepEqual(shown.marked, [{ path: '2', count: 1, before: false }]);
  });

  test('marks the component around a stand-in the site refuses where it stands, in its place', async () => {
    const before = '::::cards\n\n:::card\nGood.\n:::\n\n::::\n\nAfter.';
    // Cards take cards alone.
    const check = (source) => [...refusesBad(source), ...(source.includes(`${STAND_IN}\n\n::::`) ? [refusalAt('1', { block: { path: '1', name: 'cards' }, name: 'refusal.site', reason: 'cards hold cards alone' })] : [])];
    const shown = await drawn('::::cards\n\n:::card\nGood.\n:::\n\n:::card{tone="bad"}\n:::\n\n::::\n\nAfter, changed.', before, check);
    assert.equal(shown.body, '::::cards\n\n:::card\nGood.\n:::\n\n::::\n\nAfter, changed.');
    assert.deepEqual(shown.marked, [{ path: '1', count: 1, before: true }]);
    assert.deepEqual(shown.refusals.map(({ block }) => block.path), ['1.2'], 'a refusal of what stands in is none of the draft\'s');
  });

  test('gives a last look that would close its container early up for the stand-in', async () => {
    const before = ':::::section\n\n::::card\n\n:::inner\nDeep.\n:::\n\n::::\n\n:::::';
    const shown = await drawn('::::section\n\n:::card{tone="bad"}\nShallow.\n:::\n\nBeside.\n\n::::', before);
    assert.equal(shown.body, `::::section\n\n${STAND_IN}\n\nBeside.\n\n::::`);
    assert.deepEqual(shown.marked, [{ path: '1.1', count: 1, before: false }]);
  });

  test('is not drawn with a refusal that stands on no block, a field\'s or a footnote\'s', async () => {
    const field = { field: { name: 'title', label: 'Title' }, name: 'refusal.title-empty', values: {}, reason: 'it has no title' };
    const withField = await drawnAround({ body: 'One.\n\n:::section{tone="bad"}\n:::', refusals: [refusalAt('2'), field], tree, check: async () => [] });
    assert.deepEqual(withField, { body: null, marked: [], refusals: [refusalAt('2'), field] });
    const note = refusalAt('footnote 1');
    assert.equal((await drawnAround({ body: 'One.[^1]\n\n[^1]: A note.', refusals: [note], tree, check: async () => [] })).body, null);
  });

  test('tells a refusal the site finds only once a block is stood in for, by the lines of the body the form holds', async () => {
    // The site looks no further than the first refusal.
    const check = (source) => refusesBad(source).slice(0, 1);
    const shown = await drawn('One.\n\n:::section{tone="bad"}\n\nIn it.\n\n:::\n\nA bad paragraph.', null, check);
    assert.deepEqual(shown.marked, [{ path: '2', count: 1, before: false }, { path: '3', count: 1, before: false }]);
    assert.deepEqual(shown.refusals.map(({ block, line }) => [block.path, line]), [['2', 3], ['3', 9]]);
    assert.equal(shown.body, `One.\n\n${STAND_IN}\n\n${STAND_IN}`);
  });

  test('is not drawn where the site refuses whatever stands in, and says what the draft was refused for', async () => {
    const shown = await drawn('One.\n\nA bad paragraph.', null, () => [refusalAt('2')]);
    assert.equal(shown.body, null);
    assert.deepEqual(shown.marked, []);
    assert.equal(shown.refusals.length, 1);
  });
});
