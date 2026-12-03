// What the editor's *Searches without results* page asks of the service and makes of its answers,
// before it is React (ADR 0053): the entries, one deleted, and the entries as CSV. The service's
// side is proved in service-searches.test.js, and the two meet in a real browser in the Compose
// acceptance suite.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { deleteSearch, downloadSearches, readSearches } from '../src/cms/searches-without-results/client.js';

const LISTED = { searches: [{ words: 'quetzal', language: null, count: 2, last: '2026-12-01T10:00:00.000Z' }], keptDays: 30 };

// A service that answers as it is told to, and notes what it was asked.
function service(status, body = {}) {
  const asked = [];
  const ask = async (address, { method = 'GET', headers, body: sent }) => {
    const url = new URL(address, 'http://admin');
    asked.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method, authorization: headers.authorization, type: headers['content-type'], body: sent });
    return { ok: status < 400, status, json: async () => body, blob: async () => new Blob([body]) };
  };
  return { asked, ask };
}

describe('the searches without results, from the service', () => {
  test('are read, with what Sveltia signed in with', async () => {
    const stand = service(200, LISTED);
    assert.deepEqual(await readSearches({ credential: () => 'token mine', ask: stand.ask }), LISTED);
    assert.deepEqual(stand.asked.map(({ path, method, authorization }) => [path, method, authorization]), [['/_konzilo/searches-without-results', 'GET', 'token mine']]);
  });

  test('delete an entry by its words and its language, and give the entries left, or say that it was gone already', async () => {
    const stand = service(200, { searches: [], keptDays: 30 });
    assert.deepEqual(await deleteSearch({ credential: () => 'token mine', words: 'a name', ask: stand.ask }), { searches: [], keptDays: 30 });
    await deleteSearch({ credential: () => 'token mine', words: 'a name', language: 'sv_SE', ask: stand.ask });
    assert.deepEqual(stand.asked.map(({ path, method, type, body }) => [path, method, type, body]), [
      ['/_konzilo/searches-without-results/deleted', 'POST', 'application/json', '{"words":"a name","language":null}'],
      ['/_konzilo/searches-without-results/deleted', 'POST', 'application/json', '{"words":"a name","language":"sv_SE"}'],
    ]);
    assert.deepEqual(await deleteSearch({ credential: () => 'token mine', words: 'a name', ask: service(404).ask }), { gone: true });
  });

  test('cannot be told without the service, or to whoever may not read them', async () => {
    for (const asking of [(options) => readSearches(options), (options) => deleteSearch({ ...options, words: 'x' })]) {
      assert.equal(await asking({ credential: () => null, ask: () => assert.fail('asks nothing') }), null);
      assert.equal(await asking({ credential: () => 'token mine', ask: async () => { throw new Error('away'); } }), null);
      assert.equal(await asking({ credential: () => 'token mine', ask: service(401).ask }), null);
      assert.equal(await asking({ credential: () => 'token mine', ask: service(500).ask }), null);
    }
  });

  test('are downloaded as CSV by the separator chosen, in the interface language, named by the day', async () => {
    const stand = service(200, '﻿Ord;Antal sökningar;Senast sökt (UTC)\r\n');
    const saved = [];
    try {
      useInterfaceLanguage('sv');
      assert.equal(await downloadSearches({ credential: () => 'token mine', separator: 'semicolon', today: () => new Date('2026-12-03T10:00:00Z'), get: stand.ask, save: (blob, name) => saved.push(name) }), true);
    } finally {
      useInterfaceLanguage('en');
    }
    assert.deepEqual(stand.asked.map(({ path, query }) => [path, query.separator, query.language]), [['/_konzilo/searches-without-results.csv', 'semicolon', 'sv']]);
    assert.deepEqual(saved, ['searches-without-results-2026-12-03.csv']);
  });
});
