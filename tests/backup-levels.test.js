// The backup levels (ADR 0099): when each takes a destination's backups, and which snapshots it
// keeps, by restic's own rule for `forget`, which the test holds a model of: of the snapshots,
// newest first, each count keeps the newest one of each hour, day, week, month or year it has not
// yet seen, until it has kept that many, and a snapshot any count keeps is kept.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { forgetArguments, keepOf, LEVELS, levelOf, nextTime, timesOf } from '../src/backup/levels.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// The bucket a snapshot falls in for each count, in UTC, as restic reckons it in the server's
// zone: a week by ISO 8601's week.
const bucket = {
  last: (moment) => moment,
  hourly: (moment) => new Date(moment).toISOString().slice(0, 13),
  daily: (moment) => new Date(moment).toISOString().slice(0, 10),
  // The Monday that begins its week, as ISO 8601's weeks begin.
  weekly: (moment) => new Date(moment - ((new Date(moment).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10),
  monthly: (moment) => new Date(moment).toISOString().slice(0, 7),
  yearly: (moment) => new Date(moment).toISOString().slice(0, 4),
};

// What restic keeps of `snapshots`, moments in ms, by the arguments forgetArguments() gives.
function kept(snapshots, args) {
  const counts = {};
  for (let at = 0; at < args.length; at += 2) counts[args[at].slice('--keep-'.length)] = Number(args[at + 1]);
  const newestFirst = [...snapshots].sort((a, b) => b - a);
  const keep = new Set();
  for (const [count, most] of Object.entries(counts)) {
    const seen = new Set();
    for (const moment of newestFirst) {
      if (seen.size >= most) break;
      const of = bucket[count](moment);
      if (seen.has(of)) continue;
      seen.add(of);
      keep.add(moment);
    }
  }
  return [...keep].sort((a, b) => b - a);
}

// The snapshots a level makes in a year, taken at each of its times, in UTC.
const NOW = Date.parse('2026-12-17T12:00:00Z');
function takenOver(level, days = 365) {
  const taken = [];
  for (let moment = NOW - days * DAY; moment <= NOW; moment = nextTime(level.times, moment).valueOf()) taken.push(moment);
  return taken.slice(1);
}

test('takes the basic level\'s backup each night, and keeps seven daily snapshots, a week back', () => {
  const left = kept(takenOver(LEVELS.basic), forgetArguments(LEVELS.basic.keep));
  assert.equal(left.length, 7);
  assert.ok(new Set(left.map(bucket.daily)).size === 7, 'one a day');
  assert.ok(NOW - left.at(-1) < 7 * DAY, 'none older than a week');
});

test('takes the standard level\'s backup each night, and keeps 14 daily and four weekly, three to four weeks back', () => {
  assert.deepEqual(forgetArguments(LEVELS.standard.keep), ['--keep-daily', '14', '--keep-weekly', '4']);
  const left = kept(takenOver(LEVELS.standard), forgetArguments(LEVELS.standard.keep));
  assert.equal(left.filter((moment) => NOW - moment < 14 * DAY).length, 14, 'each of the last 14 days');
  assert.equal(new Set(left.map(bucket.weekly)).size, 4, 'four weeks, this one among them');
  assert.equal(new Date(left.at(-1)).toISOString(), '2026-11-29T03:00:00.000Z', 'the last of the fourth week, which began on 23 November');
});

test('takes the extended level\'s backup each hour, and keeps 48 hourly, 30 daily, eight weekly and six monthly, half a year back', () => {
  assert.deepEqual(forgetArguments(LEVELS.extended.keep), ['--keep-hourly', '48', '--keep-daily', '30', '--keep-weekly', '8', '--keep-monthly', '6']);
  const taken = takenOver(LEVELS.extended);
  assert.equal(taken.length, 365 * 24);
  const left = kept(taken, forgetArguments(LEVELS.extended.keep));
  assert.equal(left.filter((moment) => NOW - moment < 48 * HOUR).length, 48, 'each of the last 48 hours');
  assert.equal(new Set(left.filter((moment) => NOW - moment < 30 * DAY).map(bucket.daily)).size, 30, 'each of the last 30 days');
  assert.equal(new Set(left.filter((moment) => NOW - moment < 8 * 7 * DAY).map(bucket.weekly)).size, 8, 'each of the last eight weeks, this one among them');
  assert.equal(new Set(left.map(bucket.monthly)).size, 6, 'six months, this one among them');
  assert.equal(new Date(left.at(-1)).toISOString(), '2026-07-31T23:00:00.000Z', 'the last of July, the sixth month');
});

test('takes a level by its name, `basic` where none is named, and none it does not know', () => {
  assert.equal(levelOf(''), LEVELS.basic);
  assert.equal(levelOf(undefined), LEVELS.basic);
  assert.equal(levelOf('standard'), LEVELS.standard);
  assert.equal(levelOf('weekly'), null);
  assert.equal(levelOf('Basic'), null);
});

test('takes the custom level\'s times and counts from the settings, and none that are not in order', () => {
  assert.deepEqual(levelOf('custom', { times: '02:30 *:15 02:30', keep: 'daily=10 last=3' }), { times: ['02:30', '*:15'], keep: { last: 3, daily: 10 } });
  assert.equal(levelOf('custom', { times: '', keep: 'daily=10' }), null);
  assert.equal(levelOf('custom', { times: '02:30', keep: '' }), null);
  for (const times of ['2:30', '24:00', '02:60', '*', 'nightly', '02:30,04:30']) assert.equal(timesOf(times), null, times);
  for (const keep of ['daily', 'daily=0', 'daily=-1', 'daily=7 daily=8', 'forever=1', 'daily=1.5']) assert.equal(keepOf(keep), null, keep);
});

test('wakes at the next of its times in the site\'s time zone, an hour\'s each hour', () => {
  assert.equal(nextTime(['03:00'], '2026-12-17T02:59:30Z').toISOString(), '2026-12-17T03:00:00.000Z');
  assert.equal(nextTime(['03:00'], '2026-12-17T03:00:00Z').toISOString(), '2026-12-18T03:00:00.000Z');
  assert.equal(nextTime(['03:00'], '2026-12-17T12:00:00Z', 'Europe/Stockholm').toISOString(), '2026-12-18T02:00:00.000Z');
  assert.equal(nextTime(['03:00'], '2026-07-01T12:00:00Z', 'Europe/Stockholm').toISOString(), '2026-07-02T01:00:00.000Z');
  assert.equal(nextTime(['*:15'], '2026-12-17T10:20:00Z').toISOString(), '2026-12-17T11:15:00.000Z');
  assert.equal(nextTime(['*:00'], '2026-12-17T10:20:00Z', 'Asia/Kolkata').toISOString(), '2026-12-17T10:30:00.000Z', 'on the hour of a zone half an hour off');
  assert.equal(nextTime(['23:00', '03:00'], '2026-12-17T04:00:00Z').toISOString(), '2026-12-17T23:00:00.000Z');
});
