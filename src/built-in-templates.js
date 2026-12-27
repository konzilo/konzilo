// Konzilo's built-in templates (ADR 0011): the site template's templates, its Astro configuration,
// its site description and its `src/`, which a site runs from the release in use until it has
// templates of its own, so that a fix of them reaches it with the release. A site's folder holds
// templates of its own where it has an Astro configuration, by any name Astro reads one under,
// since without one Astro has no project there and Konzilo's integration is set nowhere: that is
// the marker, and nothing else of the folder decides it.
//
// `konzilo eject` writes the built-in templates' files into a site's folder as the site's own, the
// site template's Starting Material alone, which the site exception leaves the site free to change,
// keep private or sell (SITE-EXCEPTION.md, 2.1): nothing is copied from the core, and what those
// files import of the core's package, its components and helpers, stays in Konzilo's images and
// keeps taking its fixes. The site runs on them from then on, and no update changes them. They are
// written as they are, the site description among them, so that every post valid on the built-in
// templates stays valid, and a draft keeps the same refusals.

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Refusal } from './archive/refusal.js';
import { CONFIG_FILES } from './astro/site-config.js';
import { alike } from './files-alike.js';
import { SITE_DESCRIPTION_FILE } from './site-description.js';

// The built-in templates' site description, by its own name, so that an image that holds only what
// its programs name holds it (compose/service/files.js); the templates are the folder it is in.
export const BUILT_IN_DESCRIPTION = fileURLToPath(new URL('../site-template/files/site-description.json', import.meta.url));
export const BUILT_IN_TEMPLATES = dirname(BUILT_IN_DESCRIPTION);

// What of the site template is a site's folder of its own, which `konzilo new-site` writes, and no
// template: its package.json, its settings, a local copy's secrets, what Git leaves out, and its
// guide. What Git leaves out is `gitignore` there, written as `.gitignore`, since npm leaves a file
// of that name out of a package.
export const SITE_OWN_FILES = Object.freeze(['package.json', '.env', 'gitignore', 'README.md', 'local-secrets']);

// What `konzilo eject` will not do, said in plain words.
export class TemplatesRefusal extends Refusal {}

// The Astro configuration the folder `folder` holds, by its name, or undefined.
const configIn = (folder) => CONFIG_FILES.find((name) => existsSync(join(folder, name)));

// Whether the site's folder `folder` holds templates of its own.
export const holdsOwnTemplates = (folder) => configIn(folder) !== undefined;

// The folder the templates of the site at `folder` are in: its own, or the built-in templates.
export const templatesOf = (folder) => (holdsOwnTemplates(folder) ? folder : BUILT_IN_TEMPLATES);

// The site description the site at `folder` runs on: its own, where it has templates of its own,
// else the built-in templates'.
export const siteDescriptionFileOf = (folder) => (holdsOwnTemplates(folder) ? join(folder, SITE_DESCRIPTION_FILE) : BUILT_IN_DESCRIPTION);

// By code units, since a sort by the machine's language would differ between machines.
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The built-in templates' files, each by its path from the templates' folder, `from`, in order.
export function templateFiles(from = BUILT_IN_TEMPLATES) {
  const own = new Set(SITE_OWN_FILES);
  return readdirSync(from, { recursive: true })
    .map((path) => path.split('\\').join('/'))
    .filter((path) => !own.has(path.split('/')[0]) && statSync(join(from, path)).isFile())
    .sort(byText);
}

// The entries at the top of the templates' folder `from`, such as `src`, that are templates.
export const templateEntries = (from = BUILT_IN_TEMPLATES) => [...new Set(templateFiles(from).map((path) => path.split('/')[0]))];

