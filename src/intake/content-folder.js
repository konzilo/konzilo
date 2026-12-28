// What a run of the intake means for the content folder: the files it writes, and what
// the site owns there that no longer stays. The command and the live preview both write
// through this, so that a file that has not changed keeps its bytes and its time.

import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { DESIGN_FOLDER, DESIGN_PATH } from '../design/files.js';
import { DATASETS_FOLDER } from '../format/datasets.js';
import { documentOfAddress, DOCUMENTS_FOLDER, factsFile, ORIGINAL_FOLDERS, readFacts } from '../format/documents.js';
import { lfsObject, MOST_POINTER, objectIn } from '../format/lfs.js';
import { masterName, masterStem, MEDIA_FOLDER } from '../format/masters.js';
import { MOST_JSON } from '../format/reading-limits.js';
import { startPageFiles } from '../format/start-page.js';

export const walk = (folder) => (existsSync(folder) ? readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
  if (entry.name.startsWith('.')) return [];
  const path = join(folder, entry.name);
  return entry.isDirectory() ? walk(path) : entry.isFile() ? [path] : [];
}) : []);

// The first bytes of a file, `most` at the most.
export function firstBytes(file, most) {
  const handle = openSync(file, 'r');
  try {
    const bytes = Buffer.alloc(most);
    let read = 0;
    for (let more = 1; more > 0 && read < most; read += more) more = readSync(handle, bytes, read, most - read, read);
    return bytes.subarray(0, read);
  } finally {
    closeSync(handle);
  }
}

// The file that holds what was saved at `path` in a checkout of the source repository: the one there,
// or, where that is a Git LFS pointer, the object it names, where the checkout's own store holds it.
// Any file may be a pointer, not an original alone, since Forgejo keeps in Git LFS whatever the
// source's `.gitattributes` say, and whoever may push writes those.
export function savedFile(checkout, path) {
  const file = join(checkout, path);
  const pointer = statSync(file).size > MOST_POINTER ? null : lfsObject(readFileSync(file));
  const object = pointer && objectIn(join(checkout, '.git', 'lfs', 'objects'), pointer.oid);
  return object && existsSync(object) ? object : file;
}

// The most bytes of a file that are read as text: enough that it is told as longer than any file of the
// source may be, by every rule for one, a character taking three bytes at the most for each it counts as.
const MOST_READ = 3 * MOST_JSON + 1024;

// The text saved at `path` in a checkout, { contents }, or, of a file larger than any the site reads,
// which may be longer than a text can be at all, its beginning, { contents, size }, `size` the bytes
// the whole takes.
export function savedText(checkout, path) {
  const file = savedFile(checkout, path);
  const { size } = statSync(file);
  return size > MOST_READ ? { contents: new StringDecoder('utf8').write(firstBytes(file, MOST_READ)), size } : { contents: readFileSync(file, 'utf8') };
}

// The source files of a checkout of the source repository, each { path, contents }, its text, as
// savedText() gives it: all but the originals, an image's or a document's, and the site's design,
// which reach the intake through a seam alone.
export const sourceFilesIn = (checkout) => walk(checkout)
  .map((path) => relative(checkout, path))
  .filter((path) => ![...ORIGINAL_FOLDERS, DESIGN_FOLDER].some((folder) => path.startsWith(`${folder}/`)))
  .map((path) => ({ path, ...savedText(checkout, path) }));

// The files of the site's design a content folder holds, by their paths in it.
const designPaths = (content) => walk(join(content, DESIGN_FOLDER)).map((path) => relative(content, path));

const owned = (content, collection, extension) => walk(join(content, collection)).map((path) => relative(content, path)).filter((path) => path.endsWith(extension));

// The posts' files: those in a collection's folder, and the start page's at the root.
export const postFiles = (content, site) => [
  ...Object.values(site.types).flatMap((type) => owned(content, type.collection, '.md')),
  ...startPageFiles(content, site).map(({ file }) => file),
];

// The datasets' content files the content folder holds: each `.csv` in its `datasets/` folder.
const datasetPaths = (content) => walk(join(content, DATASETS_FOLDER)).map((path) => relative(content, path)).filter((path) => dirname(path) === DATASETS_FOLDER && path.endsWith('.csv'));

// The same files, each { path, contents }, its text, as the deletion guard counts their rows.
export const datasetFiles = (content) => datasetPaths(content).map((path) => ({ path, contents: readFileSync(join(content, path), 'utf8') }));

// The SHA-256 the facts file beside a document's file at `path` in the content folder says it has,
// or null.
function factsHash(content, path) {
  const document = documentOfAddress(path);
  if (document === null) return null;
  try {
    const facts = readFacts(readFileSync(join(content, factsFile(document.slug))));
    return facts?.type === document.type ? facts.hash : null;
  } catch {
    return null;
  }
}

