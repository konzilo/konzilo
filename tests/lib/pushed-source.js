// A source repository as somebody who may push can make it: a bare repository whose files are put in it
// by Git's own plumbing, so that it can hold what no working tree on this computer could.

import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const WHO = { GIT_AUTHOR_NAME: 'Someone', GIT_AUTHOR_EMAIL: 'someone@example.com', GIT_COMMITTER_NAME: 'Someone', GIT_COMMITTER_EMAIL: 'someone@example.com' };

/** Git run in `folder`, given `input`: what it says, as text. */
export const gitAt = (folder, args, input) => execFileSync('git', args, { cwd: folder, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 28, env: { PATH: process.env.PATH, HOME: folder, ...WHO } }).trim();

/**
 * Makes an empty source repository in `folder`.
 * @returns {(files: [string | Buffer, string | Buffer | { link: string } | { submodule: string } | null][]) => string}
 *   Saves files to its `main`, each by its path, as text or as bytes, and gives the commit: a file's
 *   contents, what a symbolic link leads to, a submodule's commit, or null for one taken away.
 */
export function pushedSource(folder) {
  mkdirSync(folder, { recursive: true });
  gitAt(folder, ['init', '--quiet', '--bare', '--initial-branch=main']);
  return (files) => {
    const lines = files.map(([path, given]) => {
      const plain = typeof given === 'string' || Buffer.isBuffer(given);
      const blob = () => gitAt(folder, ['hash-object', '-w', '--stdin'], plain ? given : given.link);
      const about = given === null ? `0 ${'0'.repeat(40)}` : given.submodule ? `160000 ${given.submodule}` : `${plain ? '100644' : '120000'} ${blob()}`;
      return Buffer.concat([Buffer.from(`${about}\t`), Buffer.from(path), Buffer.from([0])]);
    });
    gitAt(folder, ['-c', 'core.protectNTFS=false', 'update-index', '-z', '--index-info'], Buffer.concat(lines));
    const parent = gitAt(folder, ['for-each-ref', '--format=%(objectname)', 'refs/heads/main']);
    const commit = gitAt(folder, ['commit-tree', gitAt(folder, ['write-tree']), ...(parent ? ['-p', parent] : []), '-m', 'A save']);
    gitAt(folder, ['update-ref', 'refs/heads/main', commit]);
    return commit;
  };
}
