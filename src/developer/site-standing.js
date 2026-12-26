// How the files of a person's site stand (ADR 0011), for whom the services of a local copy read a
// copy of the site's folder. That copy, which takes what has changed at each start
// (person-copy.js), and the word by which Compose makes the containers that read it anew
// (../site-compose.js) both ask this what a change is, so that no container goes on with what the
// copy no longer holds.

import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';

import { ANYWHERE } from '../site-left-out.js';
import { NEVER } from './follow.js';

// What no container reads in the site's folder. Its history, `.git`, is copied, for an export to
// take, but no container that runs on reads it.
const NOT_COPIED = NEVER.filter((name) => name !== '.git');

const kindOf = (stat) => (stat.isDirectory() ? 'folder' : stat.isSymbolicLink() ? 'link' : stat.isFile() ? 'file' : null);
export const executable = (stat) => (stat.mode & 0o100) !== 0;

// The entry at `path`, no link followed: { kind, stat, leads }, `kind` null for what is neither a
// folder, a file nor a link, and `leads` where a link leads. It throws where there is none.
export function entryAt(path) {
  const stat = lstatSync(path);
  const kind = kindOf(stat);
  return { kind, stat, leads: kind === 'link' ? readlinkSync(path) : null };
}

// Every folder, file and link below `folder`, by its path within it, as entryAt() gives each, a
// folder before what it holds, but those whose name is in `leftOut` at the top, and in any folder
// where no copy is given it there (../site-left-out.js). What goes while it is looked at is left
// out. `unread(path, error)` is told of each that cannot be read, `path` empty for the folder itself,
// and of each listed by a name no file has, one that is not in UTF-8.
export function entriesIn(folder, { leftOut = [], unread = () => {} } = {}) {
  const entries = new Map();
  const reading = (path, read) => {
    try {
      return read(join(folder, path));
    } catch (error) {
      if (error.code !== 'ENOENT' || path === '' || path.includes('\uFFFD')) unread(path, error);
      return null;
    }
  };
  const walk = (at) => {
    for (const name of reading(at, readdirSync) ?? []) {
      if (leftOut.includes(name) && (at === '' || ANYWHERE.includes(name))) continue;
      const path = join(at, name);
      const entry = reading(path, entryAt);
      if (entry === null || entry.kind === null) continue;
      entries.set(path, entry);
      if (entry.kind === 'folder') walk(path);
    }
  };
  walk('');
  return entries;
}

// The site's own entries, as entriesIn() gives them, that the services are given a copy of.
export const siteEntries = (site, { unread } = {}) => entriesIn(site, { leftOut: NOT_COPIED, unread });

// What an entry is, as its copy is too: a link by where it leads, and a file by its size, its moment
// to the millisecond and whether it is executable.
const tells = ({ kind, stat, leads }) => [kind, ...(kind === 'link' ? [leads] : kind === 'file' ? [stat.size, Math.trunc(stat.mtimeMs), executable(stat)] : [])];

// Whether `copy`, an entry as entryAt() gives it, or undefined, holds the site's `entry` as it now
// is: the same by what they tell, and a file not touched since it was copied. A program can set a
// file's moment back, as one that unpacks a package does, but never when it was last touched.
export const holds = (copy, entry) => copy !== undefined && JSON.stringify(tells(copy)) === JSON.stringify(tells(entry)) && (entry.kind !== 'file' || entry.stat.ctimeMs < copy.stat.ctimeMs);

// One word for how `entry` stands: another once holds() would say that a copy made of it is not as it
// now is.
export const wordOf = (entry) => JSON.stringify([...tells(entry), ...(entry.kind === 'file' ? [entry.stat.ctimeMs] : [])]);

// One word for how the files of the site at `site` stand that a container which runs on reads:
// another once the word of one is another, or one is new or gone.
export function stateOf(site) {
  const entries = [...entriesIn(site, { leftOut: NEVER })].sort(([a], [b]) => (a < b ? -1 : 1));
  return createHash('sha256').update(JSON.stringify(entries.map(([path, entry]) => [path, wordOf(entry)]))).digest('hex').slice(0, 16);
}
