// What a site's templates are given of a data source (ADR 0079): lastSuccess() from
// `@kntnt/konzilo/astro`, the moment of the source's last successful run as the build knew it, so
// that a page can say "prices as of 17:30", null before one, and a throw for a name the site does
// not declare.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lastSuccess } from '../src/astro/index.js';
import { siteDescription } from '../src/site-description.js';

const types = { release: { label: 'Press release', plural: 'Press releases', collection: 'releases', address: '/releases/{slug}/', elements: ['paragraph'] } };
const site = siteDescription({
  language: 'en_GB',
  types,
  sources: {
    exchange: { label: 'Stock exchange', module: 'sources/exchange.js', types: ['release'], every: 15, staleAfter: 60 },
    calendar: { label: 'Calendar', module: 'sources/calendar.js', types: ['release'], every: 60, staleAfter: 120 },
  },
});
const environment = { KONZILO_SOURCE_SUCCESSES: '{"exchange":"2026-12-01T17:30:00.000Z","gone":"2026-12-01T09:00:00.000Z"}' };

test('a template reads the moment of a source\'s last success as the build knew it, and null before one', () => {
  const at = lastSuccess('exchange', { site, environment });
  assert.ok(at instanceof Date);
  assert.equal(at.toISOString(), '2026-12-01T17:30:00.000Z');
  assert.equal(lastSuccess('calendar', { site, environment }), null, 'none yet');
  assert.equal(lastSuccess('exchange', { site, environment: {} }), null, 'as in a developer\'s own build or the live preview');
  assert.equal(lastSuccess('exchange', { site, environment: { KONZILO_SOURCE_SUCCESSES: 'not json' } }), null);
  lastSuccess('exchange', { site, environment }).setFullYear(2000);
  assert.equal(lastSuccess('exchange', { site, environment }).getUTCFullYear(), 2026, 'each call its own Date');
});

test('a name the site does not declare throws, naming it and those it declares', () => {
  assert.throws(() => lastSuccess('gone', { site, environment }), /Konzilo: lastSuccess\(\): the site declares no data source ‘gone’; it declares ‘exchange’ and ‘calendar’/);
  assert.throws(() => lastSuccess('exchange', { site: siteDescription({ language: 'en_GB', types }), environment }), /it declares none/);
});
