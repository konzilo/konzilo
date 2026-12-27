// What a work copy of the site's code holds beside that code (prepare-site.sh, ADR 0031): only what
// the copy itself makes or is given. Whatever else is there the site's folder held at an earlier
// start and no longer does, such as a page a person has taken away, and it would still be built, and
// still be public. Beside the code, a copy holds:
//
// - node_modules, dist and .astro, which npm, the image's links and Astro write, and the
//   node_modules npm keeps in a workspace's folder;
// - what the program that has the copy leaves out of it, its content, which it writes there itself;
// - the demo content laid in a developer's copy of a site with no content of its own, whose files whoever
//   lays it in notes, and brings up to date itself (src/developer/demo-in-copy.js);
// - Konzilo's built-in templates, for a site with none of its own, which whoever has the copy made brings
//   up to date itself (src/built-in-templates.js);
// - what an install made among the code, wherever it made it: the lock npm writes for a site that has
//   none, and what the install scripts of the site, of its workspaces and of its packages wrote.
//
// No start makes the last again until the next install, and nothing in the copy tells it from a page
// taken away. So an install is made in a folder of its own, <work>/install/site, from the site's code
// and npm's own lock alone, as in a new copy: every script runs, and what is there beside the code
// once it has ended, the install made. That is noted, in node_modules/.konzilo-made-by-install, and
// the whole takes the copy's place. Until then the copy is left as it was, so that an install that
// fails, or is stopped, takes nothing from it, for this release or for an earlier one.
//
// The note holds `files`, what the install made that the site's folder does not hold, and `written`,
// what it wrote that the folder holds too, as where a person's own `npm install` on their computer
// made the same there. Once the folder holds one of those no more, only an install tells whether the
// copy should. Where the site has npm workspaces, `stood` says how each of those in one stood in the
// site's folder at the install, by its path: until a person has made it anew there, the copy keeps
// what the install made, which is of the workspace's source as it now is.
//
//   node site-copy.js <command> <the site's folder> <the program's work folder> <what installed-from.js gives> [--exclude=./<what the program leaves out>]...
//
// - `standing` says whether the copy needs an install: `installed`, none; `changed`, for the site's
//   dependencies are installed from something else than they were; or `unsure`, for they are not, but
//   nothing tells what the copy should hold, as in one an earlier release made. It writes what of the
//   site's folder no copy is given, a pattern for tar on each line, in <work>/left-out.
// - `begin`, once the site's code is in the install's folder, readies that for npm.
// - `check`, once npm has ended there, refuses an install that lacks what a copy nothing has changed
//   for has.
// - `take`, after that, notes what it made and what it was installed from, and puts it in the copy's
//   place.
// - `clear`, before the site's code is copied into a copy that is kept, takes away what is no longer
//   to be there; from a copy without a note, nothing. It adds what of the site's code is not to be
//   copied over what the copy holds to <work>/left-out: what an install made anew, and every file the
//   copy holds already as the site's folder has it, since Astro's dev server, which may run in a
//   developer's copy meanwhile, starts again for a configuration written anew, though it says the same,
//   and gives no answer until it has.

import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { holdsOwnTemplates, templateFiles } from '../../src/built-in-templates.js';
import { demoIn, hasContent } from '../../src/developer/demo-laid.js';
import { alike } from '../../src/files-alike.js';
import { openFolder, openFolders } from '../../src/open-folders.js';
import { ANYWHERE, AT_TOP } from '../../src/site-left-out.js';
import { workspacesOf } from '../../src/site-workspaces.js';

const MADE_THERE = ['node_modules', 'dist', '.astro'];
// What is beside the site's code in its folder and no copy is given.
const NEVER_THERE = AT_TOP.filter((name) => !MADE_THERE.includes(name));
const LOCK = 'package-lock.json';
const RECORD = 'node_modules/.konzilo-installed-from';
const NOTE = 'node_modules/.konzilo-made-by-install';

