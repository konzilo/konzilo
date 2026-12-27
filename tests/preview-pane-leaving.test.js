// What the preview's pane tells the page in its frame, in the pane's own frame, once the page has said
// it is there (ADR 0032): that it sends the frame to another address, once for each, so that the page
// lets the dev server's reloads be on its way out (preview-redraw.js); and the last draft answered,
// so that a page of an earlier one draws itself again (preview/page-behind.js).

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { DRAFT_PATH, LATEST_MESSAGE, LEAVING_MESSAGE, READY_MESSAGE, SESSION_PATH, WHERE_PATH } from '../src/cms/preview/paths.js';
import { previewTemplate } from '../src/cms/preview/template.js';
import { aReact, find } from './lib/react.js';

const PREVIEW = 'https://preview.example.com';
const kept = {};
// The preview: a post's address goes by its title, and each draft makes a version of its own.
let taken = 0;
const answers = {
  [SESSION_PATH]: () => ({ lasts: 1 }),
  [WHERE_PATH]: () => ({ status: 200, redirect: null, loop: false }),
  [DRAFT_PATH]: ({ fields }) => {
    taken += 1;
    return { address: `/${fields.title}/`, refusals: [], moment: null, of: { version: `v${taken}`, turn: taken } };
  },
};
const stands = {
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
  document: { documentElement: { classList: { toggle: () => {}, remove: () => {} } } },
  location: { hash: '#/collections/articles/entries/aaaaaaaaaaaa' },
  fetch: async (address, { body } = {}) => ({ ok: true, status: 200, json: async () => answers[new URL(address).pathname](body && JSON.parse(body)) }),
};

beforeEach(() => {
  taken = 0;
  for (const [name, stand] of Object.entries(stands)) {
    kept[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value: stand, configurable: true, writable: true });
  }
});
afterEach(() => {
  for (const name of Object.keys(stands)) {
    if (kept[name]) Object.defineProperty(globalThis, name, kept[name]);
    else delete globalThis[name];
  }
  delete globalThis.__SVELTIA_CMS_REACT__;
});

// The pane of a post, whose frame holds one window as long as it is the same frame: what the pane
// tells it, and the post with another title.
function aPane() {
  const { react, draw } = aReact();
  const told = [];
  const frame = { contentWindow: { postMessage: (message, to) => told.push({ ...message, origin: to }) } };
  const heard = new Set();
  globalThis.__SVELTIA_CMS_REACT__ = {
    ...react,
    useReducer: (reduce, first) => react.useState(first),
    createElement(type, props, ...children) {
      if (props?.ref) props.ref.current = type === 'iframe' ? frame : { clientWidth: 640, clientHeight: 500 };
      return react.createElement(type, props, ...children);
    },
  };
  const Pane = previewTemplate({ origin: PREVIEW, several: false, credential: () => 'token a' });
  const held = { collection: 'articles', slug: 'aaaaaaaaaaaa', data: {} };
  const props = {
    entry: { get: (key) => held[key] },
    document: { documentElement: { lang: '' }, body: { style: {} } },
    window: { addEventListener: (name, listener) => heard.add(listener), removeEventListener: () => {} },
  };
  return {
    said: (type) => { for (const listener of heard) listener({ origin: PREVIEW, source: frame.contentWindow, data: { type } }); },
    told,
    leaving: () => told.filter(({ type }) => type === LEAVING_MESSAGE),
    latest: () => told.filter(({ type }) => type === LATEST_MESSAGE).map(({ to, version, turn }) => ({ to, version, turn })),
    // The page the frame is sent to once the preview has answered the post with this title and body.
    async titled(title, body = '') {
      held.data = { title, body };
      await draw(() => Pane(props));
      await new Promise((resolve) => { setTimeout(resolve, 600); });
      const [shown] = find(await draw(() => Pane(props)), ({ type }) => type === 'iframe');
      return shown.props;
    },
  };
}

test('the pane tells the page in its frame that it sends the frame to another address, and to which', async () => {
  const pane = aPane();
  const first = await pane.titled('one');
  assert.equal(first.src, `${PREVIEW}/one/`);
  assert.deepEqual(pane.leaving(), [], 'nothing to a page that has not said it is there');
  pane.said(READY_MESSAGE);
  first.onLoad();
  assert.equal((await pane.titled('two')).src, `${PREVIEW}/two/`);
  assert.deepEqual(pane.leaving(), [{ type: LEAVING_MESSAGE, to: `${PREVIEW}/two/`, origin: PREVIEW }]);
  await pane.titled('two');
  assert.equal(pane.leaving().length, 1, 'and nothing where the page stays');
});

test('the pane tells the page in its frame of the last draft answered, with each answer and when the page says it is there, for the address the frame is sent to', async () => {
  const pane = aPane();
  const first = await pane.titled('one', 'First words.');
  assert.deepEqual(pane.latest(), [], 'nothing to a page that has not said it is there');
  const one = { to: `${PREVIEW}/one/`, version: 'v1', turn: 1 };
  pane.said(READY_MESSAGE);
  assert.deepEqual(pane.latest(), [one]);
  first.onLoad();
  await pane.titled('one', 'More words.');
  const two = { ...one, version: 'v2', turn: 2 };
  assert.deepEqual(pane.latest(), [one, two]);
  pane.said(READY_MESSAGE);
  assert.deepEqual(pane.latest(), [one, two, two], 'again to a page that comes after the answer');
  await pane.titled('three', 'More words.');
  assert.deepEqual(pane.told.slice(-2).map(({ type, to }) => [type, to]), [[LEAVING_MESSAGE, `${PREVIEW}/three/`], [LATEST_MESSAGE, `${PREVIEW}/three/`]], 'after the word that the frame is sent elsewhere');
  assert.equal(pane.latest().at(-1).version, 'v3');
});
