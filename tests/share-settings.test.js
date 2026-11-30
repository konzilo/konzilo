// How long share links last and which kinds a site has (ADR 0032): the server's setting of the
// kinds, `KONZILO_SHARE_LINKS`, and its ceilings, which no Admin can change, and an Admin's site
// settings, the days a link lasts and the days a personal link's record is kept, held under them.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { shareFigures, shareServerSettings } from '../src/share-settings.js';

test('a server allows both kinds, a link at most 30 days and a record as long as an Admin sets, where it sets nothing', () => {
  assert.deepEqual(shareServerSettings({}), { kinds: ['open', 'personal'], ceilings: { days: 30, recordDays: null } });
  assert.deepEqual(shareServerSettings({ KONZILO_SHARE_LINKS: '', KONZILO_SHARE_DAYS_CEILING: '', KONZILO_SHARE_RECORD_DAYS_CEILING: '' }), { kinds: ['open', 'personal'], ceilings: { days: 30, recordDays: null } });
});

test('a server allows both kinds, personal links alone, or none, and its ceilings', () => {
  assert.deepEqual(shareServerSettings({ KONZILO_SHARE_LINKS: 'both' }).kinds, ['open', 'personal']);
  assert.deepEqual(shareServerSettings({ KONZILO_SHARE_LINKS: 'personal' }).kinds, ['personal']);
  assert.deepEqual(shareServerSettings({ KONZILO_SHARE_LINKS: 'none' }).kinds, []);
  assert.deepEqual(shareServerSettings({ KONZILO_SHARE_DAYS_CEILING: '7', KONZILO_SHARE_RECORD_DAYS_CEILING: '0' }).ceilings, { days: 7, recordDays: 0 });
  assert.deepEqual(shareServerSettings({ KONZILO_SHARE_DAYS_CEILING: '90' }).ceilings, { days: 90, recordDays: null });
});

test('a server setting that is none of those is refused, naming it, so that a site never shares more than its server meant', () => {
  assert.throws(() => shareServerSettings({ KONZILO_SHARE_LINKS: 'open' }), /KONZILO_SHARE_LINKS.*both, personal or none/);
  assert.throws(() => shareServerSettings({ KONZILO_SHARE_DAYS_CEILING: '0' }), /KONZILO_SHARE_DAYS_CEILING.*from 1/);
  assert.throws(() => shareServerSettings({ KONZILO_SHARE_DAYS_CEILING: 'ten' }), /KONZILO_SHARE_DAYS_CEILING/);
  assert.throws(() => shareServerSettings({ KONZILO_SHARE_RECORD_DAYS_CEILING: '-1' }), /KONZILO_SHARE_RECORD_DAYS_CEILING.*from 0/);
});

test('an Admin\'s days, three and 30 until set, held under the server\'s ceilings', () => {
  const none = { days: 30, recordDays: null };
  assert.deepEqual(shareFigures(null, none), { days: 3, recordDays: 30 });
  assert.deepEqual(shareFigures({ legalPages: {} }, none), { days: 3, recordDays: 30 });
  assert.deepEqual(shareFigures({ shareLinks: { days: 7, recordDays: 0 } }, none), { days: 7, recordDays: 0 });
  assert.deepEqual(shareFigures({ shareLinks: { days: 45, recordDays: 400 } }, none), { days: 30, recordDays: 400 });
  assert.deepEqual(shareFigures({ shareLinks: { days: 7, recordDays: 30 } }, { days: 5, recordDays: 10 }), { days: 5, recordDays: 10 });
  assert.deepEqual(shareFigures({ shareLinks: {} }, { days: 2, recordDays: 10 }), { days: 2, recordDays: 10 }, 'a default above a ceiling held under it too');
});

test('a value no Admin could have saved counts as unset', () => {
  const none = { days: 30, recordDays: null };
  assert.deepEqual(shareFigures({ shareLinks: { days: 0, recordDays: -1 } }, none), { days: 3, recordDays: 30 });
  assert.deepEqual(shareFigures({ shareLinks: { days: 'seven', recordDays: 1.5 } }, none), { days: 3, recordDays: 30 });
  assert.deepEqual(shareFigures({ shareLinks: { days: '7' } }, none), { days: 7, recordDays: 30 }, 'a number written as text, as the intake reads one');
  assert.deepEqual(shareFigures({ shareLinks: 'many' }, none), { days: 3, recordDays: 30 });
});
