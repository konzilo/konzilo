// The site's time zone: declared by its IANA name in the site description, UTC where none is,
// and the one reckoning of a moment's day and date parts in it.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dayIn, dayOfField, longDateIn, momentAt, partsOf, shownAt, startOfDay } from '../src/format/time-zone.js';
import { momentOf } from '../src/format/moment.js';
import { siteDescription } from '../src/site-description.js';

const types = { post: { label: 'Post', plural: 'Posts', collection: 'posts', address: '/{year}/{month}/{day}/{slug}/', fields: { date: {} }, elements: ['paragraph'] } };

test('takes a site\'s time zone by its IANA name, and UTC where it declares none', () => {
  assert.equal(siteDescription({ language: 'sv_SE', timeZone: 'Europe/Stockholm', types }).timeZone, 'Europe/Stockholm');
  assert.equal(siteDescription({ language: 'en_US', timeZone: 'America/New_York', types }).timeZone, 'America/New_York');
  assert.equal(siteDescription({ language: 'sv_SE', types }).timeZone, 'UTC');
});

test('keeps a declared time zone by the name the runtime gives it, whatever its case or alias', () => {
  assert.equal(siteDescription({ language: 'sv_SE', timeZone: 'europe/stockholm', types }).timeZone, 'Europe/Stockholm');
  for (const utc of ['utc', 'Etc/UTC', 'GMT']) assert.equal(siteDescription({ language: 'sv_SE', timeZone: utc, types }).timeZone, 'UTC', utc);
});

test('refuses a time zone the runtime does not know, naming the key with an example', () => {
  for (const given of ['Europe/Stockholmm', '', 42, null, 'Stockholm']) {
    assert.throws(
      () => siteDescription({ language: 'sv_SE', timeZone: given, types }),
      (error) => error.message.includes(`timeZone: ${JSON.stringify(given)} is not a time zone by its IANA name, such as Europe/Stockholm`),
      JSON.stringify(given),
    );
  }
});

test('reckons a moment\'s day in the site\'s zone, across midnight and both changes of daylight saving time', () => {
  const days = [
    ['2026-11-04T23:30:00Z', 'Europe/Stockholm', '2026-11-05'],
    ['2026-11-04T22:30:00Z', 'Europe/Stockholm', '2026-11-04'],
    ['2026-11-04T23:30:00Z', 'UTC', '2026-11-04'],
    ['2026-11-05T03:00:00Z', 'America/New_York', '2026-11-04'],
    // The last Sunday of March, before and after the clocks go forward.
    ['2026-03-28T22:30:00Z', 'Europe/Stockholm', '2026-03-28'],
    ['2026-03-28T23:30:00Z', 'Europe/Stockholm', '2026-03-29'],
    ['2026-03-29T21:30:00Z', 'Europe/Stockholm', '2026-03-29'],
    ['2026-03-29T22:30:00Z', 'Europe/Stockholm', '2026-03-30'],
    // The last Sunday of October, before and after the clocks go back.
    ['2026-10-24T21:30:00Z', 'Europe/Stockholm', '2026-10-24'],
    ['2026-10-24T22:30:00Z', 'Europe/Stockholm', '2026-10-25'],
    ['2026-10-25T22:30:00Z', 'Europe/Stockholm', '2026-10-25'],
    ['2026-10-25T23:30:00Z', 'Europe/Stockholm', '2026-10-26'],
  ];
  for (const [moment, zone, day] of days) assert.equal(dayIn(moment, zone), day, `${moment} in ${zone}`);
  assert.equal(dayIn(null, 'Europe/Stockholm'), null);
  assert.deepEqual(partsOf('2026-11-04T23:30:00Z', 'Europe/Stockholm'), { year: '2026', month: '11', day: '05', hour: '00', minute: '30', second: '00' });
});

test('keeps a field of type date on its day in every zone, behind UTC as well as ahead of it', () => {
  for (const zone of ['UTC', 'Europe/Stockholm', 'Pacific/Kiritimati', 'America/New_York', 'Pacific/Pago_Pago']) {
    for (const day of ['2026-11-05', '2026-03-29', '2026-10-25']) {
      const date = dayOfField(day, zone);
      assert.equal(dayIn(date, zone), day, `${day} in ${zone}`);
      assert.equal(date.toISOString().slice(0, 10), day, `${day} in UTC on a site in ${zone}`);
    }
  }
  assert.equal(dayOfField('2026-11-05', 'UTC').toISOString(), '2026-11-05T00:00:00.000Z', 'midnight UTC on a site that declares no zone');
  assert.equal(dayOfField(new Date('2026-11-05T00:00:00Z'), 'Europe/Stockholm').toISOString(), '2026-11-05T00:00:00.000Z');
  assert.equal(longDateIn(dayOfField('2026-11-05', 'America/New_York'), 'en-GB', 'America/New_York'), '5 November 2026');
  assert.equal(longDateIn(new Date('2026-11-05T03:00:00Z'), 'en-GB', 'America/New_York'), '4 November 2026');
});

