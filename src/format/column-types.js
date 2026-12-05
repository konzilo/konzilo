// The types of a dataset's column, which a field of the site's own has some of: how a value of each
// is read from a cell of a dataset's file, and how one is checked as JSON holds it, as a data
// source gives it (ADR 0025), so that a type is added here and nowhere else. It reads text and
// values and nothing else, so that the intake, the editor and the service can each have it.

import { isDay, momentOf } from './moment.js';

// A number as a cell writes it: digits with a point, no grouping, any exponent.
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

// Each type, by its name: `read`, a cell's text, trimmed and not empty, to its value, or undefined
// where it is none of the type; `refusal`, the reason a dataset's file is refused by for such a
// cell; `fits`, whether a value as JSON holds it is one of the type; and `invalid`, the reason a
// source's answer fails by for one that is not. Each reason is named whole, by its name in the
// core's catalogues, and filled with the value.
const TYPES = Object.freeze({
  string: {
    read: (cell) => cell,
    refusal: null,
    fits: (value) => typeof value === 'string',
    invalid: 'sourceAnswer.invalidString',
  },
  number: {
    read: (cell) => (NUMBER.test(cell) && Number.isFinite(Number(cell)) ? Number(cell) || 0 : undefined),
    refusal: 'refusal.value-number',
    fits: (value) => typeof value === 'number' && Number.isFinite(value),
    invalid: 'sourceAnswer.invalidNumber',
  },
  integer: {
    read: (cell) => (NUMBER.test(cell) && Number.isSafeInteger(Number(cell)) ? Number(cell) || 0 : undefined),
    refusal: 'refusal.value-integer',
    fits: (value) => Number.isSafeInteger(value),
    invalid: 'sourceAnswer.invalidInteger',
  },
  boolean: {
    read: (cell) => (/^(?:true|1)$/i.test(cell) ? true : /^(?:false|0)$/i.test(cell) ? false : undefined),
    refusal: 'refusal.value-boolean',
    fits: (value) => typeof value === 'boolean',
    invalid: 'sourceAnswer.invalidBoolean',
  },
  date: {
    read: (cell) => (isDay(cell) ? cell : undefined),
    refusal: 'refusal.value-date',
    fits: isDay,
    invalid: 'sourceAnswer.invalidDate',
  },
  moment: {
    read: (cell) => momentOf(cell) ?? undefined,
    refusal: 'refusal.value-moment',
    fits: (value) => typeof value === 'string' && momentOf(value) !== null,
    invalid: 'sourceAnswer.invalidMoment',
  },
});

// The types a column may have.
export const COLUMN_TYPES = Object.freeze(Object.keys(TYPES));

// Whether a text holds a line break, which no text of a dataset may, since each row is one line of
// its file, in a cell and in a source's answer alike.
export const hasLineBreak = (text) => /[\r\n]/.test(text);

// A cell's text, trimmed and not empty, read to the type `type`: { value }, or { reason }, by its
// name in the catalogues and the values that fill it, a text with a line break among them.
export function readCell(type, cell) {
  const { read, refusal } = TYPES[type];
  if (type === 'string' && hasLineBreak(cell)) return { reason: { name: 'refusal.dataset-line-break', values: {} } };
  const value = read(cell);
  return value === undefined ? { reason: { name: refusal, values: { value: cell } } } : { value };
}

// A number's or an integer's cell, `cell`, as written with `mark` for its decimal mark, such as the
// comma Swedish writes, given with a point in its place where it then reads as the type `type`, so
// that a person may write a number as their language does and the file still holds the point; else
// as written, any other type's too, so that a refusal names the value as it was written.
export function withPoint(type, cell, mark) {
  if (mark === '.' || (type !== 'number' && type !== 'integer') || cell.includes('.') || cell.split(mark).length !== 2) return cell;
  const pointed = cell.replace(mark, '.');
  return TYPES[type].read(pointed.trim()) === undefined ? cell : pointed;
}

// The name of the reason a value as JSON holds it is not one of the type `type`, or null where it is,
// or where `type` is none of a column's.
export const invalidValue = (type, value) => (Object.hasOwn(TYPES, type) && !TYPES[type].fits(value) ? TYPES[type].invalid : null);
