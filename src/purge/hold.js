// The hold of what people save, for the moments a purge has Forgejo's rule of `main` lifted
// (lifted.js): it lies in the folder the backup's own hold and an update's lie in, `backup-control`, and
// is of the same make (backup/held-seconds.js), `purge-held-<second>`, so that the web server lets a
// request that would write to Forgejo wait and then go through, and so that the hold ends by itself
// within seconds where what holds it is gone.

import { heldIn, heldSeconds } from '../backup/held-seconds.js';

const PURGE_HELD = 'purge-held';
// How many seconds ahead it is written, as an update's hold is.
const AHEAD = 5;
const RENEW = 500;
const TEXT = 'a purge';

// Whether a purge holds the saves in `folder` at the moment `at`, in ms.
export const purgeHeldIn = (folder, at = Date.now()) => heldIn(folder, PURGE_HELD, at);

// Holds the saves in `folder` while `work()` runs, though for `atMost` ms at most, and gives what it
// gives. `folder` null: nothing to hold, as in a site that is not open.
export async function heldWhile(folder, work, { atMost = Infinity, now = Date.now, renew = RENEW, warn = console.error } = {}) {
  if (folder === null) return work();
  const hold = heldSeconds(folder, { name: PURGE_HELD, ahead: AHEAD, now });
  hold.begin(TEXT);
  const from = performance.now();
  const renewing = setInterval(() => {
    if (performance.now() - from >= atMost) {
      clearInterval(renewing);
      hold.release();
      warn(`What people save was held for ${Math.round(atMost / 60_000)} minutes for a purge, and is let go, though the purge has not done what it held it for.`);
      return;
    }
    try {
      hold.moveOn(TEXT);
    } catch {
      // The seconds written ahead stand, and the next look tries again. A save that goes through
      // meanwhile is seen to once the rule is back (lifted.js).
    }
  }, renew);
  // It keeps no program from ending, which a hold ends by itself after.
  renewing.unref();
  try {
    return await work();
  } finally {
    clearInterval(renewing);
    hold.release();
  }
}
