// The hold of the saves by an update that moves Forgejo's or the service's data (ADR 0013), from just
// before its backup is taken until the new version has been found to run, so that nothing is saved
// that bringing the version before it back would lose. It lies in the folder the backup's own hold
// lies in, `backup-control` (marks.js), and is of the same make, `update-held-<second>`, a file for
// each second it runs, written a few seconds ahead, so that it ends by itself within seconds where
// what holds it is gone; and is apart from the backup's, which is let go of while this one stands.
//
// While it stands the web server lets every save to Forgejo wait, as while a backup copies, and
// refuses at once what would write to the service's data, a visitor's form and consent record among
// them, in words that say it was not taken; the service reads no feed and runs no data source; and
// the editor says that Konzilo is being updated.

import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UPDATE_HELD = 'update-held';
// How many seconds ahead it is written: longer than a busy server keeps its holder waiting, and
// short enough that nobody waits long for one that is gone.
const AHEAD = 5;
const HELD_FILE = new RegExp(`^${UPDATE_HELD}-(\\d+)$`);
const secondOf = (ms) => Math.floor(ms / 1000);

// Whether an update holds the saves in `folder` at the moment `at`, in ms.
export const updateHeldIn = (folder, at = Date.now()) => existsSync(join(folder, `${UPDATE_HELD}-${secondOf(at)}`));

// The hold in `folder`: { renew(), release() }, `renew()` to be called at least each second.
// `now()`: the time, in ms.
export function updateHold(folder, { now = Date.now } = {}) {
  let through = null;
  const letGo = (before) => {
    for (const name of existsSync(folder) ? readdirSync(folder) : []) {
      const second = Number(HELD_FILE.exec(name)?.[1] ?? NaN);
      if (second < before) rmSync(join(folder, name), { force: true });
    }
  };
  return {
    renew() {
      mkdirSync(folder, { recursive: true });
      const second = secondOf(now());
      for (let ahead = Math.max(second, (through ?? -1) + 1); ahead <= second + AHEAD; ahead += 1) {
        const file = join(folder, `${UPDATE_HELD}-${ahead}`);
        writeFileSync(`${file}.new`, 'an update');
        renameSync(`${file}.new`, file);
      }
      through = second + AHEAD;
      letGo(second);
    },
    release() {
      through = null;
      letGo(Infinity);
    },
  };
}
