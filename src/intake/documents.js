// What a post's field of kind `document` takes of the site: each document it names, by its entry's
// ID in the document library, published as `documents/<slug>.pdf` beside its facts while a
// published post names it, as a master is while a content file names it. The intake learns an
// original's size and hash through the seam, from its LFS pointer, and asks for its first bytes
// only for a document a published post names, and for the whole only when the file is written.

import { documentAddress, documentFile, DOCUMENTS_FOLDER, factsFile, factsText, MOST_DOCUMENT_BYTES, readDocumentEntry } from '../format/documents.js';
import { isPdf } from '../format/originals.js';
import { masterFor } from './hands.js';
import { fieldValued, say } from './words.js';

// The document of the entry `id`, as a published post names it: { id, slug, address, files, cover }
// or { reason }. `files`, the content folder's files of it, each { path, contents, hash }, the
// original's contents a function that reads it; `cover`, its master, { path, contents }, or null.
// Each entry is read once in a run.
export function entryDocument(run, id) {
  run.documentsRead ??= new Map();
  if (!run.documentsRead.has(id)) run.documentsRead.set(id, readDocument(run, id));
  return run.documentsRead.get(id);
}

function readDocument(run, id) {
  const source = run.source.documents.get(id);
  if (!source) return { reason: say('refusal.document-gone', { id }) };
  if (source.held) return { reason: source.held };
  const locales = run.site.languages.map(({ locale }) => locale);
  const entry = readDocumentEntry(source.value, locales);
  if (entry.problem) return { reason: say('refusal.document-entry', { id, key: entry.problem }) };
  const title = entry.titleText;
  // An entry holds one original for every language until a file per language can be published.
  if (entry.originals.length > 1) return { reason: say('refusal.document-files', { title }) };
  if ((run.documentSlugs.get(entry.slug) ?? []).length > 1) return { reason: say('refusal.document-slug', { title, slug: entry.slug }) };
  const [name] = entry.originals;
  const original = run.documents(`${DOCUMENTS_FOLDER}/${name}`);
  if (!original) return { reason: say('refusal.document-original', { title, name }) };
  if (original.reason) return { reason: original.reason };
  if (original.plain) return { reason: say('refusal.document-plain', { title }) };
  if (original.size > MOST_DOCUMENT_BYTES) return { reason: say('refusal.document-large', { title }) };
  const head = original.head();
  if (head === null) return { reason: say('refusal.document-pointer', { title }) };
  if (!isPdf(head)) return { reason: say('refusal.document-kind', { title }) };
  let cover = null;
  let coverFact = null;
  if (entry.cover) {
    const master = masterFor(run, entry.cover.src, '../');
    if (master.reason) return { reason: master.reason };
    cover = { path: `media/${master.master}`, contents: master.contents };
    coverFact = { src: master.src, alt: entry.cover.alt };
  }
  const facts = { title: entry.title, size: original.size, pages: entry.pages, hash: original.hash, cover: coverFact };
  return {
    id,
    slug: entry.slug,
    address: documentAddress(entry.slug),
    files: [
      { path: documentFile(entry.slug), contents: original.contents, hash: original.hash },
      { path: factsFile(entry.slug), contents: factsText(facts) },
    ],
    cover,
  };
}

// Takes `document`, as entryDocument() gives it, among the documents `post` names, which are
// published with it, with its cover's master among the post's.
export function nameDocument(post, document) {
  post.documents.set(document.slug, document);
  if (document.cover) post.masters.set(document.cover.path, document.cover.contents);
}

// A field of kind `document`: its documents' addresses, each once, in the order the post gives
// them, a list, or the one address where the field takes one at most, `{ yaml }`, with each
// document taken among the post's own; {} where it names none; or { reason }. Its source holds the
// entries' IDs, a list, or one ID alone, as a field of terms does.
export function documentFieldValue(field, value, post, run) {
  const given = value === undefined || value === null || value === '' ? [] : Array.isArray(value) ? value : [value];
  if (given.length === 0) return field.required ? { reason: say('refusal.field-required', { field: fieldValued(post.type, field.name) }) } : {};
  const ids = [...new Set(given.map(String))];
  if (field.most !== null && ids.length > field.most) return { reason: say('refusal.documents-most', { most: field.most, field: fieldValued(post.type, field.name) }) };
  const addresses = [];
  for (const id of ids) {
    const document = entryDocument(run, id);
    if (document.reason) return { reason: document.reason };
    nameDocument(post, document);
    addresses.push(document.address);
  }
  return { yaml: JSON.stringify(field.most === 1 ? addresses[0] : addresses) };
}
