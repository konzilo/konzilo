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
// A form, open: each body it holds in turn, as the preview draws it, with what the preview
// remembers of the blocks from one to the next.
const form = () => {
  let remembered = null;
  return async (body, check = refusesBad) => {
    const shown = await drawnAround({ body, refusals: check(body), remembered, tree, check: async (stoodIn) => check(stoodIn) });
    ({ remembered } = shown);
    return shown;
  };
};
// A body as a form just opened has it drawn, and as one that held `before` first has.
const drawn = async (body, before = null, check = refusesBad) => {
  const draw = form();
  if (before !== null) await draw(before, check);
  return draw(body, check);
};
const section = (words, setting = '') => `:::section${setting}\n\n${words}\n\n:::`;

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

  test('knows a refused component whose fence has grown, as one given a component to hold', async () => {
    const before = ':::section{tone="calm"}\n\nFirst.\n\n:::\n\n:::section\n\nSecond.\n\n:::\n\nLast.';
    const check = (source) => (source.includes('tone="bad"') ? [refusalAt('1.1', { block: { path: '1.1', name: 'card' } }), refusalAt('1')] : []);
    const shown = await drawn('::::section{tone="calm"}\n\n:::card{tone="bad"}\nIn it.\n:::\n\n::::\n\n:::section\n\nSecond.\n\n:::\n\nLast, changed.', before, check);
    assert.equal(shown.body, ':::section{tone="calm"}\n\nFirst.\n\n:::\n\n:::section\n\nSecond.\n\n:::\n\nLast, changed.');
    assert.deepEqual(shown.marked, [{ path: '1', count: 2, before: true }]);
  });

  // A block taken for another would be drawn as that other last looked, so where more than one
  // block of a kind is changed at once, or one is changed beside a new one, each is taken for new.
  test('takes blocks of one kind for new where more than one of them changed at once, whatever words they share with those before', async () => {
    const before = [section('First words.', '{tone="calm"}'), section('Second words.')].join('\n\n');
    const shown = await drawn([section('First words, written on.', '{tone="bad"}'), section('Second words, changed.')].join('\n\n'), before);
    assert.equal(shown.body, [STAND_IN, section('Second words, changed.')].join('\n\n'));
    assert.deepEqual(shown.marked, [{ path: '1', count: 1, before: false }]);
    const beside = await drawn(['One.', section('', '{tone="bad"}'), section('In it, with words enough to tell it by.', '{tone="bad"}')].join('\n\n'), ['One.', section('In it, with words enough to tell it by.', '{tone="calm"}')].join('\n\n'));
    assert.deepEqual(beside.marked, [{ path: '2', count: 1, before: false }, { path: '3', count: 1, before: false }]);
  });

  test('knows a refused component written on, beside a new one of its kind written a draft later', async () => {
    const draw = form();
    await draw([section('First words.', '{tone="calm"}'), section('Second words.')].join('\n\n'));
    await draw([section('First words, written on.', '{tone="bad"}'), section('Second words.')].join('\n\n'));
    const shown = await draw([section('First words, written on.', '{tone="bad"}'), section('Second words.'), section('Third words.', '{tone="bad too"}')].join('\n\n'));
    assert.equal(shown.body, [section('First words.', '{tone="calm"}'), section('Second words.'), STAND_IN].join('\n\n'));
    assert.deepEqual(shown.marked, [{ path: '1', count: 1, before: true }, { path: '3', count: 1, before: false }]);
  });

  // Each block is known from one draft to the next by what it is, wherever it stands, and its
  // last good source is kept by that, apart from what was last drawn.
  test('draws two refused components that change places each as itself last looked', async () => {
    const draw = form();
    await draw([section('First.', '{tone="calm"}'), section('Second.', '{tone="mild"}')].join('\n\n'));
    await draw([section('First.', '{tone="bad"}'), section('Second.', '{tone="mild"}')].join('\n\n'));
    await draw([section('First.', '{tone="bad"}'), section('Second.', '{tone="bad too"}')].join('\n\n'));
    const shown = await draw([section('Second.', '{tone="bad too"}'), section('First.', '{tone="bad"}')].join('\n\n'));
    assert.equal(shown.body, [section('Second.', '{tone="mild"}'), section('First.', '{tone="calm"}')].join('\n\n'));
    assert.deepEqual(shown.marked, [{ path: '1', count: 1, before: true }, { path: '2', count: 1, before: true }]);
  });

  test('never draws a refused component as a block taken out above it last looked, whatever words they share', async () => {
    const draw = form();
    await draw([section('Read more about us.'), section('Read more about us. And more.', '{tone="bad"}')].join('\n\n'));
    const shown = await draw(section('Read more about us. And more.', '{tone="bad"}'));
    assert.equal(shown.body, STAND_IN);
    assert.deepEqual(shown.marked, [{ path: '1', count: 1, before: false }]);
  });

  test('keeps a refused component\'s last look where it is moved above its neighbour, and back', async () => {
    const draw = form();
    const [good, calm, bad] = [section('A neighbour.'), section('In it.', '{tone="calm"}'), section('In it.', '{tone="bad"}')];
    await draw([good, calm].join('\n\n'));
    assert.equal((await draw([good, bad].join('\n\n'))).body, [good, calm].join('\n\n'));
    const moved = await draw([bad, good].join('\n\n'));
    assert.equal(moved.body, [calm, good].join('\n\n'));
    assert.deepEqual(moved.marked, [{ path: '1', count: 1, before: true }]);
    const back = await draw([good, bad].join('\n\n'));
    assert.equal(back.body, [good, calm].join('\n\n'));
    assert.deepEqual(back.marked, [{ path: '2', count: 1, before: true }]);
  });

  test('keeps the last look of a component written on and moved in one step', async () => {
    const draw = form();
    const [good, calm] = [section('A neighbour.'), section('In it.', '{tone="calm"}')];
    await draw([good, calm].join('\n\n'));
    const shown = await draw([section('In it, and more.', '{tone="bad"}'), good].join('\n\n'));
    assert.equal(shown.body, [calm, good].join('\n\n'));
    assert.deepEqual(shown.marked, [{ path: '1', count: 1, before: true }]);
  });

  test('takes the copy of a refused component for new, and draws the one copied as it last looked', async () => {
    const draw = form();
    const [calm, bad] = [section('In it.', '{tone="calm"}'), section('In it.', '{tone="bad"}')];
    await draw(calm);
    await draw(bad);
    const shown = await draw([bad, bad].join('\n\n'));
    assert.equal(shown.body, [calm, STAND_IN].join('\n\n'));
    assert.deepEqual(shown.marked, [{ path: '1', count: 1, before: true }, { path: '2', count: 1, before: false }]);
  });

  test('keeps a component\'s last look through a draft in which what stood in for it was the stand-in', async () => {
    const draw = form();
    const [calm, bad] = [section('In it.', '{tone="calm"}'), section('In it.', '{tone="bad"}')];
    // The site takes a section in a body that says so alone.
    const check = (source) => (source.includes(':::section') && !source.includes('Sections go.') ? [refusalAt(String(bodyBlocks(source, tree).children.findIndex(({ name }) => name === 'section') + 1))] : refusesBad(source));
    await draw(['Sections go.', calm].join('\n\n'), check);
    const strict = await draw(['No sections.', bad].join('\n\n'), check);
    assert.equal(strict.body, ['No sections.', STAND_IN].join('\n\n'));
    assert.deepEqual(strict.marked, [{ path: '2', count: 1, before: false }]);
    const again = await draw(['Sections go.', bad].join('\n\n'), check);
    assert.equal(again.body, ['Sections go.', calm].join('\n\n'));
    assert.deepEqual(again.marked, [{ path: '2', count: 1, before: true }]);
  });

  test('forgets how a block looked once the body holds it no longer', async () => {
    const draw = form();
    const [calm, bad] = [section('In it.', '{tone="calm"}'), section('In it.', '{tone="bad"}')];
    await draw(['One.', calm].join('\n\n'));
    await draw('One.');
    assert.deepEqual((await draw(['One.', bad].join('\n\n'))).marked, [{ path: '2', count: 1, before: false }]);
  });

  test('keeps the last look of a block within a refused component for when that component is put right', async () => {
    const draw = form();
    const check = (source) => refusesBad(source).filter(({ block }, at, all) => !all.some((other) => other !== all[at] && block.path.startsWith(`${other.block.path}.`)));
    await draw('::::section{tone="calm"}\n\n:::card{tone="calm"}\nGood.\n:::\n\n::::', check);
    await draw('::::section{tone="bad"}\n\n:::card{tone="bad too"}\nGood.\n:::\n\n::::', check);
    const shown = await draw('::::section{tone="calm"}\n\n:::card{tone="bad too"}\nGood.\n:::\n\n::::', check);
    assert.equal(shown.body, '::::section{tone="calm"}\n\n:::card{tone="calm"}\nGood.\n:::\n\n::::');
    assert.deepEqual(shown.marked, [{ path: '1.1', count: 1, before: true }]);
  });

  test('remembers the blocks of a draft the site takes whole, without asking the site of it again', async () => {
    const draw = form();
    const asked = [];
    const check = (source) => {
      asked.push(source);
      return refusesBad(source);
    };
    const taken = await draw(section('In it.', '{tone="calm"}'), check);
    assert.deepEqual([taken.body, taken.marked, taken.refusals], [section('In it.', '{tone="calm"}'), [], []]);
    assert.equal(asked.length, 1, 'asked by the form alone');
    assert.deepEqual((await draw(section('In it.', '{tone="bad"}'), check)).marked, [{ path: '1', count: 1, before: true }]);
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
    // The site takes a section in a body that says so alone.
    const check = (source) => (source.includes(':::section') && !source.includes('Sections go.') ? [refusalAt('2')] : []);
    const shown = await drawn('No sections.\n\n:::section{tone="bad"}\n\n:::', 'Sections go.\n\n:::section{tone="calm"}\n\n:::', check);
    assert.equal(shown.body, `No sections.\n\n${STAND_IN}`);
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
    assert.deepEqual([withField.body, withField.marked, withField.refusals], [null, [], [refusalAt('2'), field]]);
    const note = refusalAt('footnote 1');
    assert.equal((await drawnAround({ body: 'One.[^1]\n\n[^1]: A note.', refusals: [note], tree, check: async () => [] })).body, null);
  });

  test('knows the blocks of a draft it does not draw at the next, though none of them went through in it', async () => {
    const draw = form();
    const field = { field: { name: 'title', label: 'Title' }, name: 'refusal.title-empty', values: {}, reason: 'it has no title' };
    const untitled = (source) => [...refusesBad(source), ...(source.includes('Untitled') ? [field] : [])];
    await draw(['One.', section('In it.', '{tone="calm"}')].join('\n\n'), untitled);
    assert.equal((await draw(['Untitled.', section('In it, on.', '{tone="mild"}')].join('\n\n'), untitled)).body, null);
    const shown = await draw(['One again.', section('In it, on.', '{tone="bad"}')].join('\n\n'), untitled);
    assert.equal(shown.body, ['One again.', section('In it.', '{tone="calm"}')].join('\n\n'));
    assert.deepEqual(shown.marked, [{ path: '2', count: 1, before: true }]);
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

describe('a draft longer than anyone writes', () => {
  // Longer than either takes on a slow machine, and shorter than each took that went over every block for each.
  const within = async (work) => {
    const from = performance.now();
    const shown = await work();
    assert.ok(performance.now() - from < 8000, `it took ${Math.round(performance.now() - from)} ms`);
    return shown;
  };

  test('of 40,000 equal paragraphs is known again in a moment', async () => {
    const body = 'Words.\n\n'.repeat(40_000);
    const shown = await within(() => drawn(`${body}One more.`, body));
    assert.equal(shown.remembered.blocks.length, 40_001);
    assert.equal(shown.remembered.blocks[39_999].id, 40_000);
  });

  test('of 40,000 paragraphs, each changed, is new in a moment', async () => {
    const paragraphs = (word) => Array.from({ length: 40_000 }, (_, at) => `${word} ${at}.`).join('\n\n');
    const shown = await within(() => drawn(paragraphs('More'), paragraphs('Words')));
    assert.equal(shown.remembered.blocks[0].id, 40_001);
  });
});
