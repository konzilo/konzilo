// What the *Purge a passage* page makes of a search's answer and of a purge that is done (ADR 0078):
// whether the passage can be purged, whether old versions of what was published alone still hold it,
// and in which words the page tells what a purge changed.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { changedIn, shownOf } from '../src/cms/passage/found.js';

const NONE = { files: 0, revisions: 0, messages: 0 };
const file = (path, current) => ({ path, current, revisions: [], more: 0 });

test('offers no purge where nothing is found, or a current version or the published site holds it', () => {
  assert.deepEqual(shownOf({ files: [], messages: [], counted: NONE, published: [], publishedBefore: { paths: [], count: 0 } }), { current: [], old: [], published: [], before: null, elsewhere: [], nothing: true, purges: false });
  const held = shownOf({ files: [file('articles/a.md', true), file('articles/b.md', false)], messages: [], counted: { files: 2, revisions: 2, messages: 0 }, published: [] });
  assert.deepEqual([held.current.map(({ path }) => path), held.old.map(({ path }) => path), held.nothing, held.purges], [['articles/a.md'], ['articles/b.md'], false, false]);
  const published = shownOf({ files: [], messages: [], counted: NONE, published: ['articles/a.md'] });
  assert.deepEqual([published.published, published.before, published.nothing, published.purges], [['articles/a.md'], null, false, false]);
});

test('offers the purge where old revisions hold it, a save\'s message names it, or old versions of what was published alone hold it', () => {
  assert.equal(shownOf({ files: [file('articles/b.md', false)], messages: [], counted: { files: 1, revisions: 1, messages: 0 }, published: [] }).purges, true);
  assert.equal(shownOf({ files: [], messages: [{}], counted: { files: 0, revisions: 0, messages: 1 }, published: [] }).purges, true);
  const before = { paths: ['articles/a.md'], count: 1 };
  assert.deepEqual(shownOf({ files: [], messages: [], counted: NONE, published: [], publishedBefore: before }), { current: [], old: [], published: [], before, elsewhere: [], nothing: false, purges: true });
});

test('offers no purge while something beside main holds it, which it names', () => {
  const elsewhere = ['source refs/heads/mine'];
  const alone = shownOf({ files: [], messages: [], counted: NONE, published: [], elsewhere });
  assert.deepEqual([alone.elsewhere, alone.nothing, alone.purges], [elsewhere, false, false]);
  assert.equal(shownOf({ files: [file('articles/b.md', false)], messages: [], counted: { files: 1, revisions: 1, messages: 0 }, published: [], elsewhere }).purges, false);
});

test('tells what a purge changed, by the files published before where it changed those alone', () => {
  assert.deepEqual(changedIn({ files: 2, revisions: 3, messages: 1, published: 4 }), { name: 'passage.purgedNow', values: { files: 2, revisions: 3, messages: 1 } });
  assert.deepEqual(changedIn({ files: 0, revisions: 0, messages: 0, published: 4 }), { name: 'passage.purgedPublished', values: { files: 4 } });
  assert.deepEqual(changedIn(undefined), { name: 'passage.purgedNow', values: { files: 0, revisions: 0, messages: 0 } });
});
