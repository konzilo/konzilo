// The hold of the saves by an update that moves Forgejo's or the service's data (ADR 0013), from just
// before the backup the version before would be brought back from until the new version has been
// found to run, so that nothing is saved that bringing that version back would lose. It lies in the
// folder the backup's own hold lies in, `backup-control`, and is of the same make (held-seconds.js),
// `update-held-<second>`, so that it ends by itself within seconds where what holds it is gone; and
// is apart from the backup's, which is let go of while this one stands.
//
// While it stands the web server lets every save to Forgejo wait, as while a backup copies, and
// refuses at once what would write to the service's data, a visitor's form and consent record among
// them, in words that say it was not taken; the service reads no feed and runs no data source; and
// the editor says that Konzilo is being updated.
//
// Where its holder is kept from it, as on a disk that takes no file or a server that stands still,
// saves go through, which nothing here can undo: it goes on trying, and says from then on that it
// has not held all the while, so that the update never takes its backup in over such a save unasked.

import { heldIn, heldSeconds } from './held-seconds.js';

const UPDATE_HELD = 'update-held';
// How many seconds ahead it is written: longer than a busy server keeps its holder waiting, and
// short enough that nobody waits long for one that is gone.
const AHEAD = 5;
const TEXT = 'an update';

// Whether an update holds the saves in `folder` at the moment `at`, in ms.
export const updateHeldIn = (folder, at = Date.now()) => heldIn(folder, UPDATE_HELD, at);

// The hold in `folder`: { begin(), renew(), release() }, `renew()` to be called at least each second.
// `now()`: the time, in ms.
export function updateHold(folder, { now = Date.now } = {}) {
  const hold = heldSeconds(folder, { name: UPDATE_HELD, ahead: AHEAD, now });
  let whole = false;
  return {
    begin() {
      hold.begin(TEXT);
      whole = true;
    },
    // Moves it on, and gives whether it has held unbroken since it began. Where a file cannot be
    // written the seconds written ahead stand, and the next call tries again.
    renew() {
      try {
        whole &&= hold.unbroken();
        hold.moveOn(TEXT);
      } catch {
        // Told by the seconds that then pass unheld.
      }
      return whole;
    },
    release: () => hold.release(),
  };
}
