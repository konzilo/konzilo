// A refusal as the structure field tells it (ADR 0065), in a page under jsdom: in full, its short
// name, what is wrong and what to do, with one button for each act that would put it right, in
// the interface language; in short, as the mark on a block's row; and under the Markdown's text,
// the refusals of the block the caret is in, or the way to those the page has.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { parseBody } from '../src/cms/structure/model.js';
import { actAgain, actPlace, actWords, controlAfter, refusalTold, rowMark, toldUnder } from '../src/cms/structure/refusal-told.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const page = () => new JSDOM('<!doctype html><body></body>').window.document;

const COMPONENTS = {
  section: { name: 'section', element: 'section', label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], valueLabels: { raised: 'Raised' }, default: 'page' } } },
  list: { name: 'list', element: 'list-directive', label: 'Styled list', form: 'container', body: 'blocks', attributes: {} },
};
const TOOLS = { components: COMPONENTS, levels: [2, 3, 4, 5, 6], words: { text: 'New text', heading: 'New heading', item: 'New item' } };
// What the field knows of its labels.
const ABOUT = {
  settingLabel: (node, attribute) => COMPONENTS[node?.name]?.attributes[attribute]?.label ?? attribute,
  valueLabel: (node, attribute, value) => COMPONENTS[node?.name]?.attributes[attribute]?.valueLabels?.[value] ?? String(value),
  blockLabel: (element) => Object.values(COMPONENTS).find((one) => one.element === element)?.label ?? element,
};
const BODY = ':::section{surface="loud"}\n\n# The title\n\nSome **bold** words.\n\n:::';
// The early check's refusal of a value the setting does not take, as the list holds it.
const VALUE = {
  locale: null,
  field: null,
  block: { path: '1', name: 'section' },
  line: 1,
  attribute: 'surface',
  written: { line: 1, column: 12, length: 14 },
  acts: [{ act: 'set', path: '1', attribute: 'surface', value: 'page' }, { act: 'set', path: '1', attribute: 'surface', value: 'raised' }, { act: 'unset', path: '1', attribute: 'surface' }],
  name: 'refusal.directive-value',
  values: { attribute: 'surface', value: 'loud' },
  reason: 'the site cannot publish the setting ‘surface’ with the value ‘loud’; choose another',
};
const TREE = { root: parseBody(BODY), tools: TOOLS, about: ABOUT };
const told = (refusal, more = {}) => refusalTold(refusal, { tree: TREE, press: () => {}, document: page(), ...more });
const textOf = (element, selector) => element.querySelector(selector)?.textContent ?? null;

afterEach(() => useInterfaceLanguage('en'));

