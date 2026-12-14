// What the acceptance suites ask of the page in the preview pane's frame (acceptance/lib/
// pane-page.js): a page that gives no answer, as one Playwright's Firefox has lost, is loaded
// again from its pane and asked again; and a look into the page is one reading of all the
// elements a locator finds, which goes the same way.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { askedOfPage, readOfPage, showing } from '../acceptance/lib/pane-page.js';

// A frame locator of a page that answers from its `answersFrom`th load on, and never before.
const frame = (answersFrom) => {
  const page = { loads: 1, asked: 0, told: [] };
  const shown = {
    owner: () => ({
      evaluate: async () => {
        page.loads += 1;
      },
    }),
  };
  const ask = () => {
    page.asked += 1;
    return page.loads >= answersFrom ? Promise.resolve(`answer ${page.loads}`) : new Promise(() => {});
  };
  return { page, ask: () => askedOfPage(shown, ask, { within: 10, told: (words) => page.told.push(words) }) };
};

test('gives what the page answers, and loads no page again that answers', async () => {
  const { page, ask } = frame(1);
  assert.equal(await ask(), 'answer 1');
  assert.deepEqual([page.loads, page.asked, page.told], [1, 1, []]);
});

test('loads a page that gives no answer again from its pane, says so, and asks again', async () => {
  const { page, ask } = frame(3);
  assert.equal(await ask(), 'answer 3');
  assert.deepEqual([page.loads, page.asked, page.told.length], [3, 3, 2]);
  assert.match(page.told[0], /no answer in 10 ms, and is loaded again/);
});

test('gives up on a page that answers nothing however it is loaded', async () => {
  const { page, ask } = frame(Infinity);
  await assert.rejects(ask(), /gave no answer in 10 ms, though loaded again 2 times/);
  assert.deepEqual([page.loads, page.asked], [3, 3]);
});

test('lets what the page throws through, and an answer that comes too late harm nothing', async () => {
  const shown = { owner: () => ({ evaluate: async () => {} }) };
  await assert.rejects(askedOfPage(shown, () => Promise.reject(new Error('the page went'))), /the page went/);
  let asked = 0;
  const late = () => {
    asked += 1;
    return asked === 1 ? new Promise((resolve, reject) => setTimeout(() => reject(new Error('too late')), 30)) : Promise.resolve('in time');
  };
  assert.equal(await askedOfPage(shown, late, { within: 10, told: () => {} }), 'in time');
  await new Promise((resolve) => setTimeout(resolve, 40));
});

test('asks a page in a tab of its own once, which nothing loads again', async () => {
  let asked = 0;
  const answer = await askedOfPage({}, async () => {
    asked += 1;
    return 'a tab';
  });
  assert.deepEqual([answer, asked], ['a tab', 1]);
});

test('reads all the elements a locator finds at once, with what it is given, and loads a page that gives no answer again', async () => {
  const page = { loads: 1, told: [] };
  const shown = {
    owner: () => ({
      evaluate: async () => {
        page.loads += 1;
      },
    }),
  };
  const elements = ['one', 'other'];
  const found = { evaluateAll: (reading, given) => (page.loads >= 2 ? Promise.resolve(reading(elements, given)) : new Promise(() => {})) };
  assert.deepEqual(await readOfPage(shown, found, (all, more) => [...all, more], 'given', { within: 10, told: (words) => page.told.push(words) }), ['one', 'other', 'given']);
  assert.deepEqual([page.loads, page.told.length], [2, 1]);
});

test('counts as showing each element drawn in a box of some size and not hidden', () => {
  const element = (width, height, visibility) => ({ getBoundingClientRect: () => ({ width, height }), visibility });
  globalThis.getComputedStyle = (one) => ({ visibility: one.visibility });
  try {
    assert.equal(showing([element(10, 10, 'visible'), element(0, 10, 'visible'), element(10, 0, 'visible'), element(10, 10, 'hidden'), element(10, 10, 'collapse')]), 1);
    assert.equal(showing([]), 0);
  } finally {
    delete globalThis.getComputedStyle;
  }
});