// Writes `bytes` to `target` by a sibling of its own, named with a leading dot and by chance alone, so
// that a name as long as a disk takes has one too, renamed over it, so
// that whatever reads the file reads it whole, as it was or as it is now: a dev server that streams a
// document from the folder goes on with the file it opened while the next one is written.
// `onDisk`: that the disk has all of it before it is renamed, so that a server that loses its power
// leaves no file under its name with half its bytes, or none.
function replaceFile(target, bytes, { onDisk = false } = {}) {
  const written = join(dirname(target), `.${randomBytes(6).toString('hex')}.tmp`);
  try {
    writeFileSync(written, bytes, { flush: onDisk });
    renameSync(written, target);
  } finally {
    rmSync(written, { force: true });
  }
}

// A sibling replaceFile() writes, by its name, and one with the file's own name in it, as an earlier version named them.
const UNFINISHED = /^\.(?:.+\.)?[0-9a-f]{12}\.tmp$/;

// Removes from `folder`, and the folders in it, each file replaceFile() had begun as its program was
// killed. Only a program that alone writes the folder may ask for it, before it writes anything.
export function sweepUnfinished(folder) {
  if (!existsSync(folder)) return;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith('.')) sweepUnfinished(path);
    else if (entry.isFile() && UNFINISHED.test(entry.name)) rmSync(path, { force: true });
  }
}

// Puts a master just made, as imagesFrom() tells of it, in the content folder at once, whole or not
// at all, named as the intake names it by its original, for a run stopped before its end: the next
// one finds it by the hash its name holds. writeContent() leaves it where a content file names it,
// and removes it otherwise, as any master.
export function keepMaster(content, { path, contents, ...facts }) {
  const media = join(content, MEDIA_FOLDER);
  mkdirSync(media, { recursive: true });
  replaceFile(join(media, masterName(masterStem(path), facts)), contents, { onDisk: true });
}

// Writes what `result`, the intake's, holds, and removes what the site owns that it no
// longer keeps: each post's and term's file in a collection's folder, each master, each
// document's file and facts, each dataset's file, and each file of the site's design, whose own is
// written after all others, so that whatever reads it finds the files it names. A name with a leading dot and any other kind of file is left alone.
// A master already there stays, as does a document whose facts already say the hash the new one
// has, which is never read to see; and a file that has not changed is not touched, so that a
// content repository's history, and a dev server's reloads, change only where the content does.
// A file's contents may be a function that reads them, as a document's is, which is called only
// to write it. Each file is written whole and then put in place (replaceFile()). `mastersOnDisk`:
// that the disk has each master before it has its name, as keepMaster() writes one, and that a
// master already there with another size than its own, empty or cut as the server lost its power, is
// put in place again.
export function writeContent(content, site, result, { mastersOnDisk = false } = {}) {
  const media = join(content, MEDIA_FOLDER);
  const terms = Object.values(site.taxonomies).flatMap((taxonomy) => owned(content, taxonomy.collection, '.json'));
  const pictures = walk(media).map((path) => relative(content, path)).filter((path) => /\.(?:webp|svg)$/.test(path));
  const documents = walk(join(content, DOCUMENTS_FOLDER)).map((path) => relative(content, path)).filter((path) => dirname(path) === DOCUMENTS_FOLDER && (path.endsWith('.json') || documentOfAddress(path) !== null));
  const datasets = datasetPaths(content);
  const notFound = [...(existsSync(join(content, 'not-found.md')) ? ['not-found.md'] : []), ...owned(content, 'not-found', '.md')];
  const stays = new Set([...result.files.map(({ path }) => path), ...result.keep]);
  const removed = [...postFiles(content, site), ...terms, ...pictures, ...documents, ...datasets, ...designPaths(content), ...notFound].filter((path) => !stays.has(path)).sort();
  // Read before anything is written, since a document's facts are written beside it.
  const same = new Set(result.files.filter(({ path, hash }) => hash !== undefined && existsSync(join(content, path)) && factsHash(content, path) === hash).map(({ path }) => path));
  const written = [];
  for (const { path, contents } of [...result.files].sort((a, b) => Number(a.path === DESIGN_PATH) - Number(b.path === DESIGN_PATH))) {
    const target = join(content, path);
    if (same.has(path)) continue;
    const master = path.startsWith(`${MEDIA_FOLDER}/`);
    if (master && existsSync(target) && !(mastersOnDisk && statSync(target).size !== contents.length)) continue;
    const bytes = Buffer.from(typeof contents === 'function' ? contents() : contents);
    if (existsSync(target) && readFileSync(target).equals(bytes)) continue;
    mkdirSync(dirname(target), { recursive: true });
    replaceFile(target, bytes, { onDisk: master && mastersOnDisk });
    written.push(path);
  }
  for (const path of removed) {
    rmSync(join(content, path));
    for (let folder = dirname(join(content, path)); folder !== content && folder.startsWith(content) && readdirSync(folder).length === 0; folder = dirname(folder)) rmdirSync(folder);
  }
  return { written, removed };
}
