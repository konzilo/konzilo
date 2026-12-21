// The mark of an update on a server that has not finished (ADR 0013): a file beside the site's
// folder, `update-unfinished`, written before the site's files are taken and gone once the update
// has passed or the version before it is back, with what finishing it or bringing that version back
// needs. A computer's site has none.

import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

import { updateMarkOf } from '../launcher/store.js';
import { restoreChoice } from './choice.js';

// The update begun on the server in the site's folder `folder` that has not finished, as it was
// marked, or null.
export function unfinishedUpdate(folder) {
  try {
    return JSON.parse(readFileSync(updateMarkOf(folder), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Marks an update begun in the site's folder `folder`, `state` what bringing the version before it
// back needs, in a file only the account reads, written whole.
export function markUpdate(folder, state) {
  const file = updateMarkOf(folder);
  writeFileSync(`${file}.new`, `${JSON.stringify(state)}\n`, { mode: 0o600 });
  renameSync(`${file}.new`, file);
}

// Takes the mark away.
export const forgetUnfinishedUpdate = (folder) => rmSync(updateMarkOf(folder), { force: true });

// The release that made the data of the site in `folder`, as an archive names it, `core` the one
// that runs the command: where an update did not finish, and has moved Forgejo's or the service's
// data forward, or may have, the one it took, since no older one reads that data. `versions` reads
// how far forward the data is, as data-versions.js reads it.
export function madeDataOf(folder, { core, versions }) {
  const state = unfinishedUpdate(folder);
  if (!state) return core;
  let after;
  try {
    after = versions();
  } catch {
    return state.version;
  }
  return restoreChoice({ before: state.data, after }).restore ? state.version : core;
}
