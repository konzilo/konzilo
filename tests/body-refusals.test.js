// What a refusal of the body check says it is about: the block it stands on, the block within a
// component where it is about one; the setting, a directive's attribute, where it is about one,
// and where in the body that is written; and what would put it right, as acts (ADR 0027). The
// intake's refusals, the early check's and the live preview's answer to a draft carry them alike.

import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { handsFor, refusalsOf as earlyRefusalsOf } from '../src/cms/body/check.js';
import { useComponents } from '../src/cms/body/components.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { partsShown, refusalShown } from '../src/cms/refusals.js';
import { actProblem } from '../src/format/acts.js';
import { REASON_TEXTS } from '../src/format/components.js';
import { reader } from '../src/intake/reader.js';
import { messageIn, PARTS, partsIn, placeIn } from '../src/refusals.js';
import { siteDescription } from '../src/site-description.js';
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

  // Every setting written on a directive that takes none is refused, so each spelling shows where
  // each setting it writes is found: { <setting>: <the text it is written as> }.
  const writtenOn = (settings) => {
    const body = `::eyebrow[Words]{${settings}}`;
    return Object.fromEntries(refusalsOf(body).filter((one) => one.name === 'refusal.directive-attribute').map((one) => [one.attribute, one.written === undefined ? undefined : writtenIn(body, one.written)]));
  };

  for (const [what, settings, written] of [
    ['an id in shorthand', '#top', { id: '#top' }],
    ['a class in shorthand', '.wide', { class: '.wide' }],
    ['an id and a class run together', '#top.wide', { id: '#top', class: '.wide' }],
    ['a class and an id run together', '.wide#top', { class: '.wide', id: '#top' }],
    ['two classes run together, where the class is written last', '.wide.tall', { class: '.tall' }],
    ['a class in shorthand and by name, where it is written last', '.wide class="tall"', { class: 'class="tall"' }],
    ['a class by name and in shorthand, where it is written last', 'class="tall" .wide', { class: '.wide' }],
    ['an id written twice, where it is written last', '#top #bottom', { id: '#bottom' }],
    ['shorthand after a value, with nothing between', 'colour="red".wide#top', { colour: 'colour="red"', class: '.wide', id: '#top' }],
    ['a value between double quotes', 'colour="red"', { colour: 'colour="red"' }],
    ['a value between single quotes', 'colour=\'red\'', { colour: 'colour=\'red\'' }],
    ['a bare value', 'colour=red', { colour: 'colour=red' }],
    ['a bare value that holds a full stop and a hash', 'colour=red.dark#1', { colour: 'colour=red.dark#1' }],
    ['a bare name', 'colour', { colour: 'colour' }],
    ['an empty value', 'colour="" tone=', { colour: 'colour=""', tone: 'tone=' }],
    ['a quoted value that holds a brace, a space and an escaped quote', 'colour="a}b \\" c" tone="x"', { colour: 'colour="a}b \\" c"', tone: 'tone="x"' }],
    ['two settings with nothing between', 'colour="red"tone="calm"', { colour: 'colour="red"', tone: 'tone="calm"' }],
    ['spaces within the braces', '  colour="red"   tone="calm" ', { colour: 'colour="red"', tone: 'tone="calm"' }],
    // The reader takes a name, an equals sign and a value apart by a space as two bare names.
    ['spaces round the equals sign, which the reader reads as two settings', 'colour = "red"', { colour: 'colour', red: 'red' }],
    ['a space after the equals sign, likewise', 'colour= "red"', { colour: 'colour=', red: 'red' }],
    ['a setting written twice, where it is written last', 'colour="red" tone="x" colour=\'blue\'', { colour: 'colour=\'blue\'', tone: 'tone="x"' }],
    ['a name with a full stop, a colon and a hyphen in it', 'data-x.y:z="1"', { 'data-x.y:z': 'data-x.y:z="1"' }],
    ['a name after marks that are none of a setting', ',colour;"tone"', { colour: 'colour', tone: 'tone' }],
  ]) {
    test(`${what}: ${settings}`, () => {
      assert.deepEqual(writtenOn(settings), written);
      // Each is found where the reader reads it: the text alone is that setting to the reader.
      for (const [attribute, text] of Object.entries(written)) {
        assert.ok(Object.hasOwn(reader.tree(`::eyebrow{${text}}`, { math: true }).children[0].attributes, attribute), `${text} is read as ${attribute}`);
      }
    });
  }

  test('a setting with spaces round its equals sign, by the name the reader takes it as', () => {
    const body = ':::section{  surface = "dark" tone="calm"}\n\nText.\n\n:::';
    const refusals = refusalsOf(body);
    const about = Object.fromEntries(refusals.map((one) => [one.attribute, [one.name, writtenIn(body, one.written)]]));
    assert.deepEqual(about, { surface: ['refusal.directive-value', 'surface'], dark: ['refusal.directive-attribute', 'dark'] });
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

describe('a refusal stands on the path of the block it is about', () => {
  test('a block within a component, on its own path below the component\'s', () => {
    const refusal = only('First.\n\n:::section{tone="calm"}\n\n::eyebrow[News]\n\n# A title\n\n:::');
    assert.equal(refusal.name, 'refusal.heading-level');
    assert.deepEqual(refusal.block, { path: '2.2', name: 'heading' });
    assert.equal(refusal.line, BEFORE + 7);
  });

  test('a block two levels down, and three', () => {
    const body = '::::::section{tone="calm"}\n\nText.\n\n:::::section{tone="loud"}\n\n# Deep\n\n::::section{tone="calm"}\n\n:::list\n\n- One\n-\n\n:::\n\n::::\n\n:::::\n\n::::::';
    assert.deepEqual(refusalsOf(body).map((one) => [one.name, one.block.path, one.block.name]), [
      ['refusal.heading-level', '1.2.1', 'heading'],
      ['refusal.list-item-empty', '1.2.2.1.1.2', 'list'],
    ]);
  });

  test('a component two levels down, with the setting it is about', () => {
    const body = ':::::section{tone="calm"}\n\n::::section{tone="loud"}\n\nText.\n\n:::section{tone="shrill"}\n\nMore.\n\n:::\n\n::::\n\n:::::';
    const refusal = only(body);
    assert.deepEqual(refusal.block, { path: '1.1.2', name: 'section' });
    assert.equal(refusal.attribute, 'tone');
    assert.equal(writtenIn(body, refusal.written), 'tone="shrill"');
    assert.deepEqual(refusal.acts.map((act) => act.path), ['1.1.2', '1.1.2']);
  });
});

describe('a refusal carries what would put it right, as acts', () => {
  const actsOf = (body) => only(body).acts;

  test('a value that is none of those declared: one act for each declared value, and one that takes the setting out', () => {
    assert.deepEqual(actsOf('Text.\n\n:::section{surface="dark" tone="calm"}\n\nText.\n\n:::'), [
      { act: 'set', path: '2', attribute: 'surface', value: 'page' },
      { act: 'set', path: '2', attribute: 'surface', value: 'raised' },
      { act: 'unset', path: '2', attribute: 'surface' },
    ]);
  });

  test('a setting the directive needs is never taken out: each value it declares, where it is wrong and where it is missing', () => {
    const each = [{ act: 'set', path: '1', attribute: 'tone', value: 'calm' }, { act: 'set', path: '1', attribute: 'tone', value: 'loud' }];
    assert.deepEqual(actsOf(':::section{tone="shrill"}\n\nText.\n\n:::'), each);
    assert.deepEqual(actsOf(':::section\n\nText.\n\n:::'), each);
  });

  test('a name the site does not declare: one act for each it declares', () => {
    assert.deepEqual(actsOf('::form{name="order"}'), [{ act: 'set', path: '1', attribute: 'name', value: 'contact' }, { act: 'set', path: '1', attribute: 'name', value: 'booking' }]);
    assert.equal(only('::form').acts.length, 2);
  });

  test('a setting the directive does not take, one an editor may not change, and a value of a form the setting does not take: the setting taken out', () => {
    assert.deepEqual(actsOf('::form{name="contact" colour="red"}'), [{ act: 'unset', path: '1', attribute: 'colour' }]);
    assert.deepEqual(actsOf('::form{name="contact" button="Write to us"}'), [{ act: 'unset', path: '1', attribute: 'button' }]);
    assert.deepEqual(actsOf(':::section{anchor="Opening Hours" tone="calm"}\n\nText.\n\n:::'), [{ act: 'unset', path: '1', attribute: 'anchor' }]);
    assert.deepEqual(actsOf(':::section{tone="calm" columns="two"}\n\nText.\n\n:::'), [{ act: 'unset', path: '1', attribute: 'columns' }]);
  });

  test('a heading on a level its type does not take: the nearest level it takes', () => {
    assert.deepEqual(actsOf('# A title'), [{ act: 'level', path: '1', level: 2 }]);
    assert.deepEqual(actsOf(':::section{tone="calm"}\n\nText.\n\n# Within\n\n:::'), [{ act: 'level', path: '1.2', level: 2 }]);
  });

  test('an inline mark its block does not take: the mark taken out', () => {
    const [link, struck] = refusalsOf('Text.\n\n![A lantern](/media/lantern.png)\\\nA [linked](/x/) and ~~struck~~ caption');
    assert.equal(link.name, 'refusal.inline-element');
    assert.deepEqual(link.acts, [{ act: 'unmark', path: '2', mark: 'a' }]);
    assert.deepEqual(struck.acts, [{ act: 'unmark', path: '2', mark: 's' }]);
  });

  test('none where taking out would lose what the mark holds, or where there is no one plain way', () => {
    const [mark] = refusalsOf('## A heading[^1]\n\n[^1]: Its note.');
    assert.equal(mark.name, 'refusal.inline-element');
    assert.equal(mark.acts, undefined);
    for (const body of ['::form[a label]{name="contact"}', '-\n- Two', '::post-list{type="page" presentation="list" where="nonsense"}']) {
      const refusal = only(body);
      assert.ok(!Object.hasOwn(refusal, 'acts'), body);
    }
  });

  test('a post list\'s own: a setting that cannot stand taken out, and each choice of one that is none of them', () => {
    assert.deepEqual(actsOf('::post-list{type="page" pages="true" firstPage="true" presentation="list"}'), [{ act: 'unset', path: '1', attribute: 'firstPage' }]);
    assert.deepEqual(actsOf('::post-list{type="page" presentation="list" colour="red"}'), [{ act: 'unset', path: '1', attribute: 'colour' }]);
    assert.deepEqual(actsOf('::post-list{type="page" presentation="cards" size="huge" heading="H"}'), [
      { act: 'set', path: '1', attribute: 'size', value: 'small' },
      { act: 'set', path: '1', attribute: 'size', value: 'large' },
      { act: 'unset', path: '1', attribute: 'size' },
    ]);
    assert.deepEqual(actsOf('::post-list{type="nothing" presentation="list"}'), [{ act: 'set', path: '1', attribute: 'type', value: 'page' }]);
    assert.deepEqual(actsOf('::post-list{type="page" presentation="slides"}'), [{ act: 'set', path: '1', attribute: 'presentation', value: 'list' }, { act: 'set', path: '1', attribute: 'presentation', value: 'cards' }]);
    assert.deepEqual(actsOf('First.\n\n::post-list{type="page" pages="true" presentation="list"}\n\n::post-list{type="page" pages="true" presentation="list"}'), [{ act: 'unset', path: '3', attribute: 'pages' }]);
  });

  test('each act travels as JSON, and is one of the closed set', () => {
    const bodies = ['# A title', ':::section{surface="dark"}\n\nText.\n\n:::', '::form{name="order" colour="red"}', '![A lantern](/media/lantern.png)\\\nA [linked](/x/) caption'];
    const acts = bodies.flatMap((body) => refusalsOf(body).flatMap((one) => one.acts ?? []));
    assert.ok(acts.length >= 8, JSON.stringify(acts));
    for (const act of acts) {
      assert.deepEqual(JSON.parse(JSON.stringify(act)), act);
      assert.equal(actProblem(act), null, JSON.stringify(act));
    }
  });
});

describe('a styled list is named by its label, never by the rule data\'s name for it', () => {
  test('a refusal on a site\'s component named as an element of the core\'s carries its label, and is shown by it in each language', () => {
    const refusal = only('First.\n\n:::list{colour="red"}\n\n- One\n\n:::');
    assert.deepEqual(refusal.block, { path: '2', name: 'list-directive', label: { en: 'Styled list', sv: 'Formaterad lista' } });
    assert.equal(refusal.message, `The page ‘Hello world’ (1a2b3c4d5e6f), block 2 (styled list), line ${BEFORE + 3}: the directive list takes no setting ‘colour’; take it out`);
    assert.equal(placeIn('sv', { block: refusal.block }), 'block 2 (formaterad lista)');
    assert.match(messageIn('sv', refusal), /, block 2 \(formaterad lista\), rad \d+: /);
  });

  test('a refusal within one, and one that names it in its reason, show no list-directive', () => {
    const within = only(':::list\n\n- One\n-\n\n:::');
    assert.deepEqual(within.block, { path: '1.1.2', name: 'list' });
    const notTaken = only(':::list\n\n- One\n\n:::', { ...site, types: { page: { ...site.types.page, elements: ['paragraph', 'list'] } } });
    assert.equal(notTaken.block.name, 'list-directive');
    for (const language of ['en', 'sv']) assert.doesNotMatch(messageIn(language, notTaken), /list-directive/);
    assert.equal(notTaken.message, `The page ‘Hello world’ (1a2b3c4d5e6f), block 1 (styled list), line ${BEFORE + 1}: this kind of post cannot hold styled list; take it out, or ask the site’s developer to allow it`);
  });

  test('any other block is named as before, a component by its directive\'s name', () => {
    assert.deepEqual(only(':::section{tone="shrill"}\n\nText.\n\n:::').block, { path: '1', name: 'section' });
    assert.deepEqual(only('# A title').block, { path: '1', name: 'heading' });
    assert.equal(placeIn('en', { block: { path: '2.1', name: 'list' } }), 'block 2.1 (list)');
  });

  test('a warning that names such a block shows its label too', () => {
    assert.equal(placeIn('en', { block: { path: '3', name: 'list-directive', label: 'Series' }, line: 9 }), 'block 3 (series), line 9');
    assert.equal(placeIn('en', { block: { path: '3', name: 'list-directive', label: { en: 'FAQ list', sv: 'FAQ-lista' } } }), 'block 3 (FAQ list)');
  });
});

describe('a reason the site\'s check of a component gives by name', () => {
  const texts = { short: 'Wrong look', what: { en: 'The list’s type ‘{type}’ cannot be drawn here.', sv: 'Listans typ ”{type}” kan inte ritas här.' }, how: 'Take the type out.' };
  // The refusals of a page whose every section is given these reasons, as the body check takes them.
  const given = (body, reasons) => run({ [pagePath]: pageSource(body) }, site, { components: (name) => (name === 'section' ? reasons : []) }).refusals;
  const body = '::::section{tone="calm"}\n\nWords.\n\n:::list{type="logos"}\n\n- One\n\n:::\n\n::::';

  test('names a setting of the block it is about, where that block is a directive, and says where it is written', () => {
    const [refusal] = given(body, [{ name: 'wrong-look', values: { type: 'logos' }, texts, block: '2', attribute: 'type', acts: [{ act: 'unset', path: '2', attribute: 'type' }, { act: 'set', attribute: 'tone', value: 'loud' }] }]);
    assert.deepEqual(refusal.block, { path: '1.2', name: 'list-directive', label: { en: 'Styled list', sv: 'Formaterad lista' } });
    assert.equal(refusal.attribute, 'type');
    assert.equal(writtenIn(body, refusal.written), 'type="logos"');
    assert.equal(refusal.line, BEFORE + 5);
    assert.deepEqual(refusal.acts, [{ act: 'unset', path: '1.2', attribute: 'type' }, { act: 'set', path: '1', attribute: 'tone', value: 'loud' }]);
    assert.equal(refusal.acts.map(actProblem).find(Boolean), undefined);
    assert.match(refusal.message, /block 1\.2 \(styled list\), line \d+: The list’s type ‘logos’ cannot be drawn here\. Take the type out\.$/);
  });

  test('names a setting of a block that is no directive with nowhere it is written', () => {
    const [refusal] = given(body, [{ name: 'wrong-look', values: {}, texts, block: '1', attribute: 'type' }]);
    assert.deepEqual(refusal.block, { path: '1.1', name: 'paragraph' });
    assert.equal(refusal.attribute, 'type');
    assert.equal(refusal.written, undefined);
    assert.equal(refusal.acts, undefined);
  });

  test('stands on the component where the block it names is none the component holds', () => {
    for (const block of ['9', '2.1.4', 'first', 2]) {
      const [refusal] = given(body, [{ name: 'wrong-look', values: {}, texts, block }]);
      assert.deepEqual(refusal.block, { path: '1', name: 'section' }, String(block));
    }
  });

  test('adds a block at a place among the blocks the model holds, given as the body counts it, past a block refused already', () => {
    // The heading on level 1 is refused, so the model the check is handed holds the list as its second block.
    const refusals = given('::::section{tone="calm"}\n\nWords.\n\n# Top\n\n:::list\n\n- One\n\n:::\n\n::::', [{ name: 'wrong-look', values: {}, texts, acts: [{ act: 'add', block: 'heading', at: 2 }, { act: 'add', block: 'paragraph', at: 3 }, { act: 'add', block: 'paragraph', at: 'end' }, { act: 'add', path: '2', block: 'list', at: 1 }] }]);
    assert.deepEqual(refusals.map(({ name }) => name), ['wrong-look', 'refusal.heading-level']);
    assert.deepEqual(refusals[0].acts, [
      { act: 'add', path: '1', block: 'heading', at: 3 },
      { act: 'add', path: '1', block: 'paragraph', at: 4 },
      { act: 'add', path: '1', block: 'paragraph', at: 'end' },
      { act: 'add', path: '1.3', block: 'list', at: 1 },
    ]);
  });

  test('is told by the texts it carries, in the language asked for or else the source language, and by no name of the catalogues', () => {
    const [refusal] = given(body, [{ name: 'wrong-look', values: { type: 'logos' }, texts }]);
    assert.deepEqual(partsIn('sv', refusal), { short: 'Wrong look', what: 'Listans typ ”logos” kan inte ritas här.', how: 'Take the type out.' });
    assert.deepEqual(partsIn('en', refusal), { short: 'Wrong look', what: 'The list’s type ‘logos’ cannot be drawn here.', how: 'Take the type out.' });
    assert.equal(messageIn('sv', refusal).split(': ').at(-1), 'Listans typ ”logos” kan inte ritas här. Take the type out.');
    assert.deepEqual(partsShown(refusal), partsIn('en', refusal));
    assert.equal(refusalShown(refusal), 'block 1 (section): The list’s type ‘logos’ cannot be drawn here. Take the type out.');
  });

  test('has the texts a component declares in the parts every refusal of the body check is told in', () => {
    assert.deepEqual(REASON_TEXTS, PARTS);
  });
});

describe('the one message says what it said', () => {
  test('a refusal about a setting names its block and its line, and neither its setting nor its acts', () => {
    const refusal = only('::form{name="contact" colour="red"}');
    assert.equal(refusal.message, `The page ‘Hello world’ (1a2b3c4d5e6f), block 1 (form), line ${BEFORE + 1}: the directive form takes no setting ‘colour’; take it out`);
    assert.equal(refusal.reason, 'the directive form takes no setting ‘colour’; take it out');
    assert.equal(refusalShown(refusal), 'block 1 (form): the directive form takes no setting ‘colour’; take it out');
    assert.equal(messageIn('sv', refusal), `Inlägget "Hello world" (page, 1a2b3c4d5e6f), block 1 (form), rad ${BEFORE + 1}: direktivet form tar ingen inställning "colour"; ta bort den`);
  });
});

describe('the early check carries what the intake\'s refusals carry', () => {
  after(() => {
    useComponents({});
    useInterfaceLanguage('en');
  });
  const early = (body) => {
    useComponents(siteDescription(site).components);
    return earlyRefusalsOf(body, handsFor(reader, { elements: site.types.page.elements, forms: Object.keys(site.forms) }));
  };

  test('a problem\'s setting, where it is written in the body, and its acts', () => {
    const body = 'First.\n\n:::section{surface="dark" tone="calm"}\n\n# Deep\n\n:::';
    assert.deepEqual(early(body), [{
      path: '2',
      name: 'section',
      line: 3,
      reason: { name: 'refusal.directive-value', values: { attribute: 'surface', value: 'dark' } },
      attribute: 'surface',
      written: { line: 3, column: 12, length: 14 },
      acts: [{ act: 'set', path: '2', attribute: 'surface', value: 'page' }, { act: 'set', path: '2', attribute: 'surface', value: 'raised' }, { act: 'unset', path: '2', attribute: 'surface' }],
    }]);
  });

  test('a problem of a block within a component on that block\'s path, and a styled list\'s label', () => {
    assert.deepEqual(early('::::section{tone="calm"}\n\n:::list{colour="red"}\n\n- One\n\n:::\n\n# Deep\n\n::::').map(({ path, name, label, attribute, acts }) => ({ path, name, label, attribute, acts })), [
      { path: '1.1', name: 'list-directive', label: { en: 'Styled list', sv: 'Formaterad lista' }, attribute: 'colour', acts: [{ act: 'unset', path: '1.1', attribute: 'colour' }] },
      { path: '1.2', name: 'heading', label: undefined, attribute: undefined, acts: [{ act: 'level', path: '1.2', level: 2 }] },
    ]);
  });

  test('the editor tells a refusal in its three parts in the interface language, from the early check\'s reason and from the intake\'s refusal alike', () => {
    const [problem] = early('# A title');
    const refusal = only('# A title');
    const told = { short: 'Heading on level 1', what: 'The heading is on level 1, which the site cannot publish: the post’s title is its level 1.', how: 'Put the heading on a level from 2 to 6.' };
    assert.deepEqual(partsShown(problem.reason), told);
    assert.deepEqual(partsShown(refusal), told);
    useInterfaceLanguage('sv');
    assert.deepEqual(partsShown(refusal), { short: 'Rubrik på nivå 1', what: 'Rubriken är på nivå 1, som webbplatsen inte kan publicera: inläggets titel är dess nivå 1.', how: 'Lägg rubriken på en nivå från 2 till 6.' });
    useInterfaceLanguage('en');
  });

  test('a reason with no parts of its own is told by its one sentence: a site\'s own words, and a name these catalogues lack', () => {
    const own = only(':::section{anchor="Opening Hours" tone="calm"}\n\nText.\n\n:::');
    assert.deepEqual(partsShown(own), { short: null, what: '"Opening Hours" is no anchor; write lowercase letters and hyphens', how: null });
    assert.deepEqual(partsShown('words of the site\'s own check'), { short: null, what: 'words of the site\'s own check', how: null });
    assert.deepEqual(partsShown({ name: 'refusal.of-another-version', values: {}, reason: 'the words it came in' }), { short: null, what: 'the words it came in', how: null });
    const [status] = run({ [pagePath]: pageSource('Text.').replace('status: "published"', 'status: "perhaps"') }, site).refusals;
    assert.equal(status.name, 'refusal.status');
    assert.deepEqual(partsShown(status), { short: null, what: status.reason, how: null });
  });
});
