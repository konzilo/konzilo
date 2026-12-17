// The mark of a restore on a server that has not finished (ADR 0099): a file beside the site's
// folder, `restore-unfinished`, as the folder `updates` is beside it, written as a restore begins
// to change the project, once it has read all it takes in, or at its start where the project
// holds nothing yet, as the backup's program's first run then fills it with empty volumes, and
// removed once it has finished. A
// restore that failed after that leaves the site stopped, and half replaced, or holding what a
// purge made since the backup took, so while the mark is there `konzilo start`, `konzilo update`
// and the line that installs a site start nothing, and `konzilo restore --replace` restores it
// again. One that failed before changed nothing, and leaves no mark. `docker compose up` by hand
// reads no mark.

import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// The mark's file for the site in `folder`.
export const restoreMarkOf = (folder) => join(dirname(folder), 'restore-unfinished');

// The mark's file where a restore of the site in `folder` has not finished, or null.
export const restoreUnfinished = (folder) => (existsSync(restoreMarkOf(folder)) ? restoreMarkOf(folder) : null);

// Runs `restore(changing)`, a restore of the site in `folder`, which calls `changing()` as it
// begins to change the project, from when on it is marked until it has finished: the mark is left
// where it fails after that, a mark an earlier restore left among them, and none is written where
// it fails before; gives what it gave.
export async function markedRestore(folder, restore) {
  const mark = restoreMarkOf(folder);
  const restored = await restore(() => writeFileSync(mark, `${new Date().toISOString()}\n`, { mode: 0o600 }));
  rmSync(mark, { force: true });
  return restored;
}

// What a command that would start the site says where a restore has not finished, `refused` what
// it does not do, with the mark's file `mark`.
export const unfinishedSaid = (refused, mark) => `a restore begun on this server did not finish, so ${refused}, since it may hold what a purge made since the backup took. Restore it again, over what that one left, by konzilo restore --replace, which removes the mark once it has finished, and start it then; or, where the site was brought back otherwise since, such as by konzilo import, remove ${mark}`;
