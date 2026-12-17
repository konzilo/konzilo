// The marks a backup holds a site by while it collects its parts (ADR 0099), in the folder the
// backup's program shares with the web server and the service for editors, `backup-control`:
//
//   collecting           which collection runs, { by, at }, taken by one at a time, so that a
//                        backup at its time and an export's never collect together; renewed every
//                        few seconds, and taken from one that has not renewed it for two minutes,
//                        as one stopped by SIGKILL leaves it
//   saves-held-<second>  the saves' hold, a file for each second it runs, by the second's Unix
//                        time, written a few seconds ahead and renewed each half second, for the
//                        seconds a consistent point of the site is taken: the web server holds
//                        every request that would write to Forgejo while the file of the second
//                        it is in is there, and the service writes nothing of its own meanwhile,
//                        so that a save waits a few seconds and then goes through. A hold whose
//                        holder is gone, however it went, ends by itself within seconds, whoever is
//                        left to take its files away
//
// The builds are held by the mark a purge holds them by (ADR 0078), in `build-control`, which says
// whose it is in the same way, so that the mark of a collection that was stopped is taken away too,
// and so that a purge waits for a collection that holds it.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const COLLECTING = 'collecting';
export const SAVES_HELD = 'saves-held';
// How long a collection's mark stands without being renewed before it counts as left behind.
export const STALE = 120_000;
// How many seconds ahead the saves' hold is written, so that one whose holder is gone ends within
// as many.
export const HELD_AHEAD = 3;

const json = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const secondOf = (ms) => Math.floor(ms / 1000);
// The file of the saves' hold for the second `second`, as the web server looks for it.
export const savesHeldFile = (second) => `${SAVES_HELD}-${second}`;
const HELD_FILE = new RegExp(`^${SAVES_HELD}-(\\d+)$`);

// Whether the saves are held in `folder` at the moment `at`, in ms.
export const savesHeldIn = (folder, at = Date.now()) => existsSync(join(folder, savesHeldFile(secondOf(at))));

// The mark a collection holds the builds by, saying whose it is and when it was last renewed.
export const collectionMark = (by, at) => JSON.stringify({ backup: { by, at: new Date(at).toISOString() } });

// Whether `mark`, as a mark that holds the builds back says it, is a collection's that has not been
// renewed for STALE, by `now`; null where it is no collection's.
export function staleCollection(mark, now = Date.now()) {
  const by = json(mark ?? '')?.backup;
  if (typeof by?.by !== 'string' || Number.isNaN(Date.parse(by.at))) return null;
  return now - Date.parse(by.at) > STALE;
}

// The marks in `folder`. `now()`: the time, in ms.
export function backupMarks(folder, { now = Date.now } = {}) {
  const place = (name) => join(folder, name);
  const write = (name, text) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(`${place(name)}.new`, text);
    renameSync(`${place(name)}.new`, place(name));
  };
  // A mark of `by`, as `collecting` and each second of the saves' hold say whose they are.
  const markOf = (by) => JSON.stringify({ by, at: new Date(now()).toISOString() });
  const collecting = () => {
    try {
      const read = json(readFileSync(place(COLLECTING), 'utf8'));
      return typeof read?.by === 'string' && !Number.isNaN(Date.parse(read.at)) ? read : { by: '', at: new Date(0).toISOString() };
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  };
  const isStale = (mark) => now() - Date.parse(mark.at) > STALE;
  // The seconds of the saves' hold written, each by its file's second.
  const heldSeconds = () => {
    try {
      return readdirSync(folder).map((name) => HELD_FILE.exec(name)?.[1]).filter(Boolean).map(Number);
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  };
  // Takes away the saves' hold for each second before `from`, every one where none is given.
  const letGo = (from = Infinity) => {
    for (const second of heldSeconds()) if (second < from) rmSync(place(savesHeldFile(second)), { force: true });
  };
  // The last second the saves' hold was written through by this holder, or null.
  let through = null;
  // Writes the saves' hold of `by` from this second to HELD_AHEAD seconds ahead.
  const holdThrough = (by) => {
    const second = secondOf(now());
    for (let ahead = Math.max(second, (through ?? -1) + 1); ahead <= second + HELD_AHEAD; ahead += 1) write(savesHeldFile(ahead), markOf(by));
    through = second + HELD_AHEAD;
    letGo(second);
  };
  return {
    // Which collection runs, { by, at }, or null.
    collecting,

    // Takes the collection's mark for `by`, and gives { taken, left }: `taken` whether it did, as
    // it does where none runs, and `left`, the mark of one that was stopped, which it took over.
    take(by) {
      mkdirSync(folder, { recursive: true });
      try {
        writeFileSync(place(COLLECTING), markOf(by), { flag: 'wx' });
        return { taken: true, left: null };
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
      const other = collecting();
      if (other === null) return this.take(by);
      if (other.by !== by && !isStale(other)) return { taken: false, left: null };
      write(COLLECTING, markOf(by));
      return { taken: true, left: other.by === by ? null : other };
    },
    // Renews the mark of `by`, where it is still that one's.
    renew(by) {
      if (collecting()?.by === by) write(COLLECTING, markOf(by));
    },
    // Takes away the mark of `by`, and the saves' hold with it.
    release(by) {
      if (collecting()?.by !== by) return;
      letGo();
      rmSync(place(COLLECTING), { force: true });
    },

    // Holds the saves for `by`, HELD_AHEAD seconds ahead, which renewSaves() moves on.
    holdSaves(by) {
      through = null;
      holdThrough(by);
    },
    // Moves the saves' hold of `by` on, and gives whether it held unbroken since it was last
    // written: false where its holder was kept from it for longer than the seconds written ahead,
    // so that a save may have gone through meanwhile.
    renewSaves(by) {
      const unbroken = through !== null && through >= secondOf(now());
      holdThrough(by);
      return unbroken;
    },
    releaseSaves() {
      through = null;
      letGo();
    },
    // Whether the saves are held now.
    savesHeld: () => savesHeldIn(folder, now()),

    // Takes away what a collection that was stopped left: its mark, where it has not been renewed
    // for STALE, and the seconds of the saves' hold that are past, or every one where no collection
    // runs; gives the mark taken away, or null.
    sweep() {
      const other = collecting();
      if (other !== null && isStale(other)) {
        rmSync(place(COLLECTING), { force: true });
        letGo();
        return other;
      }
      letGo(other === null ? Infinity : secondOf(now()));
      return null;
    },
  };
}
