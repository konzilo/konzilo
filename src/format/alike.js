// A field of the site's own held the same in every language (ADR 0042, site-description.js): how
// two languages' values of it are compared, alike in the intake, which reads the field from the
// main language's file, and in the editor's check at Save, which refuses languages that differ.
// A value left empty is none, as Sveltia leaves an empty optional field out of a file, and a yes
// or no field left out is no, as the intake reads it.

const isEmpty = (value) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

// Whether `value` is none at all.
export const isUnset = (value) => isEmpty(value);

// What a value of a field of the type `type` holds, to compare: yes or no as true or false, and
// every other as its JSON, none where it is empty.
function compared(type, value) {
  if (type === 'boolean') return value === true || value === 'true' || value === 1 || value === '1';
  if (isEmpty(value)) return undefined;
  return JSON.stringify(value instanceof Date ? value.toISOString().slice(0, 10) : value);
}

// Whether two languages' values of a field of the type `type` are the same.
export const sameValue = (type, one, other) => compared(type, one) === compared(type, other);
