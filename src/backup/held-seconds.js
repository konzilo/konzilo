// A hold of the saves by seconds, in the folder the backup's program, the web server and the service
// for editors share, `backup-control`: a file for each second it runs, `<name>-<second>`, by the
// second's Unix time, written a few seconds ahead and to be moved on more often than that. Whoever
// asks whether the saves are held looks for the file of the second it is in, so that a hold whose
// holder is gone, however it went, ends by itself within seconds, whoever is left to take its files
// away. A backup holds the saves so for the seconds it copies (marks.js), and an update that moves
// the site's data for as long as bringing the version before back would lose them (update-hold.js).

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const secondOf = (ms) => Math.floor(ms / 1000);
const fileOf = (name, second) => `${name}-${second}`;

// Whether the hold `name` stands in `folder` at the moment `at`, in ms.
export const heldIn = (folder, name, at) => existsSync(join(folder, fileOf(name, secondOf(at))));

// The hold `name` in `folder`, written `ahead` seconds ahead. `now()`: the time, in ms.
export function heldSeconds(folder, { name, ahead, now }) {
  const written = new RegExp(`^${name}-(\\d+)$`);
  // The last second it was written through by this holder, or null.
  let through = null;
  // Takes away the files of each second before `from`, every one where none is given.
  const letGo = (from = Infinity) => {
    for (const file of existsSync(folder) ? readdirSync(folder) : []) {
      const [, second] = written.exec(file) ?? [];
      if (second !== undefined && Number(second) < from) rmSync(join(folder, file), { force: true });
    }
  };
  // Writes `text` for each second from this one on that has not been written, and lets go of those
  // that are past. Where a file cannot be written it throws, what was written before it standing.
  const moveOn = (text) => {
    mkdirSync(folder, { recursive: true });
    const second = secondOf(now());
    for (let next = Math.max(second, (through ?? -1) + 1); next <= second + ahead; next += 1) {
      const file = join(folder, fileOf(name, next));
      writeFileSync(`${file}.new`, text);
      renameSync(`${file}.new`, file);
      through = next;
    }
    letGo(second);
  };
  return {
    // Holds from this second on, whatever was held before.
    begin(text) {
      through = null;
      moveOn(text);
    },
    moveOn,
    // Whether it has held unbroken since it was last written: false where its holder was kept from it
    // for longer than the seconds written ahead, or where the file of this second is gone or not
    // one's own, by `ours(text)`, so that a save may have gone through meanwhile.
    unbroken(ours = () => true) {
      const second = secondOf(now());
      if (through === null || through < second) return false;
      try {
        return ours(readFileSync(join(folder, fileOf(name, second)), 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
      }
    },
    // Lets go of every second, or of those before `from`.
    release(from) {
      if (from === undefined) through = null;
      letGo(from);
    },
  };
}