describe('a refusal told in full', () => {
  test('says its short name, what is wrong, and what to do under those words', () => {
    const element = told(VALUE);
    assert.equal(element.className, 'konzilo-refusal');
    assert.equal(textOf(element, '.konzilo-refusal-short'), 'The setting ‘surface’ cannot be ‘loud’');
    assert.equal(textOf(element, '.konzilo-refusal-what'), 'The site cannot publish the setting ‘surface’ with the value ‘loud’.');
    assert.equal(textOf(element, '.konzilo-refusal-how'), 'What to do: Choose another value for the setting.');
    assert.equal(textOf(element, '.konzilo-refusal-how > b'), 'What to do:');
    assert.deepEqual([...element.children].map((part) => part.className), ['konzilo-refusal-short', 'konzilo-refusal-what', 'konzilo-refusal-how', 'konzilo-refusal-acts']);
  });

  test('has one button for each of its acts, worded by what it does, which does that act when pressed', () => {
    const pressed = [];
    const element = told(VALUE, { press: (act, refusal) => pressed.push([act, refusal.name]) });
    const buttons = [...element.querySelectorAll('.konzilo-refusal-acts > button')];
    assert.deepEqual(buttons.map((button) => [button.type, button.textContent]), [['button', 'Change Surface to page'], ['button', 'Change Surface to Raised'], ['button', 'Remove the setting Surface']]);
    buttons[1].click();
    assert.deepEqual(pressed, [[VALUE.acts[1], 'refusal.directive-value']]);
  });

  test('has no button for an act that would change nothing, and no place for buttons where it has none', () => {
    const element = told({ ...VALUE, acts: [{ act: 'set', path: '1', attribute: 'surface', value: 'loud' }, { act: 'unset', path: '1', attribute: 'tone' }, { act: 'unset', path: '1', attribute: 'surface' }] });
    assert.deepEqual([...element.querySelectorAll('button')].map((button) => button.textContent), ['Remove the setting Surface']);
    assert.equal(told({ ...VALUE, acts: [{ act: 'unset', path: '1', attribute: 'tone' }] }).querySelector('.konzilo-refusal-acts'), null);
    assert.equal(told({ ...VALUE, acts: undefined }).querySelector('.konzilo-refusal-acts'), null);
  });

  test('has a button only for an act it is handed, which is done as it is handed', () => {
    const pressed = [];
    // The section as the second block of the tree, where the site counted it the first.
    const tree = { ...TREE, root: parseBody(`Words.\n\n${BODY}`) };
    const second = VALUE.acts.map((act) => ({ ...act, path: '2' }));
    const element = told(VALUE, { tree, acts: [null, second[1], second[2]], press: (act) => pressed.push(act) });
    const buttons = [...element.querySelectorAll('button')];
    assert.deepEqual(buttons.map((button) => button.textContent), ['Change Surface to Raised', 'Remove the setting Surface']);
    buttons[0].click();
    assert.deepEqual(pressed, [second[1]]);
    assert.equal(told(VALUE, { tree, acts: [null, null, null] }).querySelector('.konzilo-refusal-acts'), null);
  });

  test('has buttons that do nothing, and say so with their place among what takes the focus, while the field waits', () => {
    const pressed = [];
    let waiting = true;
    const element = told(VALUE, { waits: () => waiting, press: (act) => pressed.push(act) });
    const buttons = [...element.querySelectorAll('button')];
    assert.deepEqual(buttons.map((button) => [button.getAttribute('aria-disabled'), button.disabled]), [['true', false], ['true', false], ['true', false]]);
    buttons[1].click();
    assert.deepEqual(pressed, []);
    assert.equal(told(VALUE).querySelector('button').hasAttribute('aria-disabled'), false);
    // Whether it waits is asked at each press, so a button drawn before the form's body changed does nothing either.
    waiting = false;
    const drawn = told(VALUE, { waits: () => waiting, press: (act) => pressed.push(act) });
    waiting = true;
    drawn.querySelector('button').click();
    assert.deepEqual(pressed, []);
  });

  test('is told in the interface language, a site\'s reason by name from the texts it carries', () => {
    useInterfaceLanguage('sv');
    const element = told(VALUE);
    assert.equal(textOf(element, '.konzilo-refusal-short'), 'Inställningen ”surface” kan inte vara ”loud”');
    assert.equal(textOf(element, '.konzilo-refusal-how'), 'Gör så här: Välj ett annat värde för inställningen.');
    assert.deepEqual([...element.querySelectorAll('button')].map((button) => button.textContent), ['Ändra Surface till page', 'Ändra Surface till Raised', 'Ta bort inställningen Surface']);
    const named = told({
      locale: null,
      field: null,
      block: { path: '1', name: 'section' },
      line: 1,
      name: 'raised-empty',
      values: { blocks: 2 },
      texts: { short: { en: 'Nothing in the section', sv: 'Inget i sektionen' }, what: { en: 'The section holds {blocks} blocks.', sv: 'Sektionen har {blocks} block.' }, how: { en: 'Add a heading.' } },
      reason: 'The section holds 2 blocks. Add a heading.',
    });
    assert.equal(textOf(named, '.konzilo-refusal-short'), 'Inget i sektionen');
    assert.equal(textOf(named, '.konzilo-refusal-what'), 'Sektionen har 2 block.');
    assert.equal(textOf(named, '.konzilo-refusal-how'), 'Gör så här: Add a heading.', 'the source language\'s where the language has none');
  });

  test('tells a reason a site gives as a text as it is written, whatever the language, with no short name, nothing to do and no button', () => {
    useInterfaceLanguage('sv');
    const element = told({ locale: null, field: null, block: { path: '1', name: 'section' }, line: 1, reason: 'A section needs a heading of its own.' });
    assert.deepEqual([...element.children].map((part) => [part.className, part.textContent]), [['konzilo-refusal-what', 'A section needs a heading of its own.']]);
  });
});

