// The acts a refusal carries, done through the structure field's tree (ADR 0065): each of the
// closed set (format/acts.js) changes the block it names by its path, counted from 1 as a refusal
// counts, and the body is then written as the tree writes it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { ACT_NAMES, actProblem } from '../src/format/acts.js';
import { blockOf, bodyAfter, canDo, doAct, newBlock } from '../src/cms/structure/acts.js';
import { parseBody, writeBody } from '../src/cms/structure/model.js';
import { actWords } from '../src/cms/structure/refusal-told.js';

const COMPONENTS = {
  section: { name: 'section', element: 'section', label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' }, tone: { type: 'string', label: 'Tone', values: ['calm', 'loud'] } } },
  list: { name: 'list', element: 'list-directive', label: 'Styled list', form: 'container', body: 'blocks', attributes: { type: { type: 'string', label: 'Type', values: ['actions', 'facts'] } } },
  eyebrow: { name: 'eyebrow', element: 'eyebrow', label: 'Eyebrow', form: 'leaf', body: 'text', attributes: {} },
  rule: { name: 'rule', element: 'rule', label: 'Rule', form: 'leaf', body: 'none', attributes: {} },
};
const TOOLS = {
  components: COMPONENTS,
  levels: [2, 3, 4, 5, 6],
  words: { text: 'New text', heading: 'New heading', item: 'New item' },
  settingOf: (node, attribute) => COMPONENTS[node.name]?.attributes[attribute],
};
const after = (body, act) => {
  assert.equal(actProblem(act), null, 'an act of the closed set');
  return bodyAfter(body, act, TOOLS);
};

describe('a setting set', () => {
  test('gives the directive at the act\'s path the value, written as the tree writes it', () => {
    assert.equal(after('Before.\n\n:::section{surface="loud"}\n\nWords.\n\n:::', { act: 'set', path: '2', attribute: 'surface', value: 'raised' }), 'Before.\n\n:::section{surface="raised"}\n\nWords.\n\n:::');
  });

  test('sets one the directive does not hold yet, after those it holds, a number and a yes or no as their text', () => {
    assert.equal(after(':::section{surface="raised"}\n\nWords.\n\n:::', { act: 'set', path: '1', attribute: 'tone', value: 'calm' }), ':::section{surface="raised" tone="calm"}\n\nWords.\n\n:::');
    assert.equal(after('::rule', { act: 'set', path: '1', attribute: 'width', value: 3 }), '::rule{width="3"}');
    assert.equal(after('::rule', { act: 'set', path: '1', attribute: 'wide', value: true }), '::rule{wide="true"}');
  });

  test('leaves the directive without a setting set to the value it has by default, as the form\'s own menu does', () => {
    assert.equal(after(':::section{surface="loud"}\n\nWords.\n\n:::', { act: 'set', path: '1', attribute: 'surface', value: 'page' }), ':::section\n\nWords.\n\n:::');
  });

  test('is done to a directive within another, by its path', () => {
    assert.equal(after('::::section\n\n## Heading\n\n:::section{tone="odd"}\n\nWords.\n\n:::\n\n::::', { act: 'set', path: '1.2', attribute: 'tone', value: 'loud' }), '::::section\n\n## Heading\n\n:::section{tone="loud"}\n\nWords.\n\n:::\n\n::::');
  });

  test('changes nothing where the block is no directive, where there is none at the path, or where it holds the value already', () => {
    assert.equal(after('Words.', { act: 'set', path: '1', attribute: 'surface', value: 'raised' }), null);
    assert.equal(after('Words.', { act: 'set', path: '4', attribute: 'surface', value: 'raised' }), null);
    assert.equal(after(':::section{surface="raised"}\n\n:::', { act: 'set', path: '1', attribute: 'surface', value: 'raised' }), null);
  });
});

describe('a setting taken out', () => {
  test('writes the directive without it, and without braces where it was the last', () => {
    assert.equal(after(':::section{surface="raised" colour="red"}\n\nWords.\n\n:::', { act: 'unset', path: '1', attribute: 'colour' }), ':::section{surface="raised"}\n\nWords.\n\n:::');
    assert.equal(after('::eyebrow[Opening]{tone="odd"}', { act: 'unset', path: '1', attribute: 'tone' }), '::eyebrow[Opening]');
  });

  test('changes nothing where the directive does not hold it', () => {
    assert.equal(after(':::section\n\nWords.\n\n:::', { act: 'unset', path: '1', attribute: 'colour' }), null);
  });
});

describe('a heading\'s level changed', () => {
  test('puts the heading at the path on the level', () => {
    assert.equal(after(':::section\n\n#### Deep\n\nWords.\n\n:::', { act: 'level', path: '1.1', level: 2 }), ':::section\n\n## Deep\n\nWords.\n\n:::');
  });

  test('makes a heading of a heading on a level the tree reads as a paragraph', () => {
    const root = parseBody('# The title\n\nWords.');
    assert.equal(root.children[0].kind, 'paragraph');
    assert.equal(doAct(root, { act: 'level', path: '1', level: 2 }, TOOLS), true);
    assert.deepEqual([root.children[0].kind, root.children[0].level, root.children[0].text], ['heading', 2, 'The title']);
    assert.equal(writeBody(root), '## The title\n\nWords.');
  });

  test('changes nothing of a text that is no heading, nor of a heading on that level', () => {
    assert.equal(after('Words.', { act: 'level', path: '1', level: 2 }), null);
    assert.equal(after('Words\n# and a line that begins with a hash', { act: 'level', path: '1', level: 2 }), null);
    assert.equal(after('## Heading', { act: 'level', path: '1', level: 2 }), null);
  });
});

describe('a setting in any spelling the directive syntax takes', () => {
  const section = (braces) => `:::section${braces}\n\nWords.\n\n:::`;
  const set = (value) => ({ act: 'set', path: '1', attribute: 'surface', value });
  const unset = (attribute) => ({ act: 'unset', path: '1', attribute });

  test('is taken out, written as a class, as an id, with single quotation marks, with none, and by a name with a hyphen', () => {
    assert.equal(after(section('{.wide}'), unset('class')), section(''));
    assert.equal(after(section('{#top}'), unset('id')), section(''));
    assert.equal(after(section('{surface=\'loud\'}'), unset('surface')), section(''));
    assert.equal(after(section('{surface=loud}'), unset('surface')), section(''));
    assert.equal(after(section('{data-x="1"}'), unset('data-x')), section(''));
  });

  test('is set to a value, which is then written in the tree\'s own spelling, and to its value by default, which takes it out', () => {
    assert.equal(after(section('{surface=\'loud\'}'), set('raised')), section('{surface="raised"}'));
    assert.equal(after(section('{surface=loud}'), set('raised')), section('{surface="raised"}'));
    assert.equal(after(section('{surface=loud}'), set('page')), section(''));
  });

  test('leaves whatever else the line holds as it is written', () => {
    const written = section('{.wide surface=\'loud\' #top data-x=1}');
    assert.equal(after(written, set('raised')), section('{.wide surface="raised" #top data-x=1}'));
    assert.equal(after(written, unset('surface')), section('{.wide #top data-x=1}'));
    assert.equal(after(written, unset('class')), section('{surface=\'loud\' #top data-x=1}'));
  });
});

describe('a block added at its place', () => {
  const section = ':::section\n\nFirst.\n\nSecond.\n\n:::';

  test('adds a heading among the container\'s blocks at the place, counted from 1, on the level a new heading is made on', () => {
    assert.equal(after(section, { act: 'add', path: '1', block: 'heading', at: 1 }), ':::section\n\n### New heading\n\nFirst.\n\nSecond.\n\n:::');
    assert.equal(after(section, { act: 'add', path: '1', block: 'heading', at: 2 }), ':::section\n\nFirst.\n\n### New heading\n\nSecond.\n\n:::');
    assert.equal(after(section, { act: 'add', path: '1', block: 'heading', at: 3 }), ':::section\n\nFirst.\n\nSecond.\n\n### New heading\n\n:::');
    assert.equal(bodyAfter(section, { act: 'add', path: '1', block: 'heading', at: 1 }, { ...TOOLS, levels: [2] }), ':::section\n\n## New heading\n\nFirst.\n\nSecond.\n\n:::');
  });

  test('adds at the start and at the end', () => {
    assert.equal(after(section, { act: 'add', path: '1', block: 'paragraph', at: 'start' }), ':::section\n\nNew text\n\nFirst.\n\nSecond.\n\n:::');
    assert.equal(after(section, { act: 'add', path: '1', block: 'list', at: 'end' }), ':::section\n\nFirst.\n\nSecond.\n\n- New item\n\n:::');
  });

  test('adds to a container that holds nothing', () => {
    assert.equal(after(':::section\n\n:::', { act: 'add', path: '1', block: 'paragraph', at: 1 }), ':::section\n\nNew text\n\n:::');
  });

  test('adds a component of the site\'s by its element, with the settings the act gives it, the fence round it a colon longer', () => {
    assert.equal(after(section, { act: 'add', path: '1', block: 'list-directive', at: 'end', attributes: { type: 'actions' } }), '::::section\n\nFirst.\n\nSecond.\n\n:::list{type="actions"}\n\nNew text\n\n:::\n\n::::');
    assert.equal(after(section, { act: 'add', path: '1', block: 'eyebrow', at: 'start' }), ':::section\n\n::eyebrow[New text]\n\nFirst.\n\nSecond.\n\n:::');
    assert.equal(after(section, { act: 'add', path: '1', block: 'rule', at: 'end' }), ':::section\n\nFirst.\n\nSecond.\n\n::rule\n\n:::');
  });

  test('adds only a block the post\'s type takes, as the field\'s own menu offers no other', () => {
    const taken = { ...TOOLS, elements: ['paragraph', 'list-directive'] };
    const add = (block) => bodyAfter(section, { act: 'add', path: '1', block, at: 'end' }, taken);
    assert.equal(add('paragraph'), ':::section\n\nFirst.\n\nSecond.\n\nNew text\n\n:::');
    assert.equal(add('list-directive'), '::::section\n\nFirst.\n\nSecond.\n\n:::list\n\nNew text\n\n:::\n\n::::');
    assert.equal(add('heading'), null);
    assert.equal(add('list'), null);
    assert.equal(add('eyebrow'), null, 'a component the type does not take');
    assert.equal(canDo(parseBody(section), { act: 'add', path: '1', block: 'heading', at: 1 }, taken), false);
  });

  test('changes nothing where the path is no container, or the block is none the tree makes', () => {
    assert.equal(after('Words.', { act: 'add', path: '1', block: 'heading', at: 1 }), null);
    assert.equal(after(section, { act: 'add', path: '1', block: 'image', at: 1 }), null);
    assert.equal(after(section, { act: 'add', path: '1', block: 'no-such', at: 1 }), null);
  });

  test('makes the blocks the tree adds', () => {
    assert.deepEqual(newBlock('paragraph', TOOLS), { kind: 'paragraph', text: 'New text' });
    assert.deepEqual(newBlock('heading', TOOLS), { kind: 'heading', level: 3, text: 'New heading' });
    const list = newBlock('list', TOOLS);
    assert.deepEqual([list.kind, list.ordered, list.children.map(({ kind, text }) => [kind, text])], ['list', false, [['item', 'New item']]]);
    assert.equal(newBlock('section', TOOLS).kind, 'container');
    assert.equal(newBlock('image', TOOLS), null);
  });

  test('makes a new heading on the third level, or the nearest one a heading takes, the higher of two as near', () => {
    const level = (levels) => newBlock('heading', { ...TOOLS, levels }).level;
    assert.equal(level([2, 3, 4, 5, 6]), 3);
    assert.equal(level([4, 5, 6]), 4);
    assert.equal(level([2]), 2);
    assert.equal(level([2, 4]), 2);
    assert.equal(level([]), 3);
  });
});

describe('a mark taken out of a text', () => {
  test('takes every mark of the kind out of the text at the path, a heading\'s, a paragraph\'s, an item\'s and a leaf directive\'s', () => {
    assert.equal(after('## A **bold** heading', { act: 'unmark', path: '1', mark: 'strong' }), '## A bold heading');
    assert.equal(after(':::section\n\nSome [linked](/pages/a/) words\nand [more](/pages/b/).\n\n:::', { act: 'unmark', path: '1.1', mark: 'a' }), ':::section\n\nSome linked words\nand more.\n\n:::');
    assert.equal(after('- One\n- _Two_', { act: 'unmark', path: '1.2', mark: 'em' }), '- One\n- Two');
    assert.equal(after('::eyebrow[Opening `hours`]', { act: 'unmark', path: '1', mark: 'code' }), '::eyebrow[Opening hours]');
  });

  test('changes nothing where the text holds no such mark, or the block has no text of its own', () => {
    assert.equal(after('## A heading', { act: 'unmark', path: '1', mark: 'strong' }), null);
    assert.equal(after(':::section\n\n**Words.**\n\n:::', { act: 'unmark', path: '1', mark: 'strong' }), null);
  });
});

describe('an act', () => {
  test('finds the block at a refusal\'s path, counted from 1, and none where the tree holds none there', () => {
    const root = parseBody('Before.\n\n:::section\n\n## Heading\n\n- One\n- Two\n\n:::');
    assert.equal(blockOf(root, '2.1').text, 'Heading');
    assert.equal(blockOf(root, '2.2.2').text, 'Two');
    assert.equal(blockOf(root, '2.3'), null);
    assert.equal(blockOf(root, '1.1'), null);
    assert.equal(blockOf(root, 'footnote a'), null);
    assert.equal(blockOf(root, '0'), null);
  });

  test('is known to change something before it is done, and the tree is then as it was', () => {
    const body = ':::section{surface="loud"}\n\nWords.\n\n:::';
    const root = parseBody(body);
    assert.equal(canDo(root, { act: 'set', path: '1', attribute: 'surface', value: 'raised' }, TOOLS), true);
    assert.equal(canDo(root, { act: 'set', path: '1', attribute: 'surface', value: 'loud' }, TOOLS), false);
    assert.equal(canDo(root, { act: 'unset', path: '1', attribute: 'tone' }, TOOLS), false);
    assert.equal(canDo(root, { act: 'run', path: '1', code: 'x' }, TOOLS), false);
    assert.equal(writeBody(root), body);
  });

  test('is not done to a text that cannot be read as a tree', () => {
    assert.equal(bodyAfter(':::section{surface="loud"}\n\nNever closed.', { act: 'set', path: '1', attribute: 'surface', value: 'raised' }, TOOLS), null);
  });
});

// Each act of the closed set has its part in a module of its own: how the tree does it (acts.js),
// what its button says (refusal-told.js), and what a site's check is held to for it
// (intake/component-checks.js, whose own test holds that one). An act added to the set fails
// here until the tree does it and its button has words.
test('every act of the closed set is one the tree does, and one its button has words for', () => {
  const section = ':::section{surface="loud"}\n\n#### A **bold** heading\n\n:::';
  const each = {
    set: { act: 'set', path: '1', attribute: 'surface', value: 'raised' },
    unset: { act: 'unset', path: '1', attribute: 'surface' },
    add: { act: 'add', path: '1', block: 'paragraph', at: 'end' },
    level: { act: 'level', path: '1.1', level: 2 },
    unmark: { act: 'unmark', path: '1.1', mark: 'strong' },
  };
  assert.deepEqual(Object.keys(each).sort(), [...ACT_NAMES].sort());
  for (const act of Object.values(each)) {
    assert.notEqual(after(section, act), null, `the tree does ${act.act}`);
    assert.notEqual(actWords(act, { root: parseBody(section) }), '', `a button has words for ${act.act}`);
  }
});
