// Which changes to a site's folder make the copy that `konzilo dev` works in again, rather than only
// reach it: to what the site installs, the package.json of each npm workspace of its own among that, and
// to what says whether it has templates of its own. A workspace's source reaches the copy as any other
// file, for Astro to reload; what the workspace's scripts make of it is made at the next start, since
// an install at every save would stop the dev server each time.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CONFIG_FILES } from '../astro/site-config.js';
import { workspacesOf } from '../site-workspaces.js';

const ALWAYS = new Set(['package.json', 'package-lock.json', ...CONFIG_FILES]);

// Each workspace's package.json in `site`; none while its own is being written.
function manifestsIn(site) {
  try {
    return workspacesOf(site, JSON.parse(readFileSync(join(site, 'package.json'), 'utf8'))).map((folder) => join(folder, 'package.json'));
  } catch {
    return [];
  }
}

// What gives, of the paths in `site` that changed, those that make the copy again. It keeps each
// workspace it has seen, so that one that is gone does too.
export function remakesOf(site) {
  const manifests = new Set(manifestsIn(site));
  return (paths) => {
    if (paths.some((path) => path.endsWith('package.json'))) manifestsIn(site).forEach((path) => manifests.add(path));
    return paths.filter((path) => ALWAYS.has(path) || manifests.has(path));
  };
}
