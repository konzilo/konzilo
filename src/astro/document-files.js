// The site's documents on the public site (ADR 0022, ADR 0051): each the content folder holds, its
// published file `documents/<slug>.pdf` beside its facts `documents/<slug>.json`, at its address,
// `/documents/<slug>.pdf`, which comes before every rule. A build copies each into the release and
// lists it with its hash in `_documents`, for the web server, which gives it its headers and its
// ETag; Astro's dev server serves each from the content folder as it is now, with the same.

import { constants, copyFileSync, createReadStream, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DOCUMENTS_FOLDER, documentAddress, documentFile, documentHeaders, documentTag, factsFile, slugOfAddress } from '../format/documents.js';

// The list of a release's documents in the build's output, never served.
export const DOCUMENT_LIST = '_documents';

const HASH = /^[0-9a-f]{64}$/;

// The document of `slug` the content folder `folder` holds, { slug, address, file, hash, size },
// `file` its published file, or null where its file or a hash in its facts is missing.
function documentIn(folder, slug) {
  const file = join(folder, documentFile(slug));
  const found = statSync(file, { throwIfNoEntry: false });
  if (!found?.isFile()) return null;
  let hash;
  try {
    ({ hash } = JSON.parse(readFileSync(join(folder, factsFile(slug)), 'utf8')));
  } catch {
    return null;
  }
  return typeof hash === 'string' && HASH.test(hash) ? { slug, address: documentAddress(slug), file, hash, size: found.size } : null;
}

// The documents the content folder `folder` holds, by their slugs, sorted.
export function contentDocuments(folder) {
  let names;
  try {
    names = readdirSync(join(folder, DOCUMENTS_FOLDER));
  } catch {
    return [];
  }
  return names.map((name) => /^([a-z0-9_-]+)\.json$/.exec(name)?.[1]).filter(Boolean).sort().map((slug) => documentIn(folder, slug)).filter(Boolean);
}

// Copies each document of the content folder `folder` into the build's output `dir`, at the path
// of its address, and gives them as contentDocuments() does.
export function writeDocuments(dir, folder) {
  const documents = contentDocuments(folder);
  for (const { slug, file } of documents) {
    mkdirSync(join(dir, DOCUMENTS_FOLDER), { recursive: true });
    copyFileSync(file, join(dir, documentFile(slug)), constants.COPYFILE_FICLONE);
  }
  return documents;
}

// DOCUMENT_LIST's text: `<address> <SHA-256>` for each document, which the web server reads
// (releaseDocuments() in web-server.js).
export const documentList = (documents) => documents.map(({ address, hash }) => `${address} ${hash}\n`).join('');

// Whether a request's If-None-Match, `given`, holds the ETag `tag`, compared weakly, as a GET or a
// HEAD is.
function holdsTag(given, tag) {
  if (typeof given !== 'string') return false;
  return given.split(',').map((one) => one.trim()).some((one) => one === '*' || one.replace(/^W\//, '') === tag);
}

// Astro's dev server: a GET or a HEAD of a document's address below `base` gets the document of
// the content folder `folder()` gives, as it is now, with its headers, which replace any set before,
// and its ETag, or a 304 where the request has that; any other request goes on.
export function devDocuments(folder, base = '/') {
  const prefix = base.replace(/\/$/, '');
  return (request, response, next) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return next();
    const path = new URL(request.url, 'http://dev').pathname;
    if (!path.startsWith(`${prefix}/`)) return next();
    const slug = slugOfAddress(path.slice(prefix.length));
    const document = slug === null ? null : documentIn(folder(), slug);
    if (document === null) return next();
    const tag = documentTag(document.hash);
    for (const [name, value] of documentHeaders(`${slug}.pdf`)) response.setHeader(name, value);
    response.setHeader('ETag', tag);
    if (holdsTag(request.headers['if-none-match'], tag)) {
      response.removeHeader('Content-Type');
      response.statusCode = 304;
      return response.end();
    }
    response.statusCode = 200;
    response.setHeader('Content-Length', String(document.size));
    if (request.method === 'HEAD') return response.end();
    createReadStream(document.file).on('error', (error) => response.destroy(error)).pipe(response);
    return undefined;
  };
}