// Lays the built-in templates, from `from`, into `copy`, a program's copy of the site's code, where
// the site's folder, `site`, holds none of its own: what an earlier copy left of other templates goes
// first, an Astro configuration by any name among it, so that a file a release no longer has, such
// as a page, is gone from the copy too. A file that is there already as it is to be is left as it
// stands, since a dev server that runs in the copy starts again for a configuration written anew, though
// it says the same (compose/builder/site-copy.js leaves them there meanwhile). Done where the site holds
// its own. Gives whether it laid them.
export function layBuiltInTemplates(copy, { site = copy, from = BUILT_IN_TEMPLATES } = {}) {
  if (holdsOwnTemplates(site)) return false;
  const files = templateFiles(from);
  const [stays, folders] = [new Set(files), new Set(files.flatMap((file) => file.split('/').slice(0, -1).map((_, at, parts) => parts.slice(0, at + 1).join('/'))))];
  const clear = (path) => {
    const entry = lstatSync(join(copy, path), { throwIfNoEntry: false });
    if (entry === undefined || (entry.isFile() && stays.has(path))) return;
    if (entry.isDirectory() && folders.has(path)) for (const name of readdirSync(join(copy, path))) clear(`${path}/${name}`);
    else rmSync(join(copy, path), { recursive: true, force: true });
  };
  for (const entry of new Set([...templateEntries(from), ...CONFIG_FILES])) clear(entry);
  for (const file of files) {
    if (alike(join(from, file), join(copy, file))) continue;
    mkdirSync(dirname(join(copy, file)), { recursive: true });
    copyFileSync(join(from, file), join(copy, file));
  }
  return true;
}

// The names of `paths` as a list in prose: `a`, `a and b`, `a, b and c`.
const listed = (paths) => (paths.length === 1 ? paths[0] : `${paths.slice(0, -1).join(', ')} and ${paths.at(-1)}`);

// Writes the built-in templates, from `from`, into the site's folder `folder` as the site's own, and
// gives the paths written, in order. Refuses, writing nothing, where the folder holds templates of
// its own, or holds a file it would write. On a server, where the folder holds `server.env`, it
// commits them in the site's repository, by `git`'s { name, email } where given, else Git's own,
// and where Git cannot, takes back what it wrote and refuses, saying why.
export function ejectTemplates(folder, { from = BUILT_IN_TEMPLATES, git } = {}) {
  const config = configIn(folder);
  if (config !== undefined) throw new TemplatesRefusal(`the site holds templates of its own already, by its ${config}: eject writes the built-in templates only into a site that runs them`);
  const files = templateFiles(from);
  const there = files.filter((file) => existsSync(join(folder, file)));
  if (there.length > 0) throw new TemplatesRefusal(`the site's folder holds ${listed(there)}, which eject would write over: move ${there.length === 1 ? 'it' : 'them'} away first`);
  // The folders eject makes, which go again with what it wrote.
  const made = [...new Set(files.flatMap((file) => file.split('/').slice(0, -1).map((_, at, parts) => parts.slice(0, at + 1).join('/'))))].filter((path) => !existsSync(join(folder, path)));
  for (const file of files) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    copyFileSync(join(from, file), join(folder, file));
  }
  if (existsSync(join(folder, 'server.env'))) {
    const who = git ? ['-c', `user.name=${git.name}`, '-c', `user.email=${git.email}`] : [];
    try {
      execFileSync('git', ['-C', folder, 'add', '--', ...files], { stdio: 'pipe' });
      execFileSync('git', ['-C', folder, ...who, 'commit', '--quiet', '--message=Write the built-in templates out as the site\'s own', '--', ...files], { stdio: 'pipe' });
    } catch (error) {
      try {
        execFileSync('git', ['-C', folder, 'rm', '--cached', '--quiet', '--ignore-unmatch', '--', ...files], { stdio: 'pipe' });
      } catch {
        // Nothing was added.
      }
      for (const file of files) rmSync(join(folder, file), { force: true });
      for (const path of made) rmSync(join(folder, path), { recursive: true, force: true });
      if (error.code === 'ENOENT') throw new TemplatesRefusal('Git is needed to commit the built-in templates in the site\'s repository, and is not on the PATH, so eject wrote nothing');
      if (error.stderr !== undefined) throw new TemplatesRefusal(`Git could not commit the built-in templates in the site's repository, so eject wrote nothing: ${String(error.stderr).trim()}`);
      throw error;
    }
  }
  return files;
}
