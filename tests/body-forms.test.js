// A form and the right to object as the body field holds them (src/cms/body/forms.js): read
// only from the exact form content-format.md gives, so that a value opens unchanged, and
// written back in it. Anything else stays a kept block, for the check to speak of at Save.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formOf, formText, isObjection } from '../src/cms/body/forms.js';

const site = { forms: ['contact', 'newsletter'], editable: { forms: { contact: ['button'], newsletter: [] } } };

test('reads a form the site declares, with its button\'s text where the form allows one', () => {
  assert.deepEqual(formOf('::form{name="newsletter"}', site), { name: 'newsletter', button: null });
  assert.deepEqual(formOf('::form{name="contact" button="Book the call"}', site), { name: 'contact', button: 'Book the call' });
  assert.deepEqual(formOf('::form{name="contact" button="Fish &amp; chips, &quot;now&quot; &#125;"}', site), { name: 'contact', button: 'Fish & chips, "now" }' });
});

test('leaves what the site does not take, or what is not the exact form, to stay as source', () => {
  for (const text of [
    '::form{name="booking"}',
    '::form{name="newsletter" button="Join"}',
    '::form{name="contact" button=" "}',
    '::form{button="Book" name="contact"}',
    '::form{name="contact" colour="red"}',
    '::form{name=contact}',
    '::form{name="contact"} and more',
    '::form{name="contact"}\nA second line',
    '::form[Label]{name="contact"}',
    '::form',
    '::form{name="contact" button="Fish &#38; chips"}',
  ]) assert.equal(formOf(text, site), null, text);
  assert.equal(formOf('::form{name="contact"}', { forms: [], editable: {} }), null, 'on a site that declares no form');
});

test('writes a form in the exact form, its button\'s text escaped, and none where it is empty', () => {
  assert.equal(formText({ name: 'contact', button: null }), '::form{name="contact"}');
  assert.equal(formText({ name: 'contact', button: '' }), '::form{name="contact"}');
  assert.equal(formText({ name: 'contact', button: 'Book the call' }), '::form{name="contact" button="Book the call"}');
  assert.equal(formText({ name: 'contact', button: 'Fish & chips, "now" }\nlater\r' }), '::form{name="contact" button="Fish &amp; chips, &quot;now&quot; &#125;&#10;later&#13;"}');
});

test('reads the right to object alone, with nothing after it', () => {
  assert.equal(isObjection('::consent-objection'), true);
  for (const text of ['::consent-objection{}', '::consent-objection[Object]', '::consent-objection{a="b"}', '::consent-objection more']) assert.equal(isObjection(text), false, text);
});
