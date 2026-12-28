// Git LFS as a repository holds a large file (ADR 0026): in Git's history a pointer, a small text
// that names the object by its SHA-256 and its size, and the object itself in a store of its own.
// What reads a pointer reads it here.

import { join } from 'node:path';

// The most bytes a pointer has: what is larger is none.
export const MOST_POINTER = 1024;

// Where the store of LFS objects in the folder `store`, as Git LFS lays one out, holds the object `oid`.
export const objectIn = (store, oid) => join(store, oid.slice(0, 2), oid.slice(2, 4), oid);

// The LFS object a Git LFS pointer names, { oid, size }, `oid` its SHA-256, or null for what is
// no pointer. A pointer is a small text file, so what is larger is none.
export function lfsObject(bytes) {
  if (bytes.length > MOST_POINTER) return null;
  const text = Buffer.from(bytes).toString('utf8');
  if (!text.startsWith('version https://git-lfs')) return null;
  const oid = /^oid sha256:([0-9a-f]{64})$/m.exec(text)?.[1];
  const size = /^size (\d+)$/m.exec(text)?.[1];
  return oid && size ? { oid, size: Number(size) } : null;
}
