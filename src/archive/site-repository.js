// The site repository, the site's code, as an archive holds it (ADR 0006, ADR 0011): a Git bundle
// of every ref, never a copy of `.git`, made from the site's folder, which holds no change Git
// tracks, since a bundle holds only what is committed; and, at an import, the site's folder told
// apart from another site's by its commit against the bundle's.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const git = (cwd, ...args) => run('git', args, { cwd, maxBuffer: 1 << 26, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });

// The paths in `folder`, the site's, whose changes Git tracks and no commit holds, staged or not.
export async function trackedChanges(folder) {
  const { stdout } = await git(folder, 'status', '--porcelain=v1', '-z', '--untracked-files=no');
  return stdout.split('\0').filter(Boolean).map((line) => line.slice(3));
}

// Writes the bundle of every ref of the site's folder `folder`, HEAD among them, into `file`.
export async function bundleSite(folder, file) {
  await git(folder, 'bundle', 'create', '--quiet', file, '--all');
}

// The commit HEAD names in the bundle `file`.
export async function bundleHead(file, cwd) {
  const { stdout } = await git(cwd, 'bundle', 'list-heads', file);
  const head = stdout.split('\n').map((line) => line.split(' ')).find(([, ref]) => ref === 'HEAD');
  if (!head) throw new Error('The archive\'s site repository names no HEAD');
  return head[0];
}

// The commit `folder` is at.
export const folderHead = async (folder) => (await git(folder, 'rev-parse', 'HEAD')).stdout.trim();

// Whether the site's folder `folder` is at `commit`, or after it: the site the archive was made of.
export async function holdsCommit(folder, commit) {
  try {
    await git(folder, 'merge-base', '--is-ancestor', commit, 'HEAD');
    return true;
  } catch {
    return false;
  }
}
