// The site's documents on the public site (ADR 0022, ADR 0051): each the content folder holds, its
// published file `documents/<slug>.<type>` beside its facts `documents/<slug>.json`, which name its
// type, at its address, `/documents/<slug>.<type>`, which comes before every rule. A build copies each into the release and
// lists it with its hash in `_documents`, for the web server, which gives it its headers and its
// ETag; Astro's dev server serves each from the content folder as it is now, with the same. Each
// reads a document's facts by factsIn(), as a body's link to it does (document-links.js).

import { closeSync, constants, copyFileSync, createReadStream, fstatSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DOCUMENT_SLUG, DOCUMENTS_FOLDER, documentAddress, documentFile, documentHeaders, documentOfAddress, documentTag, factsFile, readFacts } from '../format/documents.js';

// The list of a release's documents in the build's output, never served.
export const DOCUMENT_LIST = '_documents';

// The facts of the document of `slug` in the content folder `folder`, as readFacts() gives them,
// or null where it has none. Read anew each time, so that the dev server and the live preview
// have a corrected file's.
export function factsIn(folder, slug) {
  try {
    return readFacts(readFileSync(join(folder, factsFile(slug))));
  } catch {
    return null;
  }
}

// The document of `slug` the content folder `folder` holds, { slug, type, address, file, hash, size },
// `file` its published file, of the type its facts name, or null where its file or its facts are
// missing.
function contentDocument(folder, slug) {
  const facts = factsIn(folder, slug);
  if (facts === null) return null;
  const file = join(folder, documentFile(slug, facts.type));
  const found = statSync(file, { throwIfNoEntry: false });
  if (!found?.isFile()) return null;
  return { slug, type: facts.type, address: documentAddress(slug, facts.type), file, hash: facts.hash, size: found.size };
}

// The documents the content folder `folder` holds, by their slugs, sorted.
export function contentDocuments(folder) {
  let names;
  try {
    names = readdirSync(join(folder, DOCUMENTS_FOLDER));
  } catch {
    return [];
  }
  return names.filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -'.json'.length)).filter((slug) => DOCUMENT_SLUG.test(slug)).sort().map((slug) => contentDocument(folder, slug)).filter(Boolean);
}

// Puts each document of the content folder `folder` into the build's output `dir`, at the path
// of its address, and gives them as contentDocuments() does: a hard link to the content folder's
// file, so that a build costs no copy of a large report, or a copy, as clonable as it can be,
// where a link cannot reach, on another file system. Nothing writes to a file of the output.
export function writeDocuments(dir, folder) {
  const documents = contentDocuments(folder);
  for (const { slug, type, file } of documents) {
    mkdirSync(join(dir, DOCUMENTS_FOLDER), { recursive: true });
    const to = join(dir, documentFile(slug, type));
    rmSync(to, { force: true });
    try {
      linkSync(file, to);
    } catch {
      copyFileSync(file, to, constants.COPYFILE_FICLONE);
    }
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

// The document of `slug` and `type` the content folder `folder` holds, opened: { fd, size, hash },
// its size the opened file's, or null where its file or its facts are missing, or its facts name
// another type. The file is opened before anything is said of it, so that one put in its place
// after (content-folder.js) changes nothing of what is sent.
function openedDocument(folder, { slug, type }) {
  let fd;
  try {
    fd = openSync(join(folder, documentFile(slug, type)), 'r');
  } catch {
    return null;
  }
  const found = fstatSync(fd);
  const facts = found.isFile() ? factsIn(folder, slug) : null;
  if (facts === null || facts.type !== type) {
    closeSync(fd);
    return null;
  }
  return { fd, size: found.size, hash: facts.hash };
}

// Astro's dev server: a GET or a HEAD of a document's address below `base` gets the document of
// the content folder `folder()` gives, as it is now, with its headers, which replace any set before,
// and its ETag, or a 304 where the request has that; any other request goes on. The body is the file
// opened before its length is said, whole, whatever is written to the folder meanwhile.
export function devDocuments(folder, base = '/') {
  const prefix = base.replace(/\/$/, '');
  return (request, response, next) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return next();
    const path = new URL(request.url, 'http://dev').pathname;
    if (!path.startsWith(`${prefix}/`)) return next();
    const named = documentOfAddress(path.slice(prefix.length));
    const document = named === null ? null : openedDocument(folder(), named);
    if (document === null) return next();
    const tag = documentTag(document.hash);
    for (const [name, value] of documentHeaders(named.name)) response.setHeader(name, value);
    response.setHeader('ETag', tag);
    if (holdsTag(request.headers['if-none-match'], tag)) {
      closeSync(document.fd);
      response.removeHeader('Content-Type');
      response.statusCode = 304;
      return response.end();
    }
    response.statusCode = 200;
    response.setHeader('Content-Length', String(document.size));
    if (request.method === 'HEAD') {
      closeSync(document.fd);
      return response.end();
    }
    const stream = createReadStream(null, { fd: document.fd });
    stream.on('error', (error) => response.destroy(error));
    response.on('close', () => stream.destroy());
    stream.pipe(response);
    return undefined;
  };
}
