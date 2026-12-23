// Whether a backup of the site is under way, by the state its program writes
// (src/backup/under-way.js), which an update waits for (ADR 0013).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { backingUp } from '../src/backup/under-way.js';

const NOW = Date.parse('2026-12-23T03:10:00Z');
const state = (...trying) => ({ destinations: trying.map((since, at) => ({ number: at + 1, trying: since })), refused: [] });

test('says since when the first of the backups under way has run, and nothing where none is', () => {
  assert.equal(backingUp(state(null, '2026-12-23T03:05:00Z', '2026-12-23T03:01:00Z'), NOW), Date.parse('2026-12-23T03:01:00Z'));
  assert.equal(backingUp(state(null, null), NOW), null);
  for (const none of [null, {}, { destinations: 'none' }, state(undefined, 'soon')]) assert.equal(backingUp(none, NOW), null, JSON.stringify(none));
});

test('counts one that began a moment after the clock was read, and none that has run for two hours, as a killed one is said to', () => {
  assert.equal(backingUp(state('2026-12-23T03:10:01Z'), NOW), NOW + 1000);
  assert.equal(backingUp(state('2026-12-23T01:10:01Z'), NOW), Date.parse('2026-12-23T01:10:01Z'));
  assert.equal(backingUp(state('2026-12-23T01:10:00Z'), NOW), null);
});
