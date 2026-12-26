// The folders of a copy of a site's code that a script may have left closed, as by `chmod 000`: neither
// tar nor npm writes in one, nor can it be moved or removed. The copy is Konzilo's own, so that
// whoever makes it ready opens them again.

import { chmodSync, lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Opens the folder at `path`, where there is one, to its owner: whether there is.
export function openFolder(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isDirectory()) return false;
  if ((stat.mode & 0o700) !== 0o700) chmodSync(path, (stat.mode & 0o777) | 0o700);
  return true;
}

// The same for each folder in it too.
export function openFolders(path) {
  if (!openFolder(path)) return;
  for (const entry of readdirSync(path, { withFileTypes: true })) if (entry.isDirectory()) openFolders(join(path, entry.name));
}
