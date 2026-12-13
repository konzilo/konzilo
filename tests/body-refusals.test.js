// What a refusal of the body check says it is about: the block it stands on, the block within a
// component where it is about one; the setting, a directive's attribute, where it is about one,
// and where in the body that is written; and what would put it right, as acts (ADR 0027). The
// intake's refusals, the early check's and the live preview's answer to a draft carry them alike.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { actProblem } from '../src/format/acts.js';
import { everyElement, pagePath, pageSource, run } from './lib/intake.js';

const components = {
  section: {
    label: 'Section',
    form: 'container',
    body: 'blocks',
    attributes: {
      surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' },
      anchor: { type: 'string', label: 'Anchor', default: '', pattern: '^[a-z-]*$', refusal: '"{value}" is no anchor; write lowercase letters and hyphens' },
      columns: { type: 'integer', label: 'Columns' },
      tone: { type: 'string', label: 'Tone', values: ['calm', 'loud'], required: true },
    },
  },
  eyebrow: { label: 'Eyebrow', form: 'leaf', body: 'text' },
  list: { label: { en: 'Styled list', sv: 'Formaterad lista' }, form: 'container', body: 'blocks', attributes: { type: { type: 'string', values: ['', 'logos'], default: '' } } },
};
const site = Object.freeze({
  ...everyElement,
  components,
  forms: { contact: { label: 'Contact us', fields: [{ name: 'email', label: 'Email', kind: 'email', required: true }] }, booking: { label: 'Book a call', fields: [{ name: 'email', label: 'Email', kind: 'email', required: true }] } },
  types: { page: { ...everyElement.types.page, elements: [...everyElement.types.page.elements, 'section', 'eyebrow', 'list-directive'] } },
  presentations: {
    list: { label: 'List', options: { date: { label: 'Date', type: 'boolean', control: 'toggle' } } },
    cards: { label: 'Cards', options: { size: { label: 'Size', type: 'string', control: 'select', options: ['small', 'large'] }, heading: { label: 'Heading', type: 'string', control: 'text', required: true } } },
  },
});

// The refusals of a page with this body, as the intake gives them.
const refusalsOf = (body, described = site) => run({ [pagePath]: pageSource(body) }, described).refusals;
const only = (body, described) => {
  const refusals = refusalsOf(body, described);
  assert.equal(refusals.length, 1, JSON.stringify(refusals.map((one) => one.message)));
  return refusals[0];
};
// The lines of a page's source file before its body's first.
const BEFORE = pageSource('The body.').split('\n').indexOf('The body.');
// The text a refusal says its setting is written as, on its line of the source file.
const writtenIn = (body, { line, column, length }) => body.split('\n')[line - BEFORE - 1].slice(column - 1, column - 1 + length);

