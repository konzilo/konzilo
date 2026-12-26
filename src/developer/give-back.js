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

import { closeSync, existsSync, openSync, readdirSync, readSync, rmSync } from 'node:fs';
import { lstat, mkdir, readdir, rename, rm, stat as statOf } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { copyTo } from './copy-file.js';
import { sumOf } from './demo-laid.js';
import { asideOf, filesOf, nameAside, NEVER, partOf, stampOf } from './follow.js';
import { putBack, putNew, putRenamed } from './into-place.js';

// How a file of the site's folder stands: { stamp, moment, node }, `moment` when it was last touched
// in any way, moved among them, and `node` the file itself, whatever its name.
const FOLDER = 'a folder';
const standing = (stat) => ({ stamp: stat.isFile() ? stampOf(stat) : stat.isDirectory() ? FOLDER : 'no file', moment: stat.ctimeMs, node: stat.ino });

// How each file of the site's folder `site` stands, by its path within it, for giveBack() to compare
// with; taken before the copy is made, so that whatever a person does from then on is seen.
export const standingOf = (site) => filesOf(site, { tells: standing });

// The entries of the copy `copy`, for giveBack() to compare with: its files, its links, which are not
// given back, and the folders in it that cannot be read, whose files nothing is known of.
const LINK = 'a link to ';
const UNREAD = 'the folder cannot be read';
export const entriesOf = (copy) => filesOf(copy, { link: (to) => `${LINK}${to}`, unread: ({ code }) => `${UNREAD}: ${code}` });
const isLink = (stamp) => stamp?.startsWith(LINK) === true;
const isUnread = (stamp) => stamp?.startsWith(UNREAD) === true;

async function standsAt(path) {
  try {
    return standing(await lstat(path));
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  }
}

// The nearest of the folders that `path` in the site's folder `site` lies in that is there, where it is
// a file and no folder, or null.
async function fileAbove(site, path) {
  for (let at = dirname(path); at !== '.'; at = dirname(at)) {
    try {
      return (await statOf(join(site, at))).isDirectory() ? null : at;
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
    }
  }
  return null;
}

const byPath = (one, other) => (one.path < other.path ? -1 : 1);

// Of the files `renamedFrom`, each path in the site's folder `site` to the one it had, which the file
// system takes for the same: each { path, is } that is named as it was, `is`, the folder where that is
// what has kept its name.
async function namedAsBefore(site, renamedFrom) {
  const lists = new Map();
  const listed = async (folder) => {
    if (!lists.has(folder)) lists.set(folder, await readdir(join(site, folder)).catch(() => null));
    return lists.get(folder);
  };
  const names = new Map();
  for (const [path, old] of renamedFrom) {
    const [now, was] = [path.split('/'), old.split('/')];
    for (let depth = 0; depth < now.length; depth += 1) {
      if (now[depth] === was[depth] || (await listed(now.slice(0, depth).join('/')))?.includes(now[depth]) !== false) continue;
      names.set(now.slice(0, depth + 1).join('/'), was.slice(0, depth + 1).join('/'));
      break;
    }
  }
  return [...names].map(([path, is]) => ({ path, is })).sort(byPath);
}

