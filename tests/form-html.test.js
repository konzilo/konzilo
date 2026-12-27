// A form's markup as text, which FormView.astro writes on a site's page and what draws a design without a site takes
// too: held against the markup a site's build gave of a form with a field of every kind, in its preview.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { formHtml } from '../src/astro/form-html.js';
import { formView } from '../src/astro/forms.js';

const built = new JSDOM(readFileSync(new URL('design/fixtures/built-page.html', import.meta.url), 'utf8')).window.document;
const plain = (html) => new JSDOM(html).window.document.body.innerHTML;

const fields = [
  { name: 'name', kind: 'text', required: true, maxLength: 200, labelParts: ['Name'], help: 'As you would like us to write it.' },
  { name: 'email', kind: 'email', required: true, maxLength: 254, labelParts: ['Email'] },
  { name: 'phone', kind: 'tel', maxLength: 50, labelParts: ['Telephone'] },
  { name: 'subject', kind: 'select', required: true, labelParts: ['Subject'], options: ['A question', 'A visit'] },
  { name: 'message', kind: 'textarea', required: true, maxLength: 5000, labelParts: ['Message'], help: 'Say as much as you like.' },
  { name: 'time', kind: 'radio', required: true, labelParts: ['When'], options: ['Morning', 'Afternoon'] },
  { name: 'topics', kind: 'checkboxes', labelParts: ['Topics, as our ', { href: '/topics/', text: 'guide' }, ' sorts them'], help: 'As many as you like.', options: ['Food', 'Travel'] },
  { name: 'newsletter', kind: 'checkbox', labelParts: ['Send me the newsletter'], help: 'At most once a month.' },
  { name: 'terms', kind: 'acceptance', required: true, labelParts: ['I accept the ', { href: '/terms/', text: 'terms' }] },
];
const settings = { search: { publisher: { email: 'hello@example.com' } }, forms: { contact: { confirmation: 'Thank you, we will answer within a day.' } } };

test('a form of every kind of field is written as a site\'s page has it', () => {
  const view = formView('contact', { forms: { contact: { label: 'Contact us', fields } }, settings, locale: 'en', languageTag: 'en-GB', page: '/pages/contact/' });
  const site = built.querySelector('#konzilo-form-contact').cloneNode(true);
  // The fixture's says nothing to the script.
  assert.equal(plain(formHtml({ ...view, data: '{}' })), site.outerHTML);
});

test('a preview\'s form says that it is one and can send nothing', () => {
  const view = formView('contact', { forms: { contact: { label: 'Contact us', fields } }, settings, locale: 'en', languageTag: 'en-GB', base: '/_konzilo/preview/', page: '/contact/' });
  const form = new JSDOM(formHtml(view)).window.document.querySelector('form');
  assert.equal(form.querySelector('.kz-form-preview').textContent, 'This is a preview: the form sends nothing.');
  assert.deepEqual([form.getAttribute('action'), form.hasAttribute('data-konzilo-form'), form.hasAttribute('data-konzilo-form-preview'), form.querySelector('.kz-form-send').disabled], [null, false, true, true]);
});

test('what a form\'s declaration holds is text, never markup', () => {
  const hostile = '"><script>x</script>&';
  const view = formView('contact', { forms: { contact: { label: hostile, fields: [{ name: 'one', kind: 'select', labelParts: [hostile], help: hostile, options: [hostile] }] } }, settings: {}, locale: 'en', languageTag: 'en-GB' });
  const form = new JSDOM(formHtml(view)).window.document.querySelector('form');
  assert.equal(form.querySelector('script'), null);
  assert.deepEqual([form.getAttribute('aria-label'), form.querySelector('.kz-form-help').textContent, form.querySelectorAll('option')[1].value], [hostile, hostile, hostile]);
});
