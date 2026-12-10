import { COUNTRY, isCountryCode } from './countries.js';
import { momentOf } from './moment.js';

// A value of a setting or a field, given as text, to the type it declares:
// { value, yaml }, no value when it is empty, or { reason }, by its name in the
// core's catalogues and the values that fill it (refusals.js).
export function ownValue(stored, field) {
  return metaReaders[field.type](stored ?? '', field);
}

// A value as text, to the field's type.
const not = (name, given) => ({ reason: { name: `refusal.${name}`, values: { value: given } } });

const metaReaders = {
  // A text shown as a country holds a country's two-letter code (countries.js).
  string: (stored, { options, control }) => {
    const value = stored.trim();
    if (value === '') return {};
    if (options && !options.includes(value)) return not('value-choice', value);
    if (control === COUNTRY && !isCountryCode(value)) return not('value-country', value);
    return { value, yaml: JSON.stringify(value) };
  },
  number: (stored) => {
    if (stored === '') return {};
    const value = Number(stored);
    if (!/^-?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(stored) || !Number.isFinite(value)) return not('value-number', stored);
    return { value, yaml: String(value) };
  },
  integer: (stored) => {
    if (stored === '') return {};
    const value = Number(stored);
    if (!/^-?\d+$/.test(stored) || !Number.isSafeInteger(value)) return not('value-integer', stored);
    return { value, yaml: String(value) };
  },
  // Yes is `1` or `true`, and no is `0`, `false` or empty.
  boolean: (stored) => {
    if (['1', 'true'].includes(stored)) return { value: true, yaml: 'true' };
    if (['', '0', 'false'].includes(stored)) return { value: false, yaml: 'false' };
    return not('value-boolean', stored);
  },
  // A day, `YYYY-MM-DD`, which YAML reads as midnight UTC.
  date: (stored) => {
    if (stored === '') return {};
    const value = new Date(`${stored}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(stored) || Number.isNaN(value.valueOf()) || value.toISOString().slice(0, 10) !== stored) {
      return not('value-date', stored);
    }
    return { value, yaml: stored };
  },
  // A moment, in any form a source file holds one in, written to the second in UTC, unquoted, as
  // the post's own date is; one with no zone is read as UTC (moment.js).
  moment: (stored) => {
    if (stored.trim() === '') return {};
    const value = momentOf(stored);
    return value === null ? not('value-moment', stored) : { value: new Date(value), yaml: value };
  },
};
