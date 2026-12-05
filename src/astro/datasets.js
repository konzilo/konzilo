// What a site's templates and components are given of a dataset (ADR 0060, content-format.md,
// *Datasets*), reached as `dataset()` from `@kntnt/konzilo/astro`: its columns, its rows typed by
// their columns in the page's language, and the moment they last changed, read from the content
// folder's `datasets/<name>.csv` and the ledger the intake writes beside it, `.post-ids.json`. Each
// file is read again once it has changed, so that the dev server and the live preview follow the
// intake.
//
//   import { dataset } from '@kntnt/konzilo/astro';
//   const prices = await dataset('share-price', Astro.url);
//   <table><caption>{prices.label}</caption>
//   <thead><tr>{prices.columns.map(({ label }) => <th>{label}</th>)}</tr></thead>
//   <tbody>{prices.rows.map((row) => <tr>{prices.columns.map(({ name }) => <td>{String(row[name] ?? '')}</td>)}</tr>)}</tbody></table>
//
// A site's component is handed a dataset its attribute of the type `dataset` names as this gives
// it, by Body.astro (partsWithDatasets()), so that a component of a design package draws one
// without importing the core.

import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { labelIn } from '../catalogues.js';
import { contentRows, datasetFile } from '../format/datasets.js';
import { dayOfField } from '../format/time-zone.js';
import { POST_IDS_FILE } from '../format/write.js';
import { contentFolder, describedSite } from './languages.js';
import { publicSite } from './public-site.js';

// A file's text with its stamp, its time and size, read again once either has changed; null where
// there is none.
const texts = new Map();
function textOf(file) {
  let stamp;
  try {
    const { mtimeMs, size } = statSync(file);
    stamp = `${mtimeMs}:${size}`;
  } catch {
    texts.delete(file);
    return null;
  }
  if (texts.get(file)?.stamp !== stamp) texts.set(file, { stamp, text: readFileSync(file, 'utf8') });
  return texts.get(file);
}

// The language asked for, as a locale: the page's address, Astro.url, whose language it takes on a
// site in several (publicSite()), a language tag such as `sv-SE`, or a locale such as `sv_SE`; the
// main language where it is left out, and on a site in one language for a page's address.
function askedIn(language, site) {
  const main = site.languages[0]?.locale ?? site.language;
  if (language === undefined || language === null) return main;
  if (language instanceof URL) return site.languages.length > 1 ? publicSite(language).locale : main;
  return String(language).replaceAll('-', '_');
}

// The site's language that `locale` names, the first of its language where none is that very one,
// else the main language, whose values a translated column gives.
function siteLocale(locale, site) {
  const main = site.languages[0]?.locale ?? site.language;
  const subtag = locale?.split('_')[0];
  return site.languages.find((one) => one.locale === locale)?.locale ?? site.languages.find((one) => one.locale.split('_')[0] === subtag)?.locale ?? main;
}

// A value as a template is given it, by its column's type: a day as a field of the type `date`
// gives it, a Date on that day in UTC and in the site's time zone; a moment as a Date; a
// translated column's value in `locale`; null where there is none.
function valueOf(value, column, locale, timeZone) {
  if (value === null || value === undefined) return null;
  if (column.translated && typeof value === 'object') return value[locale] ?? null;
  if (column.type === 'date') return dayOfField(value, timeZone);
  if (column.type === 'moment') return new Date(value);
  return value;
}

