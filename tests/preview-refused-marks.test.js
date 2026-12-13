// The live preview's marks on refused blocks of a page (refused-marks.js): the layer the core
// draws over each, found by the block's mark, with its count, and what the page and the pane say
// to each other of it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { JSDOM } from 'jsdom';

import { pageMarks } from '../src/cms/preview/marked-blocks.js';
import { MARKED_MESSAGE, PLACE_MESSAGE, READY_MESSAGE, SELECTED_MESSAGE } from '../src/cms/preview/paths.js';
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
  // What the page puts off, to be run by hand.
  const putOff = [];
  window.setTimeout = (work) => putOff.push(work);
  window.eval(refusedMarksScript(refusedMarksOf({ marked, language })));
  const host = () => window.document.querySelector('konzilo-preview-marks');
  const layers = () => [...(host()?.shadowRoot.querySelectorAll('.layer') ?? [])];
  const fromPane = (data) => window.dispatchEvent(new window.MessageEvent('message', { source: window.parent, data }));
  const told = (data) => fromPane({ type: SELECTED_MESSAGE, ...data });
  // The pane, telling the page which blocks to mark now, as the preview answered a draft.
  const answered = (now) => fromPane({ type: MARKED_MESSAGE, marks: pageMarks(now) });
  return { window, sent, host, layers, told, answered, fromPane, putOff, shown: () => layers().map((layer) => [layer.dataset.block, layer.textContent.trim(), layer.dataset.drawn, layer.hasAttribute('data-selected')]) };
}

