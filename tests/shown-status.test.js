// The status a post's form shows to the fields that follow it (ADR 0098, #295), as they are drawn,
// on a React of a few lines: a post whose form says scheduled for a moment that has passed most
// often went out at it, and its status field then says published, so the fields that follow the
// status stand as for a published post while the publish status is read, and as it says once read.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { useGroups } from '../src/cms/groups/values.js';
import { useShownStatus } from '../src/cms/shown-status.js';
import { aReact } from './lib/react.js';

const PASSED = '2026-11-01T08:00:00Z';
const AHEAD = '2999-11-01T08:00:00Z';
const json = (body, code = 200) => ({ ok: code < 400, status: code, json: async () => body });

let tests = 0;
beforeEach(() => {
  useGroups({ 'group-status': ['status', 'date', 'triggers'] });
  tests += 1;
  globalThis.localStorage = { getItem: () => JSON.stringify({ token: `anna-${tests}` }) };
});
afterEach(() => {
  useGroups({});
  delete globalThis.fetch;
  delete globalThis.localStorage;
});

const entryOf = (values, id = 'aaaaaaaaaaaa', collection = 'pages') => {
  const held = { collection, slug: id, data: { 'group-status': values } };
  return { get: (key) => held[key] };
};
// The status the hook gives at its first drawing and once what it asked for is answered, with
// how often the publish status was asked for.
async function shown(values, answer, { id, collection } = {}) {
  let asked = 0;
  let answerNow;
  const answered = new Promise((go) => { answerNow = go; });
  globalThis.fetch = async () => {
    asked += 1;
    await answered;
    return answer === null ? json({}, 502) : json(answer);
  };
  const { react, draw } = aReact();
  const seen = [];
  const Field = () => {
    seen.push(useShownStatus(react, entryOf(values, id, collection)));
    return react.createElement('p', {});
  };
  await draw(() => react.createElement(Field, {}));
  const first = seen.at(-1);
  answerNow();
  await draw(() => react.createElement(Field, {}));
  return { first, read: seen.at(-1), asked };
}

const live = (id = 'aaaaaaaaaaaa') => ({ posts: [{ file: `pages/${id}.md`, status: 'live' }], others: { refusals: [], warnings: [] } });

test('a post scheduled for a moment that has passed shows published while the status is read, and once it says the post is live', async () => {
  const { first, read, asked } = await shown({ status: 'scheduled', date: PASSED }, live());
  assert.deepEqual(first, { status: 'published', reading: true, byStatus: true });
  assert.deepEqual(read, { status: 'published', reading: false, byStatus: true });
  assert.equal(asked, 1);
});

test('shows scheduled once the status says the post is not live, or cannot be read', async () => {
  assert.deepEqual((await shown({ status: 'scheduled', date: PASSED }, { posts: [{ file: 'pages/bbbbbbbbbbbb.md', status: 'failed' }] }, { id: 'bbbbbbbbbbbb' })).read, { status: 'scheduled', reading: false, byStatus: true });
  assert.deepEqual((await shown({ status: 'scheduled', date: PASSED }, null, { id: 'cccccccccccc' })).read, { status: 'scheduled', reading: false, byStatus: true });
});

test('shows what the form says, and asks nothing, of a post that is no such post, and of a coming version, whose date is its post\'s', async () => {
  const version = await shown({ status: 'scheduled', date: PASSED, moment: AHEAD }, live(), { id: 'eeeeeeeeeeee', collection: 'pages-coming' });
  assert.deepEqual([version.first, version.asked], [{ status: 'scheduled', reading: false, byStatus: false }, 0]);
  for (const values of [{ status: 'scheduled', date: AHEAD }, { status: 'scheduled', date: PASSED, triggers: [[{ moment: PASSED }, { published: [[{ words: 'x' }]] }]] }, { status: 'draft', date: PASSED }, { status: 'published', date: PASSED }]) {
    const { first, read, asked } = await shown(values, live(), { id: `d${tests}${values.status}`.padEnd(12, '0').slice(0, 12) });
    assert.deepEqual([first, read, asked], [{ status: values.status, reading: false, byStatus: false }, { status: values.status, reading: false, byStatus: false }, 0], JSON.stringify(values));
  }
});
