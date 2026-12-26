// How a file that must never be met half written is written on a server or a developer's computer: the
// launcher's own, in its store (store.js, address.js), and an update's mark, the timer's setting and
// its notes, and the note of an update's archive (src/update/). Whole or not at all, written beside it
// and renamed into place, so that a reader never meets half of one, however the run that writes it
// ends, and on the disk before it takes its place, so that a power cut leaves the one before or this
// one.

import { closeSync, fchmodSync, fchownSync, fsyncSync, openSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

// Whether a process of the number `pid` runs, another account's among them.
const runs = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
};

// Takes away what a write of `file` that was stopped half way left beside it, which may hold what only
// `file`'s readers may read.
function clearHalves(file) {
  const half = `${basename(file)}.new-`;
  for (const name of readdirSync(dirname(file))) {
    if (name.startsWith(half) && /^\d+$/.test(name.slice(half.length)) && !runs(Number(name.slice(half.length)))) rmSync(join(dirname(file), name), { force: true });
  }
}

// Has the folder `folder` on the disk as it stands. A file system that has no such call for a folder,
// as some shared over a network have not, says so, and has done what it can.
function settle(folder) {
  const fd = openSync(folder, 'r');
  try {
    fsyncSync(fd);
  } catch (error) {
    if (!['EINVAL', 'ENOTSUP'].includes(error.code)) throw error;
  } finally {
    closeSync(fd);
  }
}

// `text` written to `file` whole or not at all, which only those `mode` lets read it ever can, or of
// the owner and the rights `as` says, { uid, gid, mode }, as statSync() gives them; nothing is left
// beside it where the disk refuses it.
export function writeWhole(file, text, { mode = 0o666, as = null } = {}) {
  clearHalves(file);
  const beside = `${file}.new-${process.pid}`;
  try {
    const fd = openSync(beside, 'w', as ? 0o600 : mode);
    try {
      writeFileSync(fd, text);
      if (as) {
        fchownSync(fd, as.uid, as.gid);
        fchmodSync(fd, as.mode & 0o777);
      }
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(beside, file);
  } catch (error) {
    rmSync(beside, { force: true });
    throw error;
  }
  settle(dirname(file));
}