describe('the marks on a page of the live preview', () => {
  test('are one layer over each marked block, found by its mark, that says how many refusals it holds and nothing else', () => {
    const shown = page([{ path: '2', count: 3, before: true }, { path: '3', count: 1, before: false }]);
    assert.deepEqual(shown.shown(), [['1', '3 problems', 'before', false], ['2', '1 problem', 'never', false]]);
    assert.equal(shown.host().shadowRoot.querySelector('.layer').style.width, '300px');
  });

  test('say it in the interface language', () => {
    assert.deepEqual(page([{ path: '2', count: 3, before: true }], { language: 'sv' }).shown().map(([, label]) => label), ['3 problem']);
  });

  test('leave what the design drew as it drew it, but for the height of what stands in for a block never drawn', () => {
    const shown = page([{ path: '2', count: 1, before: true }, { path: '3', count: 1, before: false }]);
    const { document } = shown.window;
    assert.equal(document.querySelector('main').outerHTML, BODY.replace('<p data-konzilo-block="2">', '<p data-konzilo-block="2" style="min-height: 192px;">'));
  });

  // A design's selectors find on the page what they find on the public site: the layer is no
  // child of the body, whose children are the page's own.
  test('stand beside the body, on the root element, and leave the body its own children', () => {
    const shown = page([{ path: '2', count: 1, before: true }]);
    const { document } = shown.window;
    assert.deepEqual([...document.body.children].map(({ localName }) => localName), ['main']);
    assert.deepEqual([...document.documentElement.children].map(({ localName }) => localName), ['head', 'body', 'konzilo-preview-marks']);
    assert.equal(document.querySelector('body > :last-child').localName, 'main');
  });

  test('stand on the nearest block that is drawn where a design draws no element for the marked one, and are one where two are drawn as one', () => {
    const shown = page([{ path: '2.3', count: 2, before: false }, { path: '2.4.1', count: 1, before: true }]);
    assert.deepEqual(shown.shown(), [['1', '3 problems', 'before', false]]);
    assert.equal(shown.window.document.querySelector('[data-konzilo-block="1"]').style.minHeight, '');
  });

  test('draw nothing on a page with none of the marked blocks', () => {
    assert.equal(page([{ path: '9', count: 1, before: true }]).host(), null);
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
    assert.equal(shown.host().style.getPropertyValue('--k'), '2');
  });

  // The page is not drawn again where a draft changes nothing the page shows, as one that changes
  // only within a marked block does not: the pane tells the page what the preview answered.
  test('in the pane, follow what the pane tells of each answer: a count that changed, a mark that is gone, and one that is new', () => {
    const shown = page([{ path: '2', count: 1, before: true }, { path: '3', count: 1, before: false }]);
    const { document } = shown.window;
    const first = shown.layers()[0];
    shown.answered([{ path: '2', count: 2, before: true }, { path: '3', count: 1, before: false }]);
    assert.deepEqual(shown.shown(), [['1', '2 problems', 'before', false], ['2', '1 problem', 'never', false]]);
    assert.equal(shown.layers()[0], first, 'the layer of a mark that stays is the same element, which keeps the focus');
    shown.answered([{ path: '2', count: 1, before: true }]);
    assert.deepEqual(shown.shown(), [['1', '1 problem', 'before', false]]);
    assert.equal(document.querySelector('[data-konzilo-block="2"]').getAttribute('style') ?? '', '', 'what stood in has the height the design gives it again');
    shown.answered([{ path: '1', count: 1, before: true }, { path: '2', count: 1, before: true }]);
    assert.deepEqual(shown.shown(), [['0', '1 problem', 'before', false], ['1', '1 problem', 'before', false]]);
    shown.answered([]);
    assert.deepEqual(shown.shown(), []);
    assert.equal(shown.host(), null, 'and nothing of the core\'s stands on a page with no mark');
    assert.deepEqual([...document.documentElement.children].map(({ localName }) => localName), ['head', 'body']);
  });

  test('in the pane, a page with no mark takes those the pane tells it later, and the line of a new one is whole where its block is selected', () => {
    const shown = page([]);
    assert.equal(shown.host(), null);
    assert.deepEqual(shown.sent.map((message) => ({ ...message })), [{ type: READY_MESSAGE }]);
    shown.told({ path: '1.0', scale: 0.5, language: 'sv' });
    shown.answered([{ path: '2', count: 3, before: true }]);
    assert.deepEqual(shown.shown(), [['1', '3 problem', 'before', true]]);
    assert.equal(shown.host().style.getPropertyValue('--k'), '2');
    shown.layers()[0].click();
    assert.deepEqual({ ...shown.sent.at(-1) }, { type: PLACE_MESSAGE, block: 1, path: '1', text: '' });
  });

  // What the pane tells of an answer reaches the page before the dev server has drawn it again,
  // where it is to be: the page that goes keeps the marks it has, which are those of what it
  // shows, and takes what it was told only if it stays after all.
  test('in the pane, a page on its way out keeps its marks, and takes what it was told last if it stays', () => {
    const shown = page([{ path: '2', count: 1, before: true }]);
    shown.window.dispatchEvent(new shown.window.Event('beforeunload'));
    shown.answered([{ path: '1', count: 1, before: true }]);
    shown.answered([{ path: '3', count: 2, before: false }]);
    assert.deepEqual(shown.shown(), [['1', '1 problem', 'before', false]]);
    for (const work of shown.putOff.splice(0)) work();
    assert.deepEqual(shown.shown(), [['2', '2 problems', 'never', false]]);
    shown.answered([{ path: '1', count: 1, before: true }]);
    assert.deepEqual(shown.shown(), [['0', '1 problem', 'before', false]]);
  });

  test('takes a message from the editor alone, and no marks that are not marks', () => {
    const shown = page([{ path: '2', count: 1, before: true }]);
    const other = new JSDOM('').window;
    shown.window.dispatchEvent(new shown.window.MessageEvent('message', { source: other, data: { type: SELECTED_MESSAGE, path: '1' } }));
    assert.deepEqual(shown.shown().map(([, , , whole]) => whole), [false]);
    shown.window.dispatchEvent(new shown.window.MessageEvent('message', { source: other, data: { type: MARKED_MESSAGE, marks: [] } }));
    for (const marks of [undefined, 'none', [{ block: '0', count: 1 }], [{ block: 'x', count: 1, before: true }], [{ block: '0', count: 0, before: true }], [{ block: '0', count: '2', before: true }]]) shown.fromPane({ type: MARKED_MESSAGE, marks });
    assert.deepEqual(shown.shown(), [['1', '1 problem', 'before', false]]);
  });

  test('in a tab of its own, marks the blocks the same, leads nowhere, and takes no word of other marks', () => {
    const shown = page([{ path: '2', count: 1, before: true }], { framed: false });
    assert.deepEqual(shown.shown(), [['1', '1 problem', 'before', false]]);
    assert.equal(shown.layers()[0].localName, 'div');
    shown.window.dispatchEvent(new shown.window.MessageEvent('message', { source: shown.window, data: { type: MARKED_MESSAGE, marks: [] } }));
    assert.deepEqual(shown.shown(), [['1', '1 problem', 'before', false]]);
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

  // The script runs as the page is read, so that the marks are there before the page is first
  // drawn, and takes itself out of the body it was read in.
  test('has a body whose children are those of the same page without marks, once it is read', () => {
    // Every element is drawn somewhere, since nothing is laid out here.
    const laidOut = (window) => {
      window.Element.prototype.getBoundingClientRect = () => ({ left: 10, top: 20, right: 310, bottom: 120, width: 300, height: 100 });
    };
    const read = (html) => new JSDOM(html, { runScripts: 'dangerously', beforeParse: laidOut }).window.document;
    const written = `<!doctype html><html><head><title>A page</title></head><body><header>Top</header>${BODY}<footer>Last</footer></body></html>`;
    const marked = read(withRefusedMarks(written, refusedMarksOf({ marked: [{ path: '2', count: 1, before: true }], language: 'en' })));
    assert.deepEqual([...marked.querySelector('konzilo-preview-marks').shadowRoot.querySelectorAll('.layer')].map((layer) => [layer.dataset.block, layer.style.width]), [['1', '300px']], 'the marks are there');
    assert.equal(marked.body.innerHTML, read(written).body.innerHTML);
    assert.equal(marked.querySelector('body > :last-child').localName, 'footer');
    assert.equal(marked.head.innerHTML, read(written).head.innerHTML);
  });
});
