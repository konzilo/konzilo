// What the *Datasets* page makes of a dataset's rows (ADR 0077): a row as its form holds it, the
// rows with a row added, changed or removed, and with a CSV file's rows taken in, each checked as
// the intake checks the source file (format/datasets.js), so that the page refuses first what the
// build would refuse, naming the row and the column; and the rows a page of the table shows. A
// moment, a `moment` column's and a row's own, is shown and taken in the site's time zone. It
// holds no React.

import { cellOf, csvLine, headerOf, readDataset, ROW_DATE, ROW_STATUS, rowKey, rowShown, sourceRows, sourceText, STATE_COLUMNS } from '../../format/datasets.js';
import { DRAFT } from '../../format/post-status.js';
import { momentAt, shownAt } from '../../format/time-zone.js';

// The rows a page of the table shows at most.
export const AT_ONCE = 100;

const refused = (name, values = {}) => ({ refusal: { name, values } });

// A moment as a browser's own field of a date and time shows it in `timeZone`,
// `YYYY-MM-DDTHH:MM`, with its seconds where it has any, so that a value written to the second
// keeps them; empty for none.
const shownMoment = (moment, timeZone) => {
  if (typeof moment !== 'string' || moment === '') return '';
  const shown = shownAt(moment, timeZone);
  const seconds = moment.slice(17, 19);
  return shown !== '' && seconds !== '00' && /^\d{2}$/.test(seconds) ? `${shown}:${seconds}` : shown;
};

// A moment as the table shows it in `timeZone`, `YYYY-MM-DD HH:MM`, with its seconds where it has
// any; empty for none.
export const momentShown = (moment, timeZone) => shownMoment(moment, timeZone).replace('T', ' ');

