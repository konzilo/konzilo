// The seam the intake reaches documents through (documents.js), from a checkout of the source
// repository. A document's original is in Git LFS, and the build's checkout leaves it as its
// pointer, which says its SHA-256 and its size, so that no build reads a document's bytes to learn
// them; the object itself, where the checkout holds it, lies in its own store of LFS objects, and
// is read only for a document a published post names, its first bytes to check that it is a PDF
// and the whole when the content folder's file is written. A checkout that holds an original's
// bytes in its place, as a developer's own folder may, gives them as they are.

import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { lfsObject } from '../format/documents.js';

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
