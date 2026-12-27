// What a site description names beside itself in the site repository: the module that checks what the
// site's own components hold, `componentChecks`, a path in the site repository, from its root; and the
// module of each data source, `module` under `sources`, such a path or a package specifier, a scoped
// package's name and the path of a file it exports, such as `@example/sources/exchange`, which is found
// as Node finds a `require()` of it from the site repository's root: in the node_modules there, and then
// in that of each folder above it, a package linked there from elsewhere too, by the package's
// `exports`, under `default` or a plain path, since Node resolves an import from another folder only
// behind a flag. Every reader finds the same file so, whichever copy of the core it runs.

import { createRequire } from 'node:module';
import { join } from 'node:path';

// Segments of a path, none empty, none `.` or `..`, and no backslash or colon, so that a path
// stays where it is meant to, checked from the start of the whole value.
const SEGMENTS = String.raw`(?!.*(?:^|\/)\.\.?(?:\/|$))(?!.*\/\/)(?!.*\/$)[^\\:]+`;

// A package specifier: `@`, a scope, a package's name, and the path of a file it exports.
const PACKAGE_SPECIFIER = new RegExp(String.raw`^(?=${SEGMENTS}$)@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*(?:\/[^\\:]+)?$`);
// A path in the site repository, from its root.
const PATH = new RegExp(String.raw`^(?!@)(?!\/)${SEGMENTS}$`);

// Whether a value names a file of a package, rather than a path in the site repository.
export function isPackageSpecifier(value) {
  return typeof value === 'string' && PACKAGE_SPECIFIER.test(value);
}

// Whether a value is a path in the site repository from its root, with one of these extensions,
// such as `checks/components.js`, or a package specifier.
export function isSiteFile(value, extensions) {
  if (isPackageSpecifier(value)) return true;
  return typeof value === 'string' && PATH.test(value) && extensions.some((extension) => value.endsWith(extension));
}

// The file a value names, from the site repository at `folder`: a path joined to it, and a
// package specifier as the repository finds it. Throws, naming the value, where a package does
// not have it.
export function siteFile(value, folder) {
  if (!isPackageSpecifier(value)) return join(folder, value);
  try {
    return createRequire(join(folder, 'package.json')).resolve(value);
  } catch (error) {
    const [first] = String(error.message).split('\n');
    const how = error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED' ? '; a package exports the file under "default", or by a plain path' : '';
    throw new Error(`${value} cannot be found in the site repository's packages: ${first}${how}`);
  }
}
