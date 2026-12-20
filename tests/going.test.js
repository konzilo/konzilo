// A call a page sends as it goes, which the suite's route sends itself in WebKit while the page
// loads another document (acceptance/lib/going.js): from the request of that document until the
// new document is there, and no longer, so that the new page's own calls go as the browser sends
// them; and with no time limit of Playwright's, as the browser itself would wait.

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';

import { goingCalls, sendFromHere } from '../acceptance/lib/going.js';

// A page as Playwright gives it, its main frame and a frame of its own, and a request of either.
const pageOf = () => {
  const page = new EventEmitter();
  const main = { page: () => page };
  const inner = { page: () => page };
  page.mainFrame = () => main;
  const request = ({ frame = main, navigation = false, method = 'GET' } = {}) => ({ frame: () => frame, isNavigationRequest: () => navigation, method: () => method });
  return { page, main, inner, request };
};

test('in WebKit, sends a call other than a read from the request of another document until that document is there', () => {
  const going = goingCalls('webkit');
  const { page, request } = pageOf();
  const release = request({ method: 'DELETE' });
  assert.equal(going(release), false, 'no other document asked for');
  const document = request({ navigation: true });
  assert.equal(going(document), false, 'the document itself goes as the browser sends it');
  assert.equal(going(release), true);
  assert.equal(going(request({ method: 'GET' })), false, 'a read goes as the browser sends it');
  page.emit('domcontentloaded', page);
  assert.equal(going(request({ method: 'POST' })), false, 'the new page\'s own call');
});

test('ends the window where the document asked for never comes', () => {
  const going = goingCalls('webkit');
  const { page, request } = pageOf();
  const document = request({ navigation: true });
  going(document);
  page.emit('requestfailed', request({ navigation: true }));
  assert.equal(going(request({ method: 'DELETE' })), true, 'another request\'s failure');
  page.emit('requestfailed', document);
  assert.equal(going(request({ method: 'DELETE' })), false);
});

test('sends nothing from here in the other engines, nor for a frame of the page', () => {
  for (const engine of ['chromium', 'firefox']) {
    const going = goingCalls(engine);
    const { request } = pageOf();
    going(request({ navigation: true }));
    assert.equal(going(request({ method: 'DELETE' })), false, engine);
  }
  const going = goingCalls('webkit');
  const { inner, request } = pageOf();
  going(request({ frame: inner, navigation: true }));
  assert.equal(going(request({ method: 'DELETE' })), false);
});

test('sends a call with no time limit of Playwright\'s, and hands its answer back as it came', async () => {
  const asked = [];
  const answer = { status: () => 204 };
  const route = {
    fetch: async (options) => {
      asked.push(['fetch', options]);
      return answer;
    },
    fulfill: async (options) => asked.push(['fulfill', options]),
    abort: async () => asked.push(['abort']),
  };
  await sendFromHere(route);
  assert.deepEqual(asked, [['fetch', { maxRedirects: 0, timeout: 0 }], ['fulfill', { response: answer }]]);
});
