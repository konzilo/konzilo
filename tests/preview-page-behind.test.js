// The live preview's page script that has a page the pane shows drawn again where the preview has
// shown a later draft than the page is of (page-behind.js), as where the dev server told its
// pages to load themselves again before the page's channel to it was open (ADR 0032). What the
// browsers make of it is acceptance/preview-guard.test.js's, and preview.test.js's in a site.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createContext, runInContext } from 'node:vm';

import { LATEST_MESSAGE } from '../src/cms/preview/paths.js';
import { pageBehindScript } from '../src/preview/page-behind.js';

const HERE = 'https://preview.example.com/a-page/?konzilo-moment=now';
const THERE = 'https://preview.example.com/another-page/';
// What a page is of, and what the preview showed as it answered a draft: the files, by their
// version, and when, by a number that is higher the later.
const FIRST = { version: 'first', turn: 10 };
const LATER = { version: 'later', turn: 20 };

// A page in its pane's frame, drawn from `of`, with the script last in its body: how many times it has loaded itself again,
// what the pane tells it of the last draft answered, and the time that goes by, in the browser and on
// the clock. `kept`: the frame's session storage, null where it is closed to the page.
function pageInPane({ of = FIRST, address = HERE, kept = new Map(), framed = true, navigation = {} } = {}) {
  const window = new EventTarget();
  const pane = {};
  Object.assign(window, framed ? { parent: pane, top: pane } : { parent: window, top: window });
  const document = Object.assign(new EventTarget(), { readyState: 'loading', currentScript: { remove: () => {} } });
  const frames = [];
  const timers = new Map();
  let turn = 0;
  const closed = () => {
    throw new Error('The operation is insecure.');
  };
  const page = { loads: 0 };
  const context = createContext({
    window,
    document,
    navigation,
    location: {
      href: address,
      // As the browser has it: the page is on its way out from then on.
      reload: () => {
        page.loads += 1;
        window.dispatchEvent(new Event('beforeunload'));
      },
    },
    URL,
    sessionStorage: kept === null ? { getItem: closed, setItem: closed, removeItem: closed } : { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: (key) => kept.delete(key) },
    requestAnimationFrame: (work) => frames.push(work),
    setTimeout: (work, ms = 0) => timers.set(turn += 1, { work, ms }) && turn,
    clearTimeout: (which) => timers.delete(which),
  });
  runInContext(pageBehindScript(of), context);
  const goesBy = (ms) => {
    for (const [which, timer] of [...timers]) if (timer.ms <= ms && timers.delete(which)) timer.work();
  };
  return Object.assign(page, {
    told: (latest, to = address, source = pane) => window.dispatchEvent(Object.assign(new Event('message'), { source, data: { type: LATEST_MESSAGE, to, ...latest } })),
    // Read, and a frame of it drawn.
    drawn() {
      document.readyState = 'interactive';
      document.dispatchEvent(new Event('DOMContentLoaded'));
      for (const work of frames.splice(0)) work();
      goesBy(0);
      return page;
    },
    goes: () => window.dispatchEvent(new Event('beforeunload')),
    goesBy,
  });
}

describe('a page in the pane', () => {
  test('is drawn again, once, where a later draft has been answered than it is of', () => {
    const page = pageInPane().drawn();
    page.told(LATER);
    page.told(LATER);
    assert.equal(page.loads, 1);
  });

  test('told so as it is still being read, is drawn again once it has been read and drawn', () => {
    const page = pageInPane();
    page.told(LATER);
    assert.equal(page.loads, 0, 'so that someone who goes on writing sees each page');
    page.drawn();
    assert.equal(page.loads, 1);
  });

  test('is left as it is where the preview shows what it is of, and where it was drawn after the draft was answered', () => {
    const page = pageInPane().drawn();
    page.told({ version: 'first', turn: 20 });
    page.told({ version: 'another', turn: 5 });
    page.told({ version: null, turn: null });
    page.told({});
    assert.equal(page.loads, 0);
  });

  // The dev server tells a page that hears it to load itself again before the draft is answered.
  test('on its way out already is left to go, and is drawn again if it is still there a good while later', () => {
    const page = pageInPane().drawn();
    page.goes();
    page.told(LATER);
    page.goesBy(5000);
    assert.equal(page.loads, 0);
    page.goesBy(30_000);
    assert.equal(page.loads, 1);
  });

  test('on its way out to another address does not mind what the page there is to be of', () => {
    const page = pageInPane().drawn();
    page.told(LATER, THERE);
    assert.equal(page.loads, 0);
    page.told(LATER, `${HERE}#a-part`);
    assert.equal(page.loads, 1);
  });

  test('told so before it has been read, and then sent to another address, lets that word go', () => {
    const page = pageInPane();
    page.told(LATER);
    page.told({ version: 'last', turn: 30 }, THERE);
    page.drawn();
    assert.equal(page.loads, 0);
  });

  test('knows its own address however the pane writes it', () => {
    const page = pageInPane({ address: 'https://preview.example.com/caf%C3%A9/' }).drawn();
    page.told(LATER, 'https://preview.example.com/café/');
    assert.equal(page.loads, 1);
  });

  // As where something between the browser and the gate answers with a copy of the page.
  test('that comes back the same goes round no more, until another draft is answered', () => {
    const kept = new Map();
    pageInPane({ kept }).drawn().told(LATER);
    const again = pageInPane({ kept }).drawn();
    again.told(LATER);
    assert.equal(again.loads, 0);
    again.told({ version: 'last', turn: 30 });
    assert.equal(again.loads, 1);
  });

  test('whose browser keeps nothing for it, and so cannot tell whether it goes round, is left as it is', () => {
    const page = pageInPane({ kept: null }).drawn();
    page.told(LATER);
    assert.equal(page.loads, 0);
  });

  test('leaves nothing behind once it is of the last draft', () => {
    const kept = new Map();
    pageInPane({ kept }).drawn().told(LATER);
    assert.equal(kept.size, 1);
    pageInPane({ kept, of: { version: 'later', turn: 21 } }).drawn().told(LATER);
    assert.equal(kept.size, 0);
  });

  test('takes the word from its editor alone', () => {
    const page = pageInPane().drawn();
    page.told(LATER, HERE, {});
    assert.equal(page.loads, 0);
  });

  // Such a browser cannot let a reload be as its pane sends the frame elsewhere (preview-redraw.js).
  test('in a browser without the Navigation API hears the dev server alone, as before', () => {
    const page = pageInPane({ navigation: null }).drawn();
    page.told(LATER);
    assert.equal(page.loads, 0);
  });

  test('is a frame\'s alone: a tab has no pane to tell it', () => {
    const page = pageInPane({ framed: false }).drawn();
    page.told(LATER, HERE, {});
    assert.equal(page.loads, 0);
  });
});
