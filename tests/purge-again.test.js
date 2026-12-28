// A restore's purges made again (ADR 0099): each the destination's record holds that the restored
// snapshot's own record does not note, oldest first, by the purge's own way; one whose snapshot
// held nothing of it is found, and not made; and what they leave to forget is said once.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { recordWith } from '../src/backup/purges.js';
import { carryOver, makeAgain, sayMadeAgain } from '../src/purge/again.js';
import { purgeControl } from '../src/purge/control.js';
import { PurgeRefusal } from '../src/purge/histories.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-purge-again-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

const anna = { login: 'anna', name: 'Anna' };
const first = { id: 'p-1', at: '2026-12-01T09:00:00Z', done: '2026-12-01T09:03:00Z', by: anna, request: { path: 'articles/a.md', kind: 'post', collection: 'articles' } };
const second = { id: 'p-2', at: '2026-12-03T10:00:00Z', done: '2026-12-03T10:02:00Z', by: anna, request: { passage: 'Ebba Svensson' } };
const third = { id: 'p-3', at: '2026-12-04T10:00:00Z', done: '2026-12-04T10:02:00Z', by: anna, request: { path: 'articles/never.md', kind: 'post', collection: 'articles' } };
const record = [first, second, third].reduce((one, purge) => recordWith(one, purge), { purges: [] });

test('makes again each purge the snapshot does not note, oldest first, as it was asked for, and finds one its snapshot holds nothing of', async () => {
  const asked = [];
  const result = await makeAgain({
    record,
    held: async () => ({ purges: [{ at: first.at, by: anna }], pushes: {} }),
    async purge(request, progress) {
      asked.push({ request, steps: progress.has('source') });
      if (request.path === 'articles/never.md') throw new PurgeRefusal('not-found');
      return { renamed: { c1: 'n1', c2: null }, addresses: [] };
    },
  });
  assert.deepEqual(asked.map(({ request }) => request), [
    { id: 'p-2', passage: 'Ebba Svensson', by: anna, at: second.at },
    { id: 'p-3', path: 'articles/never.md', kind: 'post', collection: 'articles', by: anna, at: third.at },
  ]);
  assert.deepEqual(result.made.map(({ id }) => id), ['p-2']);
  assert.deepEqual(result.found.map(({ id }) => id), ['p-3']);
  assert.deepEqual(result.renamed, { c1: 'n1', c2: null });
});

test('says what still holds what a purge it made again took', async () => {
  const { made } = await makeAgain({ record, held: async () => ({ purges: [{ at: second.at, by: anna }, { at: third.at, by: anna }] }), purge: async () => ({ elsewhere: ['source refs/heads/mine'] }) });
  assert.deepEqual(made.map(({ id, elsewhere }) => [id, elsewhere]), [['p-1', ['source refs/heads/mine']]]);
});

test('stops at a purge that cannot be made again, rather than open a site that may hold it', async () => {
  await assert.rejects(makeAgain({ record, held: async () => ({ purges: [] }), purge: async () => {
    throw new Error('Forgejo answered 500');
  } }), /Forgejo answered 500/);
});

test('follows each save of the snapshot through every purge to its newest identity', () => {
  assert.deepEqual(carryOver(carryOver({}, { a: 'a1', b: 'b1', c: null }), { a1: 'a2', d: 'd1', b1: null }), { a: 'a2', b: null, c: null, d: 'd1' });
});

test('says what the purges leave to forget once, as a purge done says it, and nothing where they leave nothing', () => {
  sayMadeAgain(join(folder, 'none'), { renamed: {}, addresses: [] });
  assert.equal(purgeControl(join(folder, 'none')).purgeState(), null);
  sayMadeAgain(join(folder, 'some'), { renamed: { a: 'a2' }, addresses: ['/the-secret'] }, new Date('2026-12-17T10:00:00Z'));
  assert.deepEqual(purgeControl(join(folder, 'some')).purgeState(), { id: 'restore-1797501600000', state: 'done', addresses: ['/the-secret'], renamed: { a: 'a2' }, at: '2026-12-17T10:00:00.000Z' });
});
