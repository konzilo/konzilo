// How the launcher writes a file of its store (store.js, address.js): whole or not at all, written
// beside it and renamed into place, so that a reader never meets half of one, however the run that
// writes it ends.

import { renameSync, writeFileSync } from 'node:fs';

// `text` written to `file` whole or not at all.
export function writeWhole(file, text) {
  const beside = `${file}.new-${process.pid}`;
  writeFileSync(beside, text);
  renameSync(beside, file);
}
