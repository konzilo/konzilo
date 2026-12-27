// What the service keeps of each data source (ADR 0079), as the *Sources* and *Publishing* pages
// read it: whether it fails, whether it is stale, and what the last build refused of what it wrote,
// as it wrote it, but not a change someone else made to it.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { failing, refusedOf, sourceRecords, stale } from '../src/service/source-records.js';
import { openStore } from '../src/service/store.js';
import { siteDescription } from '../src/site-description.js';

const site = siteDescription({
  language: 'en_GB',
  types: { release: { label: 'Press release', plural: 'Press releases', collection: 'releases', address: '/releases/{slug}/', elements: ['paragraph'] } },
  datasets: {
    'share-price': { label: 'Share price', columns: [{ name: 'date', type: 'date', required: true, label: 'Date' }], key: 'date', source: 'exchange' },
    calendar: { label: 'Calendar', columns: [{ name: 'day', type: 'date', required: true, label: 'Day' }], key: 'day' },
  },
  sources: { exchange: { label: 'Stock exchange', module: 'sources/exchange.js', types: ['release'], datasets: ['share-price'], every: 15, staleAfter: 60 } },
});

describe('what is kept of a data source', () => {
  let folder;
  let store;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-source-records-${process.pid}-`));
    store = openStore(join(folder, 'service.sqlite'));
  });
  after(() => {
    store.close();
    rmSync(folder, { recursive: true, force: true });
  });

  test('a source fails from a failure until a success, and is stale with no success within its staleAfter', () => {
    const records = sourceRecords(store);
    const source = site.sources.exchange;
    const at = (minutes) => new Date(Date.UTC(2026, 11, 1, 10, minutes));
    assert.deepEqual(records.of('exchange'), { name: 'exchange', runAt: null, successAt: null, changeAt: null, failure: null, state: null, settings: {}, held: null, off: false });
    assert.equal(stale(records.of('exchange'), source, at(59), at(0)), false, 'counted from when the service started, before a first success');
    assert.equal(stale(records.of('exchange'), source, at(61), at(0)), true);
    records.failed('exchange', { at: at(1), failure: { kind: 'timeout' } });
    assert.equal(failing(records.of('exchange')), true);
    records.succeeded('exchange', { at: at(2), state: { page: 2 }, changed: false });
    assert.equal(failing(records.of('exchange')), false);
    assert.equal(records.of('exchange').failure.kind, 'timeout', 'the last failure is kept after a success');
    assert.equal(stale(records.of('exchange'), source, at(62)), false);
    assert.equal(stale(records.of('exchange'), source, at(63)), true);
    records.failed('exchange', { at: at(3), failure: { kind: 'threw', message: 'no key' } });
    assert.equal(failing(records.of('exchange')), true);
    assert.deepEqual(records.of('exchange').state, { page: 2 });
  });

  test('a source turned off stays off until turned on, its settings and its posts, each with its title, kept', () => {
    const records = sourceRecords(store);
    records.setSettings('calendar', { apiKey: 'k' });
    records.succeeded('calendar', { at: new Date('2026-12-01T10:00:00Z'), state: null, changed: true, items: [{ item: 'q4', path: 'releases/aaaaaaaaaaaa.md', version: 'v1', slug: 'q4', title: 'Quarterly report' }] });
    records.setOff('calendar', true);
    assert.equal(records.of('calendar').off, true);
    assert.deepEqual(records.of('calendar').settings, { apiKey: 'k' });
    assert.equal(records.items('calendar').get('q4').title, 'Quarterly report');
    records.setOff('calendar', false);
    assert.equal(records.of('calendar').off, false);
    records.setOff('unknown', true);
    assert.equal(records.of('unknown').off, true, 'a source never run may be turned off');
  });

  test('the last build\'s refusals of what a source wrote, as it wrote it, are its failures, and a change someone else made is not', () => {
    const record = {
      posts: {
        'releases/aaaaaaaaaaaa.md': { title: 'Year-end report', state: 'refused', source: 'exchange', refusals: [{ name: 'refusal.field-required' }] },
        'releases/bbbbbbbbbbbb.md': { title: 'Changed by an Editor', state: 'refused', source: 'exchange', refusals: [{ name: 'refusal.a-kind', pusher: 'other' }] },
        'releases/cccccccccccc.md': { title: 'Live', state: 'live', source: 'exchange', refusals: [] },
        'releases/dddddddddddd.md': { title: 'An Editor\'s', state: 'refused', refusals: [{ name: 'refusal.field-required' }] },
      },
      refusals: [
        { name: 'refusal.value-number', dataset: { name: 'share-price', label: 'Share price' }, file: 'datasets/share-price.csv' },
        { name: 'refusal.value-date', dataset: { name: 'calendar', label: 'Calendar' }, file: 'datasets/calendar.csv' },
      ],
    };
    assert.deepEqual(Object.fromEntries(refusedOf({ record, site })), {
      exchange: { posts: [{ path: 'releases/aaaaaaaaaaaa.md', title: 'Year-end report' }], datasets: [{ name: 'share-price', label: 'Share price' }] },
    });
    const held = { ...record, refusals: [{ name: 'refusal.source-dataset', pusher: 'other', dataset: { name: 'share-price', label: 'Share price' }, file: 'datasets/share-price.csv' }] };
    assert.deepEqual(refusedOf({ record: held, site }).get('exchange').datasets, []);
    assert.equal(refusedOf({ record: null, site }).size, 0);
    // One no one is known to have made is told, once it no longer waits for Forgejo to say (ADR 0008).
    const unnamed = { posts: { 'releases/bbbbbbbbbbbb.md': { title: 'Year-end report', state: 'refused', source: 'exchange', refusals: [{ name: 'refusal.a-kind', pusher: 'unknown' }] }, 'releases/cccccccccccc.md': { title: 'Waits', state: 'unconfirmed', source: 'exchange', refusals: [] } }, refusals: [{ ...held.refusals[0], name: 'refusal.source-dataset-unconfirmed', pusher: 'unknown' }] };
    assert.deepEqual(refusedOf({ record: unnamed, site }).get('exchange'), { posts: [{ path: 'releases/bbbbbbbbbbbb.md', title: 'Year-end report', unconfirmed: true }], datasets: [{ name: 'share-price', label: 'Share price', unconfirmed: true }] });
  });
});
