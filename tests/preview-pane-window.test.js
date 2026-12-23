// The preview's pane and the window Sveltia gives it, a frame's of its own: what the pane measures
// there, and that a form closed as its pane is being drawn, which takes that frame out of the page
// before the pane's effects run, leaves no error (ADR 0032).

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { previewTemplate } from '../src/cms/preview/template.js';
import { aReact, find } from './lib/react.js';

const HOLDER = { clientWidth: 640, clientHeight: 500 };
const kept = {};
const stands = {
  addEventListener: () => {},
  removeEventListener: () => {},
  document: { documentElement: { classList: { toggle: () => {}, remove: () => {} } } },
  location: { hash: '#/collections/articles/entries/aaaaaaaaaaaa' },
  fetch: async () => { throw new TypeError('no network here'); },
};

beforeEach(() => {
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

// The pane of a post drawn in `paneWindow`, where what holds the page is as large as HOLDER.
async function paneIn(paneWindow) {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = {
    ...react,
    useReducer: (reduce, first) => react.useState(first),
    createElement(type, props, ...children) {
      if (type === 'div' && props?.ref) props.ref.current = HOLDER;
      return react.createElement(type, props, ...children);
    },
  };
  const Pane = previewTemplate({ origin: 'https://preview.example.com', several: false, credential: () => null });
  const held = { collection: 'articles', slug: 'aaaaaaaaaaaa', data: { title: 'A post' } };
  const props = {
    entry: { get: (key) => held[key] },
    document: { documentElement: { lang: '' }, body: { style: {} } },
    window: { addEventListener: () => {}, removeEventListener: () => {}, ...paneWindow },
  };
  return draw(() => Pane(props));
}

test('the pane follows the size of what holds the page', async () => {
  const observed = [];
  const tree = await paneIn({ ResizeObserver: class { observe(element) { observed.push(element); } disconnect() {} } });
  assert.deepEqual(observed, [HOLDER]);
  assert.equal(find(tree, ({ props }) => props['aria-busy'] === 'true').length, 1, 'the pane waits for its first page');
});

// A window whose frame is gone from the page has none of a browser's constructors.
test('a pane whose window went with its form as it was being drawn reports no error', async () => {
  await assert.doesNotReject(paneIn({}));
});
