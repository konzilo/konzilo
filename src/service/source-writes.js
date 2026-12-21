// What a data source's run writes to the source repository (ADR 0079), from its checked answer: a
// post as a source file of its type marked as the source's, a dataset's source file with the rows
// put and removed, and a document's entry in the document library. It reads values and writes
// text, and reaches nothing.

import { createHash } from 'node:crypto';

import { bytesOf, compareRows, pastLimit, rowKey, rowsOfFile, sourceRows, sourceText } from '../format/datasets.js';
import { momentOf } from '../format/moment.js';
import { SOURCE_ITEM } from '../format/source-post.js';

// What tells that what a source gave for a post has changed: its type, title, date, fields, the
// files it attaches among them, and body, and nothing else.
export const postVersion = ({ type, title, date, fields = {}, body = '' }) => createHash('sha256').update(JSON.stringify([type, title, momentOf(date), fields, body])).digest('hex');

// The key the ledger knows a post by, from its source file's path: its ID, or `<tag>/<ID>` on a
// site in several languages (ADR 0026).
export function postKey(path) {
  const parts = path.split('/');
  const id = parts.at(-1).replace(/\.md$/, '');
  return parts.length === 3 ? `${parts[1]}/${id}` : id;
}

// A post a source gave, `post` as the checked answer holds it, as its source file: published, its
// title, slug and date, each field its type declares as the answer gives it, those of the type
// `document` by the IDs of their entries in the document library, `documents`, by the field's name,
// and `source`, which marks it as the source's, { name, item, version }. `slug` is the post's, which
// no other post of its type holds in its folder, kept when the source changes its title.
export function sourcePostFile(post, { source, type, slug, version, documents = {} }) {
  const kinds = new Map(type.fields.map((field) => [field.name, field.kind]));
  const fields = Object.entries(post.fields ?? {}).filter(([, value]) => value !== null && value !== undefined).map(([name, value]) => [name, kinds.get(name) === 'document' ? documents[name] ?? [] : value]);
  const lines = [
    ['title', post.title],
    ['slug', slug],
    ['status', 'published'],
    ['date', momentOf(post.date)],
    ...fields,
    [SOURCE_ITEM, { name: source, item: post.key, version }],
  ];
  const head = lines.map(([key, value]) => `${key}: ${key === 'status' || key === 'date' ? value : JSON.stringify(value)}`).join('\n');
  const body = (post.body ?? '').trim();
  return `---\n${head}\n---\n${body === '' ? '' : `\n${body}\n`}`;
}

// A document a source attaches, as its entry in the document library: its title, its slug, which no
// other entry holds and which stays while the source gives the document, and its original, by its
// name below `documents/`. It has no page count and no cover, since nothing in the service reads a
// PDF (ADR 0081).
export const documentEntryText = ({ title, slug, original }) => `${JSON.stringify({ title, slug, file: `/${original}` }, null, 2)}\n`;

// A value of a row a source puts, in the form a dataset's source file reads it as: a moment to the
// second in UTC, and a value left out empty.
function typedValue(column, value) {
  if (value === undefined || value === null || value === '') return null;
  return column.type === 'moment' ? momentOf(value) : value;
}

// A row a source puts as its values, by column name, as sourceRows() reads them from a file, on a
// site in `languages`.
function rowValues(row, dataset, languages) {
  return Object.fromEntries(dataset.columns.map((column) => {
    if (column.translated && languages.length > 1) {
      const given = row[column.name] ?? {};
      return [column.name, Object.fromEntries(languages.map(({ locale }) => [locale, typedValue(column, given?.[locale])]))];
    }
    return [column.name, typedValue(column, row[column.name])];
  }));
}

// The key of each row a dataset's source file, `text`, holds, each as rowKey() gives it, on a site in
// `languages`: none where there is no file. One that holds what sourceRows() refuses, as where the
// dataset is declared otherwise since the site took the file, is read as the build's deletion guard
// reads the rows the site shows (intake/guard.js), so that both count the same.
export function rowKeysIn(text, dataset, languages) {
  if (text === null) return [];
  const read = sourceRows(text, dataset, languages, { anySize: true });
  return read.problems ? rowsOfFile(text, dataset.key).map(({ key }) => key) : read.rows.map((row) => rowKey(dataset, row.values));
}

// A dataset's source file, `text`, or null where there is none, with `change`, { put, remove }, as
// the checked answer holds it, on a site in `languages`: { text, count, total, keys, after }, `count`
// the rows the file held that the change removes of the `total` it held, `keys` each as rowKey()
// gives it, and `after` the key of every row the file holds with the change, a Set; { problems },
// where the file holds what sourceRows() refuses, but for its size, so that a file larger than a
// dataset may be is written again once a change makes it fit; or { past }, as pastLimit() gives it,
// where the file would be larger than a dataset may be, which no build would take. A row put
// replaces the row of its key, or is added; a row removed that the file does not hold removes
// nothing.
export function withRows(text, dataset, languages, change) {
  const read = text === null ? { rows: [] } : sourceRows(text, dataset, languages, { anySize: true });
  if (read.problems) return { problems: read.problems };
  const rows = new Map(read.rows.map((row) => [rowKey(dataset, row.values), { values: row.values }]));
  const held = new Set(rows.keys());
  const total = rows.size;
  for (const row of change.put ?? []) {
    const values = rowValues(row, dataset, languages);
    rows.set(rowKey(dataset, values), { values });
  }
  const keys = [];
  for (const row of change.remove ?? []) {
    const key = rowKey(dataset, rowValues(row, dataset, languages));
    if (rows.delete(key) && held.has(key)) keys.push(key);
  }
  const written = sourceText(dataset, languages, [...rows.values()].sort((a, b) => compareRows(a, b, dataset.key)));
  const past = pastLimit({ rows: rows.size, bytes: bytesOf(written) });
  if (past) return { past };
  return { text: written, count: keys.length, total, keys, after: new Set(rows.keys()) };
}

// An unusually large share, as the build's deletion guard counts one (ADR 0028): more than half of
// what there is, when that is more than one.
export const mostOf = (count, total) => count > 1 && count * 2 > total;
