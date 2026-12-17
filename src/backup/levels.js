// A backup level (ADR 0099): when a destination's backups are taken, and which of its snapshots it
// keeps, as restic's `forget` keeps them. Three are named, from a backup each night kept a week to
// one each hour kept half a year, and a fourth, `custom`, takes its times and counts from the
// server's settings. A destination with no level takes `basic`.
//
// A time is a clock's in the site's time zone, as the site description declares it (UTC where it
// declares none): `HH:MM`, each day at that time, or `*:MM`, each hour at that minute. A count is
// one of restic's, how many of the newest snapshots of each hour, day, week, month or year are
// kept, or `last`, how many of the newest of all.

import { partsOf, UTC } from '../format/time-zone.js';

// The night's backup is taken at three, when a site is least written.
const NIGHTLY = Object.freeze(['03:00']);
const HOURLY = Object.freeze(['*:00']);

export const LEVELS = Object.freeze({
  basic: Object.freeze({ times: NIGHTLY, keep: Object.freeze({ daily: 7 }) }),
  standard: Object.freeze({ times: NIGHTLY, keep: Object.freeze({ daily: 14, weekly: 4 }) }),
  extended: Object.freeze({ times: HOURLY, keep: Object.freeze({ hourly: 48, daily: 30, weekly: 8, monthly: 6 }) }),
});

// The level of a destination that names none.
export const DEFAULT_LEVEL = 'basic';
// The level whose times and counts are the server's own.
export const CUSTOM = 'custom';

// The counts restic keeps by, in the order its own help lists them.
export const COUNTS = Object.freeze(['last', 'hourly', 'daily', 'weekly', 'monthly', 'yearly']);

const TIME = /^(?:([01][0-9]|2[0-3])|\*):([0-5][0-9])$/;

// The times `text` names, apart by spaces, each `HH:MM` or `*:MM`, or null where any is none or
// none is named.
export function timesOf(text) {
  const times = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  if (times.length === 0 || !times.every((time) => TIME.test(time))) return null;
  return [...new Set(times)];
}

// The counts `text` names, apart by spaces, each `<count>=<whole number from 1>` of COUNTS, each
// once, or null where any is none or none is named.
export function keepOf(text) {
  const pairs = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  if (pairs.length === 0) return null;
  const keep = {};
  for (const pair of pairs) {
    const [, count, number] = /^([a-z]+)=([1-9][0-9]{0,4})$/.exec(pair) ?? [];
    if (!COUNTS.includes(count) || Object.hasOwn(keep, count)) return null;
    keep[count] = Number(number);
  }
  return Object.fromEntries(COUNTS.filter((count) => Object.hasOwn(keep, count)).map((count) => [count, keep[count]]));
}

// The level named `name`, { times, keep }, with `custom`'s from `times` and `keep` as the settings
// write them; null for a level no one knows, and for `custom` where its times or counts are not in
// order.
export function levelOf(name, { times = '', keep = '' } = {}) {
  const named = name === '' || name === undefined || name === null ? DEFAULT_LEVEL : name;
  if (named === CUSTOM) {
    const own = { times: timesOf(times), keep: keepOf(keep) };
    return own.times && own.keep ? own : null;
  }
  return Object.hasOwn(LEVELS, named) ? LEVELS[named] : null;
}

// restic's `forget` arguments for the counts `keep`, as restic names them.
export const forgetArguments = (keep) => COUNTS.filter((count) => Object.hasOwn(keep, count)).flatMap((count) => [`--keep-${count}`, String(keep[count])]);

// Whether a moment's clock in `timeZone` shows one of `times`.
const shows = (moment, times, timeZone) => {
  const { hour, minute } = partsOf(moment, timeZone);
  return times.some((time) => {
    const [, at, past] = TIME.exec(time);
    return past === minute && (at === undefined || at === hour);
  });
};

// The first moment after `after` at which a clock in `timeZone` shows one of `times`, to the
// minute, as a Date. A time the clocks skip that night is not met, and one they show twice is met
// the first time.
export function nextTime(times, after, timeZone = UTC) {
  let moment = Math.floor(new Date(after).valueOf() / 60_000) * 60_000 + 60_000;
  // A day and a change of the clocks, minute by minute, holds every time once.
  for (let tried = 0; tried < 26 * 60; tried += 1, moment += 60_000) {
    if (shows(moment, times, timeZone)) return new Date(moment);
  }
  return null;
}
