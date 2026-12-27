// The editor's own question (question.js), in a page under jsdom: a confirmation, which interrupts
// the work and asks for an answer before anything is done, is an alert dialog, named by its
// heading and described by its words (WAI-ARIA Authoring Practices, Alert Dialog), with the focus
// on the answer given.

import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { afterEach, beforeEach, test } from 'node:test';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

// The question brings its style sheet, which the editor's build takes and Node cannot: here it is
// nothing.
registerHooks({
  load: (url, context, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context)),
});
const { ask } = await import('../src/cms/question.js');

let window;
beforeEach(() => {
  ({ window } = new JSDOM('<!doctype html><body></body>'));
  // jsdom draws no dialog: one is open between showModal() and close().
  Object.assign(window.HTMLDialogElement.prototype, {
    showModal() {
      this.setAttribute('open', '');
    },
    close() {
      this.removeAttribute('open');
      this.dispatchEvent(new window.Event('close'));
    },
  });
  globalThis.document = window.document;
});
afterEach(() => {
  delete globalThis.document;
});

test('asks in an alert dialog, named by its heading and described by its words, with the focus on the answer given', async () => {
  const answered = ask({ title: 'Unpublish ‘The offer’?', words: 'The page leaves the site.', answers: [{ words: 'Cancel', answer: false, first: true }, { words: 'Unpublish', answer: true, danger: true }] });
  const dialog = document.querySelector('dialog[open]');
  assert.equal(dialog.getAttribute('role'), 'alertdialog');
  assert.equal(document.getElementById(dialog.getAttribute('aria-labelledby')).textContent, 'Unpublish ‘The offer’?');
  assert.equal(document.getElementById(dialog.getAttribute('aria-describedby')).textContent, 'The page leaves the site.');
  assert.equal(document.activeElement.textContent, 'Cancel');
  [...dialog.querySelectorAll('button')].find((one) => one.textContent === 'Unpublish').click();
  assert.equal(await answered, true);
  assert.equal(dialog.hasAttribute('open'), false);
});

// A browser tells of a dialog's closing a moment after it, in a task or with its next frame.
test('stays, asked again before the browser has told that the question before it closed', async () => {
  // A module of its own, since each keeps its one dialog, in the page it was first asked in.
  const { ask } = await import('../src/cms/question.js?asked-again');
  const late = [];
  window.HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open');
    late.push(() => this.dispatchEvent(new window.Event('close')));
  };
  const question = { title: 'Unpublish?', words: 'The page leaves the site.', answers: [{ words: 'Cancel', answer: false }, { words: 'Unpublish', answer: true }] };
  const press = (words) => [...document.querySelectorAll('dialog[open] button')].find((one) => one.textContent === words).click();
  const first = ask(question);
  press('Cancel');
  assert.equal(await first, false);
  const second = ask(question);
  late.shift()();
  assert.ok(document.querySelector('dialog[open]'), 'the second question is still there');
  press('Unpublish');
  assert.equal(await second, true);
});
