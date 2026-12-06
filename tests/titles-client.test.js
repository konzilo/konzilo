// What the body field asks of the service for the list of titles internal links are chosen from
// (ADR 0035), against a stand-in for its fetch: with what Sveltia signed in with, once while an
// answer is on its way, again once the last answer is a while old, the last list kept where a
// later answer fails, dropped where it fails for want of a credential, and never served to another
// who signs in.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { titlesFrom, titlesWithEveryPost } from '../src/cms/body/titles.js';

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

test('throws where nobody is signed in, the service fails or cannot be reached, and keeps the last list where it fails', async () => {
  let at = 0;
  const { ask } = service([{ status: 200, body: { titles: [GUIDE] } }, { status: 502, body: {} }, new Error('offline'), { status: 200, body: {} }]);
  const titles = titlesFrom({ credential: () => 'token mine', ask, now: () => at, freshFor: 1 });
  await titles.read();
  at = 1;
  await assert.rejects(titles.read(), /502/);
  at = 2;
  await assert.rejects(titles.read(), /offline/);
  at = 3;
  await assert.rejects(titles.read(), /no list/);
  assert.deepEqual(titles.held(), [GUIDE]);
  await assert.rejects(titlesFrom({ credential: () => null, ask: async () => assert.fail('asked') }).read(), /signed in/);
});

test('drops the list where a read fails for want of a credential: nobody signed in, or one the service does not take', async () => {
  for (const [signedIn, answer] of [[null, null], ['token mine', { status: 401, body: {} }], ['token mine', { status: 403, body: {} }]]) {
    let at = 0;
    let credential = 'token mine';
    const { ask } = service([{ status: 200, body: { titles: [GUIDE] } }, ...(answer ? [answer] : [])]);
    const titles = titlesFrom({ credential: () => credential, ask, now: () => at, freshFor: 1 });
    await titles.read();
    at = 1;
    credential = signedIn;
    await assert.rejects(titles.read());
    credential = 'token mine';
    assert.equal(titles.held(), null, `${signedIn} ${answer?.status}`);
  }
});

test('never serves the list read for one who signed in to another, held or on its way', async () => {
  let credential = 'token anna';
  const ANNAS = { ...GUIDE, title: 'Anna\'s draft' };
  const { asked, ask } = service([{ status: 200, body: { titles: [ANNAS] } }, { status: 200, body: { titles: [GUIDE] } }]);
  const titles = titlesFrom({ credential: () => credential, ask, now: () => 0 });
  await titles.read();
  credential = 'token ebba';
  assert.equal(titles.held(), null, 'not held for another');
  assert.deepEqual(await titles.read(), [GUIDE], 'and read again for her, although the last answer is fresh');
  assert.deepEqual(asked.map(({ authorization }) => authorization), ['token anna', 'token ebba']);

  // An answer on its way for one who has signed out and another in is not the other's.
  credential = 'token anna';
  let release;
  const slow = { asked: [], ask: async (address, init) => {
    const first = slow.asked.push(init.headers.authorization) === 1;
    if (first) await new Promise((resolve) => { release = resolve; });
    return { ok: true, status: 200, json: async () => ({ titles: first ? [ANNAS] : [GUIDE] }) };
  } };
  const later = titlesFrom({ credential: () => credential, ask: slow.ask, now: () => 0 });
  const annas = later.read();
  await new Promise(setImmediate);
  credential = 'token ebba';
  const ebbas = later.read();
  release();
  assert.deepEqual(await annas, [ANNAS]);
  assert.deepEqual(await ebbas, [GUIDE]);
  assert.deepEqual(later.held(), [GUIDE]);
  assert.deepEqual(slow.asked, ['token anna', 'token ebba']);
});

// Every field that chooses posts on the page, the body's post lists and the fields of the type
// `post`, reads one list with every post in it, so that the page asks for it once (ADR 0088).
test('gives every field on the page that chooses posts one list with every post in it, asked for once', async () => {
  const { asked, ask } = service([{ status: 200, body: { titles: [GUIDE] } }]);
  const one = titlesWithEveryPost({ credential: () => 'token mine', ask, now: () => 0 });
  const other = titlesWithEveryPost({ credential: () => 'token mine', ask, now: () => 0 });
  assert.equal(one, other);
  await Promise.all([one.read(), other.read()]);
  assert.deepEqual(asked.map(({ address }) => address), ['/_konzilo/titles?posts=every']);
});
