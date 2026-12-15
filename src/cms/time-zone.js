// The time zone the form takes a moment in: the browser's, named under each control of a date and
// time, a post's date and a trigger's moments alike, and written in UTC, so that a source file never
// holds a local time without a zone. Where the browser's zone is not the site's, the words under the
// control say so, naming both (ADR 0071, ADR 0076).

import { momentAt, resolvedZone, shownAt } from '../format/time-zone.js';
import { VERSION_DATE_WIDGET } from './coming-version/widget.js';
import { say } from './interface-language.js';
import { browserTimeZone } from './submissions/client.js';

export { browserTimeZone };

// The words under a control of a date and time: the zone it is taken in, the browser's, and the
// site's beside it where it is another, the two compared by the names the browser's own Intl gives
// them, so that one zone written in two ways is one. `words`: the texts, by their names, where the
// note stands elsewhere than under a control, such as under a table of moments.
const UNDER_CONTROL = { alike: 'form.zoneBrowser', other: 'form.zoneNotSite' };
export function zoneNote(siteTimeZone, browser = browserTimeZone(), words = UNDER_CONTROL) {
  return !siteTimeZone || resolvedZone(siteTimeZone) === resolvedZone(browser) ? say(words.alike, { zone: browser }) : say(words.other, { zone: browser, site: siteTimeZone });
}

// The configuration with `note` under each field of a date and time that takes a moment in the
// browser's zone (config.js), wherever in the collections it stands: a group's, and a group of one's,
// as a required field of the type `moment` stands in. The date in a coming version's form is one,
// drawn by a field of the core's own (coming-version/register.js).
const MOMENT_WIDGETS = ['datetime', VERSION_DATE_WIDGET];
export function notedMoments(config, note) {
  const noted = (fields) => fields.map((field) => {
    if (MOMENT_WIDGETS.includes(field.widget) && field.input_timezone === 'local') return { ...field, hint: note };
    if (field.field && typeof field.field === 'object') return { ...field, field: noted([field.field])[0] };
    return Array.isArray(field.fields) ? { ...field, fields: noted(field.fields) } : field;
  });
  return { ...config, collections: (config.collections ?? []).map((collection) => (Array.isArray(collection.fields) ? { ...collection, fields: noted(collection.fields) } : collection)) };
}

// A moment, to the second in UTC, as the browser's own field of a date and time shows it in
// `timeZone`, the browser's, `YYYY-MM-DDTHH:MM`, with its seconds where it has any, so that a value
// written to the second keeps them; and what such a field holds as the moment, to the second in
// UTC, empty for a field that holds no such time.
export const shownMoment = (moment, timeZone = browserTimeZone()) => {
  if (typeof moment !== 'string') return '';
  const shown = shownAt(moment, timeZone);
  const seconds = new Date(moment).getUTCSeconds();
  return shown !== '' && seconds !== 0 ? `${shown}:${String(seconds).padStart(2, '0')}` : shown;
};
export function takenMoment(shown, timeZone = browserTimeZone()) {
  const parts = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?$/.exec(typeof shown === 'string' ? shown : '');
  const moment = parts === null ? null : momentAt(parts[1], timeZone);
  return moment === null ? '' : new Date(moment.valueOf() + Number(parts[2] ?? 0) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