test('gives the first moment of a day in the site\'s zone, on the days the clocks change too', () => {
  assert.equal(startOfDay('2026-11-05', 'Europe/Stockholm').toISOString(), '2026-11-04T23:00:00.000Z');
  assert.equal(startOfDay('2026-07-05', 'Europe/Stockholm').toISOString(), '2026-07-04T22:00:00.000Z');
  assert.equal(startOfDay('2026-03-29', 'Europe/Stockholm').toISOString(), '2026-03-28T23:00:00.000Z');
  assert.equal(startOfDay('2026-03-30', 'Europe/Stockholm').toISOString(), '2026-03-29T22:00:00.000Z');
  assert.equal(startOfDay('2026-10-25', 'Europe/Stockholm').toISOString(), '2026-10-24T22:00:00.000Z');
  assert.equal(startOfDay('2026-10-26', 'Europe/Stockholm').toISOString(), '2026-10-25T23:00:00.000Z');
  assert.equal(startOfDay('2026-11-05', 'America/New_York').toISOString(), '2026-11-05T05:00:00.000Z');
  assert.equal(startOfDay('2026-11-05').toISOString(), '2026-11-05T00:00:00.000Z');
  // Santiago's clocks go from midnight to one on the first Sunday of September.
  assert.equal(startOfDay('2026-09-06', 'America/Santiago').toISOString(), '2026-09-06T04:00:00.000Z');
});

test('takes a time on a clock in a zone as the moment it is, and shows a moment as that clock does, winter and summer', () => {
  assert.equal(momentAt('2026-01-15T09:00', 'Europe/Stockholm').toISOString(), '2026-01-15T08:00:00.000Z');
  assert.equal(momentAt('2026-07-15T09:00', 'Europe/Stockholm').toISOString(), '2026-07-15T07:00:00.000Z');
  assert.equal(momentAt('2026-11-05T00:30', 'Europe/Stockholm').toISOString(), '2026-11-04T23:30:00.000Z');
  assert.equal(momentAt('2026-11-04T22:00', 'America/New_York').toISOString(), '2026-11-05T03:00:00.000Z');
  assert.equal(momentAt('2026-11-05T09:00').toISOString(), '2026-11-05T09:00:00.000Z');
  // The hour the clocks go forward, which no clock shows, and the hour they show twice.
  assert.equal(momentAt('2026-03-29T02:30', 'Europe/Stockholm').toISOString(), '2026-03-29T01:30:00.000Z');
  assert.equal(momentAt('2026-10-25T02:30', 'Europe/Stockholm').toISOString(), '2026-10-25T00:30:00.000Z');
  assert.equal(momentAt('', 'Europe/Stockholm'), null);
  assert.equal(shownAt('2026-01-15T08:00:00Z', 'Europe/Stockholm'), '2026-01-15T09:00');
  assert.equal(shownAt('2026-07-15T07:00:00Z', 'Europe/Stockholm'), '2026-07-15T09:00');
  assert.equal(shownAt('', 'Europe/Stockholm'), '');
});

test('reads a source file\'s moment with no zone as UTC, whatever the site\'s zone, as files already written mean', () => {
  assert.equal(momentOf('2026-11-05T09:00:00'), '2026-11-05T09:00:00Z');
  assert.equal(momentOf('2026-11-05 09:00'), '2026-11-05T09:00:00Z');
  assert.equal(momentOf('2026-11-05T10:00:00+01:00'), '2026-11-05T09:00:00Z');
  assert.equal(momentOf('2026-11-05T09:00:00Z'), '2026-11-05T09:00:00Z');
});

test('reads no moment on a day the calendar has not, rather than one on a day after it', () => {
  for (const given of ['2026-02-30', '2026-02-29T09:00:00Z', '2026-04-31 09:00', '2026-02-30T10:00:00+01:00']) assert.equal(momentOf(given), null, given);
  assert.equal(momentOf('2028-02-29T09:00:00Z'), '2028-02-29T09:00:00Z');
  assert.equal(momentOf('2026-03-01T00:30:00+01:00'), '2026-02-28T23:30:00Z');
});
