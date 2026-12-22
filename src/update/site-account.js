// The account a command on a server's site runs as (src/launcher/owner.js), as the release's own
// command asks it: the launcher asks first, before it takes a release, but one of an earlier release,
// which the install line alone renews, asks nothing.

import { Refusal } from '../archive/refusal.js';
import { refusedToOther } from '../launcher/owner.js';

// That a command is run by another account than the site's, nothing changed.
export class WrongAccount extends Refusal {}

// Refuses `konzilo` with `args`, which changes the site, in its folder `folder` where this process is
// another account's than the one that owns it, by refusedToOther()'s words, `account` what it is
// asked of.
export function mustOwn(folder, args, account) {
  const refused = refusedToOther(folder, args, account);
  if (refused) throw new WrongAccount(refused);
}
