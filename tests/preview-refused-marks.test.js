// The live preview's marks on refused blocks of a page (refused-marks.js): the layer the core
// draws over each, found by the block's mark, with its count, and what the page and the pane say
// to each other of it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { JSDOM } from 'jsdom';

import { marksOnPage } from '../src/cms/preview/marked-blocks.js';
import { PLACE_MESSAGE, READY_MESSAGE, SELECTED_MESSAGE } from '../src/cms/preview/paths.js';
import { refusedMarksOf, refusedMarksScript, withRefusedMarks } from '../src/preview/refused-marks.js';

const BODY = '<main><p data-konzilo-block="0">Welcome.</p><section data-konzilo-block="1"><h2 data-konzilo-block="1.0">A section</h2><div data-konzilo-block="1.1">A card</div></section><p data-konzilo-block="2">⁠</p></main>';

// The page `body` with the blocks `marked` marked, its script run: in a frame, with what it sends
// the pane and a message from the pane, or in a tab of its own.
function page(marked, { framed = true, language = 'en', body = BODY } = {}) {
  const dom = new JSDOM(`<!doctype html><html lang="sv"><head></head><body>${body}</body></html>`, { runScripts: 'outside-only' });
  const { window } = dom;
  const sent = [];
  if (framed) Object.defineProperty(window, 'parent', { value: { postMessage: (message) => sent.push(message) }, configurable: true });
  // Every element is drawn somewhere, 100 pixels high, since nothing is laid out here.
  window.Element.prototype.getBoundingClientRect = function box() {
    return this.localName === 'konzilo-preview-marks' ? { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } : { left: 10, top: 20, right: 310, bottom: 120, width: 300, height: 100 };
  };
  window.eval(refusedMarksScript(refusedMarksOf({ marked, language })));
  const host = window.document.querySelector('konzilo-preview-marks');
  const layers = () => [...(host?.shadowRoot.querySelectorAll('.layer') ?? [])];
  const told = (data) => window.dispatchEvent(new window.MessageEvent('message', { source: window.parent, data: { type: SELECTED_MESSAGE, ...data } }));
  return { window, sent, host, layers, told, shown: () => layers().map((layer) => [layer.dataset.block, layer.textContent.trim(), layer.dataset.drawn, layer.hasAttribute('data-selected')]) };
}

describe('the marks on a page of the live preview', () => {
  // The pane asks a page whether the marks it was drawn with are those the page should have now
  // (preview-link.js), and names them as the page does.
  test('says which marks it was drawn with, as the pane names those a page should have', () => {
    const marked = [{ path: '2', count: 3, before: true }, { path: '3', count: 1, before: false }];
    const shown = page(marked);
    assert.equal(shown.host.dataset.marks, '[["1",3,true],["2",1,false]]');
    assert.equal(shown.host.dataset.marks, JSON.stringify(marksOnPage(marked)));
    assert.deepEqual(marksOnPage([]), []);
  });

  test('are one layer over each marked block, found by its mark, that says how many refusals it holds and nothing else', () => {
    const shown = page([{ path: '2', count: 3, before: true }, { path: '3', count: 1, before: false }]);
    assert.deepEqual(shown.shown(), [['1', '3 problems', 'before', false], ['2', '1 problem', 'never', false]]);
    assert.equal(shown.host.parentElement, shown.window.document.body);
    assert.equal(shown.host.shadowRoot.querySelector('.layer').style.width, '300px');
  });

  test('say it in the interface language', () => {
    assert.deepEqual(page([{ path: '2', count: 3, before: true }], { language: 'sv' }).shown().map(([, label]) => label), ['3 problem']);
  });

  test('leave what the design drew as it drew it, but for the height of what stands in for a block never drawn', () => {
    const shown = page([{ path: '2', count: 1, before: true }, { path: '3', count: 1, before: false }]);
    const { document } = shown.window;
    assert.equal(document.querySelector('main').outerHTML, BODY.replace('<p data-konzilo-block="2">', '<p data-konzilo-block="2" style="min-height: 192px;">'));
    assert.deepEqual([...document.body.children].map(({ localName }) => localName), ['main', 'konzilo-preview-marks']);
  });

  test('stand on the nearest block that is drawn where a design draws no element for the marked one, and are one where two are drawn as one', () => {
    const shown = page([{ path: '2.3', count: 2, before: false }, { path: '2.4.1', count: 1, before: true }]);
    assert.deepEqual(shown.shown(), [['1', '3 problems', 'before', false]]);
    assert.equal(shown.window.document.querySelector('[data-konzilo-block="1"]').style.minHeight, '');
  });

  test('draw nothing on a page with none of the marked blocks', () => {
    assert.equal(page([{ path: '9', count: 1, before: true }]).host, null);
  });

  test('in the pane, a click on a marked block tells the pane which block, and the page says it is there', () => {
    const shown = page([{ path: '2.2', count: 1, before: true }]);
    assert.deepEqual(shown.sent.map((message) => ({ ...message })), [{ type: READY_MESSAGE }]);
    assert.equal(shown.layers()[0].localName, 'button');
    shown.layers()[0].click();
    assert.deepEqual({ ...shown.sent.at(-1) }, { type: PLACE_MESSAGE, block: 1, path: '1.1', text: '' });
  });

  test('in the pane, the line is whole while the block selected in the field is the marked one or stands in it', () => {
    const shown = page([{ path: '2', count: 1, before: true }, { path: '3', count: 1, before: false }]);
    const selected = () => shown.shown().map(([block, , , whole]) => [block, whole]);
    shown.told({ path: '1.1' });
    assert.deepEqual(selected(), [['1', true], ['2', false]]);
    shown.told({ path: '2' });
    assert.deepEqual(selected(), [['1', false], ['2', true]]);
    shown.told({ path: '0' });
    assert.deepEqual(selected(), [['1', false], ['2', false]]);
    shown.told({ path: '1' });
    shown.told({ path: null });
    assert.deepEqual(selected(), [['1', false], ['2', false]]);
  });

  test('in the pane, the label is in the language the pane names, and as large to the eye as the pane draws the page small', () => {
    const shown = page([{ path: '2', count: 2, before: true }]);
    shown.told({ path: null, scale: 0.5, language: 'sv' });
    assert.deepEqual(shown.shown().map(([, label]) => label), ['2 problem']);
    assert.equal(shown.host.style.getPropertyValue('--k'), '2');
  });

  test('takes a message from the editor alone', () => {
    const shown = page([{ path: '2', count: 1, before: true }]);
    const other = new JSDOM('').window;
    shown.window.dispatchEvent(new shown.window.MessageEvent('message', { source: other, data: { type: SELECTED_MESSAGE, path: '1' } }));
    assert.deepEqual(shown.shown().map(([, , , whole]) => whole), [false]);
  });

  test('in a tab of its own, marks the blocks the same, and leads nowhere', () => {
    const shown = page([{ path: '2', count: 1, before: true }], { framed: false });
    assert.deepEqual(shown.shown(), [['1', '1 problem', 'before', false]]);
    assert.equal(shown.layers()[0].localName, 'div');
  });
});

describe('a page with its marks', () => {
  test('has them last in its body, in a script nothing in a text can end', () => {
    const given = refusedMarksOf({ marked: [{ path: '2', count: 1, before: true }], language: 'sv' });
    const html = withRefusedMarks('<html><body><p>a page</p></body></html>', given);
    assert.match(html, /^<html><body><p>a page<\/p><script>[\s\S]+<\/script><\/body><\/html>$/);
    assert.equal(html.split('</script').length, 2);
    assert.doesNotMatch(html, /[\u0080-￿]/);
  });
});
