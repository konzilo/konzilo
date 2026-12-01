// The time zone the form takes a moment in: the browser's, named under each control of a date and
// time, a post's date and a trigger's moments alike, and written in UTC, so that a source file never
// holds a local time without a zone. Where the browser's zone is not the site's, the words under the
// control say so, naming both (ADR 0071, ADR 0076).

import { momentAt, resolvedZone, shownAt } from '../format/time-zone.js';
import { say } from './interface-language.js';
import { browserTimeZone } from './submissions/client.js';

export { browserTimeZone };

// The words under a control of a date and time: the zone it is taken in, the browser's, and the
// site's beside it where it is another, the two compared by the names the browser's own Intl gives
// them, so that one zone written in two ways is one.
export function zoneNote(siteTimeZone, browser = browserTimeZone()) {
  return !siteTimeZone || resolvedZone(siteTimeZone) === resolvedZone(browser) ? say('form.zoneBrowser', { zone: browser }) : say('form.zoneNotSite', { zone: browser, site: siteTimeZone });
}

// The configuration with `note` under each field of a date and time that takes a moment in the
// browser's zone (config.js), wherever in the collections it stands.
export function notedMoments(config, note) {
  const noted = (fields) => fields.map((field) => {
    if (field.widget === 'datetime' && field.input_timezone === 'local') return { ...field, hint: note };
    return Array.isArray(field.fields) ? { ...field, fields: noted(field.fields) } : field;
  });
  return { ...config, collections: (config.collections ?? []).map((collection) => (Array.isArray(collection.fields) ? { ...collection, fields: noted(collection.fields) } : collection)) };
}

// A moment, to the second in UTC, as the browser's own field of a date and time shows it, in
// `timeZone`, the browser's, and what such a field holds as the moment, to the second in UTC.
export const shownMoment = (moment, timeZone = browserTimeZone()) => (typeof moment === 'string' ? shownAt(moment, timeZone) : '');
export function takenMoment(shown, timeZone = browserTimeZone()) {
  const moment = momentAt(shown, timeZone);
  return moment === null ? '' : moment.toISOString().replace(/\.\d{3}Z$/, 'Z');
}
