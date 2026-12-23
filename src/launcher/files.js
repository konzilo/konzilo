// How the launcher writes a file of its store (store.js, address.js): whole or not at all, written
// beside it and renamed into place, so that a reader never meets half of one, however the run that
// writes it ends.

import { renameSync, rmSync, writeFileSync } from 'node:fs';

// `text` written to `file` whole or not at all, which only those `mode` lets read it ever can, and
// nothing left beside it where the disk refuses it.
export function writeWhole(file, text, { mode = 0o666 } = {}) {
  const beside = `${file}.new-${process.pid}`;
  try {
    writeFileSync(beside, text, { mode });
    renameSync(beside, file);
  } catch (error) {
    rmSync(beside, { force: true });
    throw error;
  }
}
