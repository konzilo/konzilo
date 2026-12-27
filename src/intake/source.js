// The source files at one commit, read: posts, terms, and what an Admin keeps. A file
// the intake cannot read is refused here, and other files are left alone: other kinds
// of file, names with a leading dot, and folders no collection names.

import { createHash } from 'node:crypto';
import { isObject } from '../checks.js';
import { comingFolder, versionKeyOf } from '../format/coming-version.js';
import { DOCUMENT_LIBRARY_FOLDER } from '../format/documents.js';
import { PUBLISHING_SETS_FILE } from '../format/publishing-sets.js';
import { MOST_TEXT } from '../format/reading-limits.js';
import { fieldsIn, jsonIn, tooLarge } from '../format/source-file.js';
import { named, say } from './words.js';

export const sha256 = (contents) => createHash('sha256').update(contents).digest('hex');

// The path a reference to a source file's collection is below, its language's folder
// on a site in several, and the file's ID.
function placeOf(rest, extension, several) {
  const parts = rest.split('/');
  if (parts.some((part) => part.startsWith('.')) || !parts.at(-1).endsWith(`.${extension}`)) return null;
  const id = parts.at(-1).slice(0, -extension.length - 1);
  if (several) return parts.length === 2 ? { tag: parts[0], id } : parts.length === 1 ? { tag: null, id } : null;
  return parts.length === 1 ? { tag: null, id } : null;
}

// A post's frontmatter and body: { fields, body, bodyLine } or { problem, line }.
export function postParts(contents) {
  if (contents.length > MOST_TEXT) return { problem: tooLarge(), line: 1 };
  const text = contents.replace(/\r\n/g, '\n').replace(/^﻿/, '');
  const match = /^---\n(?:([\s\S]*?)\n)?---(?:\n|$)([\s\S]*)$/.exec(text);
  if (!match) return { problem: say('refusal.source-frontmatter'), line: 1 };
  const head = match[1] ?? '';
  const { value: fields, reason, line } = head.trim() === '' ? { value: {} } : fieldsIn(head);
  if (reason) return { problem: reason, line: (line ?? 0) + 1 };
  if (!isObject(fields)) return { problem: say('refusal.source-frontmatter'), line: 1 };
  return { fields, body: match[2], bodyLine: head === '' ? 3 : head.split('\n').length + 3 };
}

// A title of digits alone is a number to YAML, and still the post's title.
const titleOf = ({ title }) => (typeof title === 'number' ? String(title) : typeof title === 'string' && title.trim() !== '' ? title.trim() : null);

// Why a file whose reading broke is refused.
const BROKE = say('refusal.source-broke');

// What a JSON file of an Admin's holds: { value } or { refusal }.
function jsonFile(file, broken) {
  const { value, reason } = broken.has(file.path) ? { reason: BROKE } : jsonIn(asText(file.contents));
  return reason ? { refusal: named({ file: file.path, reason }) } : { value };
}

// A source file's contents as text, read as UTF-8 where they are bytes.
export const asText = (contents) => (typeof contents === 'string' ? contents : Buffer.from(contents).toString('utf8'));

