// The account a command on a server's site runs as (src/launcher/owner.js), as the release's own
// command asks it: the launcher asks first, before it takes a release, but one of an earlier release,
// which the install line alone renews, asks nothing.

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { dockerOf } from '../archive/compose-project.js';
import { Refusal } from '../archive/refusal.js';
import { SERVER_KEY } from '../launcher/main.js';
import { ownerOf, refusedToOther } from '../launcher/owner.js';
import { cannotRead, firstUnreadable, isOwners } from '../launcher/owners-release.js';
import { storeOf } from '../launcher/store.js';
import { lastWords } from './refusals.js';

const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

// That a command is run by another account than the site's, nothing changed.
export class WrongAccount extends Refusal {}

// Refuses `konzilo` with `args`, which changes the site, in its folder `folder` where this process is
// another account's than the one that owns it, by refusedToOther()'s words, `account` what it is
// asked of.
export function mustOwn(folder, args, account) {
  const refused = refusedToOther(folder, args, account);
  if (refused) throw new WrongAccount(refused);
}

// Why another account than the site's cannot run a release out of the release store `store`, or null
// where it is `owner`'s, whose site it is, as the launcher finds it, but for one of an earlier release,
// which takes the newest release out into the store of the account that asks.
const notTheSites = (store, owner) => (isOwners(store, owner) ? null : `it runs a release out of ${store}, which does not know the release the site runs`);

// Refuses `konzilo` with `args`, which does not change the site, in its folder `folder` where this
// process, of the user `uid`, is another account's than `owner`, the one that owns it, and runs a
// release of its own, out of `store`, and not the site's.
export function mustRunSites(folder, args, { uid = process.getuid?.(), owner = ownerOf(folder), store = storeOf() } = {}) {
  const refused = owner.uid === uid ? null : notTheSites(store, owner);
  if (refused) throw new WrongAccount(cannotRead(folder, args, owner, refused));
}

// Refuses `konzilo restore --list`, given as `args`, in the site's folder `folder` where this
// process, of the user `uid`, is another account's than `owner`, the one that owns it, and cannot
// read what it needs, saying what: the release the site runs, as mustRunSites() has it; the site's
// settings and the key `key` its images are checked against; Docker, by `docker`; and the site's
// Compose project. It is refused too where the container the backup's program runs in would make a
// volume or a network of the project's, so that no account but the owner makes any of it.
export function mustRead(folder, args, { key = SERVER_KEY, uid = process.getuid?.(), owner = ownerOf(folder), store = storeOf(), docker = dockerOf({ folder }) } = {}) {
  if (owner.uid === uid) return;
  const why = () => {
    const another = notTheSites(store, owner);
    if (another) return another;
    const files = firstUnreadable([join(folder, '.env'), join(folder, 'server.env'), key].filter(existsSync));
    if (files) return files;
    const silent = docker.silent();
    if (silent) return `Docker cannot be asked, ${silent}`;
    let lacking;
    try {
      lacking = docker.lacking('backup');
    } catch (error) {
      return `the site's Compose project cannot be read, ${lastWords(error).replace(/\.$/, '')}`;
    }
    return lacking.length > 0 ? `it would make ${LIST.format(lacking)}, which the site's Compose project does not have yet` : null;
  };
  const refused = why();
  if (refused) throw new WrongAccount(cannotRead(folder, args, owner, refused));
}
