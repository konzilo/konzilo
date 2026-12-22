// What a site's own script wrote, changed or removed in the copy of the site's code, given back to the
// site's folder (ADR 0011), so that it is there as if the script had run there, and nothing else is
// touched: a file of the site's folder that a person has changed, or removed, while the script ran
// stays as they have it, for the script never saw what they did, and can be run again. Where another
// command has made the copy, or a script of another run has worked in it, meanwhile (shared-copy.js),
// it cannot be told whose doing a change there is, nor that a file there is whole, so that only what
// the site's folder has no file for is given back.
//
// Each file is written beside its place and moved there once it is whole, so that none is ever half
// there, however the run ends.

import { closeSync, lstatSync, openSync, readdirSync, readSync, rmSync } from 'node:fs';
import { copyFile, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { filesOf, NEVER, partOf, stampOf } from './follow.js';

// How a file of the site's folder stands: { stamp, moment, node }, `moment` when it was last touched
// in any way, moved among them, and `node` the file itself, whatever its name.
const standing = (stat) => ({ stamp: stat.isFile() ? stampOf(stat) : 'no file', moment: stat.ctimeMs, node: stat.ino });

// How each file of the site's folder `site` stands, by its path within it, for giveBack() to compare
// with; taken before the copy is made, so that whatever a person does from then on is seen.
export const standingOf = (site) => filesOf(site, { tells: standing });

function standsAt(path) {
  try {
    return standing(lstatSync(path));
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  }
}

// Whether two files hold the same.
function alike(one, other) {
  const files = [];
  try {
    for (const path of [one, other]) files.push(openSync(path, 'r'));
    const chunks = files.map(() => Buffer.alloc(1 << 16));
    for (;;) {
      const [first, second] = files.map((file, at) => readSync(file, chunks[at], 0, chunks[at].length, null));
      if (first !== second || !chunks[0].subarray(0, first).equals(chunks[1].subarray(0, second))) return false;
      if (first === 0) return true;
    }
  } catch {
    return false;
  } finally {
    files.forEach(closeSync);
  }
}

const pause = (ms) => new Promise((go) => setTimeout(go, ms));

// How long `konzilo dev` may take to bring the copy to how a person has the site's folder, in ms, by its
// looks (follow.js): a difference that is gone by then was no script's.
const FOLLOWS = 1000;

// One name for those that a Mac's file system, as most are set up, takes for one.
const folded = (path) => path.normalize('NFC').toLowerCase();

// Gives back to `site` what a script did in `copy` since `before`, the copy's files as filesOf() gave
// them, the site's then standing as `stood`, by standingOf(). `laid`: the entries the copy holds that
// are not the site's, such as the built-in templates; `id`: the run's own; `sole()`: whether nothing
// but this run's script has written in the copy; `still`: whether no command makes the copy now, so
// that what is gone from it was removed. Gives { given, left, failed }: the paths given back; those
// the script did something to that is not, the site's folder left as it is; and { path, why } for
// each that could not be.
export async function giveBack({ copy, site, before, stood, laid = [], id, sole = () => true, still = true }) {
  const trusted = sole();
  const now = filesOf(copy);
  const whole = trusted && sole();
  const ours = (path) => !laid.some((entry) => path === entry || path.startsWith(`${entry}/`));
  const gone = new Set([...before.keys()].filter((path) => ours(path) && !now.has(path)));
  const given = [];
  const left = [];
  const failed = [];
  let parts = 0;

  // The name by which a file the script gave another name, by its case alone, stands in the site's
  // folder at `path` as `there`, where the file system takes the two names for one.
  const renamed = (path, there) => (!whole || there === null || stood.has(path) ? undefined
    : [...gone].find((old) => folded(old) === folded(path) && standsAt(join(site, old))?.node === there.node));

  // Writes the copy's file at `path`, which stood as `stamp` when it was listed, into its place: whether
  // it did, or left the site's folder as it is.
  const place = async (path, stamp) => {
    const from = join(copy, path);
    const to = join(site, path);
    const there = standsAt(to);
    const old = renamed(path, there);
    if ((!whole && there !== null) || there?.stamp !== stood.get(old ?? path)?.stamp) return alike(from, to) ? null : left;
    const part = join(dirname(to), partOf(id, parts += 1));
    try {
      await mkdir(dirname(to), { recursive: true });
      await copyFile(from, part);
      // Whole only where the copy's file still stands as it did; and a save of a person's meanwhile is
      // theirs.
      if (standsAt(from)?.stamp !== stamp || standsAt(to)?.stamp !== there?.stamp) return left;
      if (old !== undefined) {
        await rename(join(site, old), to);
        gone.delete(old);
      }
      await rename(part, to);
      return given;
    } finally {
      await rm(part, { force: true });
    }
  };

  // Takes the site's file at `path` away, as the script did the copy's, where it stands as it stood.
  const take = async (path) => {
    const there = standsAt(join(site, path));
    if (there === null) return null;
    const was = stood.get(path);
    // By its last moment too, since a file moved away and back, which `konzilo dev` may have taken out
    // of the copy in between, has its size and its time of writing as before.
    if (!whole || there.stamp !== was?.stamp || there.moment !== was.moment) return still ? left : null;
    await rm(join(site, path));
    return given;
  };

  const each = async (path, act) => {
    try {
      (await act())?.push(path);
    } catch (error) {
      failed.push({ path, why: error.message });
    }
  };
  for (const [path, stamp] of now) if (ours(path) && before.get(path) !== stamp) await each(path, () => place(path, stamp));
  for (const path of gone) await each(path, () => take(path));
  if (left.length > 0) await pause(FOLLOWS);
  return { given, left: left.filter((path) => !alike(join(copy, path), join(site, path))), failed };
}

// Removes from `site` the files that the runs `ids`, killed as they gave back, had not moved into place.
export function clearParts(site, ids) {
  const theirs = ids.map((id) => partOf(id, 0).replace(/0\.part$/, ''));
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (at === site && NEVER.includes(entry.name)) continue;
      const path = join(at, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && theirs.some((start) => entry.name.startsWith(start))) rmSync(path, { force: true });
    }
  };
  if (theirs.length > 0) walk(site);
}
