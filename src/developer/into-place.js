// How a file that a run gives back, written whole beside its place, comes to stand there (give-back.js),
// in a folder whose file system may take two names for one, as a Mac's takes `Report.txt` and
// `report.txt`, also where Docker mounts it.

import { link, lstat, rename, rm } from 'node:fs/promises';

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
