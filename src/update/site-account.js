// The account a command on a server's site runs as (src/launcher/owner.js), as the release's own
// command asks it: the launcher asks first, before it takes a release, but one of an earlier release,
// which the install line alone renews, asks nothing.

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { dockerOf } from '../archive/compose-project.js';
import { Refusal } from '../archive/refusal.js';
import { SERVER_KEY } from '../launcher/main.js';
import { ownerOf, refusedToOther } from '../launcher/owner.js';
import { cannotList, firstUnreadable, isOwners } from '../launcher/owners-release.js';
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

// Refuses `konzilo restore --list`, given as `args`, in the site's folder `folder` where this
// process, of the user `uid`, is another account's than `owner`, the one that owns it, and cannot
// read what it needs, saying what: the release the site runs, which the release store `store` holds
// only where it is the owner's, as the launcher finds it, but for one of an earlier release; the
// site's settings and the key `key` its images are checked against; Docker, by `docker`; and the
// site's Compose project. It is refused too where the container the backup's program runs in would
// make a volume or a network of the project's, so that no account but the owner makes any of it.
export function mustRead(folder, args, { key = SERVER_KEY, uid = process.getuid?.(), owner = ownerOf(folder), store = storeOf(), docker = dockerOf({ folder }) } = {}) {
  if (owner.uid === uid) return;
  const why = () => {
    if (!isOwners(store, owner)) return `it runs a release out of ${store}, which does not know the release the site runs`;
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
  if (refused) throw new WrongAccount(cannotList(folder, args, owner, refused));
}
