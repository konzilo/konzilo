// How the server test follows its content to the release visitors get (server/lib/source.js), with a
// server that only answers what the builder's record says.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildOf } from '../server/lib/source.js';

const COMMIT = 'a'.repeat(40);

// A server whose builder's record is each of `records` in turn, one after each confirmation, and
// what was confirmed.
const builderWith = (records) => {
  const confirmed = [];
  const run = async (line) => {
    const code = /konzilo-confirm\.js (\w+)/.exec(line)?.[1];
    if (code) confirmed.push(code);
    return code ? '' : JSON.stringify(records[Math.min(confirmed.length, records.length - 1)]);
  };
  return { remote: { run }, confirmed };
};

const stopped = { source: COMMIT, outcome: 'failed', reason: 'the build would remove 200 of the site’s 220 posts', stopped: { code: '0a1b2c3d' } };
const live = { source: COMMIT, outcome: 'live', stopped: null };

test('a build the deletion guard stopped is confirmed by its code where the content was meant to go, and followed to the site', async () => {
  const { remote, confirmed } = builderWith([stopped, live]);
  assert.equal((await buildOf(remote, COMMIT, { removes: true })).outcome, 'live');
  assert.deepEqual(confirmed, ['0a1b2c3d']);
});

test('a build that nothing stopped is confirmed by nobody', async () => {
  const { remote, confirmed } = builderWith([live]);
  await buildOf(remote, COMMIT, { removes: true });
  assert.deepEqual(confirmed, []);
});

test('a build the guard stopped where nothing was meant to go fails with the build\'s reason', async () => {
  const { remote, confirmed } = builderWith([stopped, live]);
  await assert.rejects(buildOf(remote, COMMIT), /would remove 200 of the site’s 220 posts/);
  assert.deepEqual(confirmed, []);
});
