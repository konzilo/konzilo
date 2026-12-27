// A document (ADR 0022, ADR 0063, ADR 0081): an original in the source repository's `documents/`, in
// Git LFS, which an entry of the document library names, a PDF, a JPEG, a PNG or a WebP, published as
// `documents/<slug>.<type>` in the content folder, with its facts in `documents/<slug>.json`, while a
// published post names it. What
// the intake, the editor and the build all read of one, which reads bytes and values and nothing
// else, so that each can have it.

import { filled, isObject } from '../checks.js';
import { hashDigits, MEDIA_FOLDER, mediaOriginal, stemOf } from './masters.js';
import { isPdf, kindOf } from './originals.js';
import { LONGEST_SLUG } from './slug.js';

// Where the source repository keeps the document library, which no type or taxonomy may take.
export const DOCUMENT_LIBRARY_FOLDER = 'document-library';

// Where the source repository keeps a document's original, and the content folder its published file
// and its facts.
export const DOCUMENTS_FOLDER = 'documents';

// The folders of the source repository that hold originals, an image's and a document's, each in Git
// LFS, which reach the intake through a seam alone and name nothing.
export const ORIGINAL_FOLDERS = Object.freeze([MEDIA_FOLDER, DOCUMENTS_FOLDER]);

// The type of a field of the site's own that names documents.
export const DOCUMENT = 'document';

// The collection of a site's content collections that holds the documents' facts, which a site
// has when a type of it names documents.
export const DOCUMENTS_COLLECTION = DOCUMENTS_FOLDER;

// Whether a field of any of `types`, a checked site description's, names documents.
export const namesDocuments = (types) => Object.values(types).some((type) => type.fields.some((field) => field.kind === DOCUMENT));

// The largest document the site takes, 100 MB, in thousands, as every size the site writes is
// counted (documentSizeText()).
export const MOST_DOCUMENT_BYTES = 100_000_000;

