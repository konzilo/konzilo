// The editor's *Sources* page as it is drawn, on a React of a few lines: a run held back says what
// it would take off the site, of each post whether it has been withdrawn or dated ahead, and how
// much of that went before the run while the site still shows it (ADR 0028). What the page asks of
// the service is proved in sources-client.test.js.

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { sourcesPage } from '../src/cms/sources/view.js';
import { momentShown } from '../src/cms/submissions/client.js';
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
  assert.ok(both.lines.includes('It would take 4 of the source’s 6 posts off the site:'));
  assert.ok(both.lines.includes('That includes 2 posts an earlier run withdrew or dated ahead, a change not published yet.'));
  assert.deepEqual(both.items, [...titles.map((title) => `The source has withdrawn ‘${title}’.`), 'Share price: it would remove 4 of the dataset’s 6 rows. That includes 1 row removed before this run, a change not published yet.']);
  const alone = await drawn({ posts: { count: 4, total: 6, titles }, datasets: [{ name: 'share-price', label: 'Share price', count: 4, total: 6 }] });
  assert.ok(!alone.lines.some((line) => /before this run/.test(line)));
  assert.equal(alone.items.at(-1), 'Share price: it would remove 4 of the dataset’s 6 rows.');
});

test('a run held back tells of each post whether the source has withdrawn it or dated it ahead, to when, and that a legal page stays, in each language', async () => {
  const posts = { count: 4, total: 6, titles: ['One'], dated: [{ title: 'Four', date: '2099-01-01T07:00:00Z' }, { title: 'Privacy', date: '2099-01-01T07:00:00Z', legal: true }, { title: 'Three', date: '2099-07-01T07:00:00Z' }] };
  useInterfaceLanguage('en');
  const english = await drawn({ posts, datasets: [] });
  assert.ok(english.lines.includes('It would take 4 of the source’s 6 posts off the site:'));
  assert.deepEqual(english.items, [
    'The source has withdrawn ‘One’.',
    `The source has given ‘Four’ the date ${momentShown(posts.dated[0].date)}, and it would leave the site until then.`,
    `The source has given ‘Privacy’ the date ${momentShown(posts.dated[1].date)}. It is a legal page, so it stays on the site, and leaves it only once an Admin has chosen another page.`,
    `The source has given ‘Three’ the date ${momentShown(posts.dated[2].date)}, and it would leave the site until then.`,
  ]);
  assert.match(english.items[1], /the date 1 January 2099 at \d\d:\d\d, and/);
  useInterfaceLanguage('sv');
  const swedish = await drawn({ posts: { ...posts, earlier: 1 }, datasets: [] });
  assert.ok(swedish.lines.includes('Den skulle ta bort 4 av datakällans 6 inlägg från webbplatsen:'));
  assert.ok(swedish.lines.includes('Där ingår 1 inlägg som en tidigare körning drog tillbaka eller gav ett framtida datum, en ändring som inte är publicerad än.'));
  assert.equal(swedish.items[0], 'Datakällan har dragit tillbaka ”One”.');
  assert.match(swedish.items[1], /^Datakällan har gett ”Four” datumet 1 januari 2099 kl\. \d\d:\d\d, och inlägget skulle försvinna från webbplatsen till dess\.$/);
  assert.match(swedish.items[2], /^Datakällan har gett ”Privacy” datumet 1 januari 2099 kl\. \d\d:\d\d\. Inlägget är en juridisk sida, så det ligger kvar på webbplatsen och försvinner först när en Admin har valt en annan sida\.$/);
});
