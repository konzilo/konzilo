// A dataset: rows of declared columns a site holds as one CSV file, `datasets/<name>.csv`, in the
// source repository and in the content folder (ADR 0025, ADR 0027). What the site description's
// checker, the intake and every later reader of a dataset share: its declaration, its header, its
// rows read and typed from a file, and its rows written in the exact form. It reads text and values
// and nothing else, so that the intake, the editor and the build can each have it.
//
// A row is { line, values }: `line` the line of its file it starts on, `values` by column name,
// each null where the row has none, else a string, a number, true or false, a day `YYYY-MM-DD` or a
// moment `YYYY-MM-DDTHH:MM:SSZ`; a translated column's value, on a site in several languages, an
// object of one by locale, each null where that language has none.
//
// A problem is { reason, line, row, column }: `reason` by its name in the core's catalogues and
// the values that fill it, as refusals.js shows it; `line` the file's line; `row` the row by the
// values of its key as given, joined by ` / `; `column` the declared column. Each is left out where
// it says nothing.

import { isObject, label, onlyKeys } from '../checks.js';
import { COLUMN_TYPES, readCell, withPoint } from './column-types.js';
import { momentOf } from './moment.js';
import { DRAFT, POST_STATUSES, SCHEDULED } from './post-status.js';
import { MOST_FAULTS } from './reading-limits.js';
import { nameTooLong } from './slug.js';

// Where the source repository keeps the datasets' files, and the content folder its own, which no
// type or taxonomy may take.
export const DATASETS_FOLDER = 'datasets';

// A dataset's file, in the source repository and in the content folder alike.
export const datasetFile = (name) => `${DATASETS_FOLDER}/${name}.csv`;

// A dataset's name, which names its file: lowercase letters and digits, with single hyphens inside,
// starting with a letter, as a form's name is.
export const DATASET_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

// The name of the dataset whose file is at `path`, or null where it is no dataset's file.
export function datasetNameOf(path) {
  const match = new RegExp(`^${DATASETS_FOLDER}/([^/]+)\\.csv$`).exec(path);
  return match && DATASET_NAME.test(match[1]) ? match[1] : null;
}

// The columns of a source file that hold a row's state, as a post's frontmatter holds its own in
// `status` and `date` (ADR 0076): its status, `draft`, `scheduled` or `published`, a draft where it
// names none, and the moment it goes out at. A declared column's name starts with a letter, so
// neither can be one. Only the source file of a dataset editors write has them; its content file,
// and a dataset a data source writes, hold no state.
export const ROW_STATUS = '_status';
export const ROW_DATE = '_date';
export const STATE_COLUMNS = Object.freeze([ROW_STATUS, ROW_DATE]);

// The types a column may have (column-types.js).
export { COLUMN_TYPES };

// A column's name, which a template reads a row's value by: letters, digits and underscores,
// starting with a lowercase letter, as a field's is.
const COLUMN_NAME = /^[a-z][a-zA-Z0-9_]*$/;

// The most rows a dataset holds, and the most bytes its content file may take, as every size the site
// writes is counted, in thousands.
export const MOST_DATASET_ROWS = 100_000;
export const MOST_DATASET_BYTES = 10_000_000;

// Which of the two a dataset of `rows` rows, whose content file takes `bytes` bytes, is past, as
// { limit, size, most }, `limit` `rows` or `bytes`, or null where it is within both: the one rule
// the intake refuses a dataset by, and the service a data source's run and the *Datasets* page a
// change before it is written.
export function pastLimit({ rows = 0, bytes = 0 }) {
  if (rows > MOST_DATASET_ROWS) return { limit: 'rows', size: rows, most: MOST_DATASET_ROWS };
  if (bytes > MOST_DATASET_BYTES) return { limit: 'bytes', size: bytes, most: MOST_DATASET_BYTES };
  return null;
}

// The same of `rows`, a dataset's on a site in `languages`, by the content file every one of them
// makes, whatever their states.
export const pastLimitOf = (rows, dataset, languages) => pastLimit({ rows: rows.length, bytes: bytesOf(datasetText(dataset, languages, rows)) });

// What divides a row's key values where a problem names the row by them.
const KEY_JOINT = ' / ';

