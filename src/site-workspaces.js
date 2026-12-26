// The npm workspaces of a site: packages among its own code, which its package.json names by folders
// and patterns under `workspaces`, and which npm links into node_modules rather than installs. A change
// to one's source or its package.json is what the site is installed from, since an install runs their
// scripts, such as a `prepare` that makes dist/ (compose/builder/installed-from.js). What such a script,
// or a person's own build, makes in the workspace is not.

import { execFileSync } from 'node:child_process';
import { globSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// By code units, since a sort by the machine's language would differ between machines.
export const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The folders of the workspaces that `manifest`, the package.json of the site's folder `site`, names, by
// their paths in it, in order: by npm's rule, each folder that a pattern finds with a package.json in it,
// none in a node_modules, and one that a later pattern begun with `!` finds left out.
export function workspacesOf(site, manifest) {
  const named = manifest?.workspaces?.packages ?? manifest?.workspaces;
  const found = new Set();
  for (const pattern of Array.isArray(named) ? named.filter((one) => typeof one === 'string') : []) {
    const [, not, folders] = /^(!*)(?:\.?\/+)?(.*?)\/*$/s.exec(pattern);
    if (folders === '' || folders === '.') continue;
    for (const file of globSync(`${folders}/package.json`, { cwd: site, exclude: ['**/node_modules/**'] })) {
      if (not.length % 2 === 1) found.delete(dirname(file));
      else found.add(dirname(file));
    }
  }
  return [...found].sort(byText);
}

// Whether an entry of a workspace, by its name, is none of its source whatever Git is told: what npm
// installs there, a lock that npm reads at the site's root alone, what a build makes as Konzilo's own
// does, and what a dot hides.
export const isNoSource = (name) => ['node_modules', 'dist', 'package-lock.json'].includes(name) || name.startsWith('.');

// What of `workspaces`, folders of the site's folder `site`, Git is told to ignore by the .gitignore files
// there, by paths in the site's folder, a folder ignored whole by its own: what is made, such as a
// build's output by whatever name, rather than written. It takes no repository of the site's, which a
// copy of its folder may lack. None where Git cannot say.
export function ignoredIn(site, workspaces) {
  let empty;
  try {
    empty = mkdtempSync(join(tmpdir(), 'konzilo-no-repository-'));
    for (const folder of ['objects', 'refs']) mkdirSync(join(empty, folder));
    writeFileSync(join(empty, 'HEAD'), 'ref: refs/heads/main\n');
    const said = execFileSync('git', ['--literal-pathspecs', '-c', 'core.excludesFile=/dev/null', 'ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--exclude=node_modules', '--directory', '--', ...workspaces], {
      cwd: site,
      env: { ...process.env, GIT_DIR: empty, GIT_WORK_TREE: site },
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return new Set(said.split('\0').filter(Boolean).map((path) => path.replace(/\/$/, '')));
  } catch {
    return new Set();
  } finally {
    if (empty !== undefined) rmSync(empty, { recursive: true, force: true });
  }
}
