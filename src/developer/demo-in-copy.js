// The demo content in a developer's copy of the site's code (ADR 0011, ADR 0025), which stands there
// for the content of a site whose folder has no `content/`. Whoever makes the copy lays it in, as it
// lays in the built-in templates, whichever command it makes the copy for, and notes it beside the
// copy (demo-laid.js): a run thus tells it from what its script wrote, and gives none of it to the
// site's folder. A file of it that is there already stays as it is, so that a dev server beside, whose
// copy it is too, goes on showing it (compose/builder/site-copy.js leaves it there meanwhile).

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import { copyDemoContent } from '../demo-content.js';
import { saidOfDemoContent } from '../demo-content-said.js';
import { alike } from '../files-alike.js';
import { isLocalOrigin } from '../local-names.js';
import { CONTENT_FOLDER, demoIn, hasContent, noteDemo } from './demo-laid.js';

// Whether `path`, in the site's folder or its copy, is of the site's content.
export const isContent = (path) => path === CONTENT_FOLDER || path.startsWith(`${CONTENT_FOLDER}/`);

// Whether an install made content in the copy `copy`, as a script of the site's own that fetches it
// does (compose/builder/site-copy.js).
function isInstalled(copy) {
  try {
    return JSON.parse(readFileSync(join(copy, 'node_modules/.konzilo-made-by-install'), 'utf8')).files.some(isContent);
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
    if (shows) said = saidOfDemoContent(copy, join(copy, CONTENT_FOLDER), copyDemoContent(copy, join(fresh, CONTENT_FOLDER)));
  } catch (error) {
    why = error.message;
  }
  const files = existsSync(fresh) ? readdirSync(fresh, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => relative(fresh, join(entry.parentPath, entry.name))) : [];
  const now = new Set(files);
  for (const path of demoIn(work)) if (!now.has(path) && !existsSync(join(site, path))) rmSync(join(copy, path), { force: true });
  // Noted before it is laid in, so that nothing is there that is not noted, however this ends.
  noteDemo(work, files);
  for (const path of files) {
    const to = join(copy, path);
    if (alike(join(fresh, path), to)) continue;
    mkdirSync(dirname(to), { recursive: true });
    renameSync(join(fresh, path), to);
  }
  rmSync(fresh, { recursive: true, force: true });
  return { files, said, why };
}
