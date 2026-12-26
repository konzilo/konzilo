// An archive made of the one before it (ADR 0099): what of the site has not changed since is taken
// from within that file, where it lies, and what has is collected anew (collect.js), so that it costs
// what has changed. `konzilo update` takes its second backup so, while people's saves wait (ADR
// 0013). It is a whole archive by itself: nothing in it names the one before it, which may go as
// soon as it is written.
//
// What an archive leaves for the next is { file, madeOf, parts }: its file, unlocked, which nothing
// changes and whoever holds it takes away; what its parts were made of, as collectParts() gives it;
// and each of them, { path, size, sha256, at }, `at` where its bytes begin in the file.

import { writeArchive } from '../archive/index.js';
import { inOrder } from './collect.js';

// What of `left`, as an archive leaves it, a collection in another process is told: all but where
// the file is and where in it each part lies, which whoever writes the archive knows.
export const toldOf = (left) => (left === null ? null : { madeOf: left.madeOf, parts: left.parts.map(({ path, size, sha256 }) => ({ path, size, sha256 })) });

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
