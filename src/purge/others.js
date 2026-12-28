// What stands beside `main` in a repository and still holds what a purge takes from it (ADR 0078): a
// branch, a tag, or the ref Forgejo keeps of a pull request, also once its branch is gone. Nothing here
// makes any, and Forgejo's own rules keep people from it (../source-branches.js), but a site may have
// had one before those were made. Whoever may read the repository reads the old text by it, however
// `main` is rewritten, so that a purge is refused while one does.
//
// Each is fetched beside the branches, below a name of its own, and is named to an Admin and in the log
// by the repository's name and its own, as `source refs/heads/mine`.

import { MAIN } from '../source-branches.js';
import { PURGES_BRANCH } from './record.js';

const BELOW = 'refs/konzilo-others/';
const OURS = [`refs/heads/${MAIN}`, `refs/heads/${PURGES_BRANCH}`];
const isOther = (ref) => ref.startsWith('refs/') && !OURS.includes(ref);
const linesOf = (bytes) => bytes.toString('utf8').split('\n').filter(Boolean);

// What fetches every ref of a repository, each below that name.
export const EVERY_REF = `+refs/*:${BELOW}*`;

// Whether `origin` holds any other ref, which a clone may lack.
export const hasOthers = async (git, options) => linesOf(await git(['ls-remote', 'origin'], options)).some((line) => isOther(line.split('\t')[1]) && !line.endsWith('^{}'));

// Of the other refs a clone fetched, those `holds(ref)` says yes to, `ref` as the clone knows it, by
// their names. One that cannot be read, as a tag of something that is no commit, may hold anything.
export async function othersThat(git, repository, holds) {
  const found = [];
  for (const at of linesOf(await git(['for-each-ref', '--format=%(refname)', BELOW]))) {
    const ref = `refs/${at.slice(BELOW.length)}`;
    if (isOther(ref) && await holds(at).catch(() => true)) found.push(`${repository} ${ref}`);
  }
  return found;
}

// Of the other refs, those from which any of `commits`, a set, is reached.
export const othersReaching = (git, repository, commits) => (commits.size === 0 ? [] : othersThat(git, repository, async (at) => linesOf(await git(['rev-list', at])).some((commit) => commits.has(commit))));
