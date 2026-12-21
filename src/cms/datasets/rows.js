// What the *Datasets* page makes of a dataset's rows (ADR 0077): a row as its form holds it, the
// rows with a row added, changed or removed, and with a CSV file's rows taken in, each checked as
// the intake checks the source file (format/datasets.js), so that the page refuses first what the
// build would refuse, naming the row and the column; and the rows a page of the table shows. A
// moment, a `moment` column's and a row's own, is shown and taken in the browser's time zone, as a
// post's date is (ADR 0083), and a number in the interface language's form, while the file keeps
// the content format's. It holds no React.

import { withPoint } from '../../format/column-types.js';
import { cellOf, csvLine, headerOf, pastLimitOf, readDataset, ROW_DATE, ROW_STATUS, rowKey, rowShown, sourceRows, sourceText, STATE_COLUMNS } from '../../format/datasets.js';
import { DRAFT } from '../../format/post-status.js';
import { languageTag } from '../interface-language.js';
import { browserTimeZone, shownMoment, takenMoment } from '../time-zone.js';

// The rows a page of the table shows at most.
export const AT_ONCE = 100;

const refused = (name, values = {}) => ({ refusal: { name, values } });

// Whether a column holds a number, a `number` column or an `integer` one.
const numeric = (column) => column.type === 'number' || column.type === 'integer';

// The interface language's way of writing a number, made once for each language, since the table
// writes one for each figure of up to 100,000 rows as it is searched.
const formats = new Map();
const formatOf = () => {
  const tag = languageTag();
  if (!formats.has(tag)) formats.set(tag, new Intl.NumberFormat(tag));
  return formats.get(tag);
};

// The interface language's sign of `type`, `decimal`, `group` or `minusSign`, as Intl writes a
// number in it.
const signOf = (type) => formatOf().formatToParts(-1234.5).find((part) => part.type === type)?.value ?? '';

// A number as its control holds it: its cell's digits, with the interface language's decimal mark,
// a comma in Swedish, and no grouping, which a person typing it would have to keep.
const typedNumber = (cell) => cell.replace('.', signOf('decimal'));

// A number as the table shows it: every digit its cell writes, grouped, with the decimal mark and
// the minus sign, as the interface language writes them. Its whole part is grouped as a BigInt, so
// that no digit is rounded away.
function numberShown(cell) {
  const [, minus, whole, fraction] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(cell);
  const grouped = formatOf().format(BigInt(whole));
  return `${minus ? signOf('minusSign') : ''}${grouped}${fraction ? `${signOf('decimal')}${fraction}` : ''}`;
}

// A moment as the table shows it in `timeZone`, the browser's, `YYYY-MM-DD HH:MM`, with its seconds
// where it has any; empty for none.
export const momentShown = (moment, timeZone = browserTimeZone()) => shownMoment(moment, timeZone).replace('T', ' ');

/**
 * A row as the page's form holds it: { cells, status, date }, `cells` each cell of the dataset's
 * header as its file writes it, by its name, `<column>` or a translated column's `<column>.<locale>`
 * on a site in several languages, a `moment` column's as `YYYY-MM-DDTHH:MM` in `timeZone`, the
 * browser's, and a number's with the interface language's decimal mark; `status` the row's, and
 * `date` its moment, shown so. A new row, `row` null, is a draft with every cell
 * empty.
 */
export function formOf(row, dataset, languages, timeZone = browserTimeZone()) {
  const cells = Object.fromEntries(headerOf(dataset, languages).map(({ cell, column, locale }) => {
    const value = row === null ? null : locale === null ? row.values[column.name] : row.values[column.name]?.[locale] ?? null;
    if (column.type === 'moment') return [cell, shownMoment(value, timeZone)];
    return [cell, numeric(column) ? typedNumber(cellOf(value, column)) : cellOf(value, column)];
  }));
  return { cells, status: row?.state?.status ?? DRAFT, date: shownMoment(row?.state?.date ?? '', timeZone) };
}

// A problem as the page names it: its reason, row and column, without the line of a file the
// editor never sees.
const problemOf = ({ reason, row, column }) => ({ reason, ...(row === undefined ? {} : { row }), ...(column === undefined ? {} : { column }) });

/**
 * The rows with the row of `form`, as formOf() holds it, in place of the row whose key is `was`, as
 * rowKey() gives it, or added where `was` is null, a number taken with the interface language's
 * decimal mark or a point: { rows, row }, the rows sorted by key and the row
 * the form made among them; or { problem }, as the
 * intake would refuse the source file, { reason, row, column }, `row` the row by its key's values
 * and `column` the declared one, or `_status` or `_date`, each left out where it says nothing; and
 * the reason `datasets.keyTaken` where another row has the row's key.
 */
