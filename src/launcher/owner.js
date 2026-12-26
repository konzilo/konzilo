// The account that owns a server's site's folder, `konzilo` on a server the install line made, and
// what it alone runs: each command that changes the site. Another account, root among them, has a
// release store of its own (store.js), which knows neither the release the site runs nor the one
// before it, so that such a command would run by the newest release out, and take an update that did
// not finish for one that had passed; and what it writes in the site's folder, the site's own account
// could no longer change.

import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';

import { shellWord } from './shell-word.js';
import { shownArgument } from './shown-address.js';

// The commands that change a server's site, but for `restore --list`, which reads its backups alone:
// the one table of them, by which the launcher (main.js) and the release's own command
// (bin/konzilo.js) refuse another account, and the latter holds the site against any other of them.
// Every other command, such as `konzilo compose` or `konzilo export`, runs as any account that can
// read what it needs, by the release the site runs (owners-release.js).
export const CHANGING = Object.freeze(['start', 'update', 'import', 'restore', 'eject']);

// The command of the update timer, which the site's account alone runs too: its tick takes the hold
// itself, only once there is something to take, to tell or to remove, and setting its mode takes none,
// so that the timer can be stopped while an update runs.
const TIMER = 'auto-update';

// The account that owns the site's folder `folder`: { uid, name }, `name` null where it has none.
export function ownerOf(folder) {
  const { uid } = statSync(folder);
  const done = spawnSync('id', ['-nu', String(uid)], { encoding: 'utf8' });
  return { uid, name: done.status === 0 && done.stdout.trim() ? done.stdout.trim() : null };
}

// An account, as ownerOf() gives it, said: by its name, or `the user <uid>`.
export const shownAccount = ({ uid, name }) => name ?? `the user ${uid}`;

// `konzilo` with `args` in the site's folder `folder` as `owner`, its account, as another account
// types it: by sudo, which takes one with no name by `#<uid>`.
export const asOwner = (folder, owner, args) => `sudo -u ${shellWord(owner.name ?? `#${owner.uid}`)} -i sh -c ${shellWord(`cd ${shellWord(folder)} && ${['konzilo', ...args].map(shellWord).join(' ')}`)}`;

// What `konzilo` with `args` does to a server's site: `changes` it, is the update timer's, `timer`,
// lists the site's backups, `lists`, or neither changes it nor needs its account, `reads`, as every
// other command does, and any that says how it is run: each of the last three by an option, before
// `--`.
export function doesToSite(args) {
  const options = args.includes('--') ? args.slice(0, args.indexOf('--')) : args;
  if (![...CHANGING, TIMER].includes(args[0]) || ['-h', '--help', '--version'].some((option) => options.includes(option))) return 'reads';
  if (args[0] === TIMER) return 'timer';
  return args[0] === 'restore' && options.includes('--list') ? 'lists' : 'changes';
}

// What refuses `konzilo` with `args`, which changes the site, in its folder `folder` to a process of
// the user `uid`, where that is another account's than `owner`, the one that owns it: the words,
// with the whole command to run instead, an address in it without its password, as an update takes
// one; or null where it is the owner's.
export function refusedToOther(folder, args, { uid = process.getuid?.(), owner = ownerOf(folder) } = {}) {
  if (owner.uid === uid) return null;
  return `konzilo ${args[0]} runs as the account that owns the site's folder, ${shownAccount(owner)}, so nothing is changed: run it so:\n  ${asOwner(folder, owner, args.map(shownArgument))}`;
}
