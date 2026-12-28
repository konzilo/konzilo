// The history of a checkout of the source repository, as Git has it: which files each commit changed, and
// which commits a file is from (src/file-history.js).

import { execFileSync } from 'node:child_process';

import { fileHistory } from '../file-history.js';

// Git's own name of the tree that holds nothing.
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/**
 * The commits of a checkout's history, newest first, each with the files it changed.
 * Without renames, or moving a file away would name only where it went, and with each path as it is, since
 * Git else writes one with other letters than a to z in another way. What Git says of a change comes before
 * its path, so that no file's name is ever taken for a commit.
 * @param {(args: string[]) => string} git Runs Git in the checkout, and gives what it says.
 * @param {...string} range What `git log` is asked for: which commits, and how.
 * @returns {{ sha: string, tree: string, parents: string[], changed: string[] }[]}
 */
export function loggedCommits(git, ...range) {
  const said = git(['log', '-z', '--no-renames', '--no-diff-merges', '--format=//%H %T %P', '--raw', ...range]);
  const commits = [];
  const upTo = (from) => {
    const end = said.indexOf('\0', from);
    return end === -1 ? said.length : end;
  };
  for (let at = 0; at < said.length;) {
    const end = upTo(at);
    const record = said.slice(at, end).trimStart();
    if (record.startsWith(':')) {
      const path = upTo(end + 1);
      commits.at(-1).changed.push(said.slice(end + 1, path));
      at = path + 1;
    } else {
      const [sha, tree, ...parents] = record.slice('//'.length).trim().split(' ');
      commits.push({ sha, tree, parents, changed: [] });
      at = end + 1;
    }
  }
  return commits;
}

/**
 * @param {string} checkout Its folder.
 * @returns {ReturnType<typeof fileHistory>}
 * @throws Where the checkout is a shallow clone, which would name its one commit for every file.
 */
export function checkoutHistory(checkout) {
  const git = (args, given = { stdio: ['ignore', 'pipe', 'inherit'] }) => execFileSync('git', args, { cwd: checkout, encoding: 'utf8', maxBuffer: 1024 * 1024 * 256, ...given });
  if (git(['rev-parse', '--is-shallow-repository']).trim() !== 'false') throw new Error('a shallow clone cannot say who last changed a file; give the intake the whole history');
  const log = loggedCommits(git, '--topo-order');
  const trees = new Map(log.map(({ sha, tree }) => [sha, tree]));

  // Of all the pairs in one run of Git's. Each pair's answer begins with its two trees, and each file's with
  // a colon, so that no file's name is taken for the next pair.
  const differences = (pairs) => {
    if (pairs.length === 0) return [];
    const asked = pairs.map((pair) => pair.map((sha) => (sha === null ? EMPTY_TREE : trees.get(sha))).join(' '));
    const said = git(['diff-tree', '--stdin', '-r', '--no-renames', '--raw', '-z'], { input: `${asked.join('\n')}\n` });
    let at = 0;
    return asked.map((trees) => {
      if (!said.startsWith(`${trees}\n`, at)) throw new Error('Git did not say in which files two commits differ');
      at += trees.length + 1;
      const paths = new Set();
      while (said[at] === ':') {
        const path = said.indexOf('\0', at) + 1;
        const end = said.indexOf('\0', path);
        paths.add(said.slice(path, end));
        at = end + 1;
      }
      return paths;
    });
  };
  return fileHistory(log, log[0].sha, differences);
}
