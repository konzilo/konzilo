// The archive an update on a server takes of a site that names no backup destination (ADR 0013),
// whole and unlocked, in `updates` beside the site's folder. It holds every secret of the site, so
// none is to lie there that nobody knows of: `updates/unfinished` names it from before it is written
// until the update's mark does, or the update has let it go, and one still named there at the next
// start or update was left by an update that was stopped, and goes. Any other stays: a person put it
// there, or has been told that it is what the site is brought back from.

import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { ARCHIVE_EXTENSION, archiveName } from '../archive/index.js';
import { writeWhole } from '../launcher/files.js';

const updatesOf = (folder) => join(dirname(folder), 'updates');
const noteOf = (folder) => join(updatesOf(folder), 'unfinished');

// The file an update of the site in `folder` is to write its archive of `site` as, one made at `made`,
// in a folder only the account reads, whatever it was, noted as the update's own, but where a file is
// there already, which is not.
export function ownArchive(folder, { site, made }) {
  const updates = updatesOf(folder);
  mkdirSync(updates, { recursive: true, mode: 0o700 });
  chmodSync(updates, 0o700);
  const file = join(updates, archiveName(site, made));
  if (!existsSync(file)) writeWhole(noteOf(folder), `${basename(file)}\n`, { mode: 0o600 });
  return file;
}

// Strikes the note, as the update's mark names the archive, or the archive is gone.
export const strikeOwnArchive = (folder) => rmSync(noteOf(folder), { force: true });

// Removes the archive the note in the site's folder `folder` names, but where it is `named`, that of
// an update's mark, and strikes the note: gives the file it removed, or null.
export function removeLeftArchive(folder, { named = null } = {}) {
  let name;
  try {
    name = readFileSync(noteOf(folder), 'utf8').trim();
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const file = join(updatesOf(folder), name);
  const left = basename(name) === name && name.endsWith(ARCHIVE_EXTENSION) && file !== named && existsSync(file);
  if (left) rmSync(file);
  strikeOwnArchive(folder);
  return left ? file : null;
}
