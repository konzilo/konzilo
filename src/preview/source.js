// The source repository as the preview reads it: a checkout outside the site's root, so that
// its dev server has no way to it, made and brought up to date with Git and Git LFS, with a
// credential that can only read and is never written to disk by Git (ADR 0032).

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';

import { gitEnvironment } from '../forgejo.js';
import { MEDIA_FOLDER } from '../format/masters.js';
import { sourceFilesIn, walk } from '../intake/content-folder.js';
import { designIn } from '../intake/design.js';
import { checkOutLeavingDocuments, documentsIn, fetchDocuments } from '../source-checkout.js';

const run = promisify(execFile);

// How long a checkout counts as up to date: a draft's run asks often, and a save seldom
// matters within this time, as the draft itself holds what the editor sees.
const FRESH = 10_000;

// `remote`: the repository's address. `user` and `token`: a reader's. `folder`: where
// the checkout lies. `home`: Git's home. A Forgejo that does not answer costs a preview that
// has a checkout nothing: it shows what it has, and asks again next time. A document's original
// is left as its LFS pointer, as the build's checkout leaves it (repositories.js), and the object
// of one is fetched only where a saved file or a draft the preview shows names it.
export function gitSource({ remote, user, token, folder, home, now = Date.now, command = run, warn = console.error }) {
  const environment = gitEnvironment({ user, token, home });
  const git = (...args) => command('git', args, { cwd: folder, env: environment, maxBuffer: 1024 * 1024 * 64 });
  let asked = -Infinity;
  let head = null;

  return {
    // `within`: how old a checkout may be, for what cannot wait for the usual.
    async refresh({ within = FRESH } = {}) {
      if (now() - asked < within) return;
      if (!existsSync(join(folder, '.git'))) {
        mkdirSync(folder, { recursive: true });
        mkdirSync(home, { recursive: true });
        await git('init', '--quiet', '--initial-branch=main');
        await git('remote', 'add', 'origin', remote);
        await git('lfs', 'install', '--local', '--skip-repo');
      }
      try {
        await checkOutLeavingDocuments(git, ['--depth=1']);
        head = (await git('rev-parse', 'HEAD')).stdout.trim();
        asked = now();
      } catch (error) {
        if (head === null) throw error;
        warn(`The preview could not bring its source up to date: ${error.message}`);
      }
    },
    head: () => head,
    // What a document's original is, by its path, as documentsIn() gives it, with the object of
    // each original at `paths`, those the saved files and the drafts name, fetched first where the
    // checkout does not hold it. One that cannot be fetched now is fetched at the next ask, and the
    // intake refuses its post meanwhile.
    async documents(paths = []) {
      const known = documentsIn(folder);
      const missing = paths.filter((path) => known(path)?.held === false);
      if (missing.length === 0) return known;
      try {
        await fetchDocuments(git, missing);
      } catch (error) {
        warn(`The preview could not fetch the documents its posts name: ${error.message}`);
      }
      return documentsIn(folder);
    },
    files: () => sourceFilesIn(folder),
    design: () => designIn(folder),
    originals: () => walk(join(folder, MEDIA_FOLDER)).map((path) => ({ path: relative(folder, path), contents: () => readFileSync(path) })),
  };
}