describe('a refusal about one setting of a directive names it, and says where it is written', () => {
  test('a setting the directive does not take', () => {
    const body = 'First.\n\n::form{name="contact" colour="red"}';
    const refusal = only(body);
    assert.equal(refusal.name, 'refusal.directive-attribute');
    assert.equal(refusal.attribute, 'colour');
    assert.deepEqual(refusal.written, { line: BEFORE + 3, column: 23, length: 12 });
    assert.equal(refusal.line, BEFORE + 3);
    assert.equal(writtenIn(body, refusal.written), 'colour="red"');
  });

  test('a value that is none of those the setting declares, whatever marks it is written between', () => {
    for (const [written, column] of [['surface="dark"', 12], ['surface=\'dark\'', 12], ['surface=dark', 12]]) {
      const body = `:::section{${written} tone="calm"}\n\nText.\n\n:::`;
      const refusal = only(body);
      assert.equal(refusal.name, 'refusal.directive-value');
      assert.equal(refusal.attribute, 'surface');
      assert.deepEqual(refusal.written, { line: BEFORE + 1, column, length: written.length });
      assert.equal(writtenIn(body, refusal.written), written);
    }
  });

  test('a value of another type than the setting\'s', () => {
    const body = ':::section{tone="calm" columns="two"}\n\nText.\n\n:::';
    const refusal = only(body);
    assert.equal(refusal.name, 'refusal.directive-value');
    assert.equal(refusal.attribute, 'columns');
    assert.equal(writtenIn(body, refusal.written), 'columns="two"');
  });

  test('a value the setting refuses in words of the site\'s own', () => {
    const body = ':::section{anchor="Opening Hours" tone="calm"}\n\nText.\n\n:::';
    const refusal = only(body);
    assert.equal(refusal.name, undefined);
    assert.equal(refusal.reason, '"Opening Hours" is no anchor; write lowercase letters and hyphens');
    assert.equal(refusal.attribute, 'anchor');
    assert.equal(writtenIn(body, refusal.written), 'anchor="Opening Hours"');
  });

  test('a value the core refuses by a name of the setting\'s own', () => {
    const body = '::post-list{type="page" presentation="list" number="101"}';
    const refusal = only(body);
    assert.equal(refusal.name, 'refusal.list-number');
    assert.equal(refusal.attribute, 'number');
    assert.equal(writtenIn(body, refusal.written), 'number="101"');
  });

  test('a name the site does not declare', () => {
    const body = 'Write to us.\n\n::form{name="order"}';
    const refusal = only(body);
    assert.equal(refusal.name, 'refusal.form-name');
    assert.equal(refusal.attribute, 'name');
    assert.equal(writtenIn(body, refusal.written), 'name="order"');
  });

  test('a setting an editor may not change', () => {
    const body = '::form{name="contact" button="Write to us"}';
    const refusal = only(body);
    assert.equal(refusal.name, 'refusal.form-button');
    assert.equal(refusal.attribute, 'button');
    assert.equal(writtenIn(body, refusal.written), 'button="Write to us"');
  });

  test('a setting the directive needs, which is written nowhere', () => {
    const refusal = only(':::section{surface="raised"}\n\nText.\n\n:::');
    assert.equal(refusal.name, 'refusal.directive-required');
    assert.equal(refusal.attribute, 'tone');
    assert.equal(refusal.written, undefined);
  });

  test('a setting written twice, where it is written last, and one after a label, a class and an id', () => {
    const twice = ':::section{surface="page" tone="calm" surface="dark"}\n\nText.\n\n:::';
    assert.deepEqual(only(twice).written, { line: BEFORE + 1, column: 39, length: 14 });
    assert.equal(writtenIn(twice, only(twice).written), 'surface="dark"');
    const labelled = '  ::eyebrow[A [label] of \\] {its} own]{.wide #top colour="å}ä 😀" tone="x"}';
    const [colour, tone] = refusalsOf(labelled).filter((one) => one.name === 'refusal.directive-attribute' && ['colour', 'tone'].includes(one.attribute));
    assert.equal(writtenIn(labelled, colour.written), 'colour="å}ä 😀"');
    assert.equal(writtenIn(labelled, tone.written), 'tone="x"');
    const [id, wide] = ['id', 'class'].map((name) => refusalsOf(labelled).find((one) => one.attribute === name));
    assert.equal(writtenIn(labelled, id.written), '#top');
    assert.equal(writtenIn(labelled, wide.written), '.wide');
  });

  // What the core's own check of a post list refuses, each about the setting it names.
  for (const [name, settings, attribute, written] of [
    ['list-type', 'type="nothing" presentation="list"', 'type', 'type="nothing"'],
    ['list-presentation', 'type="page" presentation="slides"', 'presentation', 'presentation="slides"'],
    ['list-option', 'type="page" presentation="list" colour="red"', 'colour', 'colour="red"'],
    ['list-option-value', 'type="page" presentation="list" date="perhaps"', 'date', 'date="perhaps"'],
    ['list-option-choice', 'type="page" presentation="cards" size="huge" heading="H"', 'size', 'size="huge"'],
    ['list-option-required', 'type="page" presentation="cards"', 'heading', null],
    ['list-first-page', 'type="page" pages="true" firstPage="true" presentation="list"', 'firstPage', 'firstPage="true"'],
    ['list-terms', 'type="page" presentation="list" include="nonsense"', 'include', 'include="nonsense"'],
    ['list-taxonomy', 'type="page" presentation="list" exclude="colour:red"', 'exclude', 'exclude="colour:red"'],
    ['list-where', 'type="page" presentation="list" where="nonsense"', 'where', 'where="nonsense"'],
    ['list-where-field', 'type="page" presentation="list" where="colour=red"', 'where', 'where="colour=red"'],
    ['list-related', 'type="page" order="related" presentation="list"', 'order', 'order="related"'],
    ['list-related-direction', 'type="page" order="related" direction="ascending" presentation="list"', 'direction', 'direction="ascending"'],
    ['list-order', 'type="page" order="colour" presentation="list"', 'order', 'order="colour"'],
  ]) {
    test(`a post list's ${name}, about its setting ${attribute}`, () => {
      const body = `::post-list{${settings}}`;
      const refusal = refusalsOf(body).find((one) => one.name === `refusal.${name}`);
      assert.ok(refusal, JSON.stringify(refusalsOf(body).map((one) => one.name)));
      assert.equal(refusal.attribute, attribute);
      if (written === null) assert.equal(refusal.written, undefined);
      else assert.equal(writtenIn(body, refusal.written), written);
    });
  }

  test('a second list with pages of its own, about its setting pages', () => {
    const body = '::post-list{type="page" pages="true" presentation="list"}\n\n::post-list{type="page" presentation="list" pages="true"}';
    const refusal = only(body);
    assert.equal(refusal.name, 'refusal.list-paged-twice');
    assert.equal(refusal.block.path, '2');
    assert.equal(refusal.attribute, 'pages');
    assert.deepEqual(refusal.written, { line: BEFORE + 3, column: 45, length: 12 });
  });

  test('none, where it is about no single setting', () => {
    for (const body of ['::form[a label]{name="contact"}', ':::form{name="contact"}\n:::', '# A title', '::chart{data="x"}']) {
      const refusal = only(body);
      assert.equal(refusal.attribute, undefined, body);
      assert.equal(refusal.written, undefined, body);
      assert.ok(!Object.hasOwn(refusal, 'attribute') && !Object.hasOwn(refusal, 'written'), body);
    }
  });
});
