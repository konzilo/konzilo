// What a source file holds, read: the fields at the top of a post, and a file of JSON. Whatever the file
// is, the answer is what it holds or why the site does not read it, by its name in the core's
// catalogues and the values that fill it, never a throw: no more levels than DEEPEST, one within
// another, no more text than MOST_TEXT for a post and MOST_JSON for a file of JSON, no value that is made of itself, and no field by a
// name that JavaScript gives a meaning of its own, by which a value could not be told in words.
//
// It runs in the browser too, where the editor reads a post's fields.

import { isAlias, isCollection, isPair, isScalar, LineCounter, parseDocument } from 'yaml';

import { DEEPEST, isTooDeep, MOST_JSON, MOST_TEXT } from './reading-limits.js';

const UNTELLABLE = ['__proto__', 'toString', 'valueOf'];

const isHolder = (value) => value !== null && typeof value === 'object';

export const tooLarge = () => ({ name: 'refusal.source-large', values: { most: MOST_TEXT / 1_000_000 } });
const tooDeep = () => ({ name: 'refusal.source-deep', values: { most: DEEPEST } });

// Why the site does not read a value a file holds, or null. isTooDeep() comes first, so that what
// goes through the levels after it ends.
function unreadIn(value) {
  if (isTooDeep(value)) return tooDeep();
  for (let level = [value]; level.length > 0; level = level.filter(isHolder).flatMap((one) => Object.values(one))) {
    for (const one of level) {
      if (!isHolder(one) || Array.isArray(one)) continue;
      const key = UNTELLABLE.find((name) => Object.hasOwn(one, name));
      if (key !== undefined) return { name: 'refusal.source-key', values: { key } };
    }
  }
  return null;
}

// What a file of JSON holds: { value } or { reason }.
export function jsonIn(text) {
  if (text.length > MOST_JSON) return { reason: { name: 'refusal.file-large', values: { most: MOST_JSON / 1_000_000 } } };
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { reason: { name: 'refusal.source-json', values: { detail: error.message } } };
  }
  const reason = unreadIn(value);
  return reason === null ? { value } : { reason };
}

// What stands wrong in the YAML the library has read, by a walk of its own: { at, reason }, `at` the
// place in the text, or null. The library looks for a field given twice by comparing each field with
// every other, which takes minutes of a file with many, and reads each alias, a `*` before a name, by
// going through the whole file: a file is read where its aliases times its length come to no more
// than the text a post may have.
const unreadAs = (detail, at) => ({ at, reason: { name: 'refusal.source-yaml', values: { detail } } });

function wrongIn(document, text) {
  let aliases = 0;
  let level = document.contents === null ? [] : [document.contents];
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth > DEEPEST) return { at: level[0]?.range?.[0] ?? 0, reason: tooDeep() };
    const next = [];
    for (const node of level) {
      if (isAlias(node)) {
        aliases += 1;
        if (aliases * text.length > MOST_TEXT) return unreadAs('BAD_ALIAS', node.range[0]);
      }
      if (!isCollection(node)) continue;
      const names = new Set();
      for (const item of node.items) {
        if (!isPair(item)) {
          next.push(item);
          continue;
        }
        if (isScalar(item.key)) {
          if (names.has(item.key.value)) return unreadAs('DUPLICATE_KEY', item.key.range[0]);
          names.add(item.key.value);
        } else if (item.key) next.push(item.key);
        if (item.value) next.push(item.value);
      }
    }
    level = next;
  }
  return null;
}

// The fields YAML gives, the text between a post's two lines of `---`: { value }, or { reason, line },
// the line of the text it stands on, or null where it is about them all.
export function fieldsIn(text) {
  const lines = new LineCounter();
  const wrong = ({ at, reason }) => ({ reason, line: at === null ? null : lines.linePos(at).line });
  let value;
  try {
    // The library's own errors in words quote the line each stands on, which takes minutes of one long
    // line with many; its code and its place are enough.
    const document = parseDocument(text, { lineCounter: lines, prettyErrors: false, uniqueKeys: false });
    const [error] = document.errors;
    const found = error ? unreadAs(error.code, error.pos[0]) : wrongIn(document, text);
    if (found) return wrong(found);
    value = document.toJS();
  } catch (error) {
    // An alias of what the file does not hold, or of what grows with each, is a ReferenceError.
    if (error instanceof ReferenceError) return wrong(unreadAs('BAD_ALIAS', Math.max(0, text.search(/\*\S/))));
    if (error instanceof RangeError) return wrong({ at: null, reason: tooDeep() });
    throw error;
  }
  const reason = unreadIn(value);
  return reason === null ? { value } : wrong({ at: null, reason });
}
