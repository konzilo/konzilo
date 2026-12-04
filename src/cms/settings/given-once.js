// A translated setting that a settings file gives once, as a plain value, holds in every language,
// as the intake reads it (src/intake/settings.js), so that a file saved before the setting was
// written per language keeps its meaning. The settings page draws a translated setting as an
// object of a text per language, and Sveltia drops a plain value where it finds one there, so a
// save would lose it unseen. At Save the value is read from the source as it stands and kept: as it
// was, where the form gives the setting nothing, and as each language's value the form leaves
// empty, where it gives some (register.js).

import { isObject } from '../../checks.js';

// The mark on the settings page's field of a translated setting (config.js).
export const TRANSLATED_SETTING = 'translatedSetting';

const filled = (value) => typeof value === 'string' && value.trim() !== '';

// The translated settings among `fields`, the settings page's fields as the configuration declares
// them, each { path, locales }: its key path, a name for each level, and the locales of its texts.
export function translatedPaths(fields, at = []) {
  return (fields ?? []).flatMap((field) => {
    const path = [...at, field.name];
    if (field[TRANSLATED_SETTING]) return [{ path, locales: field.fields.map(({ name }) => name) }];
    return field.widget === 'object' ? translatedPaths(field.fields, path) : [];
  });
}

// What a save of the settings page keeps of each translated setting of `paths` (translatedPaths())
// that `stored`, the source's settings file as it stands, gives once: each [path, value], the
// setting's own path where `data`, what the form saves, gives it nothing, else the path of each
// language the form leaves empty.
export function keptGivenOnce(data, stored, paths) {
  const get = (from, path) => path.reduce((value, name) => (isObject(value) ? value[name] : undefined), from);
  return paths.flatMap(({ path, locales }) => {
    const once = get(stored, path);
    if (!filled(once)) return [];
    const given = get(data, path);
    if (!isObject(given) || !locales.some((locale) => filled(given[locale]))) return [[path, once]];
    return locales.filter((locale) => !filled(given[locale])).map((locale) => [[...path, locale], once]);
  });
}
