// A lock on a file that the kernel keeps for as long as the process that took it runs, and lets go
// of as that process ends, however it ends, a power cut among the ways: so a mark that stands under
// one is told from one left behind at once, however long whoever wrote it takes, and no clock is
// asked, which a computer that has slept has set forward for all it runs. It holds between the
// containers of one machine that share the volume the file lies in.
//
// Node takes no such lock itself, but SQLite does, by fcntl(2), on the database it opens, and gives
// it to one process at a time. The file is an empty database that nothing is ever written in, nor
// beside it, its journal being kept in memory, so that it can be locked where the disk is full. It
// stays once it is there, since one taken away and made anew could be locked twice at once.

import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const BUSY = 5;

// Locks `file`, made where it is not there, for this process, and gives { release() }. Whoever asks
// whether it is locked holds it for the instant it asks, so it is tried for `within` ms before it
// throws.
export function lockFile(file, { within = 5000 } = {}) {
  const database = new DatabaseSync(file, { timeout: within });
  try {
    database.exec('PRAGMA journal_mode = MEMORY; BEGIN EXCLUSIVE');
  } catch (error) {
    database.close();
    throw error;
  }
  return { release: () => database.close() };
}

// Locks `file` as lockFile() does once whoever holds it has let go, however long that is, but for
// `atMost` ms, after which it gives null; `onWait()` is told, once, where it has to wait. The
// process goes on with all else meanwhile.
export async function lockOnceFree(file, { atMost, onWait = () => {} }) {
  const until = Date.now() + atMost;
  for (let waits = false; ; waits = true) {
    try {
      return lockFile(file, { within: 0 });
    } catch (error) {
      if ((error.errcode & 0xff) !== BUSY) throw error;
    }
    if (Date.now() > until) return null;
    if (!waits) onWait();
    await new Promise((go) => setTimeout(go, 100));
  }
}

// Whether a process that runs has `file` locked.
export function isLocked(file) {
  if (!existsSync(file)) return false;
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    database.prepare('SELECT count(*) FROM sqlite_schema').get();
    return false;
  } catch (error) {
    if ((error.errcode & 0xff) === BUSY) return true;
    throw error;
  } finally {
    database.close();
  }
}
