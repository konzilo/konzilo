// A checkout of the source repository, as the build and the live preview make it and the intake
// reads its originals from: the Git and Git LFS commands each runs, kept apart from the
// intake's own reading of the source's text (intake/document-originals.js), which runs none.
//
// A document's original is in Git LFS, and what Git holds of it is its pointer, which says its
// SHA-256 and its size, so that no build reads a document's bytes to learn them; the object
// itself, where the checkout holds it, lies in its own store of LFS objects, and is read only for a
// document a published post names, its first bytes to check that it is a PDF and the whole when the
// content folder's file is written. A folder with no Git repository, as a developer's own may be,
// gives an original as its file there is, a pointer or its bytes.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { DOCUMENTS_FOLDER } from './format/documents.js';
import { lfsObject } from './format/lfs.js';
import { MEDIA_FOLDER } from './format/masters.js';
import { MOST_BYTES } from './format/originals.js';
import { walk } from './intake/content-folder.js';

const HEAD = 1024;

function firstBytes(file, most = HEAD + 1) {
  const handle = openSync(file, 'r');
  try {
    const bytes = Buffer.alloc(most);
    return bytes.subarray(0, readSync(handle, bytes, 0, bytes.length, 0));
  } finally {
    closeSync(handle);
  }
}

// An image's original whole, or, of a file larger than one may be, as much as tells that it is, so that a
// file of any size, which anyone with the repository can push, takes no more memory than the largest original.
const originalImage = (file) => (statSync(file).size > MOST_BYTES ? firstBytes(file, MOST_BYTES + 1) : readFileSync(file));

// The images' originals of a checkout, each { path, contents() }, as imagesFrom() takes them.
export const imageOriginalsIn = (checkout) => walk(join(checkout, MEDIA_FOLDER)).map((path) => ({ path: relative(checkout, path), contents: () => originalImage(path) }));

// Git run in `checkout`, in the C locale, so that what it says is read the same everywhere: {
// status, stdout, stderr }. Throws where Git cannot be run at all.
function gitRun(checkout, args) {
  const ran = spawnSync('git', args, { cwd: checkout, env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 1024 * 1024 * 64 });
  if (ran.error) throw ran.error;
  return ran;
}

// What Git gives in `checkout`, which throws where it fails.
function gitIn(checkout, ...args) {
  const ran = gitRun(checkout, args);
  if (ran.status !== 0) throw new Error(`git ${args.join(' ')} failed in ${checkout}: ${ran.stderr.toString('utf8').trim()}`);
  return ran.stdout;
}

// What Git holds of the checkout's originals at its HEAD, { blobs, store }: `blobs`, each original's
// blob, { oid, size }, by its path; `store`, the folder of its LFS objects. Or null for a folder in
// no Git repository, or in one of which it is not the top. Any other failure of Git throws, so that
// a checkout is never read as a folder of files.
function gitOriginals(checkout) {
  const asked = gitRun(checkout, ['rev-parse', '--show-toplevel']);
  if (asked.status !== 0) {
    if (/not a git repository/i.test(asked.stderr.toString('utf8'))) return null;
    throw new Error(`git rev-parse failed in ${checkout}: ${asked.stderr.toString('utf8').trim()}`);
  }
  if (realpathSync(asked.stdout.toString('utf8').trim()) !== realpathSync(checkout)) return null;
  const store = join(resolve(checkout, gitIn(checkout, 'rev-parse', '--git-common-dir').toString('utf8').trim()), 'lfs', 'objects');
  // A repository with no commit yet holds no original.
  const born = gitRun(checkout, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']).status === 0;
  const listed = born ? gitIn(checkout, 'ls-tree', '-r', '-l', '-z', 'HEAD', '--', `${DOCUMENTS_FOLDER}/`).toString('utf8') : '';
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
// read to learn its hash; in a folder in no Git repository, its file there. Each path is read once.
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

// Brings a checkout, by `git(...args)` run in it, to what origin's main holds, `options` the fetch's
// own, with each document's original left as its LFS pointer. The branch is named whole, and no tag
// comes with it, since Git reads a tag before a branch of the same name.
export async function checkOutLeavingDocuments(git, options = []) {
  await git('config', 'lfs.fetchexclude', `${DOCUMENTS_FOLDER}/**`);
  await git('fetch', '--quiet', '--no-tags', ...options, 'origin', 'refs/heads/main');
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
