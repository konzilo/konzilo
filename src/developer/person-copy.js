// What the container `person` of a local copy does (ADR 0011, compose/person.yaml), as the person
// whose files the containers' user may not read: it copies the site's folder and the local passwords
// into two volumes, which the services mount in their place. What it writes is the person's own, of
// the containers' group, for that group to read and for no one else.

import { chmodSync, chownSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

import { NEVER } from './follow.js';

// What no service reads in the site's folder; its history, `.git`, an export takes.
const LEFT_OUT = NEVER.filter((name) => name !== '.git');

// The modes of the copy's folders and files. What is made in a folder has that folder's group, the
// containers', as the volume's own folder is set to give it (compose/builder/Dockerfile); a file
// copied is given it, since on Linux Node's copy has the group of the one it copies.
const FOLDER = 0o2770;
const FILE = 0o640;
const EXECUTABLE = 0o750;

// Copies the file `from` to `path`, a new one, of the group `group`, with the mode `mode`.
function copyFile(from, path, { group, mode }) {
  copyFileSync(from, path);
  chownSync(path, -1, group);
  chmodSync(path, mode);
}

// What is at `path`, no link followed, or null.
function at(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

const kindOf = (stat) => (stat?.isDirectory() ? 'folder' : stat?.isSymbolicLink() ? 'link' : stat?.isFile() ? 'file' : null);
const executable = (stat) => (stat.mode & 0o100) !== 0;
const moment = (stat) => Math.trunc(stat.mtimeMs);
const same = (one, other) => one.size === other.size && moment(one) === moment(other) && executable(one) === executable(other);

// Has the folder `to` hold what the site's folder `from` holds, as it now is: what has changed since
// it was last copied is put in place, each file whole, and what is gone taken away. An error that
// names the file where one of the site's cannot be read.
export function copySite({ from, to }) {
  const group = statSync(to).gid;
  const reading = (path, read) => {
    try {
      return read(join(from, path));
    } catch (error) {
      // Gone while it was looked at.
      if (error.code === 'ENOENT') return null;
      throw new Error(`the site's ${path || 'folder'} cannot be read: ${error.code ?? error.message}`);
    }
  };
  const put = (path, stat) => {
    const beside = join(to, `.konzilo-${randomBytes(6).toString('hex')}`);
    try {
      if (reading(path, (file) => (copyFile(file, beside, { group, mode: executable(stat) ? EXECUTABLE : FILE }), true)) === null) return;
      utimesSync(beside, new Date(moment(stat)), new Date(moment(stat)));
      renameSync(beside, join(to, path));
    } finally {
      rmSync(beside, { force: true });
    }
  };
  const copy = (folder) => {
    const names = (reading(folder, readdirSync) ?? []).filter((name) => folder !== '' || !LEFT_OUT.includes(name));
    for (const name of readdirSync(join(to, folder))) if (!names.includes(name)) rmSync(join(to, folder, name), { recursive: true, force: true });
    for (const name of names) {
      const path = join(folder, name);
      const stat = reading(path, at);
      const kind = kindOf(stat);
      const target = join(to, path);
      const there = at(target);
      if (there && kindOf(there) !== kind) rmSync(target, { recursive: true, force: true });
      if (kind === 'folder') {
        if (kindOf(there) !== 'folder') {
          mkdirSync(target);
          chmodSync(target, FOLDER);
        }
        copy(path);
      } else if (kind === 'link') {
        const leads = reading(path, readlinkSync);
        if (kindOf(there) === 'link' && readlinkSync(target) === leads) continue;
        rmSync(target, { force: true });
        if (leads !== null) symlinkSync(leads, target);
      } else if (kind === 'file' && !(kindOf(there) === 'file' && same(stat, there))) {
        put(path, stat);
      }
    }
  };
  copy('');
}

// A person's password of their own, by its file's name (src/people.js).
const OWN_PASSWORD = /^account-password-./;
// The secret of Forgejo's first start's that stays Compose's: mounted in the folder of the copied
// passwords, which that container only reads, on a file of its name there.
const MOUNTED_THERE = 'forgejo-smtp-password';

// Has the folder `to` hold the passwords the services are given, each file of the folder `given`,
// and each person's of their own in the folder of a local copy's secrets, `folder`, and nothing else.
export function copyPasswords({ given, folder, to }) {
  const group = statSync(to).gid;
  const from = new Map([
    ...(existsSync(folder) ? readdirSync(folder) : []).filter((name) => OWN_PASSWORD.test(name)).map((name) => [name, join(folder, name)]),
    ...readdirSync(given).map((name) => [name, join(given, name)]),
  ]);
  for (const name of readdirSync(to)) if (!from.has(name) && name !== MOUNTED_THERE) rmSync(join(to, name), { recursive: true, force: true });
  for (const [name, file] of from) {
    const beside = join(to, `.konzilo-${name}`);
    try {
      copyFile(file, beside, { group, mode: FILE });
    } catch (error) {
      throw new Error(`the password file ${name} cannot be read: ${error.code ?? error.message}`);
    }
    renameSync(beside, join(to, name));
  }
  if (!existsSync(join(to, MOUNTED_THERE))) {
    writeFileSync(join(to, MOUNTED_THERE), '');
    chmodSync(join(to, MOUNTED_THERE), FILE);
  }
}
