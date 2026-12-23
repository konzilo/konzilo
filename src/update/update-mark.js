// The unfinished mark of an update on a server (ADR 0013): a file beside the site's folder,
// `update-unfinished`, written before the site's files are taken and gone once the update has
// passed or the version before it is back, with what finishing it or bringing that version back
// needs. A computer's site has none.

import { closeSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Refusal } from '../archive/refusal.js';
import { momentOf } from '../format/moment.js';
import { shellWord } from '../launcher/shell-word.js';
import { updateMarkOf } from '../launcher/store.js';
import { restoreChoice } from './choice.js';

// That the mark there cannot be read, as after a fault of the disk, nothing changed: how far the
// update came is for a person to see, and what to run then, what is lost by it and how it is kept.
// The mark is written after the backup, so that its file's time is one that was taken by then.
export class UpdateMarkDamaged extends Refusal {
  constructor(folder) {
    const file = updateMarkOf(folder);
    super([
      `the mark of an update that did not finish, ${file}, cannot be read, so how far that update came is not known. Nothing is changed.`,
      '',
      'To see it, look at the release each container is of, the tag of its image, and at the release in use:',
      '  konzilo compose ps --all --format \'{{.Service}} {{.Image}}\'',
      '  konzilo --version',
      '',
      'Where they are the same, the update had not come to start its new version. To take the mark away and start the site, run:',
      `  rm ${shellWord(file)}`,
      '  konzilo start',
      '',
      'Where a container is of a later release, the one in use may not read the site\'s data. To take the mark away and bring the site back from the backup the update took first, a snapshot of those konzilo restore --list lists, run:',
      `  rm ${shellWord(file)}`,
      '  konzilo restore --replace <snapshot>',
      '  konzilo start',
      `A site with no backup destination has that backup as a file in ${join(dirname(folder), 'updates')}, which konzilo import --replace <file> brings back.`,
      '',
      `Everything saved on the site since that backup was taken, at ${momentOf(statSync(file).mtime)} at the latest, is then lost, though the later release may be up and well. To keep it, run this once the mark is away, before the site is brought back:`,
      '  konzilo export --whole --unlocked <file>',
      'And this once konzilo update has taken the site to that later release, or to one after it, and not before, since the release in use takes that file and cannot read its data:',
      '  konzilo import --replace <file>',
      '  konzilo start',
      'Then remove that file, which holds every secret of the site.',
    ].join('\n'));
  }
}

// The update begun on the server in the site's folder `folder` that has not finished, as it was
// marked, or null.
export function unfinishedUpdate(folder) {
  let text;
  try {
    text = readFileSync(updateMarkOf(folder), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  let state = null;
  try {
    state = JSON.parse(text);
  } catch {
    // Half of one, or none.
  }
  if (!['from', 'to', 'inUse', 'version'].every((name) => typeof state?.[name] === 'string')) throw new UpdateMarkDamaged(folder);
  return state;
}

// Puts what the open file `fd` holds on the disk, and lets it go.
const settle = (fd) => {
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
};

// Writes `text` as `file`, which only the account reads: beside the one there is, and in its place once
// the disk has it whole, so that a power cut leaves the one or the other.
export function writeWhole(file, text) {
  const fd = openSync(`${file}.new`, 'w', 0o600);
  try {
    writeFileSync(fd, text);
  } finally {
    settle(fd);
  }
  renameSync(`${file}.new`, file);
  settle(openSync(dirname(file), 'r'));
}

// Marks an update begun in the site's folder `folder`, `state` what bringing the version before it
// back needs, in a file written whole.
export const markUpdate = (folder, state) => writeWhole(updateMarkOf(folder), `${JSON.stringify(state)}\n`);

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
