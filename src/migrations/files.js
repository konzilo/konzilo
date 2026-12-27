// A source file as a migration step is given it, and back (ADR 0091): where it stands, the kind a
// step asks for it by, what it holds as a step reads it, and its text again from what a step gave
// back. A post is { data, body }, its frontmatter and its body; a term, a menu and the settings are
// what their JSON holds; a dataset's file is { columns, rows }, its header's cells and each row by
// them, as text. A file a step leaves as it was keeps its bytes, and a post a step changes keeps
// every key it did not change as it was written, its comments too.

import { isDeepStrictEqual } from 'node:util';
import { parseDocument } from 'yaml';

import { isObject } from '../checks.js';
import { comingFolder } from '../format/coming-version.js';
import { csvLine, datasetNameOf, recordsOf } from '../format/datasets.js';
import { jsonIn } from '../format/source-file.js';
import { postParts } from '../intake/source.js';

// The kinds of file a step may ask for, each by the name its module exports for it.
export const KINDS = Object.freeze(['posts', 'terms', 'menus', 'settings', 'datasets']);

// The settings' file, at the source's root.
export const SETTINGS = 'settings.json';
const MENUS = 'menus';

// Where a source file stands in `site` (as checked), as a step asks for it: { kind, of, language,
// id }, `of` the type, a post's and a post's coming version's alike, the taxonomy, the menu or the
// dataset by name, none for the settings,
// `language` the tag of its language's folder, or of the site's one language, none for the
// settings and a dataset, which hold every language; or null for a file no step is given.
export function placeOf(path, site) {
  const parts = path.split('/');
  if (parts.some((part) => part === '' || part.startsWith('.'))) return null;
  const several = site.languages.length > 1;
  const tags = site.languages.map(({ tag }) => tag);
  const one = several ? null : tags[0] ?? null;
  const inLanguage = (rest, extension) => {
    const last = rest.at(-1);
    if (!last.endsWith(extension) || last.length === extension.length) return null;
    const id = last.slice(0, -extension.length);
    if (several) return rest.length === 2 && tags.includes(rest[0]) ? { language: rest[0], id } : null;
    return rest.length === 1 ? { language: one, id } : null;
  };
  if (path === SETTINGS) return { kind: 'settings', of: null, language: null, id: null };
  const dataset = datasetNameOf(path);
  if (dataset !== null) return Object.hasOwn(site.datasets ?? {}, dataset) ? { kind: 'datasets', of: dataset, language: null, id: dataset } : null;
  const [folder, ...rest] = parts;
  if (rest.length === 0) return null;
  if (folder === MENUS) {
    const at = inLanguage(rest, '.json');
    return at && { kind: 'menus', of: at.id, ...at };
  }
  // A type's coming versions are posts of the type to a step, each by its own ID (ADR 0098).
  const type = Object.entries(site.types).find(([, one]) => one.collection === folder || comingFolder(one.collection) === folder);
  if (type) {
    const at = inLanguage(rest, '.md');
    return at && { kind: 'posts', of: type[0], ...at };
  }
  const taxonomy = Object.entries(site.taxonomies ?? {}).find(([, one]) => one.collection === folder);
  if (taxonomy) {
    const at = inLanguage(rest, '.json');
    return at && { kind: 'terms', of: taxonomy[0], ...at };
  }
  return null;
}

// What a file holds as a step reads it, by its kind, or undefined where it cannot be read, which no
// step is then given: the intake refuses it as it is.
export function valueOf(kind, text) {
  if (kind === 'posts') {
    const { fields, body } = postParts(text);
    return fields === undefined ? undefined : { data: fields, body };
  }
  if (kind === 'datasets') {
    const read = recordsOf(text);
    if (read.unclosed) return undefined;
    const [head, ...rows] = read.records.filter(({ blank }) => !blank);
    const columns = head ? head.cells.map((cell) => cell.trim()) : [];
    if (rows.some(({ cells }) => cells.length !== columns.length)) return undefined;
    return { columns, rows: rows.map(({ cells }) => Object.fromEntries(columns.map((column, at) => [column, cells[at].trim()]))) };
  }
  return jsonIn(text.replace(/^﻿/, '')).value;
}

// A post's file with its frontmatter `data`, from its text before, `before`: each key that holds
// what it held stays as it was written, one whose value changed is written anew in its place, one
// gone is taken out, and one new is added at the end.
function postText(before, { data, body }) {
  const text = before.replace(/\r\n/g, '\n').replace(/^﻿/, '');
  const head = /^---\n(?:([\s\S]*?)\n)?---(?:\n|$)/.exec(text)?.[1] ?? '';
  const document = parseDocument(head);
  const was = document.toJS() ?? {};
  for (const key of Object.keys(isObject(was) ? was : {})) if (!Object.hasOwn(data, key)) document.delete(key);
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) document.delete(key);
    else if (!isObject(was) || !isDeepStrictEqual(was[key], value)) document.set(key, value);
  }
  const written = Object.keys(data).some((key) => data[key] !== undefined) ? String(document) : '';
  return `---\n${written}---\n${body}`;
}

// A file's text from what a step gave back, `value`, of its kind, and its text before.
export function textOf(kind, value, before) {
  if (kind === 'posts') return postText(before, value);
  if (kind === 'datasets') {
    const { columns, rows } = value;
    return [csvLine(columns), ...rows.map((row) => csvLine(columns.map((column) => (row[column] === undefined || row[column] === null ? '' : String(row[column])))))].join('');
  }
  return `${JSON.stringify(value, null, 2)}\n`;
}
