// The core's own migration steps (ADR 0091): what brings a site's settings forward where a release
// of the core, rather than the site's code, changes the shape of a setting of the core's settings
// groups. Each tells by the settings themselves whether there is anything to bring forward, so it
// needs no record of its own: it leaves settings in the new shape as they are, and brings forward
// any in the old shape whenever they come in. The builder runs them over the source at every build,
// the service for editors over a revision of the settings *History* shows and over a form's save it
// is asked to bring forward (core-steps.js), and the editor over the settings page's save. So this
// module reads no file and imports nothing of Node's, and the editor's bundle holds it.
//
// A step is { name, settings(value, site) }: given the settings as their JSON holds them, and the
// site description as checked, or its `languages` alone, it gives { value, notes }: the settings as
// they are to be, the very value it was given where it changes nothing, and what it could not bring
// forward, each { setting, name, values }, the setting by its path and why by the catalogue's name.

import { isObject } from '../checks.js';
import { countryCodeOf, isCountryCode } from '../format/countries.js';
import { quoted } from '../refusals.js';

// The publisher's country, `search.publisher.country`, is one two-letter code for every language.
// The step reads a name in its place, `{ "<locale>": "<name>" }` or a name given once, and turns it
// into the code it names in its language or in English, ignoring case and the spaces around it: a
// name given once is read in each of the site's languages. Where every name gives the same code,
// it is stored once, where the country stood; where a name gives none, or the languages give
// different codes, the country is left empty and named.
const publisherCountry = {
  name: 'publisher-country',
  settings(value, site) {
    const publisher = value?.search?.publisher;
    if (!isObject(publisher) || !Object.hasOwn(publisher, 'country')) return { value, notes: [] };
    const given = publisher.country;
    if (isCountryCode(given) || given === null || given === '') return { value, notes: [] };
    const tags = new Map(site.languages.map(({ locale, tag }) => [locale, tag]));
    const filled = (name) => typeof name === 'string' && name.trim() !== '';
    // Each name, with the languages it is read in.
    const names = isObject(given)
      ? Object.entries(given).filter(([locale, name]) => tags.has(locale) && filled(name)).map(([locale, name]) => [name, [tags.get(locale), 'en']])
      : filled(given) ? [[given, [...tags.values(), 'en']]] : [];
    const codes = new Set(names.map(([name, languages]) => countryCodeOf(name, languages)));
    const code = codes.size === 1 ? [...codes][0] : null;
    const kept = Object.entries(publisher).flatMap(([key, held]) => {
      if (key !== 'country') return [[key, held]];
      return code === null ? [] : [[key, code]];
    });
    const changed = { ...value, search: { ...value.search, publisher: Object.fromEntries(kept) } };
    if (code !== null || names.length === 0) return { value: changed, notes: [] };
    const values = { names: { and: names.map(([name]) => quoted(name.trim())) } };
    return { value: changed, notes: [{ setting: 'search.publisher.country', name: 'migration.publisher-country', values }] };
  },
};

// The core's steps, in the order they run.
export const CORE_STEPS = Object.freeze([publisherCountry]);

// `value`, the settings as their JSON holds them, brought through every one of the core's steps
// for `site`: { value, by, notes }, `value` the very value given where no step changes it, `by` the
// names of the steps that changed it, in order, and `notes` what a step could not bring forward,
// each { step, setting, name, values }. Settings that are no object are left as they are.
export function coreSettings(value, site) {
  if (!isObject(value)) return { value, by: [], notes: [] };
  let brought = value;
  const by = [];
  const notes = [];
  for (const step of CORE_STEPS) {
    const made = step.settings(brought, site);
    for (const note of made.notes) notes.push({ step: step.name, ...note });
    if (made.value === brought) continue;
    brought = made.value;
    by.push(step.name);
  }
  return { value: brought, by, notes };
}
