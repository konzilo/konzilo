// The live preview's page script that leads a click on a block to the body field and back
// (preview-link.js), on a page that carries what a build writes for paper (ADR 0085): a link's
// note is no text a person wrote, so neither the text a click sends nor the block a field asks
// the page to show holds it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM, VirtualConsole } from 'jsdom';
import { previewLink } from '../src/astro/preview-link.js';

const PLACE = 'place';
const SHOW = 'show';
const READY = 'ready';
const MARKED = 'marked';

// The page `body` in a frame, its script run: what it sends the pane, a click on an element as
// the editor's own, and a block the pane asks it to show.
function framedPage(body) {
  // A page that loads itself again is known by what jsdom says of it, which goes nowhere.
  const reloads = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error) => {
    if (/navigation/.test(error.message)) reloads.push(error.message);
  });
  const dom = new JSDOM(`<!doctype html><html lang="en-GB"><head></head><body>${body}</body></html>`, { runScripts: 'outside-only', virtualConsole });
  const { window } = dom;
  const sent = [];
  Object.defineProperty(window, 'parent', { value: { postMessage: (message) => sent.push(message) }, configurable: true });
  window.Element.prototype.scrollIntoView = () => {};
  // An event a script dispatches is never trusted, so the click is handed to the page's own
  // listener as the editor's.
  const listeners = {};
  const listen = window.document.addEventListener.bind(window.document);
  window.document.addEventListener = (type, listener, ...rest) => {
    listeners[type] = listener;
    return listen(type, listener, ...rest);
  };
  window.eval(`(${previewLink})(${JSON.stringify(PLACE)}, ${JSON.stringify(SHOW)}, ${JSON.stringify(READY)}, ${JSON.stringify(MARKED)});`);
  const click = (selector) => listeners.click({ isTrusted: true, button: 0, target: window.document.querySelector(selector) });
  const show = (path, text) => {
    window.dispatchEvent(new window.MessageEvent('message', { source: window, data: { type: SHOW, path, text } }));
    return window.document.querySelector('[style*="box-shadow"]')?.dataset.konziloBlock ?? null;
  };
  // What the pane says the page should mark, and how many times the page has loaded itself again.
  const shouldMark = (marks) => {
    window.dispatchEvent(new window.MessageEvent('message', { source: window, data: { type: MARKED, marks } }));
    return reloads.length;
  };
  return { sent, click, show, shouldMark };
}

const NOTE = '<span class="konzilo-link-note" data-konzilo-print>[1]</span>';

test('sends the text of a block that holds a link without the link\'s note', () => {
  const page = framedPage(`<p data-konzilo-block="0">Welcome.</p><p data-konzilo-block="1">Read <a href="/about/">about us</a>${NOTE} before you <em>book</em> a table.</p>`);
  page.click('[data-konzilo-block="1"] em');
  assert.deepEqual({ ...page.sent.at(-1) }, { type: PLACE, block: 1, path: '1', text: 'Readaboutusbeforeyoubookatable.' });
});

test('shows the block a field asks for by the text it holds without the link\'s note, where the page is a moment behind', () => {
  // The field holds a paragraph the page does not have yet, so the block with the link is at 2
  // in the field and at 1 on the page.
  const page = framedPage(`<p data-konzilo-block="0">Welcome.</p><p data-konzilo-block="1">Read <a href="/about/">about us</a>${NOTE} before you book a table.</p><p data-konzilo-block="2">Goodbye.</p>`);
  assert.equal(page.show('2', 'Read about us before you book a table.'), '1');
  assert.equal(page.show('0', 'Welcome.'), '0');
});

// A page is drawn again when what it shows changes, and its marks are written into it as it is
// drawn (ADR 0032). Where its marks change and nothing it shows does, as for a block refused that
// is drawn as it last looked, the pane tells it which marks it should have.
test('loads itself again where the pane says it should mark other blocks than it was drawn with, and stays where they are the same', () => {
  const drawn = '<p data-konzilo-block="0">Welcome.</p><konzilo-preview-marks data-marks=\'[["0",1,true]]\'></konzilo-preview-marks>';
  const marked = framedPage(drawn);
  assert.equal(marked.shouldMark([['0', 1, true]]), 0);
  assert.equal(marked.shouldMark([['0', 2, true]]), 1, 'another count');
  assert.equal(framedPage(drawn).shouldMark([]), 1, 'none any more');
  const plain = framedPage('<p data-konzilo-block="0">Welcome.</p>');
  assert.equal(plain.shouldMark([]), 0, 'a page with no marks, which should have none');
  assert.equal(plain.shouldMark([['0', 1, true]]), 1, 'a page with no marks, which should have one');
  assert.equal(framedPage(drawn).shouldMark('none'), 0, 'what is no list of marks says nothing');
});