export function rowsWithForm(rows, { form, was }, dataset, languages, timeZone = browserTimeZone()) {
  const header = headerOf(dataset, languages);
  const mark = signOf('decimal');
  const cells = [
    ...header.map(({ cell, column }) => (column.type === 'moment' ? takenMoment(form.cells[cell] ?? '', timeZone) : withPoint(column.type, form.cells[cell] ?? '', mark))),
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

/**
 * Why `rows` are more than a dataset holds, as a refusal's name and values, which says which limit,
 * how large the dataset would be and what to do; or null where they are not.
 */
export function pastMost(rows, dataset, languages) {
  const past = pastLimitOf(rows, dataset, languages);
  if (past === null) return null;
  return { name: past.limit === 'rows' ? 'datasets.pastRows' : 'datasets.pastBytes', values: { [past.limit]: { number: past.size }, most: { number: past.most } } };
}

// The rows as the source file holds them once written, checked whole as the intake checks it, for
// what no row alone can break, the most rows and bytes a dataset holds: { rows } or { problem }.
function checked(rows, dataset, languages) {
  const past = pastMost(rows, dataset, languages);
  if (past !== null) return { problem: { reason: past }, past };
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

// Whether two states of a row are one: the same status and the same moment, none alike.
const sameState = (one, other) => (one?.status ?? DRAFT) === (other?.status ?? DRAFT) && (one?.date ?? null) === (other?.date ?? null);

/**
 * What taking in a CSV file, `given` its bytes, makes of the dataset's `rows`. The file is UTF-8,
 * with or without a byte-order mark, its cells divided by commas or by semicolons, whichever its
 * first line uses, and read as the intake reads a source file: its header row names the declared
 * columns, in any order, and may name `_status` and `_date`, which give each row its state; where it
 * names neither, a row of a key the dataset holds keeps that row's state, so that a corrected row
 * stays as it was on the site, and a row new to it takes `state`, { status, date }, `date` a moment
 * in UTC or null. `mode`: `replace`, the file's rows in place of every row; or `add`, the file's
 * rows beside them, each replacing the row whose key it has. Gives { rows, counts }, `counts` {
 * taken, added, replaced, removed, restated }, the file's rows, those new to the dataset, those that
 * replace one of its key, the rows no longer there, and the rows of a key the dataset holds whose
 * state the file changes; { problems }, each { reason, line, row, column }, as the intake names them,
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
  const read = readDataset(text, dataset, languages, { states: true, anySize: true, separator: separatorOf(text.replace(/^﻿/, '')) });
  if (read.problems.length > 0) return { problems: read.problems };
  const stated = read.header.some((cell) => cell === ROW_STATUS || cell === ROW_DATE);
  const held = new Map(rows.map((row) => [rowKey(dataset, row.values), row]));
  const heldOf = (row) => held.get(rowKey(dataset, row.values));
  const chosen = { status: state?.status ?? DRAFT, date: state?.date ?? null };
  const taken = stated ? read.rows : read.rows.map((row) => ({ ...row, state: heldOf(row)?.state ?? chosen }));
  const keys = new Set(taken.map((row) => rowKey(dataset, row.values)));
  const replaced = mode === 'add' ? taken.filter((row) => heldOf(row) !== undefined).length : 0;
  const restated = taken.filter((row) => heldOf(row) !== undefined && !sameState(heldOf(row).state, row.state)).length;
  const next = mode === 'add' ? [...rows.filter((row) => !keys.has(rowKey(dataset, row.values))), ...taken] : taken;
  const made = checked(next, dataset, languages);
  if (made.past) return { refusal: made.past };
  if (made.problems) return { problems: made.problems };
  return { rows: made.rows, counts: { taken: taken.length, added: taken.length - replaced, replaced, removed: mode === 'add' ? 0 : rows.length, restated } };
}

// A row's values as the table shows them and is searched by: as its cells write them, but a moment
// in `timeZone`, the browser's, and a number as the interface language writes it.
export function shownCells(row, dataset, languages, timeZone = browserTimeZone()) {
  return headerOf(dataset, languages).map(({ column, locale }) => {
    const value = locale === null ? row.values[column.name] : row.values[column.name]?.[locale] ?? null;
    if (column.type === 'moment') return momentShown(value, timeZone);
    const cell = cellOf(value, column);
    return numeric(column) && cell !== '' ? numberShown(cell) : cell;
  });
}

// A text as it is sought: in lower case, every space a plain one and every minus sign a hyphen, so
// that what a person types finds a number grouped by a no-break space or signed by a minus.
const soughtForm = (text) => text.toLocaleLowerCase().replace(/[\u00a0\u202f]/g, ' ').replace(/\u2212/g, '-');

// The rows that hold `sought` in any value, as the table shows it, whatever its case; every row
// where nothing is sought.
export function rowsFound(rows, sought, dataset, languages, timeZone = browserTimeZone()) {
  const wanted = soughtForm(sought.trim());
  if (wanted === '') return rows;
  return rows.filter((row) => shownCells(row, dataset, languages, timeZone).some((cell) => soughtForm(cell).includes(wanted)));
}

// The rows of page `page` of the table, the first 0, the last where it is past them: { rows, page,
// pages }.
export function pageOf(rows, page) {
  const pages = Math.max(1, Math.ceil(rows.length / AT_ONCE));
  const at = Math.min(Math.max(0, page), pages - 1);
  return { rows: rows.slice(at * AT_ONCE, (at + 1) * AT_ONCE), page: at, pages };
}

export { rowKey, rowShown, takenMoment };