describe('the words on an act\'s button', () => {
  const root = parseBody(BODY);
  const words = (act) => actWords(act, { root, about: ABOUT });

  test('say what the act does, a setting by its label and a value as its menu names it', () => {
    assert.equal(words({ act: 'set', path: '1', attribute: 'surface', value: 'raised' }), 'Change Surface to Raised');
    assert.equal(words({ act: 'set', path: '1', attribute: 'tone', value: 'calm' }), 'Choose calm for tone', 'a setting the directive does not hold yet');
    assert.equal(words({ act: 'unset', path: '1', attribute: 'surface' }), 'Remove the setting Surface');
    assert.equal(words({ act: 'level', path: '1.1', level: 2 }), 'Put the heading on level 2');
    assert.equal(words({ act: 'add', path: '1', block: 'heading', at: 1 }), 'Add a heading');
    assert.equal(words({ act: 'add', path: '1', block: 'paragraph', at: 'end' }), 'Add a paragraph');
    assert.equal(words({ act: 'add', path: '1', block: 'list', at: 'end' }), 'Add a list');
    assert.equal(words({ act: 'add', path: '1', block: 'list-directive', at: 'end' }), 'Add: Styled list');
  });

  test('name the mark an act takes out', () => {
    assert.deepEqual(['strong', 'em', 's', 'sup', 'sub', 'a', 'code'].map((mark) => words({ act: 'unmark', path: '1.2', mark })), ['Remove the bold', 'Remove the italics', 'Remove the strikethrough', 'Remove the superscript', 'Remove the subscript', 'Remove the links', 'Remove the inline code']);
  });

  test('are in the interface language', () => {
    useInterfaceLanguage('sv');
    assert.equal(words({ act: 'level', path: '1.1', level: 2 }), 'Lägg rubriken på nivå 2');
    assert.equal(words({ act: 'add', path: '1', block: 'heading', at: 1 }), 'Lägg till en rubrik');
    assert.deepEqual(['strong', 'em', 's', 'sup', 'sub', 'a', 'code'].map((mark) => words({ act: 'unmark', path: '1.2', mark })), ['Ta bort fetstilen', 'Ta bort kursiveringen', 'Ta bort genomstrykningen', 'Ta bort upphöjd text', 'Ta bort nedsänkt text', 'Ta bort länkarna', 'Ta bort kod i texten']);
  });
});

describe('the mark on a block\'s row', () => {
  const site = { locale: null, field: null, block: { path: '1', name: 'section' }, line: 1, reason: 'A section needs a heading of its own.' };

  test('says the refusal\'s short name where it stands for one, beside a sign that is no text', () => {
    const mark = rowMark([VALUE], { document: page() });
    assert.equal(mark.className, 'konzilo-tree-mark');
    assert.equal(mark.dataset.count, '1');
    assert.equal(mark.textContent, 'The setting ‘surface’ cannot be ‘loud’');
    assert.equal(mark.firstElementChild.getAttribute('aria-hidden'), 'true');
    assert.equal(mark.firstElementChild.querySelector('svg') !== null, true);
  });

  test('says how many refusals it stands for where it stands for more than one', () => {
    const mark = rowMark([VALUE, site, VALUE], { document: page() });
    assert.equal(mark.textContent, '3 problems');
    assert.equal(mark.dataset.count, '3');
    useInterfaceLanguage('sv');
    assert.equal(rowMark([VALUE, site], { document: page() }).textContent, '2 problem');
  });

  test('says that it stands for one where the one it stands for has no short name, as a site\'s own words have none', () => {
    assert.equal(rowMark([site], { document: page() }).textContent, '1 problem');
  });
});