// A dataset the site declares, by its name, in `language`, the page's address, Astro.url, a
// language tag such as `sv-SE` or a locale such as `sv_SE`, by default the site's main language:
// { name, label, columns, rows, changed }, its label and each column's { name, type, label } in that
// language, as a type's label is read (labelIn()); its rows in key order, each an object by column
// name, its value typed by its column (valueOf()); and `changed`, the moment its rows last changed in
// a build, a Date, or null where the ledger names none. A dataset not yet published has no rows,
// and one refused since its declaration changed the rows its last file holds, read by that file's
// own header (contentRows()). Throws for a name the site does not declare, naming it, and for a
// content file that cannot be read as CSV. `site`: the site description as checked,
// by default the site's own; `folder`: the content folder, by default the one the site reads.
export async function dataset(name, language, { site = describedSite(), folder = resolve(contentFolder()) } = {}) {
  const declared = site.datasets ?? {};
  if (!Object.hasOwn(declared, name)) {
    const names = Object.keys(declared);
    throw new Error(`Konzilo: dataset(): the site declares no dataset ‘${name}’; it declares ${names.length === 0 ? 'none' : new Intl.ListFormat('en-GB').format(names.map((one) => `‘${one}’`))}`);
  }
  const declaration = declared[name];
  const asked = askedIn(language, site);
  const locale = siteLocale(asked, site);
  const rows = typedRows(join(folder, datasetFile(name)), declaration, site, locale);
  if (rows === null) throw new Error(`Konzilo: dataset(): the content folder's ${datasetFile(name)} is not as the intake writes it; build the site again`);
  return {
    name,
    label: labelIn(declaration.label, asked),
    columns: declaration.columns.map((column) => ({ name: column.name, type: column.type, label: labelIn(column.label, asked) })),
    rows: rows.map((row) => Object.fromEntries(Object.entries(row).map(([column, value]) => [column, value instanceof Date ? new Date(value) : value]))),
    changed: changedOf(name, folder),
  };
}

// A dataset's rows in `locale`, each an object by column name, its value typed by its column
// (valueOf()), read from its content file `file` by the file's own header (contentRows()); none
// where there is no file, and null where it cannot be read. They are read once for each stamp of
// the file, declaration and locale, since a page that draws a dataset, and every page that places a
// component naming it, asks for them; dataset() gives each call copies of its own, so that a
// template that changes them changes no other page's.
const typed = new WeakMap();
function typedRows(file, declaration, site, locale) {
  const read = textOf(file);
  if (read === null) return [];
  if (!typed.has(declaration)) typed.set(declaration, new Map());
  const byFile = typed.get(declaration);
  const stamp = `${read.stamp}:${site.timeZone}`;
  if (byFile.get(file)?.stamp !== stamp) byFile.set(file, { stamp, rows: contentRows(read.text, declaration, site.languages), byLocale: new Map() });
  const kept = byFile.get(file);
  if (kept.rows === null) return null;
  if (!kept.byLocale.has(locale)) {
    kept.byLocale.set(locale, kept.rows.map(({ values }) => Object.fromEntries(declaration.columns.map((column) => [column.name, valueOf(values[column.name], column, locale, site.timeZone)]))));
  }
  return kept.byLocale.get(locale);
}

// The moment a dataset's rows last changed, as the ledger names it, a Date, or null.
function changedOf(name, folder) {
  try {
    const changed = JSON.parse(textOf(join(folder, POST_IDS_FILE))?.text ?? '{}').datasets?.[name]?.changed;
    return typeof changed === 'string' ? new Date(changed) : null;
  } catch {
    return null;
  }
}

// A body's parts, as bodyParts() of directives.js reads them, with each attribute that names a
// dataset, `declared` as `datasets` in the registry (`known`), given as the dataset itself, as
// dataset() gives it in `language`, never as its name alone, so that a site's component, a design
// package's among them, draws it without calling dataset(). Every part at any depth, each once:
// a block's parts are the same parts as its body's. The parts are changed where they are, since
// they are read for this one rendering. `read`: dataset(), but in a test.
export async function partsWithDatasets(parts, language, known, { read = dataset } = {}) {
  const seen = new Set();
  const walk = async (list) => {
    for (const part of list ?? []) {
      if (typeof part === 'string' || seen.has(part)) continue;
      seen.add(part);
      const entry = known.get(part.name);
      for (const [attribute, setting] of Object.entries(entry?.attributes ?? {})) {
        if (setting.declared === 'datasets' && typeof part.attributes?.[attribute] === 'string') part.attributes[attribute] = await read(part.attributes[attribute], language);
      }
      await walk(part.parts);
    }
  };
  await walk(parts);
  return parts;
}