const COMMANDS = { standing, begin, check, take, clear };
const [command, siteFolder, workFolder, installedFrom, ...options] = process.argv.slice(2);
if (!Object.hasOwn(COMMANDS, command) || !installedFrom) {
  console.error(`usage: site-copy.js ${Object.keys(COMMANDS).join('|')} <the site's folder> <the work folder> <what it is installed from> [--exclude=./<name>]...`);
  process.exit(2);
}
const site = resolve(siteFolder);
const work = resolve(workFolder);
const copy = join(work, 'site');
const install = join(work, 'install/site');
// Made as npm begins, so that what it writes is younger.
const BEGUN = join(work, 'install/begun');
// What the copy held that an install takes the place of, until prepare-site.sh removes the folder.
const REPLACED = join(work, 'install/replaced');
const leftOut = options.map((option) => option.replace(/^--exclude=\.\//, ''));
const own = new Set([...MADE_THERE, ...leftOut]);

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

// Hands `found(path, kind, given)` each entry of the site's code in `folder`, the copy or the
// install's, but its own and any node_modules, by its path: `given` the kind the site's folder holds
// there, or undefined where it holds none; a folder after what is in it, and opened, whoever closed it.
function walk(folder, found, path = '') {
  const given = entriesOf(site, path);
  if (given === null) return;
  if (path === '') for (const name of NEVER_THERE) given.delete(name);
  openFolder(join(folder, path));
  for (const [name, kind] of entriesOf(folder, path) ?? []) {
    if (name === 'node_modules' || (path === '' && own.has(name))) continue;
    const at = join(path, name);
    if (kind === 'folder' && [undefined, 'folder'].includes(given.get(name))) walk(folder, found, at);
    found(at, kind, given.get(name));
  }
}

// Whether something is at `path`, be it a link that leads nowhere.
function there(path) {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

// Without these two nothing can be told of the copy.
for (const path of [copy, join(copy, 'node_modules')]) openFolder(path);

const record = existsSync(join(copy, RECORD)) ? readFileSync(join(copy, RECORD), 'utf8').trim() : null;

// The note of the copy's last install, { from, files, written }, or null where it has none, or one
// of an earlier install than the record's.
function noted() {
  try {
    const note = JSON.parse(readFileSync(join(copy, NOTE), 'utf8'));
    return Array.isArray(note.files) && Array.isArray(note.written) && (record === null || note.from === record) ? note : null;
  } catch {
    return null;
  }
}

// Writes what tar is not to copy of the site's folder, a pattern on each line: what no copy is given
// (src/site-left-out.js), and the files `kept`, by their paths, over which the copy keeps its own.
function leavesOut(kept = []) {
  const literal = kept.filter((path) => !path.includes('\n')).map((path) => path.replace(/[\\*?[\]]/g, '\\$&'));
  writeFileSync(join(work, 'left-out'), [...ANYWHERE, ...[...AT_TOP, ...literal].map((path) => `./${path}`)].map((line) => `${line}\n`).join(''));
}

function standing() {
  leavesOut();
  const note = noted();
  if (record !== installedFrom) console.log('changed');
  else console.log(note !== null && note.written.every((path) => there(join(site, path))) ? 'installed' : 'unsure');
}

function begin() {
  // The next install goes on from a lock npm wrote. In a copy without a note, one the site does not
  // hold is taken for npm's.
  const note = noted();
  const npms = note === null ? record !== null : note.files.includes(LOCK);
  if (npms && !there(join(site, LOCK)) && existsSync(join(copy, LOCK))) copyFileSync(join(copy, LOCK), join(install, LOCK));
  writeFileSync(BEGUN, '');
}

// The packages the lock at `path` names, each by its folder, or null where there is no such lock.
function packagesOf(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8')).packages ?? {};
  } catch {
    return null;
  }
}

// Each optional package in `folder`, by npm's own account of what it installed there.
const optionalIn = (folder) => Object.entries(packagesOf(join(folder, 'node_modules/.package-lock.json')) ?? {}).filter(([, { optional }]) => optional).map(([path]) => path);

// npm ends well where it could not fetch an optional package, as many hold a program for one
// platform, and leaves it out. Installed from the same, a copy has the same, so one that the site
// still names is missing for that alone.
function check() {
  if (record !== installedFrom) return;
  const named = packagesOf(join(install, LOCK));
  const has = new Set(optionalIn(install));
  const lacks = optionalIn(copy).filter((path) => !has.has(path) && (named === null || Object.hasOwn(named, path)));
  if (lacks.length === 0) return;
  console.error(`npm could not fetch ${lacks.join(', ')}, which the copy has`);
  process.exitCode = 1;
}

// How the file at `path` in the site's folder stands, or null where there is none, or one touched
// after `by`, a moment in ms.
function stands(path, by = Infinity) {
  const stat = lstatSync(join(site, path), { throwIfNoEntry: false });
  return stat?.isFile() && stat.ctimeMs <= by ? `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}` : null;
}

function take() {
  const begun = statSync(BEGUN).mtimeMs;
  const files = [];
  const written = [];
  walk(install, (path, kind, given) => {
    if (given === undefined) {
      // A folder is there by what is in it; one with nothing in it, which a script made for a build
      // to write in, by itself.
      if (kind !== 'folder' || readdirSync(join(install, path)).length === 0) files.push(path);
    } else if (given !== kind || (kind !== 'folder' && lstatSync(join(install, path)).ctimeMs > begun)) written.push(path);
  });
  const workspaces = there(join(install, 'package.json')) ? workspacesOf(site, JSON.parse(readFileSync(join(install, 'package.json'), 'utf8'))) : [];
  // One a person has made anew since npm began is newer than what npm was given.
  const stood = written.filter((path) => workspaces.some((folder) => path.startsWith(`${folder}/`))).map((path) => [path, stands(path, begun)]);
  mkdirSync(join(install, 'node_modules'), { recursive: true });
  writeFileSync(join(install, NOTE), JSON.stringify({ from: installedFrom, files: files.sort(), written: written.sort(), ...(stood.length > 0 ? { stood: Object.fromEntries(stood) } : {}) }));
  writeFileSync(join(install, RECORD), `${installedFrom}\n`);

  // By renames alone, the copy's own record gone first and node_modules last, which brings the new
  // one, so that a stop on the way, however unlikely, leaves a copy that any release installs again.
  rmSync(join(copy, RECORD), { force: true });
  mkdirSync(REPLACED);
  // A folder is moved to another by who may write in it.
  const moves = (from, to) => {
    openFolder(from);
    renameSync(from, to);
  };
  const put = (name) => {
    if (there(join(copy, name))) moves(join(copy, name), join(REPLACED, name));
    if (there(join(install, name))) moves(join(install, name), join(copy, name));
  };
  const made = readdirSync(install).filter((name) => !leftOut.includes(name));
  for (const name of new Set([...readdirSync(copy).filter((held) => !own.has(held)), ...made])) if (name !== 'node_modules') put(name);
  // Astro's caches, which an install has no part in, and which spare a build every image it has made.
  for (const [name] of entriesOf(copy, 'node_modules') ?? []) {
    if (name.startsWith('.astro') && !there(join(install, 'node_modules', name))) moves(join(copy, 'node_modules', name), join(install, 'node_modules', name));
  }
  put('node_modules');
}

// Whether the copy holds what the site's folder does at `path`, of the kind `kind` in both: a link that
// leads to the same, or a file that says the same and that its owner may do the same with. Not where
// either is gone as it is looked at.
function asInSite(path, kind) {
  const [one, other] = [join(site, path), join(copy, path)];
  try {
    if (kind === 'link') return readlinkSync(one) === readlinkSync(other);
    const modes = [one, other].map((file) => lstatSync(file).mode & 0o700);
    return kind === 'file' && modes[0] === modes[1] && alike(one, other);
  } catch {
    return false;
  }
}

function clear() {
  const note = noted();
  const keeps = Object.entries(note?.stood ?? {}).filter(([path, stood]) => stood !== null && stood === stands(path) && there(join(copy, path))).map(([path]) => path);
  if (note === null) {
    leavesOut(keeps);
    return;
  }
  const laid = new Set([...(hasContent(site) ? [] : demoIn(work)), ...(holdsOwnTemplates(site) ? [] : templateFiles())]);
  const files = new Set(note.files);
  const written = new Set(note.written);
  walk(copy, (path, kind, given) => {
    if (given === kind) {
      if (files.delete(path)) written.add(path);
      if (kind !== 'folder' && asInSite(path, kind)) keeps.push(path);
    } else if (given === undefined && (files.has(path) || written.has(path) || (kind === 'file' && laid.has(path)))) {
      return;
    } else if (kind !== 'folder' || given !== undefined) {
      openFolders(join(copy, path));
      rmSync(join(copy, path), { recursive: true, force: true });
    } else {
      // Empty, but where it holds what stays.
      try {
        rmdirSync(join(copy, path));
      } catch (error) {
        if (!['ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
      }
    }
  });
  leavesOut(keeps);
  if (written.size > note.written.length) writeFileSync(join(copy, NOTE), JSON.stringify({ ...note, files: [...files], written: [...written].sort() }));
}

COMMANDS[command]();
