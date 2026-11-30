// The seam the intake reaches documents through (documents.js), from a checkout of the source
// repository. A document's original is in Git LFS, and the build's checkout leaves it as its
// pointer, which says its SHA-256 and its size, so that no build reads a document's bytes to learn
// them; the object itself, where the checkout holds it, lies in its own store of LFS objects, and
// is read only for a document a published post names, its first bytes to check that it is a PDF
// and the whole when the content folder's file is written. A checkout that holds an original's
// bytes in its place, as a developer's own folder may, gives them as they are.

import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DOCUMENT_LIBRARY_FOLDER, DOCUMENTS_FOLDER, lfsObject } from '../format/documents.js';
import { MEDIA_FOLDER } from '../format/masters.js';
import { walk } from './content-folder.js';

const HEAD = 1024;

function firstBytes(file) {
  const handle = openSync(file, 'r');
  try {
    const bytes = Buffer.alloc(HEAD + 1);
    return bytes.subarray(0, readSync(handle, bytes, 0, bytes.length, 0));
  } finally {
    closeSync(handle);
  }
}

// What an original at `path` below the checkout is: { hash, size, head(), contents() }, `head()`
// its first bytes and `contents()` the whole, each null where the checkout holds its pointer and not
// the object; or null where there is none. Each path is read once.
export function documentsIn(checkout) {
  const known = new Map();
  const read = (path) => {
    const file = join(checkout, path);
    if (!existsSync(file)) return null;
    const pointer = lfsObject(firstBytes(file));
    if (pointer) {
      const object = join(checkout, '.git', 'lfs', 'objects', pointer.oid.slice(0, 2), pointer.oid.slice(2, 4), pointer.oid);
      const held = existsSync(object);
      return { hash: pointer.oid, size: pointer.size, head: () => (held ? firstBytes(object).subarray(0, HEAD) : null), contents: () => (held ? readFileSync(object) : null) };
    }
    const bytes = readFileSync(file);
    return { hash: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, head: () => bytes.subarray(0, HEAD), contents: () => readFileSync(file) };
  };
  return (path) => {
    if (!known.has(path)) known.set(path, read(path));
    return known.get(path);
  };
}

// The originals, by their paths in the checkout, of the documents some source file names: of each
// entry of the document library whose ID another file holds, as a post that names the document
// does, each file it gives. Found in the text, as namedOriginals() finds an image, so that a
// document a draft names is among them, which a live preview shows, and one nothing names is not,
// as most of a large library is: the build fetches the LFS objects of these alone. `more`: texts
// beside the checkout's own, such as the drafts a live preview shows, whose documents count too.
export function namedDocumentOriginals(checkout, more = []) {
  const paths = walk(checkout).map((path) => relative(checkout, path));
  const inFolder = (path, folder) => path.startsWith(`${folder}/`);
  const text = paths
    .filter((path) => ![MEDIA_FOLDER, DOCUMENTS_FOLDER, DOCUMENT_LIBRARY_FOLDER].some((folder) => inFolder(path, folder)))
    .map((path) => readFileSync(join(checkout, path), 'utf8'))
    .concat(more)
    .join('\n');
  const named = new Set();
  for (const path of paths.filter((one) => inFolder(one, DOCUMENT_LIBRARY_FOLDER) && one.endsWith('.json'))) {
    if (!text.includes(path.slice(DOCUMENT_LIBRARY_FOLDER.length + 1, -'.json'.length))) continue;
    let entry;
    try {
      entry = JSON.parse(readFileSync(join(checkout, path), 'utf8'));
    } catch {
      continue;
    }
    const files = typeof entry?.file === 'string' ? [entry.file] : entry?.file !== null && typeof entry?.file === 'object' ? Object.values(entry.file) : [];
    for (const file of files) {
      const name = typeof file === 'string' ? /^\/documents\/([^/?#,]+)$/.exec(file.trim())?.[1] : undefined;
      if (name === undefined) continue;
      try {
        named.add(`${DOCUMENTS_FOLDER}/${decodeURI(name)}`);
      } catch {
        // An address no original has is one the intake refuses.
      }
    }
  }
  return [...named].sort();
}
