// An archive made of the one before it (ADR 0099): what of the site has not changed since is taken
// from within that file, where it lies, and what has is collected anew (collect.js), so that it costs
// what has changed. `konzilo update` takes its second backup so, while people's saves wait (ADR
// 0013). It is a whole archive by itself: nothing in it names the one before it, which may go as
// soon as it is written.
//
// What an archive leaves for the next is { file, madeOf, parts }: its file, unlocked, which nothing
// changes and whoever holds it takes away, before the next is collected where that takes nothing from
// it; what its parts were made of, as collectParts() gives it;
// and each of them, { path, size, sha256, at }, `at` where its bytes begin in the file.

import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { writeArchive } from '../archive/index.js';
import { inOrder } from './collect.js';

// The line by which whoever writes the archive on the host tells the backup's program, which
// collects its parts in a container, what the archive before it holds: `left`, or null, but for
// where its parts lie, which the collection has no use for.
export const earlierLine = (left) => `${JSON.stringify(left && { madeOf: left.madeOf, parts: left.parts.map(({ path, size, sha256 }) => ({ path, size, sha256 })) })}\n`;

// The file beside the parts by which the program says in turn which it left out, and what they are
// all made of: no part of the archive, and taken away as it is read.
const COLLECTION = 'collection.json';
export const noteCollection = (folder, { kept, madeOf }) => writeFile(join(folder, COLLECTION), JSON.stringify({ kept, madeOf }));
export async function collectionIn(folder) {
  const file = join(folder, COLLECTION);
  const said = JSON.parse(await readFile(file, 'utf8'));
  await rm(file);
  return said;
}

// Writes the archive `file` of `collected`, { parts, kept, madeOf } as collectParts() gives them,
// each of `kept` taken from within `earlier`, what the archive before it left, or null where none is
// kept, with `options` as writeArchive() takes them, unlocked: { manifest, left }, `left` what it
// leaves for the next.
export async function writeArchiveBeyond(file, { collected: { parts, kept = [], madeOf }, earlier = null, ...options }) {
  const before = new Map((earlier?.parts ?? []).map((part) => [part.path, part]));
  const within = kept.map((path) => {
    const { at, size, sha256 } = before.get(path);
    return { path, within: { file: earlier.file, at, size, sha256 } };
  });
  const places = new Map();
  const manifest = await writeArchive(file, { ...options, lock: null, parts: inOrder([...parts, ...within]), placed: (path, at) => places.set(path, at) });
  return { manifest, left: { file, madeOf, parts: manifest.parts.filter(({ path }) => places.has(path)).map((part) => ({ ...part, at: places.get(part.path) })) } };
}
