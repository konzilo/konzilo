// The copies of images in a release that only its versions were made from (ADR 0005). A build that
// draws its pages in its own thread leaves none, since Astro removes each original it made versions
// of where no page reads its own address; one that draws them in workers of their own keeps them
// all, as the workers send back each image that the pages' properties held, read or not. Each such
// copy, which no file of the release names, goes, so that a release drawn in workers is the one
// drawn in a thread, file for file.

import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The files of a release that may name an asset by its address.
const NAMING = /(?:\.(?:css|html?|js|json|md|mjs|svg|txt|webmanifest|xml)|^_headers|^_redirects)$/i;
const IMAGE = /\.(?:avif|gif|jpe?g|png|svg|webp)$/i;

// Removes from the release in `root`, a folder, each image in its assets' folder, `assets` below
// it, of which a version was made beside it, `<name>_<hash>.<format>` for `<name>.<format>`, that
// no file of the release names by its address in that folder: the names of those removed.
export function removeOriginalCopies(root, assets = '_astro') {
  const folder = join(root, assets);
  if (!existsSync(folder)) return [];
  const names = readdirSync(folder);
  const versionsOf = new Set(names.map((name) => /^(.+)_[^_.]+\.[^.]+$/.exec(name)?.[1]).filter(Boolean));
  const versioned = new Set(names.filter((name) => IMAGE.test(name) && versionsOf.has(name.slice(0, name.lastIndexOf('.')))));
  if (versioned.size === 0) return [];
  const named = new Set();
  const address = new RegExp(`/${assets.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([^"'()\\s<>?#,\\\\]+)`, 'g');
  for (const path of readdirSync(root, { recursive: true }).map(String)) {
    if (!NAMING.test(path.split('/').at(-1)) || statSync(join(root, path)).isDirectory()) continue;
    for (const [, name] of readFileSync(join(root, path), 'utf8').matchAll(address)) {
      named.add(name);
      try {
        named.add(decodeURIComponent(name));
      } catch {
        // Not an encoded name.
      }
    }
  }
  const removed = [...versioned].filter((name) => !named.has(name)).sort();
  for (const name of removed) rmSync(join(folder, name));
  return removed;
}