// The types of document the site takes, by their words in the facts file, each with the media type
// it is served as. A document's address, its published file and its original's name end in its word.
const MEDIA_TYPES = Object.freeze({ pdf: 'application/pdf', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' });
export const DOCUMENT_TYPES = Object.freeze(Object.keys(MEDIA_TYPES));
export const PDF = 'pdf';

// Whether `type` is a type of document the site takes, by its word.
export const isDocumentType = (type) => Object.hasOwn(MEDIA_TYPES, type);

// The type of document `bytes` are by their first bytes, whatever a name says, its word, or null for
// a file of no type the site takes as a document.
export function documentTypeOf(bytes) {
  if (isPdf(bytes)) return PDF;
  const kind = kindOf(bytes);
  return isDocumentType(kind) ? kind : null;
}

// A document's slug, as an entry of the document library gives it and its address and its files in
// the content folder name it.
export const DOCUMENT_SLUG = /^[a-z0-9_-]+$/;

// A document's file name, by its slug and its type, as its address, its published file and its
// headers name it: `<slug>.<type>`.
export const documentName = (slug, type) => `${slug}.${type}`;

// The address a document is published at, which stays when its file is corrected, since a corrected
// file keeps its type.
export const documentAddress = (slug, type) => `/${DOCUMENTS_FOLDER}/${documentName(slug, type)}`;

// The headers every type of document has alike, its file named `name`.
const sharedHeaders = (name) => [
  ['X-Content-Type-Options', 'nosniff'],
  ['Content-Security-Policy', 'sandbox'],
  ['Content-Disposition', `inline; filename="${name}"`],
  ['Cache-Control', 'public, no-cache'],
];

// The type a file's name ends in, its word as the name has it, or null.
const typeOfName = (name) => /\.([a-z]+)$/.exec(String(name))?.[1] ?? null;

// The headers a document is served with, its file named `name`, `<slug>.<type>`, wherever it is
// served: its media type by its name's type alone, never sniffed as another; under a policy of its
// own, a bare sandbox, so that script in a PDF never runs in the site's origin; shown in the browser's
// tab, saved by its own name; and asked again of the server each time a cache would show it, so that
// a correction is never missed (ADR 0051). With them goes its ETag, documentTag(). A name that ends
// in no type the site takes is a caller's mistake, and throws.
export function documentHeaders(name) {
  const type = typeOfName(name);
  if (!isDocumentType(type)) throw new Error(`no document's name: ${name}; a document is named <slug>.<type>, its type one of ${DOCUMENT_TYPES.join(', ')}`);
  return [['Content-Type', MEDIA_TYPES[type]], ...sharedHeaders(name)];
}

// A document's ETag, strong, from its original's SHA-256, so that a correction changes it.
export const documentTag = (hash) => `"${hash}"`;

// Where `_headers` names the file below the section's path, as static hosts read it.
export const SPLAT = ':splat';

// The documents' sections of a release's `_headers` (security-headers.js): every document's headers
// but its type, its file named as its address names it; and each type's own, its `Content-Type`
// alone, for the files whose names end in it, which a host adds to the first.
export const DOCUMENT_HEADERS = Object.freeze({ path: `/${DOCUMENTS_FOLDER}/*`, headers: sharedHeaders(SPLAT) });
export const documentTypeHeaders = (type) => Object.freeze({ path: `/${DOCUMENTS_FOLDER}/*.${type}`, headers: [['Content-Type', MEDIA_TYPES[type]]] });

// The content folder's files of a document: its published file and its facts.
export const documentFile = (slug, type) => `${DOCUMENTS_FOLDER}/${documentName(slug, type)}`;
export const factsFile = (slug) => `${DOCUMENTS_FOLDER}/${slug}.json`;

// The document a file's name names, `<slug>.<type>`, as the ledger lists it: { slug, type, name },
// or null.
export function documentOfName(name) {
  const [, slug, type] = /^([^/]*)\.([a-z]+)$/.exec(typeof name === 'string' ? name : '') ?? [];
  return slug !== undefined && DOCUMENT_SLUG.test(slug) && isDocumentType(type) ? { slug, type, name } : null;
}

// The document an address names, `/documents/<slug>.<type>` or as a content file names it,
// `documents/<slug>.<type>` or `../documents/<slug>.<type>`: { slug, type, name }, or null.
export function documentOfAddress(address) {
  if (typeof address !== 'string') return null;
  const [folder, name] = /^(?:\/|(?:\.\.\/)*)([^/]*)\/([^/]*)$/.exec(address)?.slice(1) ?? [];
  return folder === DOCUMENTS_FOLDER ? documentOfName(name) : null;
}

// The name an original uploaded as `name`, its `bytes` a document by their first bytes, is given:
// `<stem>-<ten hex digits>.<type>`, the digits of its SHA-256 (hashDigits), so that the same file
// uploaded twice is one original; or null for bytes of no type the site takes as a document.
// `digest`: SHA-256 as Web Crypto gives it, which the editor and Node both have.
export async function documentOriginalName(name, bytes, digest = (given) => globalThis.crypto.subtle.digest('SHA-256', given)) {
  const type = documentTypeOf(bytes);
  if (type === null) return null;
  const hex = [...new Uint8Array(await digest(bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${stemOf(name)}-${hashDigits(hex)}.${type}`;
}

// The type an original's name ends in, by its word, or null.
export const originalType = (name) => {
  const type = typeOfName(name);
  return isDocumentType(type) ? type : null;
};

// An original's name below `documents/` from the address an entry gives it by, `/documents/<name>`,
// or null.
function originalName(address) {
  if (typeof address !== 'string') return null;
  const match = /^\/documents\/([^/?#]+)$/.exec(address.trim());
  if (!match) return null;
  try {
    return decodeURI(match[1]);
  } catch {
    return null;
  }
}

// What an entry of the document library, `value` as JSON holds it, gives its originals by in its
// `file`: { names, locales }, `names` each original's name below `documents/`, or null for an address
// no original has, in the entry's order, and `locales` the locales it gives them by, or null where it
// gives one for every language; or null where it gives none.
function entryFiles(value) {
  const given = isObject(value) ? value.file : undefined;
  if (typeof given === 'string') return { names: [originalName(given)], locales: null };
  if (isObject(given)) return { names: Object.values(given).map(originalName), locales: Object.keys(given) };
  return null;
}

// The originals an entry of the document library, `value` as JSON holds it, names, each its name
// below `documents/`, once each, in the entry's order: each its `file` gives, one for every language
// or one by locale, whatever else the entry holds or lacks, and none of an address no original has.
export function entryOriginals(value) {
  return [...new Set((entryFiles(value)?.names ?? []).filter((name) => name !== null))];
}

// The slug an entry of the document library, `value` as JSON holds it, gives, or null where it gives
// none a document can have.
export const entrySlug = (value) => (isObject(value) && typeof value.slug === 'string' && DOCUMENT_SLUG.test(value.slug) ? value.slug : null);

// The source files an entry of the document library names, as paths in the source, once each, in
// the entry's order: each original its `file` gives, below `documents/`, one for every language or
// one by locale, then its cover's original, below `media/`; whatever else the entry holds or lacks,
// as an old revision of it may. What a deletion takes with it, a restore brings back and a purge
// takes from the history (ADR 0077, ADR 0078).
export function documentEntryFiles(value) {
  if (!isObject(value)) return [];
  const originals = entryOriginals(value).map((name) => `${DOCUMENTS_FOLDER}/${name}`);
  const cover = isObject(value.cover) ? mediaOriginal(value.cover.src) : null;
  return [...new Set([...originals, ...(cover === null ? [] : [cover])])];
}

// An entry's title, `given` once for every language or by locale, each of `locales`, the site's, as
// its form writes it: { value, text }, `value` a text, on a site in one language its own language's,
// else by locale in the site's order, and `text` the title in the first of `locales` it has one in,
// the site's main language first; or null where it is not as the form writes it.
export function entryTitle(given, locales) {
  if (filled(given)) return { value: given.trim(), text: given.trim() };
  if (!isObject(given) || Object.keys(given).length === 0) return null;
  if (!Object.entries(given).every(([locale, value]) => locales.includes(locale) && filled(value))) return null;
  const text = given[locales.find((locale) => Object.hasOwn(given, locale))].trim();
  if (locales.length === 1) return { value: text, text };
  return { value: Object.fromEntries(locales.filter((locale) => Object.hasOwn(given, locale)).map((locale) => [locale, given[locale].trim()])), text };
}

// An entry of the document library, `document-library/<ID>.json`, as its form writes it, read for a
// site whose languages' locales are `locales`: { title, titleText, slug, originals, pages, cover },
// `title` a text, or by locale on a site in several languages, and `titleText` the one text of it
// entryTitle() gives; `originals`, each original's name below
// `documents/` its `file` gives, once each, one for every language or one by locale; `pages`, a
// whole number, or null where it gives none; and `cover`, { src, alt, own }, or null. Or { problem },
// the key that is not as the form writes it, or `slug-long`, with the `titleText`, where its slug is longer than a slug may be.
export function readDocumentEntry(value, locales) {
  if (!isObject(value)) return { problem: 'entry' };
  const title = entryTitle(value.title, locales);
  if (title === null) return { problem: 'title' };
  if (entrySlug(value) === null) return { problem: 'slug' };
  if (value.slug.length > LONGEST_SLUG) return { problem: 'slug-long', titleText: title.text };
  const files = entryFiles(value);
  const byLocales = files?.locales === null || (files?.locales.length > 0 && files.locales.every((locale) => locales.includes(locale)));
  if (!byLocales || files.names.includes(null)) return { problem: 'file' };
  const pages = value.pages ?? null;
  if (pages !== null && !(Number.isSafeInteger(pages) && pages > 0)) return { problem: 'pages' };
  const cover = value.cover ?? null;
  if (cover !== null && !(isObject(cover) && filled(cover.src) && (cover.alt === undefined || typeof cover.alt === 'string') && (cover.own === undefined || typeof cover.own === 'boolean'))) return { problem: 'cover' };
  return {
    title: title.value,
    titleText: title.text,
    slug: value.slug,
    originals: [...new Set(files.names)],
    pages,
    cover: cover === null ? null : { src: cover.src.trim(), alt: (cover.alt ?? '').trim(), own: cover.own === true },
  };
}

// A document's facts file, `documents/<slug>.json`: its title, its type, its size in bytes, its
// pages, its original's SHA-256, and its cover, a master and its alt text, or null. An image
// document has neither pages nor a cover.
export const factsText = ({ title, type, size, pages, hash, cover }) => `${JSON.stringify({ title, type, size, pages: type === PDF ? pages : null, hash, cover: type === PDF ? cover : null }, null, 2)}\n`;

// A document's SHA-256, its original's, as its facts file and a release's list of its documents
// write it.
export const DOCUMENT_HASH = /^[0-9a-f]{64}$/;

// A document's facts file, its text or bytes, read as factsText() writes it: { title, type, size,
// pages, hash, cover }, or null for one that is not, without a type the site takes, a size in
// whole bytes, or a hash. What reads the facts file raw reads it here; a site's templates read it
// through its content collection, whose schema holds the same (collections.js).
export function readFacts(text) {
  let facts;
  try {
    facts = JSON.parse(String(text));
  } catch {
    return null;
  }
  if (!isObject(facts) || !isDocumentType(facts.type) || !(Number.isSafeInteger(facts.size) && facts.size >= 0) || typeof facts.hash !== 'string' || !DOCUMENT_HASH.test(facts.hash)) return null;
  return { title: facts.title, type: facts.type, size: facts.size, pages: facts.pages ?? null, hash: facts.hash, cover: facts.cover ?? null };
}

// The units a document's size is said in, each a thousand of the one before, as a download's size
// is given.
const SIZE_UNITS = ['B', 'kB', 'MB', 'GB'];

// A document's size in bytes as a visitor reads it in `locale`, the site's language's locale or a
// language tag (`sv_SE`, `sv-SE`): in the largest unit it makes one of, with one decimal below ten
// of them and none from there, in the language's decimal mark, and a no-break space before the
// unit, `2.4 MB`, `2,4 MB`. Templates and the body's links to documents both say it so.
export function documentSizeText(bytes, locale) {
  const tag = typeof locale === 'string' ? locale.replace(/_/g, '-') : undefined;
  let unit = 0;
  let value = bytes;
  while (value >= 1000 && unit < SIZE_UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  // What rounds up to a thousand of one unit is one of the next.
  if (Number(value.toFixed(digits)) >= 1000 && unit < SIZE_UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const number = new Intl.NumberFormat(tag, { maximumFractionDigits: unit === 0 || value >= 10 ? 0 : 1, useGrouping: false }).format(value);
  return `${number} ${SIZE_UNITS[unit]}`;
}