// The datasets a site description declares, `declared` its `datasets`, as the checker reads them:
//
//   { <name>: { name, label, columns: [ { name, type, required, label, translated } ], key: [ <column> ], source } }
//
// `label`, the dataset's and each column's, one text or one by interface language, as a type's is;
// `required` and `translated` false where left out; `key` the column or columns that make a row
// unique, a list even where one is declared alone; `source` the data source that writes it, one
// `sources` names, or null where editors write it. Each problem is pushed to `problems` by its path.
export function datasetsOf(declared, { sources = [] } = {}, problems = []) {
  const datasets = {};
  if (declared === undefined) return datasets;
  if (!isObject(declared)) {
    problems.push('datasets: must be an object');
    return datasets;
  }
  for (const [name, dataset] of Object.entries(declared)) datasets[name] = datasetOf(name, dataset, `datasets.${name}`, sources, problems);
  return datasets;
}

function datasetOf(name, dataset, path, sources, problems) {
  if (!DATASET_NAME.test(name)) {
    problems.push(`${path}: a dataset's name must be lowercase letters and digits, with single hyphens inside, starting with a letter`);
  } else if (nameTooLong(name)) problems.push(`${path}: a dataset's name ${nameTooLong(name)}`);
  if (!isObject(dataset)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  onlyKeys(dataset, ['label', 'columns', 'key', 'source'], path, problems, 'the site description');
  const columns = columnsOf(dataset.columns, `${path}.columns`, problems);
  return {
    name,
    label: label(dataset.label, `${path}.label`, problems),
    columns,
    key: keyOf(dataset.key, columns, `${path}.key`, problems),
    source: sourceOf(dataset.source, sources, `${path}.source`, problems),
  };
}

function columnsOf(columns, path, problems) {
  if (!Array.isArray(columns) || columns.length === 0 || !columns.every(isObject)) {
    problems.push(`${path}: must list the dataset's columns, at least one, each an object`);
    return [];
  }
  const read = [];
  columns.forEach((column, index) => {
    const at = `${path}.${index + 1}`;
    onlyKeys(column, ['name', 'type', 'required', 'label', 'translated'], at, problems, 'the site description');
    if (typeof column.name !== 'string' || !COLUMN_NAME.test(column.name)) {
      problems.push(`${at}.name: a column's name must be letters, digits and underscores, starting with a lowercase letter`);
      return;
    }
    if (read.some((one) => one.name === column.name)) {
      problems.push(`${at}.name: the dataset has a column ${column.name} already`);
      return;
    }
    if (!COLUMN_TYPES.includes(column.type)) problems.push(`${at}.type: ${JSON.stringify(column.type)} is not one of ${COLUMN_TYPES.join(', ')}`);
    const translated = flag(column.translated, `${at}.translated`, problems);
    if (translated && column.type !== 'string') problems.push(`${at}.translated: only a column of the type string is translated`);
    read.push({
      name: column.name,
      type: column.type,
      required: flag(column.required, `${at}.required`, problems),
      label: label(column.label, `${at}.label`, problems),
      translated: translated && column.type === 'string',
    });
  });
  return read;
}

function keyOf(key, columns, path, problems) {
  const names = typeof key === 'string' ? [key] : key;
  if (!Array.isArray(names) || names.length === 0 || !names.every((one) => typeof one === 'string')) {
    problems.push(`${path}: must name the column, or list the columns, that make a row unique`);
    return [];
  }
  names.forEach((name, index) => {
    const column = columns.find((one) => one.name === name);
    if (names.indexOf(name) !== index) problems.push(`${path}: names the column ${name} twice`);
    else if (!column) problems.push(`${path}: ${name} is no column of the dataset`);
    else if (column.translated) problems.push(`${path}: the column ${name} is translated, and a key holds one value for every language`);
    else if (!column.required) problems.push(`${path}: the column ${name} must be required to be part of the key`);
  });
  return [...names];
}

function sourceOf(source, sources, path, problems) {
  if (source === undefined) return null;
  if (typeof source !== 'string' || source === '') {
    problems.push(`${path}: must name the one data source that writes the dataset, or be left out for editors to write it`);
    return null;
  }
  if (!sources.includes(source)) problems.push(`${path}: the site declares no data source ${source}`);
  return source;
}

// A key that is true or false, false where it is left out.
function flag(value, path, problems) {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') problems.push(`${path}: must be true or false`);
  return value === true;
}

// Whether a dataset's translated columns are a column per language: on a site in several, `languages`
// the checked description's. On a site in one, a translated column has the one value, as a
// translated setting has.
const perLanguage = (languages) => languages.length > 1;

// A dataset's header, in the order its file holds it: each { cell, column, locale }, its column the
// declared one and its locale the language a translated column's cell holds on a site in several,
// `<column>.<locale>`, else null.
export function headerOf(dataset, languages) {
  return dataset.columns.flatMap((column) => (column.translated && perLanguage(languages)
    ? languages.map(({ locale }) => ({ cell: `${column.name}.${locale}`, column, locale }))
    : [{ cell: column.name, column, locale: null }]));
}

const not = (name, values = {}) => ({ name, values });

// A file's records, after any byte-order mark, its line ends taken as `\n` whichever it has: each
// { line, cells }, where cells are divided by `separator`, a comma unless another is given,
// a cell that starts with a quote runs to the next lone quote, with a doubled quote in it one, and
// a record ends at a line end outside quotes. A line that holds nothing is no record. Gives
// { records, count }, the first `most` of them and how many there are, or { unclosed }, the line of
// the record whose quote is never closed.
export function recordsOf(text, separator = ',', most = Infinity) {
  const plain = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const records = [];
  let count = 0;
  let cells = [];
  let cell = '';
  let quoted = false;
  let fresh = true;
  let touched = false;
  let line = 1;
  let start = 1;
  const endCell = () => {
    cells.push(cell);
    cell = '';
    fresh = true;
  };
  const endRecord = () => {
    endCell();
    if (touched || cells.length > 1 || cells[0] !== '') {
      count += 1;
      if (count <= most) records.push({ line: start, cells });
    }
    cells = [];
    touched = false;
  };
  for (let at = 0; at < plain.length; at += 1) {
    const char = plain[at];
    if (quoted) {
      if (char === '"' && plain[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else if (char === '"') quoted = false;
      else {
        if (char === '\n') line += 1;
        cell += char;
      }
    } else if (fresh && char === '"') {
      quoted = true;
      fresh = false;
      touched = true;
    } else if (char === separator) endCell();
    else if (char === '\n') {
      endRecord();
      line += 1;
      start = line;
    } else {
      cell += char;
      fresh = false;
    }
  }
  if (quoted) return { unclosed: start };
  if (cell !== '' || cells.length > 0 || touched) endRecord();
  return { records, count };
}

// A dataset's rows read from the text of its file, `text`, against its declaration, on a site in
// `languages`: { rows, problems, header }, the rows sorted by key where there is no problem, and
// `header` the cells of the header row as given, trimmed. A file is CSV by commas, or by
// `separator` where another is given, as a spreadsheet in some languages writes it; a file by
// semicolons, as a spreadsheet in a language that writes a decimal comma saves one, may write a
// number with a decimal comma, which is read as a point, while in a file by commas a comma divides
// values and a number is written with a point. With `states`,
// the text is a source file's: a row of a dataset editors write has its `state`, { status, date },
// from the columns `_status` and `_date`, which the header may hold or leave out, a row that names
// no status a draft and one with no moment `date` null; a status none of a post's, a moment that is
// none and a scheduled row without one are problems; and a dataset a data source writes has no
// states, so a header that names either column is a problem. Without it, the text is a content
// file's, which holds no state, and either column is one the dataset does not declare. Every row is
// checked, whatever its state. A file that holds nothing has no rows. The header may hold the
// columns in any order, and a line that holds nothing is none; the rest is a problem, each named: a
// quote never closed, values separated by semicolons, a header that names a column the dataset has
// not, lacks one it has, or names one twice, a row of more or fewer values than the header, a value
// not of its column's type, a required value missing, a required translated column's value missing
// in one of the site's languages, two rows of one key, and more rows than a dataset holds, but with
// `anySize`.
export function readDataset(text, dataset, languages, { states = false, separator = ',', anySize = false } = {}) {
  if (text.replace(/^﻿/, '').trim() === '') return { rows: [], problems: [], header: [] };
  // The header, and a row more than a dataset holds.
  const read = recordsOf(text, separator, anySize ? Infinity : MOST_DATASET_ROWS + 2);
  if (read.unclosed) return { rows: [], problems: [{ reason: not('refusal.dataset-quote'), line: read.unclosed }], header: [] };
  const [head, ...body] = read.records;
  const wanted = headerOf(dataset, languages);
  const given = head.cells.map((cell) => cell.trim());
  // A header that holds a semicolon, which no column's name can, is a file whose values are
  // separated by semicolons, as a spreadsheet set to a language that writes a decimal comma saves
  // CSV: that is its one problem, not columns the dataset does not declare.
  if (given.some((cell) => cell.includes(';'))) return { rows: [], problems: [{ reason: not('refusal.dataset-semicolons'), line: head.line }], header: given };
  const problems = [];
  const stated = states && dataset.source === null;
  for (const [index, cell] of given.entries()) {
    if (problems.length >= MOST_FAULTS) break;
    const declared = wanted.find((one) => one.cell === cell);
    if (states && STATE_COLUMNS.includes(cell)) {
      if (!stated) problems.push({ reason: not('refusal.dataset-state-source', { column: cell }), line: head.line, column: { name: cell } });
      else if (given.indexOf(cell) !== index) problems.push({ reason: not('refusal.dataset-column-twice', { column: cell }), line: head.line, column: { name: cell } });
    } else if (!declared) problems.push({ reason: not('refusal.dataset-column-undeclared', { column: cell }), line: head.line });
    else if (given.indexOf(cell) !== index) problems.push({ reason: not('refusal.dataset-column-twice', { column: cell }), line: head.line, column: declared.column });
  }
  for (const one of wanted) {
    if (!given.includes(one.cell)) problems.push({ reason: not('refusal.dataset-column-missing', { column: one.cell }), line: head.line, column: one.column });
  }
  if (problems.length > 0) return { rows: [], problems, header: given };
  const over = anySize ? null : pastLimit({ rows: read.count - 1 });
  if (over) return { rows: [], problems: [{ reason: not('refusal.dataset-rows', { rows: { number: over.size }, most: { number: over.most } }) }], header: given };
  const decimalMark = separator === ';' ? ',' : '.';
  const at = new Map(wanted.map((one) => [one.cell, given.indexOf(one.cell)]));
  const keyCells = dataset.key.map((name) => given.indexOf(name));
  const rows = [];
  const keys = new Map();
  for (const record of body) {
    if (problems.length >= MOST_FAULTS) break;
    const cells = record.cells.map((cell) => cell.trim());
    const shown = keyCells.map((index) => cells[index] ?? '').filter((cell) => cell !== '').join(KEY_JOINT);
    const where = { line: record.line, ...(shown === '' ? {} : { row: shown }) };
    if (cells.length !== given.length) {
      problems.push({ reason: not('refusal.dataset-row-width', { values: cells.length, columns: given.length }), ...where });
      continue;
    }
    const values = {};
    const before = problems.length;
    for (const column of dataset.columns) {
      const each = wanted.filter((one) => one.column === column);
      const mark = problems.length;
      const typed = each.map((one) => {
        const cell = cells[at.get(one.cell)];
        if (cell === '') return null;
        const value = readCell(column.type, withPoint(column.type, cell, decimalMark));
        if (value.reason) problems.push({ reason: value.reason, ...where, column });
        return value.reason ? null : value.value;
      });
      if (problems.length > mark) continue;
      if (each[0].locale === null) {
        values[column.name] = typed[0];
        if (column.required && typed[0] === null) problems.push({ reason: not('refusal.dataset-required'), ...where, column });
        continue;
      }
      values[column.name] = Object.fromEntries(each.map((one, index) => [one.locale, typed[index]]));
      if (!column.required) continue;
      each.forEach((one, index) => {
        if (typed[index] === null) problems.push({ reason: not('refusal.dataset-translation', { language: { language: languages.find(({ locale }) => locale === one.locale).tag } }), ...where, column });
      });
    }
    const state = stated ? stateOf(cells, given, where, problems) : null;
    if (problems.length > before) continue;
    const key = JSON.stringify(dataset.key.map((name) => values[name]));
    if (keys.has(key)) {
      problems.push({ reason: not('refusal.dataset-key-twice', { line: keys.get(key) }), ...where });
      continue;
    }
    keys.set(key, record.line);
    rows.push({ line: record.line, values, ...(state ? { state } : {}) });
  }
  if (problems.length > 0) return { rows: [], problems, header: given };
  return { rows: rows.sort((a, b) => compareRows(a, b, dataset.key)), problems, header: given };
}

// A dataset's rows read from its content file, `text`, by the file's own header, against the
// dataset's declaration as it is now, on a site in `languages`: the rows in key order, or null where
// the text cannot be read as CSV or a row holds more or fewer values than its header. A content file
// is in the exact form of the declaration it was written by, which is the one now, but for a dataset
// refused since its declaration changed, whose last file stays (ADR 0027): so a column the file
// holds and the declaration no longer has is left out, a declared column the file lacks gives null,
// and a value that does not fit its column's type now gives null, so that a template still reads the
// rows last published.
export function contentRows(text, dataset, languages) {
  if (text.replace(/^\uFEFF/, '').trim() === '') return [];
  const read = recordsOf(text);
  if (read.unclosed) return null;
  const [head, ...body] = read.records;
  const given = head.cells.map((cell) => cell.trim());
  const wanted = headerOf(dataset, languages);
  const rows = [];
  for (const record of body) {
    if (record.cells.length !== given.length) return null;
    const cells = record.cells.map((cell) => cell.trim());
    const valueOf = ({ cell: name, column }) => {
      const cell = given.includes(name) ? cells[given.indexOf(name)] : '';
      const value = cell === '' ? null : readCell(column.type, cell);
      return value === null || value.reason ? null : value.value;
    };
    const values = {};
    for (const column of dataset.columns) {
      const each = wanted.filter((one) => one.column === column);
      values[column.name] = each[0].locale === null ? valueOf(each[0]) : Object.fromEntries(each.map((one) => [one.locale, valueOf(one)]));
    }
    rows.push({ line: record.line, values });
  }
  return rows.sort((a, b) => compareRows(a, b, dataset.key));
}

// A row's state from its cells, `given` the header's: { status, date }, or null where a problem is
// pushed to `problems`, each placed by `where` and the column.
function stateOf(cells, given, where, problems) {
  const cellAt = (name) => (given.includes(name) ? cells[given.indexOf(name)] : '');
  const shown = cellAt(ROW_STATUS);
  const dated = cellAt(ROW_DATE);
  const status = shown === '' ? DRAFT : shown;
  const date = dated === '' ? null : momentOf(dated);
  const before = problems.length;
  if (!POST_STATUSES.includes(status)) problems.push({ reason: not('refusal.row-status', { status }), ...where, column: { name: ROW_STATUS } });
  if (dated !== '' && date === null) problems.push({ reason: not('refusal.value-moment', { value: dated }), ...where, column: { name: ROW_DATE } });
  else if (status === SCHEDULED && date === null) problems.push({ reason: not('refusal.row-scheduled-date'), ...where, column: { name: ROW_DATE } });
  return problems.length > before ? null : { status, date };
}

// A row by the values of its key, as a refusal or a warning names it: each as its cell writes it,
// joined by ` / `.
export const rowShown = (row, dataset) => JSON.parse(rowKey(dataset, row.values)).join(KEY_JOINT);

// Two rows by their key's values, column by column: a number by its size, a day, a moment and a
// text by their characters' UTF-16 code units, false before true; the order a dataset's rows are
// sorted in.
export function compareRows(a, b, key) {
  for (const name of key) {
    const one = a.values[name];
    const other = b.values[name];
    if (one < other) return -1;
    if (one > other) return 1;
  }
  return 0;
}

// A number with a point and no exponent or grouping, in the fewest digits that read back as it.
export function plainNumber(number) {
  if (number === 0) return '0';
  const shown = String(number);
  const parts = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(shown);
  if (!parts) return shown;
  const [, sign, whole, fraction = '', exponent] = parts;
  const digits = `${whole}${fraction}`;
  const point = 1 + Number(exponent);
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  return digits.length <= point ? `${sign}${digits}${'0'.repeat(point - digits.length)}` : `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

// A value as its cell writes it, before quoting.
export function cellOf(value, column) {
  if (value === null || value === undefined) return '';
  if (column.type === 'number' || column.type === 'integer') return plainNumber(value);
  if (column.type === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

// A row's key: the values of its key's columns as its cells write them, which tells one row from
// another in any file and any run, so that a person's yes to removing rows can name them (ADR 0028).
export function rowKey(dataset, values) {
  return JSON.stringify(dataset.key.map((name) => cellOf(values[name], dataset.columns.find((column) => column.name === name))));
}

// The rows of a dataset's content file, `text` in the exact form, as the key `key` tells them apart,
// the names of its columns: each { key, shown }, `key` as rowKey() gives it, and `shown` the row by
// the values of its key, joined by ` / `, as a problem names it. A row of a file whose header lacks a
// column of the key, or of a dataset no longer declared, `key` null, is told by all its cells, and
// so is never the same row as one of a file that has the key.
export function rowsOfFile(text, key) {
  const read = recordsOf(text);
  if (read.unclosed) return [];
  const [head, ...body] = read.records;
  if (!head) return [];
  const at = key === null ? [-1] : key.map((name) => head.cells.indexOf(name));
  const keyed = !at.includes(-1);
  return body.map(({ cells }) => {
    const shown = keyed ? at.map((index) => cells[index] ?? '') : cells;
    return { key: JSON.stringify(keyed ? shown : { cells }), shown: shown.join(KEY_JOINT) };
  });
}

// The key of each row a dataset's source file, `text`, holds, each as rowKey() gives it, on a site in
// `languages`: none where there is no file. One that holds what sourceRows() refuses, as where the
// dataset is declared otherwise since the site took the file, is read as the build's deletion guard
// reads the rows the site shows (intake/guard.js), so that the guard, a source's run
// (service/sources.js) and what is left of a yes (intake/granted-left.js) count the same.
export function rowKeysIn(text, dataset, languages) {
  if (text === null) return [];
  const read = sourceRows(text, dataset, languages, { anySize: true });
  return read.problems ? rowsOfFile(text, dataset.key).map(({ key }) => key) : read.rows.map((row) => rowKey(dataset, row.values));
}

// A cell quoted only where CSV needs it: where it holds a comma, a quote or a line end.
const quotedCell = (cell) => (/[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell);

// A line of CSV of `cells`, texts, each quoted only where CSV needs it, ended by `\n`.
export const csvLine = (cells) => `${cells.map(quotedCell).join(',')}\n`;

// A dataset's file in the exact form, from its rows sorted by key, on a site in `languages`: UTF-8,
// its header, then a row a line, each value in its column's one form, quoted only where CSV needs
// it, and every line ended by `\n`; so that the same rows always give the same bytes.
export function datasetText(dataset, languages, rows) {
  const header = headerOf(dataset, languages);
  return [
    csvLine(header.map(({ cell }) => cell)),
    ...rows.map(({ values }) => csvLine(header.map(({ column, locale }) => cellOf(locale === null ? values[column.name] : values[column.name]?.[locale] ?? null, column)))),
  ].join('');
}

// A dataset's source file in the exact form, as the editor's *Datasets* page writes it (ADR 0077):
// its content file's form, from its rows sorted by key, on a site in `languages`, and for a dataset
// editors write each row's state after the declared columns, `_status` always named and `_date`
// empty where the row has no moment; so that a save changes the lines of the rows it changes.
export function sourceText(dataset, languages, rows) {
  const content = datasetText(dataset, languages, rows);
  if (dataset.source !== null) return content;
  const [head, ...lines] = content.slice(0, -1).split('\n');
  const states = rows.map(({ state }) => `,${state?.status ?? DRAFT},${state?.date ?? ''}`);
  return [`${head},${STATE_COLUMNS.join(',')}`, ...lines.map((line, index) => `${line}${states[index]}`)].map((line) => `${line}\n`).join('');
}

// A dataset's rows from the text of its source file, each with its state where editors write it,
// and its header row's cells: { rows, header }, or { problems } where readDataset() finds any, or
// where its content file would be
// larger than a dataset may be with every row in it, whatever their states, so that a row's moment
// coming never makes a dataset too large. With `anySize`, a file larger than a dataset may be is
// read all the same, for one that writes it smaller.
export function sourceRows(text, dataset, languages, { anySize = false } = {}) {
  const { rows, problems, header = [] } = readDataset(text, dataset, languages, { states: true, anySize });
  if (problems.length > 0) return { problems };
  const over = anySize ? null : pastLimit({ bytes: bytesOf(datasetText(dataset, languages, rows)) });
  if (over) return { problems: [{ reason: not('refusal.dataset-bytes', { bytes: { number: over.size }, most: { number: over.most } }) }] };
  return { rows, header };
}

// The bytes `text` takes in a file.
export const bytesOf = (text) => new TextEncoder().encode(text).length;
