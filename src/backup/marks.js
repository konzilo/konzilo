// The marks a backup holds a site by while it collects its parts (ADR 0099), in the folder the
// backup's program shares with the web server and the service for editors, `backup-control`. Each
// is a collection's, which says whom it collects for, `backup` or `export`, and has an identity of
// its own, so that two collections for the same, as the backup at its time and one asked for by
// `konzilo-backup now` are, never take or let go of each other's marks:
//
//   collecting           which collection runs, { by, id, at }, taken by one at a time, so that
//                        no two collect together; renewed every few seconds, and taken from one
//                        that has not renewed it for two minutes, as one stopped by SIGKILL leaves
//                        it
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

import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { removeMarkIf } from '../mark-file.js';
import { updateHeldIn } from './update-hold.js';

export const COLLECTING = 'collecting';
const SAVES_HELD = 'saves-held';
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
const savesHeldFile = (second) => `${SAVES_HELD}-${second}`;
const HELD_FILE = new RegExp(`^${SAVES_HELD}-(\\d+)$`);

// Whether the saves are held in `folder` at the moment `at`, in ms, by a backup or by an update
// that moves the site's data (update-hold.js), as the service asks before it saves anything itself.
export const savesHeldIn = (folder, at = Date.now()) => existsSync(join(folder, savesHeldFile(secondOf(at)))) || updateHeldIn(folder, at);

// A collection, { by, id }: whom it collects for, `backup` or `export`, and an identity of its own.
export const collectionFor = (by) => Object.freeze({ by, id: randomBytes(8).toString('hex') });

// What a mark of the collection `collection` says, when it was last renewed being `at`, in ms.
const markOf = ({ by, id }, at) => ({ by, id, at: new Date(at).toISOString() });
// The mark `read` says, where it is a collection's, or null.
const collectionIn = (read) => (typeof read?.by === 'string' && typeof read?.id === 'string' && !Number.isNaN(Date.parse(read.at)) ? read : null);

// The mark a collection holds the builds by, saying whose it is and when it was last renewed.
export const collectionMark = (collection, at) => JSON.stringify({ backup: markOf(collection, at) });

// Whether the mark that holds the builds back, as buildsHeldBy() reads it, is `collection`'s own.
export const markOfCollection = (mark, collection) => json(mark ?? '')?.backup?.id === collection.id;

// Whose the mark that holds the builds back is, by what it says, as buildsHeldBy() reads it:
// nobody's, where there is none; a purge's, which says nothing of a collection; a collection's that
// runs; or one a collection left, which has not been renewed for STALE.
export const HOLDER = Object.freeze({ none: 'none', purge: 'purge', collection: 'collection', left: 'left' });
export function holderOf(mark, now = Date.now()) {
  if (mark === null || mark === undefined) return HOLDER.none;
  const held = collectionIn(json(mark)?.backup);
  if (held === null) return HOLDER.purge;
  return now - Date.parse(held.at) > STALE ? HOLDER.left : HOLDER.collection;
}

// The marks in `folder`. `now()`: the time, in ms.
export function backupMarks(folder, { now = Date.now } = {}) {
  const place = (name) => join(folder, name);
  const write = (name, text) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(`${place(name)}.new`, text);
    renameSync(`${place(name)}.new`, place(name));
  };
  const read = (name) => {
    try {
      return readFileSync(place(name), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  };
  // Which collection a mark's text says runs; a mark that says no collection's counts as one left
  // long ago.
  const collectionOf = (text) => collectionIn(json(text)) ?? { by: '', id: '', at: new Date(0).toISOString() };
  // Which collection runs, or null.
  const collecting = () => {
    const text = read(COLLECTING);
    return text === null ? null : collectionOf(text);
  };
  const isStale = (mark) => now() - Date.parse(mark.at) > STALE;
  const own = (mark, collection) => mark?.id === collection.id;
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
  // Writes the saves' hold of `collection` from this second to HELD_AHEAD seconds ahead.
  const holdThrough = (collection) => {
    const second = secondOf(now());
    for (let ahead = Math.max(second, (through ?? -1) + 1); ahead <= second + HELD_AHEAD; ahead += 1) write(savesHeldFile(ahead), JSON.stringify(markOf(collection, now())));
    through = second + HELD_AHEAD;
    letGo(second);
  };
  return {
    // Which collection runs, { by, id, at }, or null.
    collecting,

    // Takes the collection's mark for `collection`, and gives { taken, left }: `taken` whether it
    // did, as it does where none runs, and `left`, the mark of one that was stopped, which it took
    // over: taken away, where it still says what was read, and then taken as where none runs, so
    // that of two that would take it over, one alone does.
    take(collection) {
      mkdirSync(folder, { recursive: true });
      let left = null;
      for (;;) {
        try {
          writeFileSync(place(COLLECTING), JSON.stringify(markOf(collection, now())), { flag: 'wx' });
          return { taken: true, left };
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
        }
        const text = read(COLLECTING);
        if (text === null) continue;
        const other = collectionOf(text);
        if (own(other, collection)) return { taken: true, left: null };
        if (!isStale(other)) return { taken: false, left: null };
        if (removeMarkIf(place(COLLECTING), text)) left = other;
      }
    },
    // Renews the mark of `collection`, where it is still that one's.
    renew(collection) {
      if (own(collecting(), collection)) write(COLLECTING, JSON.stringify(markOf(collection, now())));
    },
    // Takes away the mark of `collection`, and the saves' hold with it, where it is that one's.
    release(collection) {
      const text = read(COLLECTING);
      if (text === null || !own(collectionOf(text), collection)) return;
      through = null;
      letGo();
      removeMarkIf(place(COLLECTING), text);
    },

    // Holds the saves for `collection`, HELD_AHEAD seconds ahead, which renewSaves() moves on.
    holdSaves(collection) {
      through = null;
      holdThrough(collection);
    },
    // Whether the saves' hold of `collection` has held unbroken since it was last written: false
    // where its holder was kept from it for longer than the seconds written ahead, or where the
    // file of this second is gone or another's, so that a save may have gone through meanwhile.
    heldUnbroken(collection) {
      return through !== null && through >= secondOf(now()) && own(json(read(savesHeldFile(secondOf(now())))), collection);
    },
    // Moves the saves' hold of `collection` on, and gives whether it held unbroken until then, as
    // heldUnbroken() says.
    renewSaves(collection) {
      const unbroken = this.heldUnbroken(collection);
      holdThrough(collection);
      return unbroken;
    },
    releaseSaves() {
      through = null;
      letGo();
    },
    // Whether the saves are held now.
    savesHeld: () => savesHeldIn(folder, now()),

    // Takes away what a collection that was stopped left: its mark, where it has not been renewed
    // for STALE and still says what was read, and the seconds of the saves' hold that are past, or
    // every one where no collection runs; gives the mark taken away, or null.
    sweep() {
      const text = read(COLLECTING);
      const other = text === null ? null : collectionOf(text);
      if (other !== null && isStale(other) && removeMarkIf(place(COLLECTING), text)) {
        letGo();
        return other;
      }
      letGo(other === null ? Infinity : secondOf(now()));
      return null;
    },
  };
}
