// The code of the last release, for the tests of what an update that is undone leaves it: this version's
// files, as the version before reads them with its own code (ADR 0013). It is taken from this
// repository's history, which every clone the tests run in has whole, so that no network is asked.

import { execFileSync } from 'node:child_process';
import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const importing = (root) => (path) => import(pathToFileURL(join(root, path)).href);

/** Imports a module of this version, by its path in the repository, as lastRelease() does its own. */
export const thisVersion = importing(ROOT);

/**
 * Lays the last release's code down in the folder `folder`, which is made, over this version's
 * dependencies.
 * @param {string} folder
 * @returns {(path: string) => Promise<object>} Imports a module of it, by its path in the repository.
 */
export function lastRelease(folder) {
  const release = execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v*'], { cwd: ROOT, encoding: 'utf8' }).trim();
  mkdirSync(folder, { recursive: true });
  execFileSync('tar', ['-x', '-C', folder], { input: execFileSync('git', ['archive', release, 'src', 'package.json'], { cwd: ROOT, maxBuffer: 1 << 28 }) });
  symlinkSync(join(ROOT, 'node_modules'), join(folder, 'node_modules'));
  return importing(folder);
}
