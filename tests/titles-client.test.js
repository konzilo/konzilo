// What the body field asks of the service for the list of titles internal links are chosen from
// (ADR 0035), against a stand-in for its fetch: with what Sveltia signed in with, once while an
// answer is on its way, again once the last answer is a while old, and the last list kept where a
// later answer fails.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { titlesFrom } from '../src/cms/body/titles.js';

const GUIDE = { id: 'aaaaaaaaaaaa', type: 'article', title: 'The harbour guide', status: 'published', published: true, address: '/the-harbour-guide/', anchors: [] };

const service = (answers) => {
  const asked = [];
  const ask = async (address, init) => {
    asked.push({ address, authorization: init.headers.authorization, cache: init.cache });
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return { ok: next.status === 200, status: next.status, json: async () => next.body };
  };
  return { asked, ask };
};

test('reads the list with what Sveltia signed in with, once while it is on its way, and holds it', async () => {
  const { asked, ask } = service([{ status: 200, body: { titles: [GUIDE] } }]);
  const titles = titlesFrom({ credential: () => 'token mine', ask, now: () => 0 });
  assert.equal(titles.held(), null);
  const [one, other] = await Promise.all([titles.read(), titles.read()]);
  assert.deepEqual(one, [GUIDE]);
  assert.equal(other, one);
  assert.deepEqual(titles.held(), [GUIDE]);
  assert.deepEqual(asked, [{ address: '/_konzilo/titles', authorization: 'token mine', cache: 'no-store' }]);
});

test('reads it again once the last answer is a while old, so that a save is in it', async () => {
  let at = 0;
  const later = { ...GUIDE, title: 'The new harbour guide' };
  const { asked, ask } = service([{ status: 200, body: { titles: [GUIDE] } }, { status: 200, body: { titles: [later] } }]);
  const titles = titlesFrom({ credential: () => 'token mine', ask, now: () => at, freshFor: 10_000 });
  await titles.read();
  at = 9_999;
  assert.deepEqual(await titles.read(), [GUIDE]);
  at = 10_000;
  assert.deepEqual(await titles.read(), [later]);
  assert.equal(asked.length, 2);
});

test('throws where nobody is signed in, the service refuses or cannot be reached, and keeps the last list', async () => {
  let at = 0;
  const { ask } = service([{ status: 200, body: { titles: [GUIDE] } }, { status: 401, body: {} }, new Error('offline'), { status: 200, body: {} }]);
  const titles = titlesFrom({ credential: () => 'token mine', ask, now: () => at, freshFor: 1 });
  await titles.read();
  at = 1;
  await assert.rejects(titles.read(), /401/);
  at = 2;
  await assert.rejects(titles.read(), /offline/);
  at = 3;
  await assert.rejects(titles.read(), /no list/);
  assert.deepEqual(titles.held(), [GUIDE]);
  await assert.rejects(titlesFrom({ credential: () => null, ask: async () => assert.fail('asked') }).read(), /signed in/);
});
