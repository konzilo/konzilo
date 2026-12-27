// A site's own component in the body field: its directive read from the source a leaf was
// written as, its attributes written back in the exact form, and a value it does not take
// refused in the site's own words, as the field's attribute form shows it.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { attributesText, componentIn, refusalOf } from '../src/cms/body/component-attributes.js';
import { controlFor } from '../src/cms/body/dialog.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { containerText } from '../src/format/body.js';
import { KONZILO_COMPONENTS } from '../src/format/konzilo-components.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const banner = {
  name: 'banner',
  label: 'Banner',
  form: 'leaf',
  body: 'text',
  attributes: {
    tone: { type: 'string', label: 'Tone', values: ['calm', 'loud'], default: 'calm' },
    anchor: { type: 'string', label: 'Anchor', pattern: '^[a-z-]*$', default: '', refusal: '"{value}" is no anchor; write lowercase letters and hyphens' },
    width: { type: 'integer', label: 'Width', default: 1 },
    wide: { type: 'boolean', label: 'Wide', default: false },
    note: { type: 'string' },
  },
};

describe('the attributes as a file writes them', () => {
  test('in the declared order, whatever order they were given in', () => {
    assert.equal(attributesText(banner, { wide: 'true', tone: 'loud', width: '3' }), '{tone="loud" width="3" wide="true"}');
  });

  test('without one at its default, and nothing at all where every one is', () => {
    assert.equal(attributesText(banner, { tone: 'calm', anchor: '', width: '1', wide: 'false', note: 'x' }), '{note="x"}');
    assert.equal(attributesText(banner, { tone: 'calm', wide: 'false' }), '');
    assert.equal(attributesText(banner, {}), '');
  });

  test('escaped as the intake writes a value', () => {
    assert.equal(attributesText(banner, { note: 'a "b" & {c}\nd' }), '{note="a &quot;b&quot; &amp; {c&#125;&#10;d"}');
  });
});

describe('a leaf read from its source', () => {
  const plain = { ...banner, body: 'none' };

  test('with no body, and with its attributes in the exact form', () => {
    assert.deepEqual(componentIn('::banner', plain), { attributes: {}, label: null });
    assert.deepEqual(componentIn('::banner{tone="loud" width="3" note="it\'s"}', plain), { attributes: { tone: 'loud', width: '3', note: "it's" }, label: null });
  });

  test('with its label, where it stands in the source', () => {
    assert.deepEqual(componentIn('::banner[Opening _hours_]{wide="true"}', banner), { attributes: { wide: 'true' }, label: { start: 9, end: 24 } });
    assert.deepEqual(componentIn('::banner[A [nested](/x) link]', banner), { attributes: {}, label: { start: 9, end: 28 } });
    assert.deepEqual(componentIn('::banner[]', banner), { attributes: {}, label: { start: 9, end: 9 } });
  });

  test('with a value\'s escapes read', () => {
    assert.deepEqual(componentIn('::banner{note="a &quot;b&quot; &amp; {c&#125;&#10;d"}', plain).attributes, { note: 'a "b" & {c}\nd' });
  });

  test('as nothing the field can hold where it is written otherwise than the exact form, which a form is not held in either', () => {
    for (const source of [
      '::banner{width="3" tone="loud"}',
      "::banner{tone='loud'}",
      '::banner{tone=loud}',
      '::banner{tone="calm"}',
      '::banner{wide="false" tone="loud"}',
      '::banner{tone="loud"  width="3"}',
      '::banner{ tone="loud"}',
      '::banner{}',
      '::banner{note="&#65;"}',
      '::banner{note="&nbsp;"}',
    ]) assert.equal(componentIn(source, plain), null, source);
    assert.equal(componentIn('::banner', banner), null, 'a label left out where it takes one');
  });

  test('as nothing the field can hold, where the intake would refuse it or read it otherwise', () => {
    for (const source of [
      '::banner{other="x"}',
      '::banner{tone="loud" tone="calm"}',
      '::banner{#an-id}',
      '::banner{.a-class}',
      '::banner{note="&hellip;"}',
      '::banner[unclosed',
      '::banner[one] after',
      '::banner{tone="loud"} after',
      '::banner{tone="loud"',
      '::banner[a\\]',
      '::other',
      ':::banner[A label]',
    ]) assert.equal(componentIn(source, banner), null, source);
    assert.equal(componentIn('::banner[A label]', plain), null, 'a label where it takes none');
  });
});

