// What of a person's yes to a removal holds still, by what the source has held since the commit it was
// written for (ADR 0028). The chain from a run to a release is tests/sources-chain.test.js's.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { siteDescription } from '../src/site-description.js';
import { stillGranted, VERSIONS_READ } from '../src/still-granted.js';

const site = siteDescription({
  language: 'en_GB',
  types: { release: { label: 'Press release', plural: 'Press releases', collection: 'releases', address: '/releases/{slug}/', elements: ['paragraph'], fields: {} } },
  datasets: { prices: { label: 'Prices', columns: [{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'close', type: 'number', required: true, label: 'Close' }], key: 'date' } },
});
const yes = { posts: ['a'], dated: ['b', 'c'], rows: { prices: ['["2026-12-01"]', '["2026-12-02"]'] } };
const now = new Date('2026-12-27T12:00:00Z');
const holding = (since, texts, granted = yes) => stillGranted(granted, { since, textAt: async (path, commit) => texts[`${commit}:${path}`] ?? null, site, now });
const dated = (date) => `---\ntitle: A post\ndate: ${date}\n---\nText.\n`;

test('leaves of a yes what the source has not held again since', async () => {
  const since = [{ commit: 'c2', paths: ['datasets/prices.csv', 'releases/b.md', 'releases/c.md', 'media/x.jpg'] }, { commit: 'c1', paths: ['releases/a.md'] }];
  const texts = { 'c2:datasets/prices.csv': 'date,close\n2026-12-02,1\n', 'c2:releases/b.md': dated('2026-12-01T08:00:00Z'), 'c2:releases/c.md': dated('2099-01-01T08:00:00Z'), 'c1:releases/a.md': dated('2026-12-01T08:00:00Z') };
  assert.deepEqual(await holding(since, texts), { posts: [], dated: ['c'], rows: { prices: ['["2026-12-01"]'] } });
});

test('leaves all of it where nothing it names was saved since, or its files were taken away', async () => {
  assert.deepEqual(await holding([], {}), yes);
  assert.deepEqual(await holding([{ commit: 'c1', paths: ['datasets/prices.csv', 'releases/a.md', 'releases/b.md', 'pages/a.md'] }], { 'c1:pages/a.md': dated('2026-12-01T08:00:00Z') }), yes);
});

test('reads no more versions than its limit, and takes what has changed more often to be given back', async () => {
  let read = 0;
  const since = Array.from({ length: VERSIONS_READ + 50 }, (_, at) => ({ commit: `c${at}`, paths: ['datasets/prices.csv'] }));
  const left = await stillGranted(yes, { since, textAt: async () => { read += 1; return 'date,close\n2026-12-05,1\n'; }, site, now });
  assert.deepEqual([read, left], [VERSIONS_READ, { posts: ['a'], dated: ['b', 'c'], rows: {} }]);
});
