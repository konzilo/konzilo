// A developer's copy of the site's folder in Konzilo's image (ADR 0011): the site's code runs there,
// with the core and Astro from the image and, for a site with no templates of its own, Konzilo's
// built-in templates laid in. `konzilo dev` keeps the copy following the site's folder, so that a
// save reaches Astro's dev server, which reloads; `konzilo run` and `konzilo build` give back what
// they wrote. Looked at by each file's size and moment, every so often, since a folder mounted from
// another machine's file system tells of no change.

import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

// What is never the site's own code or content: what a program installs, makes or keeps, and the
// local copy's settings and secrets, as the copy is made without them (compose/builder/prepare-site.sh).
export const NEVER = ['node_modules', '.git', 'dist', '.astro', '.env', 'server.env', 'local-secrets'];

// `folder`'s files, each by its path within it, to what tells it changed.
export function filesOf(folder, { never = NEVER } = {}) {
  const files = new Map();
  const walk = (at) => {
    let entries;
    try {
      entries = readdirSync(at, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(at, entry.name);
      if (at === folder && never.includes(entry.name)) continue;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) {
        try {
          const { size, mtimeMs } = statSync(path);
          files.set(relative(folder, path), `${size}:${mtimeMs}`);
        } catch {
          // Gone while looked at: the next look sees it so.
        }
      }
    }
  };
  walk(folder);
  return files;
}

function copyInto(from, to, path) {
  mkdirSync(dirname(join(to, path)), { recursive: true });
  copyFileSync(join(from, path), join(to, path));
}

// Keeps `copy` following `site`, looking every `every` ms: a file changed or new is copied, one gone
// removed, and `changed` hears the paths of each look that found any. A file of the copy's own,
// never in the site's folder, stays. Gives what stops it.
export function followSite({ site, copy, every = 300, changed = () => {} }) {
  let seen = filesOf(site);
  const look = () => {
    const now = filesOf(site);
    const paths = [];
    for (const [path, stamp] of now) {
      if (seen.get(path) === stamp) continue;
      try {
        copyInto(site, copy, path);
        paths.push(path);
      } catch {
        now.delete(path);
      }
    }
    for (const path of seen.keys()) {
      if (now.has(path)) continue;
      rmSync(join(copy, path), { force: true });
      paths.push(path);
    }
    seen = now;
    if (paths.length > 0) changed(paths);
  };
  const timer = setInterval(look, every);
  return () => clearInterval(timer);
}

// Gives back to `site` what a run wrote, changed or removed in `copy` since `before`, its files as
// filesOf() gave them; `laid`, the entries the copy holds that are not the site's, such as the
// built-in templates, stay the copy's. Gives the paths given back.
export function writeBack({ copy, site, before, laid = [] }) {
  const now = filesOf(copy);
  const ours = (path) => !laid.some((entry) => path === entry || path.startsWith(`${entry}/`));
  const given = [];
  for (const [path, stamp] of now) {
    if (!ours(path) || before.get(path) === stamp) continue;
    copyInto(copy, site, path);
    given.push(path);
  }
  for (const path of before.keys()) {
    if (!ours(path) || now.has(path)) continue;
    rmSync(join(site, path), { force: true });
    given.push(path);
  }
  return given;
}
