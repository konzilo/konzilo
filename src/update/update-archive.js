// The archive an update on a server takes of a site that names no backup destination (ADR 0013),
// whole and unlocked, in `updates` beside the site's folder, and the second one it takes where the
// site's data moves, which is made after the first, while that is there. Each holds every secret of
// the site, so none is to lie there that nobody knows of: `updates/unfinished` names each, a line for
// one, from before it is written until the update's mark does, or the update has let it go, and one
// still named there at the next start, update or tick of the update timer was left by an update that
// was stopped, and goes. Any other stays: a person put it there, or has been told that it is what the
// site is brought back from.

import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { ARCHIVE_EXTENSION, archiveName } from '../archive/index.js';
import { writeWhole } from '../launcher/files.js';

const updatesOf = (folder) => join(dirname(folder), 'updates');
const noteOf = (folder) => join(updatesOf(folder), 'unfinished');

// What the note names, none where there is no note.
function namedIn(folder) {
  try {
    return readFileSync(noteOf(folder), 'utf8').split('\n').filter(Boolean);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

// The file an update of the site in `folder` is to write its archive of `site` as, one made at `made`,
// in a folder only the account reads, whatever it was, noted as the update's own. Its name is of a
// second, so where one is there already, a person's or the update's first of two, it takes the next
// free one, with a number after it.
export function ownArchive(folder, { site, made }) {
  const updates = updatesOf(folder);
  mkdirSync(updates, { recursive: true, mode: 0o700 });
  chmodSync(updates, 0o700);
  const first = join(updates, archiveName(site, made));
  let file = first;
  for (let number = 2; existsSync(file); number += 1) file = `${first.slice(0, -ARCHIVE_EXTENSION.length)}-${number}${ARCHIVE_EXTENSION}`;
  writeWhole(noteOf(folder), [...namedIn(folder), basename(file), ''].join('\n'), { mode: 0o600 });
  return file;
}

// Strikes the archive `file` from the note, as the update's mark names it, or it is gone, and the
// note itself once it names none.
export function strikeOwnArchive(folder, file) {
  const left = namedIn(folder).filter((name) => name !== basename(file));
  if (left.length > 0) writeWhole(noteOf(folder), [...left, ''].join('\n'), { mode: 0o600 });
  else rmSync(noteOf(folder), { force: true });
}

// Whether the note names any, as it does while an update has one of its own there too.
export const namesArchives = (folder) => namedIn(folder).length > 0;

// Removes each archive the note in the site's folder `folder` names, but where it is `named`, that of
// an update's mark, and strikes the note: gives the files it removed.
export function removeLeftArchives(folder, { named = null } = {}) {
  const left = namedIn(folder).filter((name) => basename(name) === name && name.endsWith(ARCHIVE_EXTENSION)).map((name) => join(updatesOf(folder), name)).filter((file) => file !== named && existsSync(file));
  for (const file of left) rmSync(file);
  rmSync(noteOf(folder), { force: true });
  return left;
}
