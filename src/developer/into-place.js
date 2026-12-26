// How a file that a run gives back, written whole beside its place, comes to stand there (give-back.js),
// in a folder whose file system may take two names for one, as a Mac's takes `Report.txt` and
// `report.txt`, also where Docker mounts it.

import { linkSync, lstatSync, renameSync, rmSync } from 'node:fs';
import { link, lstat, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

const isThere = (path) => lstat(path).then(() => true, () => false);

// One after another, what looks whether a name is free and then takes it.
let last = Promise.resolve();
const inTurn = (act) => (last = last.then(act, act));

// Moves the file at `part` to `to`, where there is to be none: whether it did, or found one there. By a
// second name for the file, `links`, since the file system then says by itself that a name is taken,
// where a rename would write over whatever came there since it was looked at.
export async function putNew(part, to, links = link) {
  try {
    await links(part, to);
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    // A file system that gives no file a second name, as many a USB drive's.
    return inTurn(async () => {
      if (await isThere(to)) return false;
      await rename(part, to);
      return true;
    });
  }
  await rm(part, { force: true });
  return true;
}

// Moves the file at `part` to `to`, in the place of the one at `old`, whose name the file system takes
// for the same, so that the file there is then named as `to` is: whether it did, or found that somebody
// had written there meanwhile, whose file is then there by the name they gave it. `was`: how the old one
// stood, as `isStill(path, was)` tells of one that has moved since. The old one stands aside at `aside` for that instant: a rename onto a name
// that is taken keeps the name as it was, and one from the old name to the new does nothing where Docker
// mounts a Mac's folder, since both are the one file there. For a moment the new name goes on leading to
// the old file there too, `was.node` what the file system knows it by. `moves`: what moves the old one
// aside, rename() but for a test.
export async function putRenamed(part, old, to, { aside, was, isStill, moves = rename }) {
  await moves(old, aside);
  if (!await isStill(aside, was)) {
    putBack(aside, basename(old));
    return false;
  }
  const there = await lstat(to).catch(() => null);
  if (there !== null && there.ino !== was.node) {
    await rm(aside, { force: true });
    return false;
  }
  await rename(part, to);
  await rm(aside, { force: true });
  return true;
}

// Puts the file at `aside`, which an end in that instant left there, back in its place, by its `name`, or
// takes it away where another stands there, as the one that was to.
export function putBack(aside, name) {
  const to = join(dirname(aside), name);
  try {
    linkSync(aside, to);
  } catch {
    const there = lstatSync(to, { throwIfNoEntry: false });
    const own = lstatSync(aside);
    // No other there, but no second name to be had; or the name leads to this very file for a moment yet,
    // whose one name is `aside`.
    if (there === undefined || (there.ino === own.ino && own.nlink === 1)) {
      renameSync(aside, to);
      return;
    }
  }
  rmSync(aside, { force: true });
}
