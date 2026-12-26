// A developer's copy of the site's folder in Konzilo's image (ADR 0011): the site's code runs there,
// with the core and Astro from the image and, for a site with no templates of its own, Konzilo's
// built-in templates laid in. `konzilo dev` keeps the copy following the site's folder, so that a
// save reaches Astro's dev server, which reloads; `konzilo run` and `konzilo build` give back what
// they wrote (give-back.js). Looked at by each file's size and moment, every so often, since a folder
// mounted from another machine's file system tells of no change.

import { mkdirSync, readdirSync, readlinkSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import { copyToSync } from './copy-file.js';

// What is never the site's own code or content: what a program installs, makes or keeps, and the
// local copy's settings and secrets, as the copy is made without them (compose/builder/prepare-site.sh).
// node_modules is so in any folder, since npm makes one in a workspace's too, and the others at the top.
const INSTALLED = 'node_modules';
export const NEVER = [INSTALLED, '.git', 'dist', '.astro', '.env', 'server.env', 'local-secrets'];

// The file a run writes beside the place of one it gives back, before it stands there, by the run's
// `id` and a number of its own: never the site's.
export const partOf = (id, number) => `.konzilo-${id}-${number}.part`;
// And the name that the file `name` has beside its place for the instant in which another spelling of
// that name is given to it.
export const asideOf = (id, number, name) => `.konzilo-${id}-${number}.was-${name}`;
export const nameAside = (aside) => /^\.konzilo-[0-9a-f]{12}-\d+\.was-(.+)$/s.exec(aside)?.[1] ?? null;
const PART = /^\.konzilo-[0-9a-f]{12}-\d+\.(part$|was-)/;

// What tells that a file has changed, by what lstat() says of it.
export const stampOf = ({ size, mtimeMs }) => `${size}:${mtimeMs}`;

// `folder`'s files, each by its path within it, to what `tells` says of it. Where they are given, `link`
// says of each link where it leads, and `unread` of each folder that cannot be read by what error.
export function filesOf(folder, { never = NEVER, tells = stampOf, link = null, unread = null } = {}) {
  const files = new Map();
  const walk = (at) => {
    let entries;
    try {
      entries = readdirSync(at, { withFileTypes: true });
    } catch (error) {
      if (unread !== null && !['ENOENT', 'ENOTDIR'].includes(error.code)) files.set(relative(folder, at), unread(error));
      return;
    }
    for (const entry of entries) {
      const path = join(at, entry.name);
      if (entry.name === INSTALLED || (at === folder && never.includes(entry.name)) || PART.test(entry.name)) continue;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() || (link !== null && entry.isSymbolicLink())) {
        try {
          files.set(relative(folder, path), entry.isFile() ? tells(statSync(path)) : link(readlinkSync(path)));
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
  copyToSync(join(from, path), join(to, path));
}

// Keeps `copy` following `site`, looking every `every` ms: a file changed or new is copied, one gone
// removed, and `changed` hears the paths of each look that found any. A file of the copy's own,
// never in the site's folder, stays. While `paused()` holds, as while the copy is made again, nothing is
// brought there, since what is laid in then may be older; the look after it brings all of it. Gives
// what stops it.
export function followSite({ site, copy, every = 300, changed = () => {}, paused = () => false }) {
  let seen = filesOf(site);
  const look = () => {
    const now = filesOf(site);
    if (paused()) {
      // A file made meanwhile may be laid in the copy, and be gone again by the look after.
      for (const path of now.keys()) if (!seen.has(path)) seen.set(path, null);
      return;
    }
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