// What such a field holds, as a moment in UTC to the second, the field's time taken in `timeZone`;
// a text that is no such time as it is, for the check to refuse by its own words, and empty as it
// is.
export const takenMoment = (shown, timeZone) => {
  const parts = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?$/.exec(shown);
  if (!parts) return shown;
  const at = momentAt(parts[1], timeZone);
  return at === null ? shown : new Date(at.valueOf() + Number(parts[2] ?? 0) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
};

/**
 * A row as the page's form holds it: { cells, status, date }, `cells` each cell of the dataset's
 * header as its file writes it, by its name, `<column>` or a translated column's `<column>.<locale>`
 * on a site in several languages, a `moment` column's as `YYYY-MM-DDTHH:MM` in `timeZone`; `status`
 * the row's, and `date` its moment, shown so. A new row, `row` null, is a draft with every cell
 * empty.
 */
export function formOf(row, dataset, languages, timeZone) {
  const cells = Object.fromEntries(headerOf(dataset, languages).map(({ cell, column, locale }) => {
    const value = row === null ? null : locale === null ? row.values[column.name] : row.values[column.name]?.[locale] ?? null;
    return [cell, column.type === 'moment' ? shownMoment(value, timeZone) : cellOf(value, column)];
  }));
  return { cells, status: row?.state?.status ?? DRAFT, date: shownMoment(row?.state?.date ?? '', timeZone) };
}

// A problem as the page names it: its reason, row and column, without the line of a file the
// editor never sees.
const problemOf = ({ reason, row, column }) => ({ reason, ...(row === undefined ? {} : { row }), ...(column === undefined ? {} : { column }) });

/**
 * The rows with the row of `form`, as formOf() holds it, in place of the row whose key is `was`, as
 * rowKey() gives it, or added where `was` is null: { rows, row }, the rows sorted by key and the row
 * the form made among them; or { problem }, as the
 * intake would refuse the source file, { reason, row, column }, `row` the row by its key's values
 * and `column` the declared one, or `_status` or `_date`, each left out where it says nothing; and
 * the reason `datasets.keyTaken` where another row has the row's key.
 */
export function rowsWithForm(rows, { form, was }, dataset, languages, timeZone) {
  const header = headerOf(dataset, languages);
  const cells = [
    ...header.map(({ cell, column }) => (column.type === 'moment' ? takenMoment(form.cells[cell] ?? '', timeZone) : form.cells[cell] ?? '')),
    form.status,
    takenMoment(form.date, timeZone),
  ];
  const alone = sourceRows(`${csvLine([...header.map(({ cell }) => cell), ...STATE_COLUMNS])}${csvLine(cells)}`, dataset, languages);
  if (alone.problems) return { problem: problemOf(alone.problems[0]) };
  const [row] = alone.rows;
  const key = rowKey(dataset, row.values);
  if (key !== was && rows.some((one) => rowKey(dataset, one.values) === key)) return { problem: { reason: { name: 'datasets.keyTaken', values: {} }, row: rowShown(row, dataset) } };
  const made = checked([...rows.filter((one) => rowKey(dataset, one.values) !== was), row], dataset, languages);
  return made.problem ? { problem: made.problem } : { rows: made.rows, row };
}

// The rows as the source file holds them once written, checked whole as the intake checks it, for
// what no row alone can break, the most rows and bytes a dataset holds: { rows } or { problem }.
function checked(rows, dataset, languages) {
  const read = sourceRows(sourceText(dataset, languages, rows), dataset, languages);
  return read.problems ? { problem: problemOf(read.problems[0]), problems: read.problems } : { rows: read.rows };
}

// The rows without the row whose key is `key`, as rowKey() gives it.
export const rowsWithout = (rows, key, dataset) => rows.filter((one) => rowKey(dataset, one.values) !== key);

// The separator of a CSV file's first line: the first comma or semicolon outside quotes, a comma
// where it has neither.
function separatorOf(text) {
  let quoted = false;
  for (const character of text) {
    if (character === '"') quoted = !quoted;
    else if (!quoted && (character === ',' || character === ';')) return character;
    else if (!quoted && (character === '\n' || character === '\r')) break;
  }
  return ',';
}

/**
 * What taking in a CSV file, `given` its bytes, makes of the dataset's `rows`. The file is UTF-8,
 * with or without a byte-order mark, its cells divided by commas or by semicolons, whichever its
 * first line uses, and read as the intake reads a source file: its header row names the declared
 * columns, in any order, and may name `_status` and `_date`, which give each row its state; where it
 * names neither, each row takes `state`, { status, date }, `date` a moment in UTC or null. `mode`:
 * `replace`, the file's rows in place of every row; or `add`, the file's rows beside them, each
 * replacing the row whose key it has. Gives { rows, counts }, `counts` { taken, added, replaced,
 * removed }, the file's rows, those new to the dataset, those that replace one of its key, and the
 * rows no longer there; { problems }, each { reason, line, row, column }, as the intake names them,
 * `line` the file's; or { refusal } for a file that is no UTF-8 text or holds nothing.
 */
export function importOf(given, rows, dataset, languages, { mode, state }) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(given);
  } catch {
    return refused('datasets.csvEncoding');
  }
  if (text.replace(/^﻿/, '').trim() === '') return refused('datasets.csvEmpty');
  const read = readDataset(text, dataset, languages, { states: true, separator: separatorOf(text.replace(/^﻿/, '')) });
  if (read.problems.length > 0) return { problems: read.problems };
  const stated = read.header.some((cell) => cell === ROW_STATUS || cell === ROW_DATE);
  const taken = stated ? read.rows : read.rows.map((row) => ({ ...row, state: { status: state?.status ?? DRAFT, date: state?.date ?? null } }));
  const held = new Set(rows.map((row) => rowKey(dataset, row.values)));
  const keys = new Set(taken.map((row) => rowKey(dataset, row.values)));
  const replaced = mode === 'add' ? taken.filter((row) => held.has(rowKey(dataset, row.values))).length : 0;
  const next = mode === 'add' ? [...rows.filter((row) => !keys.has(rowKey(dataset, row.values))), ...taken] : taken;
  const made = checked(next, dataset, languages);
  if (made.problems) return { problems: made.problems };
  return { rows: made.rows, counts: { taken: taken.length, added: taken.length - replaced, replaced, removed: mode === 'add' ? 0 : rows.length } };
}

// A row's values as its cells write them, each a moment in `timeZone`, which the table shows and
// is searched by.
export function shownCells(row, dataset, languages, timeZone) {
  return headerOf(dataset, languages).map(({ column, locale }) => {
    const value = locale === null ? row.values[column.name] : row.values[column.name]?.[locale] ?? null;
    return column.type === 'moment' ? momentShown(value, timeZone) : cellOf(value, column);
  });
}

// The rows that hold `sought` in any value, as the table shows it, whatever its case; every row
// where nothing is sought.
export function rowsFound(rows, sought, dataset, languages, timeZone) {
  const wanted = sought.trim().toLocaleLowerCase();
  if (wanted === '') return rows;
  return rows.filter((row) => shownCells(row, dataset, languages, timeZone).some((cell) => cell.toLocaleLowerCase().includes(wanted)));
}

// The rows of page `page` of the table, the first 0, the last where it is past them: { rows, page,
// pages }.
export function pageOf(rows, page) {
  const pages = Math.max(1, Math.ceil(rows.length / AT_ONCE));
  const at = Math.min(Math.max(0, page), pages - 1);
  return { rows: rows.slice(at * AT_ONCE, (at + 1) * AT_ONCE), page: at, pages };
}

export { rowKey, rowShown };
