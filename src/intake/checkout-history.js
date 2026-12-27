// The history of a checkout of the source repository, as Git has it: which files each commit changed, and
// which commits a file is from (src/file-history.js).

import { execFileSync } from 'node:child_process';

import { fileHistory } from '../file-history.js';

// Git's own name of the tree that holds nothing.
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/**
 * @param {string} checkout Its folder.
 * @returns {ReturnType<typeof fileHistory>}
 * @throws Where the checkout is a shallow clone, which would name its one commit for every file.
 */
export function checkoutHistory(checkout) {
  const git = (args, given = { stdio: ['ignore', 'pipe', 'inherit'] }) => execFileSync('git', args, { cwd: checkout, encoding: 'utf8', maxBuffer: 1024 * 1024 * 256, ...given });
  if (git(['rev-parse', '--is-shallow-repository']).trim() !== 'false') throw new Error('a shallow clone cannot say who last changed a file; give the intake the whole history');
  // Without renames, or moving a file away would name only where it went, and with each path as it is, since
  // Git else writes one with other letters than a to z in another way. A commit's own line begins as no path
  // can, and the first of its paths with the line break after that line.
  const log = [];
  for (const said of git(['log', '-z', '--topo-order', '--no-renames', '--no-diff-merges', '--format=//%H %T %P', '--name-only']).split('\0')) {
    if (said.startsWith('//')) {
      const [sha, tree, ...parents] = said.slice(2).trim().split(' ');
      log.push({ sha, tree, parents, changed: [] });
    } else if (said !== '') {
      const { changed } = log.at(-1);
      changed.push(changed.length === 0 ? said.slice(1) : said);
    }
  }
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
