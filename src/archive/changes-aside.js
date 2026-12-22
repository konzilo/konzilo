// The ways to set aside what was changed by hand in a server's site's folder, for a refusal to give,
// where an archive's files are to take the place of the folder's (import.js): by `git stash`, or,
// where a release before this one is to take the archive, as a patch outside the folder, since such a
// release counts what `git stash` keeps as work of the folder's own, which it does not replace.

import { dirname, join } from 'node:path';

import { shellWord } from '../launcher/shell-word.js';
import { way } from '../update/way.js';
import { git } from './git.js';

// A new file beside the site's folder `folder` for a patch, the `number`th of `now`.
const patchOf = (folder, now, number) => shellWord(join(dirname(folder), `changes-${now.toISOString().replace(/\.\d+Z$/, 'Z').replaceAll(/[-:]/g, '')}${number > 1 ? `-${number}` : ''}.patch`));

// The way that `what` opens, by `commands`, each of which writes the patch in `files` in its place.
const asPatches = (what, commands, files) => `${way(`${what}, run this, and then run it again:`, ...commands)}\nThe changes come back by ${files.map((file) => `git apply ${file}`).join(', then ')}`;

// The changes that Git tracks in the folder and no commit holds, where `source`, an archive or a
// backup, is the earlier release's to take.
export function changesAsPatch(folder, { source = 'archive', now = new Date() } = {}) {
  const file = patchOf(folder, now, 1);
  return asPatches(`To keep those changes as a patch outside the folder, since an earlier release than this takes the ${source}, which counts what git stash keeps as the folder's own`, [`git diff --binary HEAD > ${file} && git reset --hard`], [file]);
}

// What `git stash` keeps in the folder, each of them by itself, the newest first; or null where it
// keeps nothing.
export async function stashAsPatch(folder, { now = new Date() } = {}) {
  const { stdout } = await git(folder, ['stash', 'list', '--format=%H']);
  const files = stdout.split('\n').filter(Boolean).map((_, index) => patchOf(folder, now, index + 1));
  if (files.length === 0) return null;
  return asPatches('To keep those changes as a patch outside the folder instead', files.map((file) => `git stash show --patch --binary > ${file} && git stash drop`), files);
}
