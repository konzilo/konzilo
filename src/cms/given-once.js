// A value by locale that a file may give once, as one value for every language, on a site in
// several languages: a document library entry's title and a translated site setting. The content
// format and the intake read such a value as every language's (content-format.md), as files written
// by a data source, by Compose's seed or before a setting was written per language hold it. The
// form draws such a field as an object of a value per language, and Sveltia shows a plain value
// there as none, so an entry named by it would be listed without a name and its form would show
// every language's field empty. So the editor reads the file in a format of its own, Sveltia's JSON
// with each such value made each language's, as the form and the list then show it, and a save
// writes it by locale, as the form writes any entry.
//
// The field of such a value carries the mark below in the configuration (config.js), and its
// collection, or its collection's file, names the format formatOf() gives, one per collection,
// since Sveltia tells a format nothing of the file it reads.

import { filled, isObject } from '../checks.js';

// The mark on the field of a value by locale that a file may give once.
export const GIVEN_ONCE = 'givenOnce';

const PREFIX = 'konzilo-json-';

// The format of the files of the collection, or the collection's file, named `name`.
export const formatOf = (name) => `${PREFIX}${name}`;

// As the configuration has Sveltia write JSON (config.js, `output.json`).
const INDENT = 2;

// The values of `fields`, as the configuration declares them, that a file may give once, each
// { path, locales }: its key path, a name for each level, and the locales of its values.
function givenOncePaths(fields, at = []) {
  return (fields ?? []).flatMap((field) => {
    const path = [...at, field.name];
    if (field[GIVEN_ONCE]) return [{ path, locales: field.fields.map(({ name }) => name) }];
    return field.widget === 'object' ? givenOncePaths(field.fields, path) : [];
  });
}

// `data` with each value of `paths` that it gives once, a text, made each language's.
function inEachLanguage(data, paths) {
  if (!isObject(data)) return data;
  const read = structuredClone(data);
  for (const { path, locales } of paths) {
    const holder = path.slice(0, -1).reduce((value, name) => (isObject(value) ? value[name] : undefined), read);
    const name = path.at(-1);
    if (!isObject(holder) || !filled(holder[name])) continue;
    holder[name] = Object.fromEntries(locales.map((locale) => [locale, holder[name]]));
  }
  return read;
}

// The format for `CMS.registerCustomFormat` of a file of `fields`: read as JSON, each value given
// once made each language's, and written as Sveltia writes JSON.
function givenOnceFormat(fields) {
  const paths = givenOncePaths(fields);
  return {
    fromFile: (text) => inEachLanguage(JSON.parse(text), paths),
    toFile: (data) => JSON.stringify(data, null, INDENT),
  };
}

// Registers the format of each collection, and each collection's file, that names one of the
// core's, by the fields its configuration declares.
export function registerGivenOnce(CMS, config) {
  const read = ({ format, fields }) => {
    if (typeof format === 'string' && format.startsWith(PREFIX)) CMS.registerCustomFormat(format, 'json', givenOnceFormat(fields));
  };
  for (const collection of config.collections ?? []) {
    read(collection);
    for (const file of collection.files ?? []) read(file);
  }
}
