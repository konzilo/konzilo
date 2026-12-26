// What the container `person` of a local copy does (ADR 0011, compose/person.yaml), as the person
// whose files the containers' user may not read: it copies the site's folder and the local passwords
// into two volumes, which the services mount in their place. What it writes is the person's own, of
// the containers' group, for that group to read and for no one else.
//
// Two of them may be at work at once, as while `konzilo export` runs beside `konzilo up`. Each file
// is written beside the others, under a name of its own, and put in place whole; neither takes away
// what the other is writing; and where one finds that the other, or the person, was there first, it
// goes through the site once more.

import { chmodSync, chownSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

import { copyToSync } from './copy-file.js';
import { entriesIn, entryAt, executable, holds, siteEntries, wordOf } from './site-standing.js';

// The modes of the copy's folders and files. What is made in a folder has that folder's group, the
// containers', as the volume's own folder is set to give it (compose/builder/Dockerfile); a file
// copied is given it besides, whatever the volume's folder is set to. The group may
// write in a folder, though no service can, whose mount is read-only: two people who share one
// Docker and one site are two owners there, and each brings the copy up to now by that group.
const FOLDER = 0o2770;
const FILE = 0o640;
const EXECUTABLE = 0o750;

// A file while it is written, at the top of its volume, and how long after it was last touched, `now`
// the clock, it is taken for one that a stopped copy left, in milliseconds.
const BESIDE = /^\.konzilo-[0-9a-f]{12}$/;
const LEFT_AFTER = 10 * 60 * 1000;
const newBeside = () => `.konzilo-${randomBytes(6).toString('hex')}`;
const atWork = (name, stat, now) => BESIDE.test(name) && now() - stat.ctimeMs < LEFT_AFTER;

// How many times a copy goes through what it copies, and what it meets where another copy at work,
// or the person, was there first.
const TIMES = 5;
const MET = ['ENOENT', 'EEXIST', 'ENOTEMPTY', 'ENOTDIR', 'EISDIR'];

// Why `what` cannot be read, by Node's error, and what to do about it.
const CLOSED = ['EACCES', 'EPERM'];
function unread(what, error) {
  const why = CLOSED.includes(error.code)
    ? `it belongs to another account, or its mode keeps you out (${error.code}). Make it yours to read, and run konzilo up, or konzilo export, again`
    : error.code ?? error.message;
  return new Error(`${what} cannot be read: ${why}`);
}
const ofSite = (path) => `the site's ${path || 'folder'}`;
function unreadOfSite(path, error) {
  if (error.code === 'ENOENT' && path !== '') return new Error(`${ofSite(path)} has a name that is not in UTF-8, so the services cannot be given it. Give it another name, and run konzilo up, or konzilo export, again`);
  return unread(ofSite(path), error);
}

// Does `work`, which writes `what` in the volume, and says so where that fails.
const FULL = ['ENOSPC', 'EDQUOT'];
function writing(what, work) {
  try {
    return work();
  } catch (error) {
    const why = FULL.includes(error.code) ? `Docker has no room left for it (${error.code}). Make room, and run konzilo up, or konzilo export, again` : error.code ?? error.message;
    throw Object.assign(new Error(`${what} cannot be copied for the services: ${why}`), { met: MET.includes(error.code) });
  }
}

// Goes through `copy()` until it says that nothing changed meanwhile, a few times at most.
function whole(copy) {
  for (let time = 1; ; time += 1) {
    try {
      if (copy() || time === TIMES) return;
    } catch (error) {
      if (!error.met || time === TIMES) throw error;
    }
  }
}

// Puts the file `from` in place at `path` in the volume `to`, whole, of the group `group`, with the
// mode `mode`, and the moment `moment` where given; `what` names it.
function putFile(from, { to, path, group, mode, moment, what }) {
  const beside = join(to, newBeside());
  try {
    writing(what, () => {
      copyToSync(from, beside);
      chownSync(beside, -1, group);
      chmodSync(beside, mode);
      if (moment !== undefined) utimesSync(beside, moment, moment);
      renameSync(beside, join(to, path));
    });
  } finally {
    rmSync(beside, { force: true });
  }
}

// Has the folder `to` hold what the site's folder `from` holds, as it now is: what has changed since
// it was last copied is put in place, each file whole, and what is gone taken away. An error that
// names the file where one of the site's cannot be read, or cannot be copied.
export function copySite({ from, to, now = Date.now }) {
  const group = statSync(to).gid;
  const failing = (path, error) => { throw unreadOfSite(path, error); };
  // The site's entry at `path` as it now is, readable where it is a file, or null where it is gone.
  const asItIs = (path) => {
    try {
      const entry = entryAt(join(from, path));
      if (entry.kind === 'file') closeSync(openSync(join(from, path), 'r'));
      return entry;
    } catch (error) {
      return error.code === 'ENOENT' ? null : failing(path, error);
    }
  };
  whole(() => {
    // The copy first, so that what is there and not in the site is gone from the site, and never what
    // another copy at work has taken since.
    const there = entriesIn(to, { unread: (path, error) => { throw unread(`the copy's ${path || 'folder'}`, error); } });
    const site = siteEntries(from, { unread: failing });
    for (const [path, { kind, stat }] of there) {
      if (site.get(path)?.kind !== kind && !atWork(path, stat, now)) writing(ofSite(path), () => rmSync(join(to, path), { recursive: true, force: true }));
    }
    let settled = true;
    for (const [path, listed] of site) {
      if (holds(there.get(path), listed)) continue;
      const entry = asItIs(path);
      if (entry?.kind !== listed.kind) {
        settled = false;
        continue;
      }
      const target = join(to, path);
      if (entry.kind === 'folder') {
        writing(ofSite(path), () => mkdirSync(target, { recursive: true }) !== undefined && chmodSync(target, FOLDER));
      } else if (entry.kind === 'link') {
        const beside = join(to, newBeside());
        writing(ofSite(path), () => {
          symlinkSync(entry.leads, beside);
          renameSync(beside, target);
        });
      } else {
        const { stat } = entry;
        putFile(join(from, path), { to, path, group, mode: executable(stat) ? EXECUTABLE : FILE, moment: new Date(Math.trunc(stat.mtimeMs)), what: ofSite(path) });
        const after = asItIs(path);
        if (after === null || wordOf(after) !== wordOf(entry)) settled = false;
      }
    }
    return settled;
  });
}

// An account's password of its own, by its file's name (src/people.js).
export const OWN_PASSWORD = /^account-password-./;
// The secret of Forgejo's first start's that stays Compose's: mounted in the folder of the copied
// passwords, which that container only reads, on a file of its name there.
const MOUNTED_THERE = 'forgejo-smtp-password';

// Has the folder `to` hold the passwords the services are given, each file of the folder `given`,
// and each account's own in the folder of a local copy's secrets, `folder`, and nothing else.
export function copyPasswords({ given, folder, to, now = Date.now }) {
  const group = statSync(to).gid;
  whole(() => {
    const there = entriesIn(to);
    const from = new Map([
      ...(existsSync(folder) ? readdirSync(folder) : []).filter((name) => OWN_PASSWORD.test(name)).map((name) => [name, join(folder, name)]),
      ...readdirSync(given).map((name) => [name, join(given, name)]),
    ]);
    for (const [path, { stat }] of there) {
      if (!from.has(path) && path !== MOUNTED_THERE && !atWork(path, stat, now)) writing(`the password file ${path}`, () => rmSync(join(to, path), { recursive: true, force: true }));
    }
    for (const [name, file] of from) {
      const what = `the password file ${name}`;
      try {
        closeSync(openSync(file, 'r'));
      } catch (error) {
        throw unread(what, error);
      }
      putFile(file, { to, path: name, group, mode: FILE, what });
    }
    if (!there.has(MOUNTED_THERE)) {
      writing(`the password file ${MOUNTED_THERE}`, () => {
        writeFileSync(join(to, MOUNTED_THERE), '');
        chmodSync(join(to, MOUNTED_THERE), FILE);
      });
    }
    return true;
  });
}
