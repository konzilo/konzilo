// The core's own migration steps (ADR 0091): what brings a site's content forward where a release of
// the core, rather than the site's code, changes the shape of what the source holds, such as a
// setting of the core's settings groups. A build runs them before the site's own steps, over the
// source as it stands, and saves what they change in the same save by the migrator, with the same
// checks (build/steps.js). Each is the core's code, run in the builder's own process, and each
// tells by the file itself whether there is anything to bring forward, so that it needs no record
// of its own: it leaves a file in the new shape as it is, and brings forward one in the old shape
// whenever one comes in again, as from a form opened before the upgrade or a revision restored.
//
// A step is { name, settings(value, site) }: given the settings source, settings.json, as its JSON
// holds it, and the site description as checked, it gives { value, notes }, the settings as they
// are to be, the value it was given where it changes nothing, and what it could not bring forward,
// each { setting, name, values }, which the build names among its warnings.

import { isDeepStrictEqual } from 'node:util';

import { isObject } from '../checks.js';
import { countryCodeOf, isCountryCode } from '../format/countries.js';
import { quoted } from '../refusals.js';

const SETTINGS = 'settings.json';

// The language tag of a locale, `sv-SE` for `sv_SE`.
const tagOf = (locale) => locale.replace('_', '-');

// The publisher's country, once a text written in each language, is its two-letter code, one in
// every language: a name becomes the code it names in its language or in English, ignoring case
// and the spaces around it. Where the languages agree, the code is stored once; where a name gives
// no code, or the languages give different codes, the setting is left empty and named.
const publisherCountry = {
  name: 'publisher-country',
  settings(value, site) {
    const publisher = value?.search?.publisher;
    if (!isObject(publisher) || !Object.hasOwn(publisher, 'country')) return { value, notes: [] };
    const given = publisher.country;
    if (isCountryCode(given) || given === null || given === '') return { value, notes: [] };
    const locales = site.languages.map(({ locale }) => locale);
    // Each language's name, with the languages it may be read in: a value given once is every
    // language's.
    const names = isObject(given)
      ? Object.entries(given).filter(([locale, name]) => locales.includes(locale) && typeof name === 'string' && name.trim() !== '').map(([locale, name]) => [name, [tagOf(locale), 'en']])
      : typeof given === 'string' && given.trim() !== '' ? [[given, [...locales.map(tagOf), 'en']]] : [];
    const codes = new Set(names.map(([name, languages]) => countryCodeOf(name, languages)));
    const code = codes.size === 1 ? [...codes][0] : null;
    const { country: _, ...rest } = publisher;
    const changed = { ...value, search: { ...value.search, publisher: code === null ? rest : { ...rest, country: code } } };
    const written = names.map(([name]) => name.trim());
    const notes = code === null && written.length > 0 ? [{ setting: 'search.publisher.country', name: 'migration.publisher-country', values: { names: { and: written.map(quoted) } } }] : [];
    return { value: changed, notes };
  },
};

// The core's steps, in the order they run.
export const CORE_STEPS = Object.freeze([publisherCountry]);

// The core's steps over `files`, each { path, text }, as the source holds them, for `site`, the
// site description as checked: { changed, notes }, `changed` each file a step changed, { at, path,
// text, by }, `at` its place in `files`, `text` its new text and `by` the names of the steps that
// changed it; `notes` what a step could not bring forward, each { step, file, setting, name,
// values }. A file that cannot be read is left for the intake to refuse.
export function coreSteps(files, site) {
  const changed = [];
  const notes = [];
  for (const [at, { path, text }] of files.entries()) {
    if (path !== SETTINGS || typeof text !== 'string') continue;
    let value;
    try {
      value = JSON.parse(text.replace(/^﻿/, ''));
    } catch {
      continue;
    }
    if (!isObject(value)) continue;
    const by = [];
    for (const step of CORE_STEPS) {
      const brought = step.settings(value, site);
      for (const note of brought.notes) notes.push({ step: step.name, file: path, ...note });
      if (isDeepStrictEqual(brought.value, value)) continue;
      value = brought.value;
      by.push(step.name);
    }
    if (by.length > 0) changed.push({ at, path, text: `${JSON.stringify(value, null, 2)}\n`, by });
  }
  return { changed, notes };
}
