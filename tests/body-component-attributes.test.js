// A site's own component in the body field: its directive read from the source a leaf was
// written as, its attributes written back in the exact form, and a value it does not take
// refused in the site's own words, as the field's attribute form shows it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { attributesText, containerIn, containerText, leafIn, refusalOf } from '../src/cms/body/component-attributes.js';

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
  test('with no body, and with attributes in any of the forms a directive takes', () => {
    assert.deepEqual(leafIn('::banner', banner), { attributes: {}, label: null });
    assert.deepEqual(leafIn('::banner{tone="loud" width=3 note=\'it\'s\'}', banner), null, 'a quote closes a value');
    assert.deepEqual(leafIn('::banner{tone="loud" width=3 note=\'say "hi"\'}', banner), { attributes: { tone: 'loud', width: '3', note: 'say "hi"' }, label: null });
  });

  test('with its label, where it stands in the source', () => {
    assert.deepEqual(leafIn('::banner[Opening _hours_]{wide="true"}', banner), { attributes: { wide: 'true' }, label: { start: 9, end: 24 } });
    assert.deepEqual(leafIn('::banner[A [nested](/x) link]', banner), { attributes: {}, label: { start: 9, end: 28 } });
    assert.deepEqual(leafIn('::banner[]', banner), { attributes: {}, label: { start: 9, end: 9 } });
  });

  test('with a value\'s character references read', () => {
    assert.deepEqual(leafIn('::banner{note="a &quot;b&quot; &amp; {c&#125;&#10;&#x41;&nbsp;"}', banner).attributes, { note: 'a "b" & {c}\nA\u00a0' });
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
    ]) assert.equal(leafIn(source, banner), null, source);
    assert.equal(leafIn('::banner[A label]', { ...banner, body: 'none' }), null, 'a label where it takes none');
  });
});

describe('a container read from its opening fence', () => {
  const section = { name: 'section', label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', values: ['page', 'raised'], default: 'page' } } };

  test('with its fence\'s colons and its attributes', () => {
    assert.deepEqual(containerIn(':::section', section), { attributes: {}, fence: 3 });
    assert.deepEqual(containerIn('::::section{surface="raised"}', section), { attributes: { surface: 'raised' }, fence: 4 });
    assert.deepEqual(containerIn(":::::section{surface='page'}", section), { attributes: { surface: 'page' }, fence: 5 });
  });

  test('as nothing the field can hold, where the intake would refuse it or read it otherwise', () => {
    for (const source of ['::section', ':::section[A label]', ':::section{colour="red"}', ':::section{#an-id}', ':::section after', ':::other', ':::section{surface="raised"} after']) {
      assert.equal(containerIn(source, section), null, source);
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

describe('a value the component does not take', () => {
  test('is refused in the site\'s own words, the value filled in', () => {
    assert.equal(refusalOf(banner.attributes.anchor, 'Not One'), '"Not One" is no anchor; write lowercase letters and hyphens');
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