describe('what is told under the Markdown\'s text', () => {
  const site = { locale: null, field: null, block: { path: '1.2', name: 'paragraph' }, line: 5, reason: 'A section of this site takes no such words.' };
  // Blocks as they are written (block-lines.js): the section, and the paragraph in it.
  const SECTION = { path: [0], key: '0', line: 0, end: 6, depth: 0, kind: 'container', name: 'section' };
  const WORDS = { path: [0, 1], key: '0.1', line: 4, end: 4, depth: 1, kind: 'text', name: null };
  const LABELS = { 0: 'Section', '0.1': null };
  const under = (given) => {
    const holder = page().createElement('div');
    const { parts, words } = toldUnder({ tree: TREE, label: (block) => LABELS[block.key], document: holder.ownerDocument, ...given });
    holder.append(...parts);
    holder.said = words;
    return holder;
  };

  test('tells each refusal of the block the caret is in, in full with its buttons, under the line the block opens on and its label', () => {
    const pressed = [];
    const holder = under({ told: { block: SECTION, refusals: [VALUE, { ...site, block: { path: '1', name: 'section' } }] }, stands: [], press: (act, refusal, block) => pressed.push([act, refusal.name, block.key]) });
    assert.deepEqual([...holder.children].map((part) => part.className), ['konzilo-tree-told-where', 'konzilo-tree-refusals']);
    assert.equal(textOf(holder, '.konzilo-tree-told-where'), 'Line 1, section');
    const told = [...holder.querySelectorAll('.konzilo-tree-refusals > .konzilo-refusal')];
    assert.deepEqual(told.map((one) => one.firstElementChild.textContent), ['The setting ‘surface’ cannot be ‘loud’', 'A section of this site takes no such words.']);
    assert.deepEqual([...told[0].querySelectorAll('button')].map((button) => button.textContent), ['Change Surface to page', 'Change Surface to Raised', 'Remove the setting Surface']);
    told[0].querySelectorAll('button')[2].click();
    assert.deepEqual(pressed, [[VALUE.acts[2], 'refusal.directive-value', '0']]);
  });

  test('names a block it has no label for by its line alone', () => {
    assert.equal(textOf(under({ told: { block: WORDS, refusals: [site] }, stands: [] }), '.konzilo-tree-told-where'), 'Line 5');
  });

  test('says that the caret\'s line has no refusal where it is in no refused block, and leads to each block that has one', () => {
    const led = [];
    const holder = under({ told: null, stands: [{ block: SECTION, refusals: [VALUE] }, { block: WORDS, refusals: [site] }], lead: (block) => led.push(block.key) });
    assert.deepEqual([...holder.children].map((part) => [part.tagName, part.className, part.getAttribute('role')]), [['P', 'konzilo-tree-told-none', null], ['UL', 'konzilo-tree-told-leads', 'list']]);
    assert.equal(textOf(holder, '.konzilo-tree-told-none'), 'The line you are on has no problem. Problems on the page:');
    const leads = [...holder.querySelectorAll('.konzilo-tree-told-leads > li > button')];
    assert.deepEqual(leads.map((button) => [button.type, button.textContent]), [['button', 'line 1 (section)'], ['button', 'line 5']]);
    leads[1].click();
    assert.deepEqual(led, ['0.1']);
  });

  test('tells nothing of a page with no refusal', () => {
    const holder = under({ told: null, stands: [] });
    assert.equal(holder.childNodes.length, 0);
    assert.deepEqual(holder.said, []);
  });

  test('gives what it says as paragraphs of words alone, with no control in them', () => {
    const said = (holder) => holder.said.map((line) => [line.tagName, line.textContent, line.querySelector('button, a, select')]);
    assert.deepEqual(said(under({ told: { block: SECTION, refusals: [VALUE, { ...site, block: { path: '1', name: 'section' } }] }, stands: [] })), [
      ['P', 'Line 1, section', null],
      ['P', 'The setting ‘surface’ cannot be ‘loud’', null],
      ['P', 'The site cannot publish the setting ‘surface’ with the value ‘loud’.', null],
      ['P', 'What to do: Choose another value for the setting.', null],
      ['P', 'A section of this site takes no such words.', null],
    ]);
    assert.deepEqual(said(under({ told: null, stands: [{ block: SECTION, refusals: [VALUE] }, { block: WORDS, refusals: [site] }] })), [
      ['P', 'The line you are on has no problem. Problems on the page:', null],
      ['P', 'line 1 (section), line 5', null],
    ]);
  });

  test('hands each refusal the acts that have a button, and tells its buttons to wait', () => {
    const holder = under({ told: { block: SECTION, refusals: [VALUE] }, stands: [], acts: new Map([[VALUE, [null, VALUE.acts[1], null]]]), waits: () => true });
    assert.deepEqual([...holder.querySelectorAll('.konzilo-refusal-acts button')].map((button) => [button.textContent, button.getAttribute('aria-disabled')]), [['Change Surface to Raised', 'true']]);
  });

  test('is in the interface language', () => {
    useInterfaceLanguage('sv');
    assert.equal(textOf(under({ told: { block: SECTION, refusals: [VALUE] }, stands: [] }), '.konzilo-tree-told-where'), 'Rad 1, section');
    const holder = under({ told: null, stands: [{ block: SECTION, refusals: [VALUE] }, { block: WORDS, refusals: [site] }] });
    assert.equal(textOf(holder, '.konzilo-tree-told-none'), 'Raden du står på har inget problem. Problem på sidan:');
    assert.deepEqual([...holder.querySelectorAll('button')].map((button) => button.textContent), ['rad 1 (section)', 'rad 5']);
  });
});

