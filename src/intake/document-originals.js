// The seam the intake reaches documents through (documents.js), from a checkout of the source
// repository. A document's original is in Git LFS, and what Git holds of it is its pointer, which
// says its SHA-256 and its size, so that no build reads a document's bytes to learn them; the object
// itself, where the checkout holds it, lies in its own store of LFS objects, and is read only for a
// document a published post names, its first bytes to check that it is a PDF and the whole when the
// content folder's file is written. A folder with no Git, as a developer's own may be, gives an
// original as its file there is, a pointer or its bytes.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DOCUMENT_LIBRARY_FOLDER, DOCUMENTS_FOLDER, entryOriginals } from '../format/documents.js';
import { lfsObject } from '../format/lfs.js';
import { IMAGE_LIBRARY_FOLDER, MEDIA_FOLDER } from '../format/masters.js';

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

const gitIn = (checkout, ...args) => execFileSync('git', args, { cwd: checkout, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1024 * 1024 * 64 });

// What Git holds of the checkout's originals at its HEAD, { blobs, store }: `blobs`, each original's
// blob, { oid, size }, by its path; `store`, the folder of its LFS objects. Or null for a folder
// that is no checkout of its own.
function gitOriginals(checkout) {
  let top;
  try {
    top = gitIn(checkout, 'rev-parse', '--show-toplevel').toString('utf8').trim();
  } catch {
    return null;
  }
  if (realpathSync(top) !== realpathSync(checkout)) return null;
  const store = join(resolve(checkout, gitIn(checkout, 'rev-parse', '--git-common-dir').toString('utf8').trim()), 'lfs', 'objects');
  let listed = '';
  try {
    listed = gitIn(checkout, 'ls-tree', '-r', '-l', '-z', 'HEAD', '--', `${DOCUMENTS_FOLDER}/`).toString('utf8');
  } catch {
    // No commit yet, and so no original.
  }
  const blobs = new Map(listed.split('\0').filter(Boolean).map((line) => {
    const [about, path] = line.split('\t');
    const [, type, oid, size] = about.trim().split(/\s+/);
    return [path, type === 'blob' ? { oid, size: Number(size) } : null];
  }).filter(([, blob]) => blob !== null));
  return { blobs, store };
}

// An original by its LFS pointer, its object looked for in `store`.
function stored(pointer, store) {
  const object = join(store, pointer.oid.slice(0, 2), pointer.oid.slice(2, 4), pointer.oid);
  const held = existsSync(object);
  return { hash: pointer.oid, size: pointer.size, held, head: () => (held ? firstBytes(object).subarray(0, HEAD) : null), contents: () => (held ? readFileSync(object) : null) };
}

// What an original at `path` below the checkout is: { hash, size, held, head(), contents() },
// `held` whether the checkout holds its object, and `head()` its first bytes and `contents()` the
// whole, each null where it does not; { plain: true } for one that Git holds as its bytes, not in Git
// LFS, which is never read to learn them; or null where there is none. In a checkout, what Git holds
// at its HEAD, whatever the working tree holds, so that a file smudged to its bytes there is never
// read to learn its hash; in a folder with no Git, its file there. Each path is read once.
export function documentsIn(checkout) {
  const git = gitOriginals(checkout);
  const fromGit = (path) => {
    const blob = git.blobs.get(path);
    if (!blob) return null;
    const pointer = blob.size > HEAD ? null : lfsObject(gitIn(checkout, 'cat-file', 'blob', blob.oid));
    return pointer ? stored(pointer, git.store) : { plain: true };
  };
  const fromFolder = (path) => {
    const file = join(checkout, path);
    if (!existsSync(file)) return null;
    const pointer = lfsObject(firstBytes(file));
    if (pointer) return stored(pointer, join(checkout, '.git', 'lfs', 'objects'));
    const bytes = readFileSync(file);
    return { hash: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, held: true, head: () => bytes.subarray(0, HEAD), contents: () => readFileSync(file) };
  };
  const known = new Map();
  return (path) => {
    if (!known.has(path)) known.set(path, git ? fromGit(path) : fromFolder(path));
    return known.get(path);
  };
}

const asText = ({ contents }) => (typeof contents === 'string' ? contents : Buffer.from(contents).toString('utf8'));
const inFolder = (path, folder) => path.startsWith(`${folder}/`);

// The entries of the document library among `files`, each { path, contents }, whose ID another of
// them holds, as a post that names the document does. Found in the text, so that what a draft names
// counts, which a live preview shows, and an entry nothing names does not, as most of a large
// library is; a library's own entries and the originals name none.
export function namedEntries(files) {
  const text = files
    .filter(({ path }) => ![MEDIA_FOLDER, DOCUMENTS_FOLDER, IMAGE_LIBRARY_FOLDER, DOCUMENT_LIBRARY_FOLDER].some((folder) => inFolder(path, folder)))
    .map(asText)
    .join('\n');
  return files.filter(({ path }) => inFolder(path, DOCUMENT_LIBRARY_FOLDER) && path.endsWith('.json') && text.includes(path.slice(DOCUMENT_LIBRARY_FOLDER.length + 1, -'.json'.length)));
}

// The originals, by their paths in the source, of the documents some file among `files`, each {
// path, contents }, names: each original of each entry namedEntries() finds, sorted. The build
// fetches the LFS objects of these alone.
export function namedDocumentOriginals(files) {
  const named = namedEntries(files).flatMap((entry) => {
    try {
      return entryOriginals(JSON.parse(asText(entry)));
    } catch {
      return [];
    }
  });
  return [...new Set(named.map((name) => `${DOCUMENTS_FOLDER}/${name}`))].sort();
}

// Brings a checkout, by `git(...args)` run in it, to what origin's main holds, `options` the fetch's
// own, with each document's original left as its LFS pointer.
export async function checkOutLeavingDocuments(git, options = []) {
  await git('config', 'lfs.fetchexclude', `${DOCUMENTS_FOLDER}/**`);
  await git('fetch', '--quiet', ...options, 'origin', 'main');
  await git('reset', '--quiet', '--hard', 'FETCH_HEAD');
}

// Fetches the LFS objects of the originals at `paths` into the checkout's own store, by
// `git(...args)` run in it, and none other. Git LFS takes the paths as a list with commas between,
// so that a path with a comma in it cannot be named, and its post is refused as one whose original
// could not be fetched.
export async function fetchDocuments(git, paths) {
  const named = paths.filter((path) => !path.includes(','));
  if (named.length > 0) await git('lfs', 'fetch', `--include=${named.join(',')}`, '--exclude=', 'origin');
}