// Whether two files hold the same.
export function alike(one, other) {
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
// How many files are written at a time, since a Mac's folder, as Docker mounts it, takes its time for
// each step of each.
const AT_ONCE = 8;
// How long the giving back lasts before anything is said of it, in ms.
const SAID_AFTER = 1000;

// Whether `there`, a file as it stands now, or null, is the one that stood as `was`, untouched since: by
// its last moment too, and as the same file, since one moved away and back, whose place another had
// meanwhile, has its size and its time of writing as before.
const isAsItStood = (there, was) => ['stamp', 'moment', 'node'].every((what) => there?.[what] === was?.[what]);

// The same of one that has been moved since, which counts as a touch.
const isStill = async (path, was) => {
  const there = await standsAt(path);
  return there?.stamp === was.stamp && there.node === was.node;
};

// Gives back to `site` what a script did in `copy` since `before`, the copy's entries as entriesOf() gave
// them, the site's then standing as `stood`, by standingOf(). `laid`: the entries the copy holds that
// are not the site's, such as the built-in templates; `demo`: the files of the demo content laid in there
// (demo-in-copy.js), which are not either, though what is written beside them is, each path to what
// sumOf() gave of it then. Where the script took some of them away and none of the rest holds what it
// did, it put content of its own in their place, and that is the site's by whatever names; one written
// anew as it was is the demo's still. `id`: the run's own; `sole()`: whether nothing but this run's
// script has written in the copy; `still`: whether no command makes the copy now, so that what is gone
// from it was removed; `followed`: whether a `konzilo dev` has kept the copy following the site's folder
// since, which takes files out of it too, so that none is taken out of the site's folder;
// `lasts(count)`: called with how many files it is about, where that takes more than
// `saidAfter`, in ms; `linkFile`: what gives a file a second name, link() but for a test, and
// `moveAside` as putRenamed() takes it. Gives:
//
// - `given`, the paths given back;
// - `left`, those the script did something to that is not, the site's folder left as it is;
// - `kept`, those it removed that are kept there for `followed` alone;
// - `links`, those it made, changed or removed, or put something in the place of, not given back either;
// - `failed`, { path, why } for each that could not be, a folder that cannot be read among them;
// - `fictions`, those of `demo` that hold something else now, whosever script did it;
// - `twins`, { path, as } for each new file that is not, since the site's folder takes its name for that of
//   another file, `as`, which it holds or was given before;
// - `stands`, { path, is } for each file that is not, nor the removal of what it took the place of, since a
//   folder stands there, `is` 'folder', and for each folder whose files are not, since a file does, 'file';
// - `names`, { path, is } for each file or folder it gave another name, `path`, that is still named `is`
//   there, since the site's folder takes the two for one.
export async function giveBack({ copy, site, before, stood, laid = [], demo = new Map(), id, sole = () => true, still = true, followed = false, lasts = () => {}, saidAfter = SAID_AFTER, linkFile, moveAside }) {
  const trusted = sole();
  const now = entriesOf(copy);
  const whole = trusted && sole();
  const within = (entries) => (path) => entries.some((entry) => path === entry || path.startsWith(`${entry}/`));
  const isTheirs = within(laid);
  const isRewritten = (path) => before.get(path) !== now.get(path) && sumOf(join(copy, path)) !== demo.get(path);
  const shown = [...before.keys()].filter((path) => demo.has(path));
  const isReplaced = whole && shown.some((path) => !now.has(path)) && shown.every((path) => !now.has(path) || isRewritten(path));
  const isDemo = (path) => demo.has(path) && !(isReplaced && now.has(path));
  const isLaid = (path) => isDemo(path) || isTheirs(path);
  const changed = [...now].filter(([path, stamp]) => !isLaid(path) && before.get(path) !== stamp);
  const missing = [...before].filter(([path]) => !isLaid(path) && !now.has(path));
  const fictions = [...now.keys()].filter((path) => isDemo(path) && isRewritten(path)).sort();
  const links = [
    ...changed.filter(([path, stamp]) => isLink(stamp) || isLink(before.get(path))),
    // Of a link missing it may be known no more than of a file: see take().
    ...missing.filter(([, stamp]) => still && isLink(stamp)),
  ].map(([path]) => path).sort();
  const failed = changed.filter(([, stamp]) => isUnread(stamp)).map(([path, why]) => ({ path, why }));
  // What was in a folder that is named so far, as a link to it or for one that cannot be read, is not
  // named besides, nor looked for.
  const isNamed = within([...links, ...failed.map(({ path }) => path)]);
  const gone = new Set(missing.filter(([path, stamp]) => !isNamed(path) && !isLink(stamp) && !isUnread(stamp)).map(([path]) => path));
  const given = [];
  const left = [];
  const kept = [];
  const twins = [];
  const stands = new Map();
  // The files moved into place, by what the file system knows each by, whatever its name.
  const placed = new Map();
  let parts = 0;
  // The parts being written, which go too where this process ends before they are moved into place.
  const writing = new Set();
  // And the files that stand aside while they are given another name, which go back.
  const aside = new Set();
  const clears = () => {
    writing.forEach((part) => rmSync(part, { force: true }));
    for (const one of aside) if (existsSync(one)) putBack(one, nameAside(basename(one)));
  };
  process.once('exit', clears);

  // The name by which a file the script gave another name, such as one of another case, stands in the
  // site's folder at `path` as `there`, where the file system takes the two names for one: found by the
  // file itself, since only the file system knows which names those are.
  const renamed = async (path, there) => {
    if (!whole || there === null || stood.has(path)) return undefined;
    const old = [...gone].find((one) => stood.get(one)?.node === there.node);
    return old !== undefined && (await standsAt(join(site, old)))?.node === there.node ? old : undefined;
  };

  // The other file whose name the site's folder takes for the new one `path`, `there` standing at both,
  // where the copy holds the two, or undefined: found by the file itself, as by renamed().
  const twinOf = async (path, there) => {
    if (there === null || stood.has(path)) return undefined;
    const other = placed.get(there.node) ?? (whole ? [...stood].find(([one, was]) => was.node === there.node && now.has(one))?.[0] : undefined);
    return other !== undefined && other !== path && (await standsAt(join(site, other)))?.node === there.node ? other : undefined;
  };

  // The files given another name, each path to the one it had, and putRenamed() for one of them.
  const renamedFrom = new Map();
  const renames = async (part, old, to, there) => {
    const beside = join(site, dirname(old), asideOf(id, parts += 1, basename(old)));
    aside.add(beside);
    try {
      return await putRenamed(part, join(site, old), to, { aside: beside, was: there, isStill, moves: moveAside });
    } catch (error) {
      if (existsSync(beside)) putBack(beside, basename(old));
      throw error;
    } finally {
      aside.delete(beside);
    }
  };

  // Writes the copy's file at `path`, which stood as `stamp` when it was listed, into its place: whether
  // it did, or left the site's folder as it is.
  const place = async (path, stamp) => {
    const from = join(copy, path);
    const to = join(site, path);
    const there = await standsAt(to);
    if (there?.stamp === FOLDER) {
      stands.set(path, 'folder');
      return null;
    }
    const old = await renamed(path, there);
    if (old !== undefined) {
      // What stands by the old name is the new one's to take the place of, or to be left.
      gone.delete(old);
      renamedFrom.set(path, old);
    }
    const was = stood.get(old ?? path);
    // Where what stands there, `now`, is another file by a name taken for this, says so.
    const leaves = async (now) => {
      const as = await twinOf(path, now);
      if (as === undefined) return left;
      twins.push({ path, as });
      return null;
    };
    const stays = (!whole && there !== null) || !isAsItStood(there, was);
    if (stays && await leaves(there) === null) return null;
    // What `konzilo dev` has brought to the copy again is as the site's folder has it.
    if ((stays || (followed && old === undefined)) && alike(from, to)) return null;
    if (stays) return left;
    const above = there === null ? await fileAbove(site, path) : null;
    if (above !== null) {
      stands.set(above, 'file');
      return null;
    }
    const part = join(dirname(to), partOf(id, parts += 1));
    writing.add(part);
    try {
      await mkdir(dirname(to), { recursive: true });
      await copyTo(from, part);
      // Whole only where the copy's file still stands as it did; and a save of a person's meanwhile is
      // theirs.
      if ((await standsAt(from))?.stamp !== stamp) return left;
      const then = await standsAt(to);
      if (!isAsItStood(then, was)) return leaves(then);
      placed.set((await standsAt(part)).node, path);
      if (there === null) {
        if (!await putNew(part, to, linkFile)) return leaves(await standsAt(to));
      } else {
        // A folder's name alone, or the file's own.
        if (old === undefined || basename(old) === basename(path)) await rename(part, to);
        else if (!await renames(part, old, to, there)) return left;
      }
      writing.delete(part);
      return given;
    } finally {
      if (writing.has(part)) await rm(part, { force: true });
      writing.delete(part);
    }
  };

  // Takes the site's file at `path` away, as the script did the copy's, where it stands as it stood and
  // the copy still has none; but none of a folder that the script made a file of, once it is known that
  // the file is not given.
  const take = async (path) => {
    const there = await standsAt(join(site, path));
    if (there === null || within([...stands.keys()])(path)) return null;
    const instead = await standsAt(join(copy, path));
    if (whole && instead?.stamp === FOLDER) {
      stands.set(path, 'file');
      return null;
    }
    if (!whole || !isAsItStood(there, stood.get(path)) || instead !== null) return still ? left : null;
    if (followed) return kept;
    await rm(join(site, path));
    return given;
  };

  // `act(path, stamp)` on each of `files`, some at a time, each path then among what came of it.
  const all = async (files, act) => {
    const next = files.values();
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (const [path, stamp] of next) {
        try {
          (await act(path, stamp))?.push(path);
        } catch (error) {
          failed.push({ path, why: error.message });
        }
      }
    }));
  };
  const written = changed.filter(([path]) => !isNamed(path));
  const long = setTimeout(lasts, saidAfter, written.length + gone.size);
  // Beside a `konzilo dev` a file that differs may be one it brought there from what stood in the place of
  // the person's own for a while, which it lays over that at a later look. place() then finds it alike, or
  // no longer the one that was listed; what the script wrote it leaves alone.
  if (followed && written.some(([path]) => stood.has(path) && !alike(join(copy, path), join(site, path)))) await pause(FOLLOWS);
  await all(written, place);
  await all([...gone].map((path) => [path]), take);
  const isTold = new Set([...left, ...failed.map(({ path }) => path)]);
  const names = (await namedAsBefore(site, renamedFrom)).filter(({ path }) => !isTold.has(path));
  clearTimeout(long);
  process.off('exit', clears);
  if (left.length + kept.length > 0) await pause(FOLLOWS);
  const unlike = (paths) => paths.filter((path) => !alike(join(copy, path), join(site, path))).sort();
  return { given: given.sort(), left: unlike(left), kept: unlike(kept), links, failed, fictions, twins: twins.sort(byPath), stands: [...stands].map(([path, is]) => ({ path, is })).sort(byPath), names };
}

// Removes from `site` the files that the runs `ids`, killed as they gave back, had not moved into place,
// and puts back those they had moved aside, but in a folder that cannot be read, where no run can have
// written one.
export function clearParts(site, ids) {
  const theirs = ids.map((id) => partOf(id, 0).replace(/0\.part$/, ''));
  const walk = (at) => {
    let entries;
    try {
      entries = readdirSync(at, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (at === site && NEVER.includes(entry.name)) continue;
      const path = join(at, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && theirs.some((start) => entry.name.startsWith(start))) {
        if (nameAside(entry.name) === null) rmSync(path, { force: true });
        else putBack(path, nameAside(entry.name));
      }
    }
  };
  if (theirs.length > 0) walk(site);
}