describe('an act\'s button known again once its refusal is told again', () => {
  // A form with a control, a refusal told under it, and a control after it.
  const form = (refusal) => {
    const document = page();
    const within = document.createElement('div');
    const [first, last] = [document.createElement('select'), document.createElement('textarea')];
    const gone = document.createElement('select');
    gone.hidden = true;
    within.append(first, refusalTold(refusal, { tree: TREE, document }), gone, last);
    document.body.append(within);
    return { within, first, last, buttons: [...within.querySelectorAll('.konzilo-refusal-acts button')] };
  };

  test('is the button of the same act of the same refusal, whatever stands before it', () => {
    const before = form(VALUE);
    const place = actPlace(before.buttons[2], before.within);
    const after = form({ ...VALUE, acts: VALUE.acts.slice(1) });
    assert.equal(actAgain(after.within, place), after.buttons[1]);
    assert.equal(actAgain(after.within, place).textContent, 'Remove the setting Surface');
    assert.equal(actAgain(form({ ...VALUE, attribute: 'tone' }).within, place), null, 'the same act of another refusal');
    assert.equal(actAgain(form({ ...VALUE, acts: VALUE.acts.slice(0, 2) }).within, place), null);
  });

  test('gives the control that stood next after the button, one that is hidden apart, where the button is gone', () => {
    const before = form(VALUE);
    const place = actPlace(before.buttons[0], before.within);
    const after = form({ ...VALUE, acts: [] });
    assert.equal(controlAfter(after.within, place), after.last);
    after.last.remove();
    assert.equal(controlAfter(after.within, place), null);
  });

  test('is none for what is no button of an act', () => {
    const { within, first } = form(VALUE);
    assert.equal(actPlace(first, within), null);
    assert.equal(actPlace(null, within), null);
    assert.equal(actPlace(form(VALUE).buttons[0], within), null, 'a button of another form');
  });
});
