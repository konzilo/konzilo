// What a work copy of the site's code holds beside that code (prepare-site.sh, ADR 0011): only what
// the copy itself makes or is given. Whatever else is there the site's folder held at an earlier
// start and no longer does, such as a page a person has taken away, and it would still be built, and
// still be public. Beside the code, a copy holds:
//
// - node_modules, dist and .astro, which npm, the image's links and Astro write;
// - what the program that has the copy leaves out of it, its content, which it writes there itself;
// - what an install made among the code: the lock npm writes for a site that has none, and what the
//   site's own install scripts wrote. No start makes them again until the next install, so each
//   install notes them, in node_modules/.konzilo-made-by-install.
//
// `clear`, before the code is copied in, takes away the rest, compared name by name with the site's
// folder, and the record of the last install where the copy needs another, for the site's
// dependencies are installed from something else, or the site has an install script and a copy older
// than the note tells nothing of what that made. `note`, once an install has ended, writes the note.
//
//   node site-copy.js clear|note <the site's folder> <the work copy> <what installed-from.js gives> [--exclude=./<what the program leaves out>]...

import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MADE_THERE = ['node_modules', 'dist', '.astro'];
// What is beside the site's code in its folder and no copy is given, as prepare-site.sh leaves out.
const NEVER_THERE = ['.git', 'local-secrets', '.env', 'server.env'];
const LOCK = 'package-lock.json';
// The scripts of a package's own that npm runs as it installs what the package depends on.
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare'];

const [command, siteFolder, copyFolder, installedFrom, ...leftOut] = process.argv.slice(2);
if (!['clear', 'note'].includes(command) || !installedFrom) {
  console.error('usage: site-copy.js clear|note <the site\'s folder> <the work copy> <what it is installed from> [--exclude=./<name>]...');
  process.exit(2);
}
const site = resolve(siteFolder);
const copy = resolve(copyFolder);
const RECORD = join(copy, 'node_modules/.konzilo-installed-from');
const NOTE = join(copy, 'node_modules/.konzilo-made-by-install');
const own = new Set([...MADE_THERE, ...leftOut.map((option) => option.replace(/^--exclude=\.\//, ''))]);

const kindOf = (entry) => (entry.isDirectory() ? 'folder' : entry.isSymbolicLink() ? 'link' : 'file');

// What the folder at `path` below `root` holds, each entry's kind by its name; empty where there is
// none; or null where it cannot be read, so that nothing can be said to be gone from it.
function entriesOf(root, path) {
  try {
    return new Map(readdirSync(join(root, path), { withFileTypes: true }).map((entry) => [entry.name, kindOf(entry)]));
  } catch (error) {
    return ['ENOENT', 'ENOTDIR'].includes(error.code) ? new Map() : null;
  }
}

// Hands `found(path, kind, given)` each entry of the copy but its own, by its path, that the site's
// code does not hold as the same kind, `given` the kind it holds there, or undefined where it holds
// none; a folder after what is in it.
function beside(found, path = '') {
  const given = entriesOf(site, path);
  if (given === null) return;
  if (path === '') for (const name of NEVER_THERE) given.delete(name);
  for (const [name, kind] of entriesOf(copy, path) ?? []) {
    if (path === '' && own.has(name)) continue;
    const at = join(path, name);
    if (kind === 'folder' && [undefined, 'folder'].includes(given.get(name))) beside(found, at);
    if (given.get(name) !== kind) found(at, kind, given.get(name));
  }
}

// What the last install to end made among the code, as it noted, { from, files }, or null.
function noted() {
  try {
    return JSON.parse(readFileSync(NOTE, 'utf8'));
  } catch {
    return null;
  }
}

function clear() {
  const record = existsSync(RECORD) ? readFileSync(RECORD, 'utf8').trim() : null;
  const note = noted();
  const known = note !== null && (record === null || note.from === record);
  const scripts = JSON.parse(readFileSync(join(site, 'package.json'), 'utf8')).scripts ?? {};
  const stands = record === installedFrom && (known || !INSTALL_SCRIPTS.some((name) => Object.hasOwn(scripts, name)));
  // A lock npm wrote stays for the next install too, which goes on from it; in a copy older than the
  // note, one the site does not hold is taken for npm's.
  const lock = known ? note.files.includes(LOCK) : record !== null;
  const staying = new Set([...(stands && known ? note.files : []), ...(lock ? [LOCK] : [])]);
  if (!stands) rmSync(RECORD, { force: true });
  beside((path, kind, given) => {
    if (given === undefined && staying.has(path)) return;
    if (kind !== 'folder' || given !== undefined) {
      rmSync(join(copy, path), { recursive: true, force: true });
      return;
    }
    // Empty, but where it holds what stays.
    try {
      rmdirSync(join(copy, path));
    } catch (error) {
      if (!['ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
    }
  });
}

function note() {
  const files = [];
  beside((path, kind) => {
    if (kind !== 'folder') files.push(path);
  });
  writeFileSync(NOTE, JSON.stringify({ from: installedFrom, files: files.sort() }));
}

if (command === 'clear') clear();
else note();
