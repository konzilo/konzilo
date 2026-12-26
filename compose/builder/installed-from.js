// What a site's dependencies are installed from, as one hash, which prepare-site.sh keeps beside
// an install that ended and compares at the next start: the site's package.json, its lock and
// its .npmrc, each as it is or as absent; for each package of its own the site pins by a path, a
// tarball's bytes, such as one in the site's vendor/, or what a folder's package ships: its
// package.json and what its `files` names, or, where it names none, every file but its
// node_modules and what a dot hides; and the Node and the platform it was installed for. For each
// npm workspace of the site's own it is the workspace's source, its package.json among it, and what
// that pins by a path, but nothing that is made there: a node_modules, a dist, what a dot hides and what
// the site's .gitignore files name (src/site-workspaces.js); a site with no workspaces adds nothing to
// the hash. What a pinned folder holds beside what its package ships, a test's or a build's output,
// counts for nothing, and a file it ships that cannot be read is named.
//
//   node installed-from.js <the site's folder>

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, readlinkSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { ignoredIn, isNoSource, workspacesOf } from '../../src/site-workspaces.js';

const site = resolve(process.argv[2]);
const hash = createHash('sha256');

// By code units, since a sort by the machine's language would differ between machines.
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Each part into the hash, apart from the next.
const hashParts = (...parts) => {
  for (const part of parts) hash.update(part).update('\0');
};

const contentsOf = (path) => {
  try {
    return readFileSync(path);
  } catch (error) {
    throw new Error(`installed-from: cannot read ${path}: ${error.code ?? error.message}`);
  }
};

// The file at `path`, under `name`, as it is or as absent.
const hashFile = (name, path) => hashParts(name, ...(existsSync(path) ? ['present', contentsOf(path)] : ['absent']));

// The files below `path` in a fixed order, under `name`, each by its path from `root`, but a
// node_modules and what a dot hides.
function hashFolder(name, root, path = root) {
  for (const entry of readdirSync(path, { withFileTypes: true }).sort((a, b) => byText(a.name, b.name))) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const inner = join(path, entry.name);
    if (entry.isDirectory()) hashFolder(name, root, inner);
    else if (entry.isSymbolicLink()) hashParts(name, relative(root, inner), 'link', readlinkSync(inner));
    else if (entry.isFile()) hashParts(name, relative(root, inner), contentsOf(inner));
  }
}

// What the package in the folder `root` ships, under `name`: its package.json and each file or
// folder its `files` names, or, where it names none, or names one by a pattern, which npm reads
// as a glob, every file of the folder.
function hashPackage(name, root) {
  const manifest = join(root, 'package.json');
  const shipped = existsSync(manifest) ? JSON.parse(contentsOf(manifest).toString('utf8')).files : undefined;
  if (!Array.isArray(shipped) || shipped.some((entry) => typeof entry !== 'string' || /[*?[\]{}!]/.test(entry))) {
    hashFolder(name, root);
    return;
  }
  hashFile(name, manifest);
  for (const entry of [...shipped].sort(byText)) {
    const path = join(root, entry);
    if (existsSync(path) && statSync(path).isDirectory()) hashFolder(name, root, path);
    else hashParts(name, relative(root, path), ...(existsSync(path) ? ['present', contentsOf(path)] : ['absent']));
  }
}

// The source of the workspace at `path` in the site's folder, but what is in `ignored`.
function hashWorkspace(path, ignored) {
  for (const entry of readdirSync(join(site, path), { withFileTypes: true }).sort((a, b) => byText(a.name, b.name))) {
    const inner = join(path, entry.name);
    if (isNoSource(entry.name) || ignored.has(inner)) continue;
    if (entry.isDirectory()) hashWorkspace(inner, ignored);
    else if (entry.isSymbolicLink()) hashParts('workspace', inner, 'link', readlinkSync(join(site, inner)));
    else if (entry.isFile()) hashParts('workspace', inner, contentsOf(join(site, inner)));
  }
}

// Each package that `manifest`, of the package in the folder `root`, pins by a path, but one of `except`.
function hashPinned(root, manifest, except = []) {
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    for (const [name, spec] of Object.entries(manifest[field] ?? {}).sort(([a], [b]) => byText(a, b))) {
      if (typeof spec !== 'string' || !spec.startsWith('file:')) continue;
      const pinned = resolve(root, spec.slice('file:'.length));
      if (except.includes(pinned)) continue;
      if (existsSync(pinned) && statSync(pinned).isDirectory()) hashPackage(name, pinned);
      else hashFile(name, pinned);
    }
  }
}

try {
  hashParts(process.version, process.platform, process.arch);
  for (const name of ['package.json', 'package-lock.json', '.npmrc']) hashFile(name, join(site, name));
  const manifest = existsSync(join(site, 'package.json')) ? JSON.parse(readFileSync(join(site, 'package.json'), 'utf8')) : {};
  const workspaces = workspacesOf(site, manifest);
  const folders = workspaces.map((path) => join(site, path));
  hashPinned(site, manifest, folders);
  if (workspaces.length > 0) {
    const ignored = ignoredIn(site, workspaces);
    for (const path of workspaces) {
      hashParts('workspace', path);
      hashFile('workspace', join(site, path, 'package.json'));
      hashWorkspace(path, ignored);
      hashPinned(join(site, path), JSON.parse(contentsOf(join(site, path, 'package.json')).toString('utf8')), folders);
    }
  }
  process.stdout.write(`${hash.digest('hex')}\n`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
