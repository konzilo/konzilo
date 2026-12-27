// The live preview's page script that draws the page again in place at the dev server's reload
// (preview-redraw.js), and leaves the reload be while the pane sends the frame to another page,
// whose way there a page drawn again would cut off (ADR 0032, ADR 0067). What the browsers make
// of it is acceptance/preview-guard.test.js's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';

import { previewRedraw } from '../src/astro/preview-redraw.js';

const LEAVING = 'leaving';
const HERE = 'https://preview.example.com/a-page/?konzilo-moment=now';
const THERE = 'https://preview.example.com/another-page/';

// A page at `address` in its pane's frame, of a browser with view transitions across documents
// unless `plain`, with the script in it: how many times it was drawn again, by which address, what the pane tells it, what
// the dev server tells it, and the time that goes by.
function pageInPane(address = HERE, { plain = false } = {}) {
  const window = new EventTarget();
  const pane = {};
  Object.assign(window, { parent: pane, top: pane, scrollX: 0, scrollY: 0, ...(plain ? {} : { CSSViewTransitionRule: class {} }) });
  const navigation = new EventTarget();
  const drawn = [];
  const location = {
    href: address,
    reload: () => {
      if (navigation.dispatchEvent(Object.assign(new Event('navigate', { cancelable: true }), { navigationType: 'reload' }))) drawn.push('reloaded');
    },
    replace: (to) => drawn.push(to),
  };
  const putOff = new Map();
  let turn = 0;
  const context = createContext({
    window,
    navigation,
    location,
    URL,
    document: Object.assign(new EventTarget(), { adoptedStyleSheets: [] }),
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    CSSStyleSheet: class { replaceSync() {} },
    setTimeout: (work) => putOff.set(turn += 1, work) && turn,
    clearTimeout: (which) => putOff.delete(which),
  });
  runInContext(`(${previewRedraw})(${JSON.stringify(LEAVING)});`, context);
  return {
    drawn,
    reload: () => location.reload(),
    sentTo: (to, source = pane) => window.dispatchEvent(Object.assign(new Event('message'), { source, data: { type: LEAVING, to } })),
    aWhile: () => {
      for (const [which, work] of [...putOff]) if (putOff.delete(which)) work();
    },
  };
}

test('a page told to reload is drawn again in place, by its own address', () => {
  const page = pageInPane();
  page.reload();
  assert.deepEqual(page.drawn, [HERE]);
});

test('a page its pane sends the frame away from is not drawn again on the way', () => {
  const page = pageInPane();
  page.sentTo(THERE);
  page.reload();
  page.reload();
  assert.deepEqual(page.drawn, []);
});

// As where the address it was sent to leads nowhere the gate lets a frame go.
test('a page still there a while after it was sent away is drawn again once where a reload was let be, and from then on as before', () => {
  const page = pageInPane();
  page.sentTo(THERE);
  page.reload();
  page.reload();
  page.aWhile();
  assert.deepEqual(page.drawn, [HERE]);
  page.reload();
  assert.deepEqual(page.drawn, [HERE, HERE]);
});

test('a page still there a while after it was sent away, with nothing changed, is not drawn again', () => {
  const page = pageInPane();
  page.sentTo(THERE);
  page.aWhile();
  assert.deepEqual(page.drawn, []);
});

// The pane's word may come once the page the frame was sent to is there, and the frame may be sent
// back to a page before it has left.
test('a page told of its own address is drawn again as before', () => {
  const page = pageInPane();
  page.sentTo(HERE);
  page.reload();
  assert.deepEqual(page.drawn, [HERE]);
  page.sentTo(THERE);
  page.sentTo(`${HERE}#a-part`);
  page.reload();
  assert.deepEqual(page.drawn, [HERE, HERE]);
});

test('a page knows its own address however the pane writes it', () => {
  const page = pageInPane('https://preview.example.com/caf%C3%A9/');
  page.sentTo('https://preview.example.com/café/');
  page.reload();
  assert.deepEqual(page.drawn, ['https://preview.example.com/caf%C3%A9/']);
});

test('a browser that reloads the page plainly lets reloads be on the way out the same', () => {
  const page = pageInPane(HERE, { plain: true });
  page.reload();
  assert.deepEqual(page.drawn, ['reloaded']);
  page.sentTo(THERE);
  page.reload();
  assert.deepEqual(page.drawn, ['reloaded']);
  page.aWhile();
  assert.deepEqual(page.drawn, ['reloaded', 'reloaded']);
});

test('a page takes the word from its editor alone', () => {
  const page = pageInPane();
  page.sentTo(THERE, {});
  page.reload();
  assert.deepEqual(page.drawn, [HERE]);
});
