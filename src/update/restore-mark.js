// The mark of a restore on a server that has not finished (ADR 0099): a file beside the site's
// folder, `restore-unfinished`, as the folder `updates` is beside it, written before a restore
// takes anything in and removed once it has finished. A restore that failed leaves the site
// stopped, and where the purges made since the backup could not all be made again, half made,
// holding what they took, so while the mark is there `konzilo start`, `konzilo update` and the
// line that installs a site start nothing, and `konzilo restore --replace` restores it again.
// `docker compose up` by hand reads no mark.

import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// The mark's file for the site in `folder`.
export const restoreMarkOf = (folder) => join(dirname(folder), 'restore-unfinished');

// The mark's file where a restore of the site in `folder` has not finished, or null.
export const restoreUnfinished = (folder) => (existsSync(restoreMarkOf(folder)) ? restoreMarkOf(folder) : null);

// Runs `restore`, a restore of the site in `folder`, marked until it has finished, the mark left
// where it fails; gives what it gave.
export async function markedRestore(folder, restore) {
  const mark = restoreMarkOf(folder);
  writeFileSync(mark, `${new Date().toISOString()}\n`, { mode: 0o600 });
  const restored = await restore();
  rmSync(mark, { force: true });
  return restored;
}

// What a command that would start the site says where a restore has not finished, `refused` what
// it does not do, with the mark's file `mark`.
export const unfinishedSaid = (refused, mark) => `a restore begun on this server did not finish, so ${refused}, since it may hold what a purge made since the backup took. Restore it again, over what that one left, by konzilo restore --replace, which removes the mark once it has finished, and start it then; or, where the site was brought back otherwise since, such as by konzilo import, remove ${mark}`;
