// The unfinished mark of a restore or an import on a server (ADR 0013, ADR 0099): a file beside the
// site's folder, `restore-unfinished`, as the folder `updates` is beside it, written as the command
// begins to change the project, once it has read all it takes in, or, for a restore, at its start
// where the project holds nothing yet, as the backup's program's first run then fills it with empty
// volumes, and removed once it has finished. It holds when that was, and the command that brings
// the site back over what was left, a line each. One that failed after that leaves the site
// stopped, and half replaced, or, a restore, holding what a purge made since the backup took, so
// while the mark is there `konzilo start`, `konzilo update` and the line that installs a site start
// nothing, and the command, or any other import or restore, run to its end, takes the mark away.
// One that failed before changed nothing, and leaves no mark; nor does a restore refused over the
// backup it read, once the empty volumes are taken away again. `docker compose up` by hand reads no
// mark.

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { shellWord } from '../launcher/shell-word.js';

// The mark's file for the site in `folder`.
export const restoreMarkOf = (folder) => join(dirname(folder), 'restore-unfinished');

// The mark's file where a restore or an import of the site in `folder` has not finished, or null.
export const restoreUnfinished = (folder) => (existsSync(restoreMarkOf(folder)) ? restoreMarkOf(folder) : null);

// Runs `bring(changing, unchanged)`, a restore or an import of the site in `folder`, by the command
// `again`, its arguments, which calls `changing()` as it begins to change the project, from when on it
// is marked until it has finished, or calls `unchanged()`, the project as it was before it: the mark
// is left where it fails after that, a mark an earlier one left among them, and none is written where
// it fails before; gives what it gave.
export async function markedWhile(folder, bring, again = ['restore', '--replace']) {
  const mark = restoreMarkOf(folder);
  const marked = existsSync(mark);
  const changing = () => writeFileSync(mark, `${new Date().toISOString()}\n${['konzilo', ...again].map(shellWord).join(' ')}\n`, { mode: 0o600, flush: true });
  const brought = await bring(changing, () => {
    if (!marked) rmSync(mark, { force: true });
  });
  rmSync(mark, { force: true });
  return brought;
}

// What a command that would start the site says where a restore or an import has not finished,
// `refused` what it does not do, with the mark's file `mark`.
export function unfinishedSaid(refused, mark) {
  const again = (existsSync(mark) ? readFileSync(mark, 'utf8').split('\n')[1] : null) || 'konzilo restore --replace';
  const [what, why, doing] = again.startsWith('konzilo import')
    ? ['an import', 'the site holds neither what it held nor the archive\'s site whole', 'import']
    : ['a restore', 'it may hold what a purge made since the backup took', 'restore'];
  return [
    `${what} begun on this server did not finish, so ${refused}, since ${why}. To ${doing} it again, over what that one left, run:`,
    `  ${again}`,
    '  konzilo start',
    `Where the site was brought back otherwise since, such as by hand, remove ${mark}`,
  ].join('\n');
}
