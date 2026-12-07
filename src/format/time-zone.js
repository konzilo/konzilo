// The site's time zone: the one reckoning of a moment's day, its date's parts and its time of day
// in the zone a site declares by its IANA name in the site description, such as
// `Europe/Stockholm`, UTC where it declares none. What a visitor reads follows it, and so do a
// post list's date conditions and a type's address; content files, feeds, structured data and
// the sitemap keep UTC. It uses nothing but the language, so the editor and a page's script can
// take it too.
//
// A field of type `date` is a day with no zone. It reaches a template as a Date whose day is that
// day both in UTC and in the site's zone (dayOfField()), so that a template that writes it with
// longDate() shows the day it holds, whatever the zone. A field of type `moment` is a moment, in
// UTC in its file, which reaches a template as a Date and is shown in the site's zone by
// longMoment().

// The zone of a site that declares none.
export const UTC = 'UTC';

const formats = new Map();

// The parts of a moment's date and time in `timeZone`, by Intl's own reckoning.
function partsIn(timeZone) {
  if (!formats.has(timeZone)) {
    formats.set(timeZone, new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
  }
  return formats.get(timeZone);
}

// Whether the runtime's Intl knows `name` as a time zone, by its IANA name or as UTC.
export function isTimeZone(name) {
  if (typeof name !== 'string' || name === '' || name.length > 64 || !/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(name)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

// The name the runtime's Intl gives a time zone it knows, whatever the case or the alias it is
// written in, such as Europe/Stockholm for europe/stockholm and UTC for Etc/UTC, so that two names
// of one zone compare equal; null for what is not a time zone.
export function resolvedZone(name) {
  if (!isTimeZone(name)) return null;
  return new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone;
}

// A moment as a Date: a Date, its ISO text or its time in milliseconds; null for what is none.
function momentFrom(value) {
  if (value === undefined || value === null || value === '') return null;
  const moment = value instanceof Date ? value : new Date(value);
  return Number.isNaN(moment.valueOf()) ? null : moment;
}

// A moment's date and time in `timeZone`: { year, month, day, hour, minute, second }, each as
// text in the digits a file writes, four for the year, two for the rest; null for no moment.
export function partsOf(value, timeZone = UTC) {
  const moment = momentFrom(value);
  if (moment === null) return null;
  const parts = Object.fromEntries(partsIn(timeZone).formatToParts(moment).filter(({ type }) => type !== 'literal').map(({ type, value: part }) => [type, part]));
  return { year: parts.year.padStart(4, '0'), month: parts.month, day: parts.day, hour: parts.hour, minute: parts.minute, second: parts.second };
}

// A moment's day in `timeZone`, `YYYY-MM-DD`, which orders as text does; null for no moment.
export function dayIn(value, timeZone = UTC) {
  const parts = partsOf(value, timeZone);
  return parts === null ? null : `${parts.year}-${parts.month}-${parts.day}`;
}

// A moment's offset from UTC in `timeZone`, in minutes, east positive.
export function offsetOf(value, timeZone = UTC) {
  const moment = momentFrom(value);
  if (moment === null) return 0;
  const { year, month, day, hour, minute, second } = partsOf(moment, timeZone);
  const asUtc = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  return Math.round((asUtc - Math.floor(moment.valueOf() / 1000) * 1000) / 60_000);
}

// The first moment of a day, `YYYY-MM-DD`, in `timeZone`, as a Date: its midnight there, or, on a
// day whose midnight the clocks skip, the first moment after it.
export function startOfDay(day, timeZone = UTC) {
  let moment = momentAt(`${day}T00:00`, timeZone).valueOf();
  while (dayIn(moment, timeZone) < day) moment += 60 * 60_000;
  return new Date(moment);
}

// The moment a clock in `timeZone` shows a time, `YYYY-MM-DDTHH:MM`, as a browser's own field of a
// date and time holds one, as a Date; null for what is no such time. A time the clocks skip is
// taken by the offset before the change, and one they show twice is the first.
export function momentAt(shown, timeZone = UTC) {
  if (typeof shown !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(shown)) return null;
  const asUtc = Date.parse(`${shown}:00Z`);
  if (Number.isNaN(asUtc)) return null;
  const first = asUtc - offsetOf(asUtc - 86_400_000 / 2, timeZone) * 60_000;
  const second = asUtc - offsetOf(first, timeZone) * 60_000;
  const showing = [first, second].filter((moment) => shownAt(moment, timeZone) === shown);
  return new Date(showing.length > 0 ? Math.min(...showing) : first);
}

// A moment as a browser's own field of a date and time shows it in `timeZone`,
// `YYYY-MM-DDTHH:MM`; empty for no moment.
export function shownAt(value, timeZone = UTC) {
  const parts = partsOf(value, timeZone);
  return parts === null ? '' : `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

// The day after a day, `YYYY-MM-DD`.
export const dayAfter = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

// A day, `YYYY-MM-DD`, as the Date a field of type `date` reaches a template as: one whose day
// is that day in UTC and in `timeZone` both, at midnight UTC in a zone at or ahead of UTC,
// where midnight UTC already falls on that day, and at noon UTC in a zone behind it, where
// midnight UTC falls on the day before; null for what is not a day.
export function dayOfField(value, timeZone = UTC) {
  const day = value instanceof Date ? (Number.isNaN(value.valueOf()) ? null : value.toISOString().slice(0, 10)) : typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  if (day === null) return null;
  const midnight = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(midnight.valueOf())) return null;
  return dayIn(midnight, timeZone) === day ? midnight : new Date(`${day}T12:00:00Z`);
}

// A moment as a long date in a language and a zone, as Intl's `dateStyle: 'long'` writes it:
// `5 November 2026` in British English.
export function longDateIn(value, languageTag, timeZone = UTC) {
  return new Intl.DateTimeFormat(languageTag, { dateStyle: 'long', timeZone }).format(value);
}

// A moment as its long date and its time of day in a language and a zone, as Intl's
// `dateStyle: 'long'` and `timeStyle: 'short'` write them: `5 November 2026 at 18:30` in British
// English, `5 november 2026 kl. 18:30` in Swedish.
export function longMomentIn(value, languageTag, timeZone = UTC) {
  return new Intl.DateTimeFormat(languageTag, { dateStyle: 'long', timeStyle: 'short', timeZone }).format(value);
}