// The files as { posts, versions, terms, documents, settings, menus, redirects, services, refusals }:
// `posts` each { key, id, language, type, path, hash, fields, body, bodyLine, title },
// its key its ID, on a site in several languages `<tag>/<ID>`, sorted by path; `versions`, the
// coming versions (ADR 0098), each read as a post is, of the type whose folder of coming versions
// its file is in, its key its file's path without its extension, which no post's is; `terms`
// each { key, id, language, taxonomy, path, hash, value }. A post in a folder of no
// language of the site's is { language: null, unknown: <folder> }. `documents`, the document
// library's entries by ID, each { id, path, hash, value }, `value` null where it is no JSON.
// `publishingSets`, the file of publishing sets (ADR 0084), { value } or { refusal }, or null where
// there is none; any writer saves it, so it is no file of an Admin's. `broken` holds each file whose
// reading broke, by its path, with what was thrown: one an earlier run of the intake found is refused
// unread, and one that breaks here is added.
export function readSource(files, site, broken = new Map()) {
  const several = site.languages.length > 1;
  const collections = new Map([
    ...Object.values(site.types).map((type) => [type.collection, { type }]),
    ...Object.values(site.types).map((type) => [comingFolder(type.collection), { versionsOf: type }]),
    ...Object.values(site.taxonomies).map((taxonomy) => [taxonomy.collection, { taxonomy }]),
  ]);
  const languageOf = (tag) => (several ? site.languages.find((one) => one.tag === tag) ?? null : site.languages[0] ?? null);
  const found = { posts: [], versions: [], terms: [], documents: new Map(), settings: null, menus: new Map(), redirects: null, services: null, publishingSets: null, refusals: [], hashes: new Map() };
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const read = (file) => {
    const first = file.path.indexOf('/');
    const folder = first === -1 ? null : file.path.slice(0, first);
    const rest = first === -1 ? null : file.path.slice(first + 1);
    const place = collections.get(folder);
    if (place?.type) {
      const at = placeOf(rest, 'md', several);
      if (at) found.posts.push(readPost(file, at, place.type, languageOf, broken));
      return;
    }
    if (place?.versionsOf) {
      const at = placeOf(rest, 'md', several);
      if (at) found.versions.push({ ...readPost(file, at, place.versionsOf, languageOf, broken), key: versionKeyOf(file.path) });
      return;
    }
    if (place?.taxonomy) {
      const at = placeOf(rest, 'json', several);
      if (at) readTerm(file, at, place.taxonomy, languageOf, found, broken);
      return;
    }
    if (folder === DOCUMENT_LIBRARY_FOLDER) {
      const at = placeOf(rest, 'json', false);
      if (at) readDocumentLibraryFile(file, at, found, broken);
      return;
    }
    if (file.path === PUBLISHING_SETS_FILE) {
      found.publishingSets = jsonFile(file, broken);
    } else if (file.path === 'settings.json' || file.path === 'redirects.json' || file.path === 'services.json') {
      readAdminFile(file, file.path.slice(0, -'.json'.length), found, broken);
    } else if (folder === 'menus' && rest.endsWith('.json') && !rest.split('/').some((part) => part.startsWith('.'))) {
      found.hashes.set(file.path, sha256(file.contents));
      const menu = jsonFile(file, broken);
      if (menu.refusal) found.refusals.push(menu.refusal);
      found.menus.set(rest.slice(0, -'.json'.length), menu.refusal ? { refused: true, path: file.path } : { value: menu.value, path: file.path });
    }
  };
  for (const file of sorted) {
    try {
      read(file);
    } catch (error) {
      if (broken.has(file.path)) throw error;
      broken.set(file.path, error);
      read(file);
    }
  }
  return found;
}

function readAdminFile(file, name, found, broken) {
  found.hashes.set(file.path, sha256(file.contents));
  const read = jsonFile(file, broken);
  if (read.refusal) found.refusals.push(read.refusal);
  found[name] = read.refusal ? { refused: true, path: file.path } : { value: read.value, path: file.path };
}

function readPost(file, at, type, languageOf, broken) {
  const parts = broken.has(file.path) ? { problem: BROKE } : postParts(asText(file.contents));
  const language = languageOf(at.tag);
  const post = {
    key: at.tag ? `${at.tag}/${at.id}` : at.id,
    id: at.id,
    tag: at.tag,
    language,
    type,
    path: file.path,
    hash: sha256(file.contents),
    fields: parts.fields ?? {},
    body: parts.body ?? '',
    bodyLine: parts.bodyLine ?? 1,
    title: titleOf(parts.fields ?? {}),
  };
  if (parts.problem) post.unreadable = { reason: parts.problem, line: parts.line };
  return post;
}

// An entry of the document library, which only a post that names it reads (documents.js).
function readDocumentLibraryFile(file, at, found, broken) {
  const read = jsonFile(file, broken);
  found.documents.set(at.id, { id: at.id, path: file.path, hash: sha256(file.contents), value: read.refusal ? null : read.value });
}

function readTerm(file, at, taxonomy, languageOf, found, broken) {
  const read = jsonFile(file, broken);
  const term = {
    key: `${taxonomy.collection}/${at.tag ? `${at.tag}/` : ''}${at.id}`,
    id: at.id,
    tag: at.tag,
    language: languageOf(at.tag),
    taxonomy,
    path: file.path,
    value: isObject(read.value) ? read.value : null,
    refusal: read.refusal ?? null,
  };
  found.terms.push(term);
}
