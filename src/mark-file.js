// A mark, a file whose being there says that something is held and whose text says by whom, as the
// builds are held by a purge or a collection (src/build/record.js) and a collection runs
// (src/backup/marks.js). One found left behind is taken away, or taken over, only where it still
// says what was read, so that a run that took it over or renewed it in between keeps it: the mark
// is moved aside first, which no other run can then change, and put back where it is not the one
// read.

import { linkSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

// Takes away the mark `path` where it says `read`, and gives whether it did.
export function removeMarkIf(path, read) {
  const aside = `${path}.aside-${randomBytes(6).toString('hex')}`;
  try {
    renameSync(path, aside);
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  try {
    if (readFileSync(aside, 'utf8') === read) return true;
    try {
      linkSync(aside, path);
    } catch (error) {
      // Another run took the mark in the instant it was aside, and keeps it.
      if (error.code !== 'EEXIST') throw error;
    }
    return false;
  } finally {
    rmSync(aside, { force: true });
  }
}
