// The demo content in a developer's copy of the site's code (ADR 0011, ADR 0025), which stands there
// for the content of a site whose folder has no `content/`. Whoever makes the copy lays it in, as it
// lays in the built-in templates, whichever command it makes the copy for, and notes it beside the
// copy, in `demo-laid`: a run thus tells it from what its script wrote, and gives none of it to the
// site's folder. A file of it that is there already stays as it is, so that a dev server beside, whose
// copy it is too, goes on showing it (compose/builder/site-copy.js leaves it there meanwhile).

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import { copyDemoContent } from '../demo-content.js';
import { saidOfDemoContent } from '../demo-content-said.js';
import { isLocalOrigin } from '../local-names.js';
import { alike } from './give-back.js';

const CONTENT = 'content';
// Whether `path`, in the site's folder or its copy, is of the site's content.
export const isContent = (path) => path === CONTENT || path.startsWith(`${CONTENT}/`);

function read(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// The files of the demo content laid in the copy in the work folder `work`, by their paths in it; none
// where the site has content of its own.
export const demoIn = (work) => read(join(work, 'demo-laid')) ?? [];

// Whether an install made content in the copy `copy`, as a script of the site's own that fetches it
// does (compose/builder/site-copy.js).
const isInstalled = (copy) => (read(join(copy, 'node_modules/.konzilo-made-by-install'))?.files ?? []).some(isContent);

// Whether the site's folder `site` has content of its own, a link to it among them, which leads out of
// the folder and nowhere in the image.
function hasContent(site) {
  try {
    lstatSync(join(site, CONTENT));
    return true;
  } catch {
    return false;
  }
}

// Lays the demo content in the copy in `work` of the site's folder `site`, where the site has no content
// of its own and `origin`, the public site's where one is given, is a local copy's, and takes away what
// was laid in earlier and is no part of it now. Gives { files, said, why }: the files laid in, by their
// paths in the copy; what is told of it, a line for each, none where nothing is laid in; and why it
// could not be, or null.
export function layDemoContent(work, site, { origin } = {}) {
  const copy = join(work, 'site');
  const shows = !hasContent(site) && (origin === undefined || isLocalOrigin(origin)) && !isInstalled(copy);
  const fresh = join(work, 'demo-fresh');
  rmSync(fresh, { recursive: true, force: true });
  let said = [];
  let why = null;
  try {
    if (shows) said = saidOfDemoContent(copy, join(copy, CONTENT), copyDemoContent(copy, join(fresh, CONTENT)));
  } catch (error) {
    why = error.message;
  }
  const files = existsSync(fresh) ? readdirSync(fresh, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => relative(fresh, join(entry.parentPath, entry.name))) : [];
  const now = new Set(files);
  for (const path of demoIn(work)) if (!now.has(path) && !existsSync(join(site, path))) rmSync(join(copy, path), { force: true });
  // Noted before it is laid in, so that nothing is there that is not noted, however this ends.
  writeFileSync(join(work, 'demo-laid.new'), JSON.stringify(files.sort()));
  renameSync(join(work, 'demo-laid.new'), join(work, 'demo-laid'));
  for (const path of files) {
    const to = join(copy, path);
    if (alike(join(fresh, path), to)) continue;
    mkdirSync(dirname(to), { recursive: true });
    renameSync(join(fresh, path), to);
  }
  rmSync(fresh, { recursive: true, force: true });
  return { files, said, why };
}
