// What a post's field of kind `document` takes of the site: each document it names, by its entry's
// ID in the document library, published as `documents/<slug>.<type>` beside its facts while a
// published post names it, as a master is while a content file names it. The intake learns an
// original's size and hash through the seam, from its LFS pointer, and asks for its first bytes
// only for a document a published post names, and for the whole only when the file is written.

import { DOCUMENT_LIBRARY_FOLDER, documentAddress, documentFile, documentName, documentOfAddress, DOCUMENTS_FOLDER, documentTypeOf, factsFile, factsText, MOST_DOCUMENT_BYTES, originalType, PDF, readDocumentEntry } from '../format/documents.js';
import { LONGEST_SLUG } from '../format/slug.js';
import { masterFor } from './hands.js';
import { sourceEntryProblem } from './source-accounts.js';
import { fieldValued, say } from './words.js';

// A type of document as a refusal names it, its word in the reader's language.
const typeWord = (type) => ({ name: `site.document.type.${type}` });

// The document of the entry `id`, as a published post names it: { id, slug, name, address, files, cover }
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
  if (!source) return { reason: sourceEntryProblem(id, `${DOCUMENT_LIBRARY_FOLDER}/${id}.json`, null, run) ?? say('refusal.document-gone', { id }) };
  if (source.held) return { reason: source.held };
  const locales = run.site.languages.map(({ locale }) => locale);
  const entry = readDocumentEntry(source.value, locales);
  if (entry.problem === 'slug-long') return { reason: say('refusal.document-slug-long', { title: entry.titleText, count: source.value.slug.length, most: LONGEST_SLUG }) };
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
  const type = documentTypeOf(head);
  if (type === null) return { reason: say('refusal.document-kind', { title }) };
  // A corrected file keeps the type the document has been live with, since its address ends in it.
  const was = (run.ledger.documents?.[id]?.addresses ?? []).map(documentOfAddress).find((live) => live !== null && live.type !== type);
  if (was) return { reason: say('refusal.document-type', { title, was: typeWord(was.type), type: typeWord(type) }) };
  // An original's name ends in the type its bytes are, as the editor and a data source name it, since
  // what names a document by its original alone reads its type from the name (titles.js).
  if (originalType(name) !== type) return { reason: say('refusal.document-name-type', { title, name, type: typeWord(type) }) };
  let cover = null;
  let coverFact = null;
  // An image document has no cover, whatever its entry holds.
  if (entry.cover && type === PDF) {
    const master = masterFor(run, entry.cover.src, '../');
    if (master.reason) return { reason: master.reason };
    cover = { path: `media/${master.master}`, contents: master.contents };
    coverFact = { src: master.src, alt: entry.cover.alt };
  }
  const facts = { title: entry.title, type, size: original.size, pages: entry.pages, hash: original.hash, cover: coverFact };
  return {
    id,
    slug: entry.slug,
    name: documentName(entry.slug, type),
    address: documentAddress(entry.slug, type),
    files: [
      { path: documentFile(entry.slug, type), contents: original.contents, hash: original.hash },
      { path: factsFile(entry.slug), contents: factsText(facts) },
    ],
    cover,
  };
}

// Takes `document`, as entryDocument() gives it, among the documents `post` names, by its file's
// name, `<slug>.<type>`, which are published with it, with its cover's master among the post's.
export function nameDocument(post, document) {
  post.documents.set(document.name, document);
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
