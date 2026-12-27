// The site's folder the launcher runs in, and the major of Konzilo its files name (ADR 0011): the
// first folder, from the working folder upward, that holds a site description,
// `site-description.json`, a `package.json` that names `engines.konzilo`, as an extension names the
// VS Code it is made for, or a server's settings, `server.env`, which only a site's folder on a
// server holds, so that a server's site whose files name no major is refused rather than run as
// no site. The major is `"1"`, and below 1.0.0 the minor, `"0.43"`. A site's folder that holds
// `server.env` is a server's (compose/README.md, A site on a server of its own).

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { isMajor, MAJOR_FORM } from './pick.js';

// What the launcher will not do, said in plain words; it exits 1.
export class LauncherRefusal extends Error {}

// A major as a site's files name it, as pick.js gives its form, for main.js and src/developer/.
export { MAJOR } from './pick.js';

const HOW = `engines.konzilo names the major of Konzilo a site is made for, ${MAJOR_FORM}`;

// The `package.json` in `folder`: { file, manifest }, `manifest` null where there is none, and
// `error` where it is no JSON, which refuses only a site's.
function manifestIn(folder) {
  const file = join(folder, 'package.json');
  if (!existsSync(file)) return { file, manifest: null };
  try {
    return { file, manifest: JSON.parse(readFileSync(file, 'utf8')) };
  } catch (error) {
    return { file, manifest: null, error };
  }
}

// The major the site in `folder` names, its `package.json` read as `read`: a refusal naming what was
// read where it names none, or one of another form.
function majorNamed(folder, { file, manifest, error }) {
  if (error) throw new LauncherRefusal(`the site's ${file} is not JSON: ${error.message}`);
  if (manifest === null) throw new LauncherRefusal(`the site's folder, ${folder}, holds no package.json, whose ${HOW}`);
  const named = manifest?.engines?.konzilo;
  if (named === undefined) throw new LauncherRefusal(`the site's ${file} names no major of Konzilo: ${HOW}`);
  if (!isMajor(named)) throw new LauncherRefusal(`the site's ${file} names engines.konzilo ${JSON.stringify(named)}, which is no major: ${HOW}`);
  return named;
}

// Whether `folder` is a site's folder, by what it holds, as above, its `package.json` read as `read`.
export const isSite = (folder, read = manifestIn(folder)) => ['server.env', 'site-description.json'].some((name) => existsSync(join(folder, name))) || read.manifest?.engines?.konzilo !== undefined;

// The site whose folder holds `start`, or is it: { folder, major, server }, `server` where its folder
// holds server.env; or null where no folder from `start` upward is a site's.
export function siteOf(start) {
  for (let folder = start; ; folder = dirname(folder)) {
    const read = manifestIn(folder);
    if (isSite(folder, read)) return { folder, major: majorNamed(folder, read), server: existsSync(join(folder, 'server.env')) };
    if (dirname(folder) === folder) return null;
  }
}
