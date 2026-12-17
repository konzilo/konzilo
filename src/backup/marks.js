// The marks a backup holds a site by while it collects its parts (ADR 0099), in the folder the
// backup's program shares with the web server and the service for editors, `backup-control`:
//
//   collecting   which collection runs, { by, at }, taken by one at a time, so that a backup at
//                its time and an export's never collect together; renewed every few seconds, and
//                taken from one that has not renewed it for two minutes, as one stopped by SIGKILL
//                leaves it
//   saves-held   there while the saves are held, for the seconds Forgejo's data and the service's
//                are copied: the web server holds every request that would write to Forgejo
//                until it goes, and the service writes nothing of its own meanwhile, so that a save
//                waits a few seconds and then goes through
//
// The builds are held by the mark a purge holds them by (ADR 0078), in `build-control`, which says
// whose it is in the same way, so that the mark of a collection that was stopped is taken away too.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const COLLECTING = 'collecting';
export const SAVES_HELD = 'saves-held';
// How long a collection's mark stands without being renewed before it counts as left behind.
export const STALE = 120_000;

const json = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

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
  return {
    // Which collection runs, { by, at }, or null.
    collecting,

    // Takes the collection's mark for `by`, and gives { taken, left }: `taken` whether it did, as
    // it does where none runs, and `left`, the mark of one that was stopped, which it took over.
    take(by) {
      const mark = JSON.stringify({ by, at: new Date(now()).toISOString() });
      mkdirSync(folder, { recursive: true });
      try {
        writeFileSync(place(COLLECTING), mark, { flag: 'wx' });
        return { taken: true, left: null };
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
      const other = collecting();
      if (other === null) return this.take(by);
      if (other.by !== by && !isStale(other)) return { taken: false, left: null };
      write(COLLECTING, mark);
      return { taken: true, left: other.by === by ? null : other };
    },
    // Renews the mark of `by`, where it is still that one's.
    renew(by) {
      if (collecting()?.by === by) write(COLLECTING, JSON.stringify({ by, at: new Date(now()).toISOString() }));
    },
    // Takes away the mark of `by`, and the saves' with it.
    release(by) {
      if (collecting()?.by !== by) return;
      rmSync(place(SAVES_HELD), { force: true });
      rmSync(place(COLLECTING), { force: true });
    },

    holdSaves: (by) => write(SAVES_HELD, `${JSON.stringify({ by, at: new Date(now()).toISOString() })}\n`),
    releaseSaves: () => rmSync(place(SAVES_HELD), { force: true }),
    // Whether the saves are held.
    savesHeld: () => existsSync(place(SAVES_HELD)),

    // Takes away what a collection that was stopped left: its mark, where it has not been renewed
    // for STALE, and the saves' where no collection runs; gives the mark taken away, or null.
    sweep() {
      const other = collecting();
      if (other !== null && isStale(other)) {
        rmSync(place(COLLECTING), { force: true });
        rmSync(place(SAVES_HELD), { force: true });
        return other;
      }
      if (other === null) rmSync(place(SAVES_HELD), { force: true });
      return null;
    },
  };
}
