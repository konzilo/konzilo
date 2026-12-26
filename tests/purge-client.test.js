// What the *Deleted* page asks of the service about an Admin's purge (ADR 0078), against a stand-in
// for its fetch: whether the one asking is an Admin, who may purge, how a purge stands, with who
// has which form open, and the purges made before; a purge asked for by the entry's path and the
// course chosen; and one that waits stopped.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { purgeService } from '../src/cms/deleted/purge.js';
import { standingWords } from '../src/cms/deleted/purge-dialog.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';

const answer = (status, body) => ({ status, ok: status < 400, json: async () => body });

test('tells an Admin how a purge stands, and an Editor nothing but that it is for Admins', async () => {
  const asked = [];
  const answers = [
    answer(200, { purge: null, purges: [{ at: '2026-11-26T10:00:00Z', by: { login: 'anna', name: 'Anna' } }], open: [] }),
    answer(403, {}),
    answer(502, {}),
    // A page the web server gives where the service is not reached.
    { status: 200, ok: true, json: async () => { throw new SyntaxError('not JSON'); } },
  ];
  const service = purgeService({ credential: () => 'token mine', ask: async (address, init) => {
    asked.push({ address, method: init.method ?? 'GET', authorization: init.headers.authorization, cache: init.cache });
    return answers.shift();
  } });
  assert.deepEqual(await service.status(), { admin: true, purge: null, purges: [{ at: '2026-11-26T10:00:00Z', by: { login: 'anna', name: 'Anna' } }], open: [] });
  assert.deepEqual(await service.status(), { admin: false });
  assert.equal(await service.status(), null);
  assert.equal(await service.status(), null, 'what is not the service\'s answer makes no one an Admin');
  assert.deepEqual(asked[0], { address: '/_konzilo/purge', method: 'GET', authorization: 'token mine', cache: 'no-store' });
});

test('asks for a purge by the entry\'s path and the course, and stops one that waits', async () => {
  const asked = [];
  const answers = [
    answer(202, { purge: { id: 'p1', state: 'waiting', path: 'articles/a.md', forms: [] } }),
    answer(409, { purge: { id: 'p0', state: 'running', path: 'articles/b.md', forms: [] } }),
    answer(404, {}),
    answer(200, { purge: null }),
    answer(409, { purge: { id: 'p1', state: 'running' } }),
  ];
  const service = purgeService({ credential: () => 'token mine', ask: async (address, init) => {
    asked.push({ address, method: init.method, body: init.body, type: init.headers['content-type'] });
    return answers.shift();
  } });
  assert.deepEqual(await service.start('articles/a.md', 'wait'), { purge: { id: 'p1', state: 'waiting', path: 'articles/a.md', forms: [] } });
  assert.deepEqual(asked[0], { address: '/_konzilo/purge', method: 'POST', body: '{"path":"articles/a.md","course":"wait"}', type: 'application/json' });
  assert.deepEqual(await service.start('articles/a.md', 'anyway'), { busy: true, purge: { id: 'p0', state: 'running', path: 'articles/b.md', forms: [] } });
  assert.deepEqual(await service.start('articles/a.md', 'anyway'), { gone: true });
  assert.equal(await service.stop(), true);
  assert.equal(await service.stop(), false);
  assert.equal(asked.at(-1).method, 'DELETE');
});

test('says how a purge stands, and of one that waits for an update that it does, in English and in Swedish', () => {
  const said = (purge) => standingWords(purge, {});
  try {
    assert.match(said({ state: 'running' }), /^Purging\./);
    assert.equal(said({ state: 'running', waitsFor: 'update' }), 'Konzilo is being updated. The purge runs once the update is done. Nobody may open a form meanwhile.');
    useInterfaceLanguage('sv');
    assert.match(said({ state: 'running' }), /^Rensar\./);
    assert.equal(said({ state: 'running', waitsFor: 'update' }), 'Konzilo uppdateras. Rensningen körs när uppdateringen är klar. Ingen får öppna ett formulär under tiden.');
  } finally {
    useInterfaceLanguage('en');
  }
});

test('says what this tab purged once the page loads again, by the purge it asked for, and once that is done', async () => {
  const kept = new Map();
  globalThis.sessionStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) };
  try {
    const { purgedBefore } = await import('../src/cms/deleted/purge-dialog.js');
    kept.set('konzilo-purged', JSON.stringify({ id: 'p1', title: 'The meadow' }));
    assert.equal(purgedBefore({ id: 'p0', state: 'done' }), null, 'another purge');
    assert.equal(purgedBefore({ id: 'p1', state: 'running' }), null, 'not before it is done');
    assert.deepEqual(purgedBefore({ id: 'p1', state: 'done' }), { title: 'The meadow', version: false });
    assert.equal(kept.has('konzilo-purged'), false, 'said once');
    assert.deepEqual(purgedBefore({ id: 'p1', state: 'done' }), { title: 'The meadow', version: false }, 'for as long as the page is open');
  } finally {
    delete globalThis.sessionStorage;
  }
});

test('searches for a passage in the request\'s body, and asks for its purge', async () => {
  const asked = [];
  const found = { files: [], messages: [], counted: { files: 0, revisions: 0, messages: 0 } };
  const answers = [
    answer(200, { found }),
    answer(400, {}),
    answer(503, {}),
    answer(502, {}),
    answer(202, { purge: { id: 'p2', state: 'running', passage: true, forms: [] } }),
    answer(409, { purge: { id: 'p1', state: 'running', path: 'articles/a.md', forms: [] } }),
  ];
  const service = purgeService({ credential: () => 'token mine', ask: async (address, init) => {
    asked.push({ address, method: init.method, body: init.body, type: init.headers['content-type'] });
    return answers.shift();
  } });
  assert.deepEqual(await service.search('Ebba Svensson'), { found });
  assert.deepEqual(asked[0], { address: '/_konzilo/purge/search', method: 'POST', body: '{"passage":"Ebba Svensson"}', type: 'application/json' });
  assert.deepEqual(await service.search('Eb'), { refused: true });
  assert.deepEqual(await service.search('Ebba Svensson'), { busy: true });
  assert.equal(await service.search('Ebba Svensson'), null);
  assert.deepEqual(await service.startPassage('Ebba Svensson', 'anyway'), { purge: { id: 'p2', state: 'running', passage: true, forms: [] } });
  assert.deepEqual(asked.at(-1), { address: '/_konzilo/purge', method: 'POST', body: '{"passage":"Ebba Svensson","course":"anyway"}', type: 'application/json' });
  assert.deepEqual(await service.startPassage('Ebba Svensson', 'anyway'), { busy: true, purge: { id: 'p1', state: 'running', path: 'articles/a.md', forms: [] } });
});

test('asks for an unfinished purge to be finished', async () => {
  const asked = [];
  const answers = [answer(202, { purge: { id: 'p1', state: 'running', path: 'articles/a.md', forms: [] } }), answer(409, { purge: null }), answer(502, {})];
  const service = purgeService({ credential: () => 'token mine', ask: async (address, init) => {
    asked.push({ address, method: init.method, body: init.body });
    return answers.shift();
  } });
  assert.deepEqual(await service.finish(), { purge: { id: 'p1', state: 'running', path: 'articles/a.md', forms: [] } });
  assert.deepEqual(asked[0], { address: '/_konzilo/purge', method: 'POST', body: JSON.stringify({ finish: true }) });
  assert.deepEqual(await service.finish(), { busy: true, purge: null }, 'none is unfinished');
  await assert.rejects(service.finish());
});
