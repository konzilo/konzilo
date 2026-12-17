// The record of purges a backup destination holds (ADR 0099), and the choice of the purges a
// restore makes again: each the destination's record holds that the snapshot's own record of
// purges does not, oldest first, so that nothing purged since the snapshot comes back.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { purgeMade, purgesFile, purgesRecord, purgesToMakeAgain, recordWith } from '../src/backup/purges.js';

const anna = { login: 'anna', name: 'Anna Andersson' };
const entry = { id: 'p-1', at: '2026-12-01T09:00:00Z', done: '2026-12-01T09:03:00Z', by: anna, request: { id: 'p-1', path: 'articles/a0c000000002.md', kind: 'post', collection: 'articles', by: anna, at: '2026-12-01T09:00:00Z' } };
const passage = { id: 'p-2', at: '2026-12-03T10:00:00Z', done: '2026-12-03T10:02:00Z', by: { login: 'ebba', name: 'Ebba' }, request: { passage: 'Ebba Svensson 070-123 45 67' } };

test('keeps what each purge took, by its path or its passage, and nothing else of the request', () => {
  assert.deepEqual(purgeMade(entry).request, { path: 'articles/a0c000000002.md', kind: 'post', collection: 'articles' });
  assert.deepEqual(purgeMade(passage).request, { passage: 'Ebba Svensson 070-123 45 67' });
  assert.equal(purgeMade({ ...entry, request: {} }), null);
  assert.equal(purgeMade({ ...entry, done: 'yesterday' }), null);
});

test('reads a record it wrote, oldest first, and an empty one from what is none', () => {
  const record = recordWith(recordWith({ purges: [] }, passage), entry);
  assert.deepEqual(record.purges.map(({ id }) => id), ['p-1', 'p-2']);
  assert.deepEqual(purgesRecord(purgesFile(record)), record);
  for (const text of [null, '', 'not json', '{"purges":"no"}']) assert.deepEqual(purgesRecord(text), { purges: [] }, String(text));
});

test('adds a purge once, and lets go of each made before the oldest snapshot the destination holds', () => {
  let record = recordWith({ purges: [] }, entry);
  record = recordWith(record, entry);
  assert.equal(record.purges.length, 1);
  record = recordWith(record, passage, { oldest: '2026-12-02T03:00:00Z' });
  assert.deepEqual(record.purges.map(({ id }) => id), ['p-2'], 'no snapshot holds what the first took');
  assert.deepEqual(recordWith(record, null, { oldest: null }).purges.map(({ id }) => id), ['p-2'], 'a destination with no snapshot keeps every one');
});

test('makes again each purge the snapshot\'s own record does not note, by when it was asked for and by whom, oldest first', () => {
  const record = recordWith(recordWith({ purges: [] }, passage), entry);
  assert.deepEqual(purgesToMakeAgain(record, { purges: [] }).map(({ id }) => id), ['p-1', 'p-2'], 'a snapshot before both');
  assert.deepEqual(purgesToMakeAgain(record, { purges: [{ at: '2026-12-01T09:00:00.000Z', by: { login: 'anna' } }] }).map(({ id }) => id), ['p-2'], 'a snapshot after the first');
  assert.deepEqual(purgesToMakeAgain(record, { purges: [{ at: '2026-12-01T09:00:00Z', by: { login: 'anna' } }, { at: '2026-12-03T10:00:00Z', by: { login: 'ebba' } }] }), [], 'a snapshot after both');
  assert.deepEqual(purgesToMakeAgain(record, { purges: [{ at: '2026-12-01T09:00:00Z', by: { login: 'ebba' } }] }).map(({ id }) => id), ['p-1', 'p-2'], 'another\'s purge at the same moment');
});
