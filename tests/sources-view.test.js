// The editor's *Sources* page as it is drawn, on a React of a few lines: a run held back says what
// it would take off the site, and how much of that went before the run while the site still shows it
// (ADR 0028). What the page asks of the service is proved in sources-client.test.js.

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { sourcesPage } from '../src/cms/sources/view.js';
import { aReact, find, textOf } from './lib/react.js';

const source = (held) => ({ name: 'exchange', label: 'Stock exchange', every: 15, staleAfter: 60, off: false, runAt: null, successAt: null, changeAt: null, failure: null, failing: false, stale: false, settings: [], refused: { posts: [], datasets: [] }, held: { at: '2026-12-20T12:00:00.000Z', ...held } });

// The part of the page that tells the run held back.
async function drawn(held) {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ sources: [source(held)] }) });
  const [part] = find(await draw(sourcesPage({ credential: () => 'token anna' })), (element) => element.props['data-held'] !== undefined);
  return { lines: find(part, (element) => element.type === 'p').map(textOf), items: find(part, (element) => element.type === 'li').map(textOf) };
}

afterEach(() => {
  delete globalThis.fetch;
  delete globalThis.__SVELTIA_CMS_REACT__;
  useInterfaceLanguage('en');
});

test('a run held back tells what went before it, below the posts and beside the dataset, and only where anything did', async () => {
  useInterfaceLanguage('en');
  const titles = ['One', 'Two', 'Three', 'Four'];
  const both = await drawn({ posts: { count: 4, total: 6, titles, earlier: 2 }, datasets: [{ name: 'share-price', label: 'Share price', count: 4, total: 6, earlier: 1 }] });
  assert.ok(both.lines.includes('It would withdraw 4 of its 6 posts:'));
  assert.ok(both.lines.includes('That includes 2 posts withdrawn before this run, which the site still shows.'));
  assert.deepEqual(both.items, [...titles, 'Share price: it would remove 4 of the dataset’s 6 rows. That includes 1 row removed before this run, which the site still shows.']);
  const alone = await drawn({ posts: { count: 4, total: 6, titles }, datasets: [{ name: 'share-price', label: 'Share price', count: 4, total: 6 }] });
  assert.ok(!alone.lines.some((line) => /before this run/.test(line)));
  assert.equal(alone.items.at(-1), 'Share price: it would remove 4 of the dataset’s 6 rows.');
});
