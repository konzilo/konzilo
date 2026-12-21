// The account that owns a server's site's folder, `konzilo` on a server the install line made: each
// command that changes the site runs as it. Another account, root among them, has a release store
// of its own (src/launcher/store.js), which knows neither the release the site runs nor the one
// before it, so that the command would run by the newest release out, and take an update that did
// not finish for one that had passed.

import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';

import { Refusal } from '../archive/refusal.js';
import { shellWord } from './shell-word.js';

// That a command is run by another account than the site's, nothing changed.
export class WrongAccount extends Refusal {}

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

// Refuses `konzilo` with `args` in the site's folder `folder` where this process, of the user `uid`,
// is another account's than the one that owns it, saying the whole command to run instead.
export function mustOwn(folder, args, { uid = process.getuid?.(), owner = ownerOf(folder) } = {}) {
  if (owner.uid === uid) return;
  throw new WrongAccount(`konzilo ${args[0]} runs as the account that owns the site's folder, ${shownAccount(owner)}, so nothing is changed: run it so:\n  ${asOwner(folder, owner, args)}`);
}
