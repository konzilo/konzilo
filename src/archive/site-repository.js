// The site repository, the site's code, as an archive holds it (ADR 0006, ADR 0011): a Git bundle
// of every ref, never a copy of `.git`, made from the site's folder, which holds no change Git
// tracks, since a bundle holds only what is committed; and, at an import, the site's folder told
// apart from another site's by its commit against the bundle's.

import { git } from './git.js';

// The paths in `folder`, the site's, whose changes Git tracks and no commit holds, staged or not:
// a file renamed or copied by both its paths, the new one first. In Git's porcelain, each entry is
// `XY <path>`, and a rename's or a copy's, `R` or `C` in either column, is followed by its old path
// as a field of its own, with no status before it.
export async function trackedChanges(folder) {
  const { stdout } = await git(folder, ['status', '--porcelain=v1', '-z', '--untracked-files=no']);
  const fields = stdout.split('\0');
  const paths = [];
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    if (field === '') continue;
    paths.push(field.slice(3));
    if (/[RC]/.test(field.slice(0, 2))) paths.push(fields[(index += 1)]);
  }
  return paths;
}

// Writes the bundle of every ref of the site's folder `folder`, HEAD among them, into `file`.
export async function bundleSite(folder, file) {
  await git(folder, ['bundle', 'create', '--quiet', file, '--all']);
}

// The commit HEAD names in the bundle `file`.
export async function bundleHead(file, cwd) {
  const { stdout } = await git(cwd, ['bundle', 'list-heads', file]);
  const head = stdout.split('\n').map((line) => line.split(' ')).find(([, ref]) => ref === 'HEAD');
  if (!head) throw new Error('The archive\'s site repository names no HEAD');
  return head[0];
}

// Whether the site's folder `folder` is at `commit`, or after it: the site the archive was made of.
export async function holdsCommit(folder, commit) {
  try {
    await git(folder, ['merge-base', '--is-ancestor', commit, 'HEAD']);
    return true;
  } catch {
    return false;
  }
}
