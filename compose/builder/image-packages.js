// The core and Astro as the builder's image holds them, taken by a site's code from there (ADR 0011):
// the core is the folder this file's core is in, and Astro the one the core's own imports find, so
// that the core's `astro` and the site's are one and the same file. A site that lists the core among
// its own packages installs both itself instead, as before.
//
// In a site's work copy, `link` puts each of the two in its node_modules as a link to the image's,
// with a link in node_modules/.bin for each command it names, as npm would, and makes the work
// folder's own node_modules, beside the copy, a link to the image's, so that Node, and Vite in a
// build, find the core's own dependencies from the site's code as they find them from the core's:
// a build bundles the core's code into the site's, as a linked package's, and finds what it imports
// from the site's folder up. `unlink` takes away the links in the copy before npm installs the
// site's own packages, so that npm never meets a package its lock does not name. Each replaces only
// what is the image's to hold there.
//
//   node image-packages.js form <the work copy>     `own` where the site lists the core, else `image`
//   node image-packages.js link <the work copy>
//   node image-packages.js unlink <the work copy>

import { lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = '@kntnt/konzilo';
const ASTRO = 'astro';

// The fields of a package.json that name what a site installs as its own.
const OWN = ['dependencies', 'devDependencies', 'optionalDependencies'];

// Whether the site whose package.json is `manifest` lists the core among its own packages.
export const listsCore = (manifest) => OWN.some((field) => Object.hasOwn(manifest?.[field] ?? {}, CORE));

// The core's folder in the image, which holds this file in compose/builder/.
export const imageCore = () => fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');

// The image's packages that a site's code takes: { name, folder, bins }, `bins` each command's name
// to its file within the folder, as the package's own package.json names them.
export function imagePackages(core = imageCore()) {
  const manifestOf = (folder) => JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  const astro = dirname(createRequire(join(core, 'package.json')).resolve(`${ASTRO}/package.json`));
  return [
    { name: CORE, folder: core },
    { name: ASTRO, folder: astro },
  ].map((one) => ({ ...one, bins: binsOf(one.name, manifestOf(one.folder)) }));
}

// The commands `manifest` names, by npm's rule: a string `bin` is named after the package.
function binsOf(name, { bin }) {
  if (typeof bin === 'string') return { [basename(name)]: bin };
  return Object.fromEntries(Object.entries(bin ?? {}).filter(([, file]) => typeof file === 'string'));
}

const kindOf = (path) => {
  try {
    return lstatSync(path).isSymbolicLink() ? 'link' : 'other';
  } catch {
    return 'none';
  }
};

// Where each of `packages` and each of its commands goes in `site`'s node_modules, and what the link
// there names: the package's folder in the image, and the command's file through that link, as npm
// links a command.
const linksOf = (site, packages) => packages.flatMap(({ name, folder, bins }) => [
  { path: join(site, 'node_modules', name), target: folder },
  ...Object.entries(bins).map(([command, file]) => ({ path: join(site, 'node_modules/.bin', command), target: relative(join(site, 'node_modules/.bin'), join(site, 'node_modules', name, file)) })),
]);

// Links each of `packages` into `site`, the work copy, in place of whatever is there, and the work
// folder's node_modules to the core's: one link the image's, as an earlier start made it, stays as
// it is.
export function linkImagePackages(site, packages = imagePackages()) {
  const [core] = packages;
  for (const { path, target } of [...linksOf(site, packages), { path: join(dirname(site), 'node_modules'), target: join(core.folder, 'node_modules') }]) {
    if (kindOf(path) === 'link' && readlinkSync(path) === target) continue;
    rmSync(path, { recursive: true, force: true });
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(target, path);
  }
}

// Takes away from `site`, the work copy, each link that `linkImagePackages()` makes, and nothing npm
// put there.
export function unlinkImagePackages(site, packages = imagePackages()) {
  for (const { path } of linksOf(site, packages)) if (kindOf(path) === 'link') rmSync(path, { force: true });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, folder] = process.argv.slice(2);
  try {
    if (!folder) throw new Error('usage: image-packages.js form|link|unlink <the work copy>');
    const site = resolve(folder);
    if (command === 'form') process.stdout.write(`${listsCore(JSON.parse(readFileSync(join(site, 'package.json'), 'utf8'))) ? 'own' : 'image'}\n`);
    else if (command === 'link') linkImagePackages(site);
    else if (command === 'unlink') unlinkImagePackages(site);
    else throw new Error(`no command ${command}: form, link or unlink`);
  } catch (error) {
    console.error(`image-packages: ${error.message}`);
    process.exitCode = 1;
  }
}