describe('a container read from its opening fence', () => {
  const section = { name: 'section', label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', values: ['page', 'raised'], default: 'page' } } };

  test('with its attributes, behind a fence of any length', () => {
    assert.deepEqual(componentIn(':::section', section), { attributes: {}, label: null });
    assert.deepEqual(componentIn('::::section{surface="raised"}', section), { attributes: { surface: 'raised' }, label: null });
  });

  test('as nothing the field can hold, where the intake would refuse it, read it otherwise, or write it otherwise', () => {
    for (const source of ['::section', ':::section[A label]', ':::section{colour="red"}', ':::section{#an-id}', ':::section after', ':::other', ':::section{surface="raised"} after', ":::::section{surface='raised'}", ':::section{surface="page"}']) {
      assert.equal(componentIn(source, section), null, source);
    }
  });
});

describe('a container as a file writes it', () => {
  test('with a blank line inside each fence, a colon longer than the longest inside it', () => {
    assert.equal(containerText('section', 'One'), ':::section\n\nOne\n\n:::');
    assert.equal(containerText('section{surface="raised"}', ':::list\n\n- One\n\n:::'), '::::section{surface="raised"}\n\n:::list\n\n- One\n\n:::\n\n::::');
    assert.equal(containerText('section', '::eyebrow[Hi]\n\n::::aside\n\n:::list\n\nTwo\n\n:::\n\n::::'), ':::::section\n\n::eyebrow[Hi]\n\n::::aside\n\n:::list\n\nTwo\n\n:::\n\n::::\n\n:::::');
  });

  test('around nothing, as one fence on the next line', () => {
    assert.equal(containerText('section', ''), ':::section\n:::');
  });
});

describe('a setting\'s menu', () => {
  test('shows each value by its label where it has one, its default among them, and writes the value itself', () => {
    const { window } = new JSDOM('<body></body>');
    const before = globalThis.document;
    globalThis.document = window.document;
    try {
      const written = [];
      const setting = { type: 'string', label: 'Tone', values: ['calm', 'loud', 'b-12'], valueLabels: { calm: 'In a low voice', loud: 'Out loud' }, default: 'calm' };
      const control = controlFor(window.document.body, 'tone', setting, (name, value) => written.push([name, value]));
      control.show(undefined);
      assert.deepEqual([...window.document.querySelectorAll('option')].map((one) => [one.value, one.textContent]), [['calm', 'In a low voice (default)'], ['loud', 'Out loud'], ['b-12', 'b-12']]);
      assert.equal(window.document.querySelector('.kz-component-default').textContent, 'Default: In a low voice');
      const menu = window.document.querySelector('select');
      menu.value = 'loud';
      menu.dispatchEvent(new window.Event('change'));
      assert.deepEqual(written, [['tone', 'loud']]);
    } finally {
      globalThis.document = before;
    }
  });
});

describe('a value the component does not take', () => {
  test('is refused in the site\'s own words, the value filled in', () => {
    assert.equal(refusalOf(banner.attributes.anchor, 'Not One'), '"Not One" is no anchor; write lowercase letters and hyphens');
  });

  test('is refused in Konzilo\'s words for a setting of its own, in the interface language', () => {
    const { align } = KONZILO_COMPONENTS.section.attributes;
    try {
      assert.match(refusalOf(align, 'middle'), /alignment is ‘Left’ \(start\) or ‘Centred’ \(center\), not ‘middle’/);
      useInterfaceLanguage('sv');
      assert.match(refusalOf(align, 'middle'), /är ”Vänster” \(start\) eller ”Centrerad” \(center\), inte ”middle”/);
    } finally {
      useInterfaceLanguage('en');
    }
  });

  test('is refused in the core\'s words where the site gives none', () => {
    assert.match(refusalOf({ ...banner.attributes.tone, label: 'Tone' }, 'shrill', 'tone'), /shrill/);
    assert.match(refusalOf(banner.attributes.width, '1.5', 'width'), /1\.5/);
    assert.match(refusalOf(banner.attributes.wide, 'yes', 'wide'), /yes/);
  });

  test('and one it takes is no refusal', () => {
    assert.equal(refusalOf(banner.attributes.anchor, 'the-start'), null);
    assert.equal(refusalOf(banner.attributes.tone, 'loud'), null);
    assert.equal(refusalOf(banner.attributes.width, '-2'), null);
    assert.equal(refusalOf(banner.attributes.wide, 'true'), null);
    assert.equal(refusalOf(banner.attributes.note, 'anything'), null);
  });
});
