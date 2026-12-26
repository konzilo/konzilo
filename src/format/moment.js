// A moment as a content file and a source file write it: to the second, in UTC, so that two
// moments compare as their texts do; and a day, `YYYY-MM-DD`, as a value of the type `date` is.

// Whether `value` is a day, `YYYY-MM-DD`, that the calendar has: never 30 February, which a Date
// would read as 2 March.
export function isDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.valueOf()) && day.toISOString().slice(0, 10) === value;
}

// A moment as a file writes it, or null for what is none, on a day the calendar has not too. A
// moment with no zone is read as UTC, since a server's zone must make no difference.
export function momentOf(value) {
  if (value instanceof Date) return Number.isNaN(value.valueOf()) ? null : value.toISOString().replace(/\.\d{3}Z$/, 'Z');
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(text) || !isDay(text.slice(0, 10))) return null;
  const zoned = text.length === 10 ? `${text}T00:00:00Z` : /(?:Z|[+-]\d{2}:?\d{2})$/.test(text) ? text.replace(' ', 'T') : `${text.replace(' ', 'T')}Z`;
  const moment = new Date(zoned);
  return Number.isNaN(moment.valueOf()) ? null : moment.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

// Whether `moment`, as momentOf() gives it, has not come at `now`, a Date, so that a post it dates
// waits for it; null, for none, has.
export const isAhead = (moment, now) => moment !== null && new Date(moment) > now;
