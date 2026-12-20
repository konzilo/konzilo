// The live preview's page script that tells the pane its page is drawn and answers to a click
// (preview-drawn.js): once the page is read and a frame of it drawn, whatever it still loads, and
// nothing in a page with no pane around it (ADR 0032).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { previewDrawn } from '../src/astro/preview-drawn.js';

const DRAWN = 'drawn';

// The page `body`, the script in its head, in a frame or alone: what it sends the pane, and how far
// the page was read and whether its body was there when it did.
function pageWith(body, { framed = true } = {}) {
  const sent = [];
  const dom = new JSDOM(`<!doctype html><html><head><script>(${previewDrawn})(${JSON.stringify(DRAWN)});</script></head><body>${body}</body></html>`, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      // A page alone is its own parent, and would hear what it says.
      if (!framed) {
        window.addEventListener('message', ({ data }) => sent.push({ message: data }));
        return;
      }
      const pane = { postMessage: (message, to) => sent.push({ message, to, readyState: window.document.readyState, read: window.document.body?.textContent ?? null }) };
      Object.defineProperty(window, 'parent', { value: pane, configurable: true });
    },
  });
  const loaded = new Promise((resolve) => {
    if (dom.window.document.readyState === 'complete') resolve();
    else dom.window.addEventListener('load', resolve, { once: true });
  });
  return { window: dom.window, sent, loaded };
}

// A few of the page's frames, by which what it says after one has been said.
const frames = (window, count = 3) => new Promise((resolve) => {
  const next = (left) => (left === 0 ? setTimeout(resolve) : window.requestAnimationFrame(() => next(left - 1)));
  next(count);
});

test('says once that the page is drawn, after it is read, with the whole of it there', async () => {
  const page = pageWith('<h1>A page</h1><p>All of it.</p>');
  assert.deepEqual(page.sent, [], 'nothing while the page is read');
  await page.loaded;
  await frames(page.window);
  assert.equal(page.sent.length, 1);
  const [{ message, to, readyState, read }] = page.sent;
  assert.deepEqual({ ...message }, { type: DRAWN });
  assert.equal(to, '*');
  assert.notEqual(readyState, 'loading');
  assert.equal(read, 'A pageAll of it.');
});

test('says it at once where it comes after the page is read', async () => {
  const page = pageWith('<h1>A page</h1>');
  await page.loaded;
  await frames(page.window);
  page.window.eval(`(${previewDrawn})(${JSON.stringify(DRAWN)});`);
  await frames(page.window);
  assert.equal(page.sent.length, 2);
});

test('says nothing in a page with no pane around it', async () => {
  const page = pageWith('<h1>A page in a tab</h1>', { framed: false });
  await page.loaded;
  await frames(page.window);
  assert.deepEqual(page.sent, []);
});
