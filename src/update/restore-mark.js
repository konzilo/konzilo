// The unfinished mark of a restore or an import on a server (ADR 0013, ADR 0099): a file beside the
// site's folder, `restore-unfinished`, as the folder `updates` is beside it, written as the command
// begins to change the project, once it has read all it takes in, and removed once it has finished.
// It holds when that was, and the command that brings the site back over what was left, a restore's
// with the snapshot it took, a line each. One that failed after that leaves the site
// stopped, and half replaced, or, a restore, holding what a purge made since the backup took, so
// while the mark is there `konzilo start`, `konzilo update` and the line that installs a site start
// nothing, and the command, or any other import or restore, run to its end, takes the mark away.
// One that failed before changed nothing, and leaves no mark. `docker compose up` by hand reads no
// mark.

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { shellWord } from '../launcher/shell-word.js';

// The mark's file for the site in `folder`.
export const restoreMarkOf = (folder) => join(dirname(folder), 'restore-unfinished');

// The mark's file where a restore or an import of the site in `folder` has not finished, or null.
export const restoreUnfinished = (folder) => (existsSync(restoreMarkOf(folder)) ? restoreMarkOf(folder) : null);

// Runs `bring(changing)`, a restore or an import of the site in `folder`, which calls `changing()`,
// or `changing(args)`, as it begins to change the project, from when on it is marked until it has
// finished: the mark is left where it fails after that, a mark an earlier one left among them, and
// none is written where it fails before; gives what it gave. `args`: the arguments of the command
// that does it again, else `again`.
export async function markedWhile(folder, bring, again = ['restore', '--replace']) {
  const mark = restoreMarkOf(folder);
  const changing = (args = again) => writeFileSync(mark, `${new Date().toISOString()}\n${['konzilo', ...args].map(shellWord).join(' ')}\n`, { mode: 0o600, flush: true });
  const brought = await bring(changing);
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
