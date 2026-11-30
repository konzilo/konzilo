// The source repository as the preview reads it: a checkout outside the site's root, so that
// its dev server has no way to it, made and brought up to date with Git and Git LFS, with a
// credential that can only read and is never written to disk by Git (ADR 0032).

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';

import { DOCUMENTS_FOLDER, lfsObject } from '../format/documents.js';
import { gitEnvironment } from '../forgejo.js';
import { walk } from '../intake/content-folder.js';
import { documentsIn, namedDocumentOriginals } from '../intake/document-originals.js';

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
  // The documents' objects fetched, by their SHA-256.
  const fetched = new Set();

  // The originals among `paths` whose objects the checkout neither holds nor has fetched.
  const unfetched = (paths) => paths.filter((path) => {
    let pointer;
    try {
      pointer = lfsObject(readFileSync(join(folder, path)).subarray(0, 1025));
    } catch {
      return false;
    }
    return pointer !== null && !fetched.has(pointer.oid) && !existsSync(join(folder, '.git', 'lfs', 'objects', pointer.oid.slice(0, 2), pointer.oid.slice(2, 4), pointer.oid));
  });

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
        await git('config', 'lfs.fetchexclude', `${DOCUMENTS_FOLDER}/**`);
        await git('fetch', '--quiet', '--depth=1', 'origin', 'main');
        await git('reset', '--quiet', '--hard', 'FETCH_HEAD');
        head = (await git('rev-parse', 'HEAD')).stdout.trim();
        asked = now();
      } catch (error) {
        if (head === null) throw error;
        warn(`The preview could not bring its source up to date: ${error.message}`);
      }
    },
    head: () => head,
    // What a document's original is, by its path, as documentsIn() gives it, with the object of
    // each a saved file or one of `texts`, the drafts', names fetched first. One that cannot be
    // fetched now is fetched at the next ask, and the intake refuses its post meanwhile.
    async documents(texts = []) {
      const named = unfetched(namedDocumentOriginals(folder, texts));
      if (named.length > 0) {
        try {
          await git('lfs', 'fetch', `--include=${named.join(',')}`, '--exclude=', 'origin');
          for (const path of named) fetched.add(lfsObject(readFileSync(join(folder, path)).subarray(0, 1025)).oid);
        } catch (error) {
          warn(`The preview could not fetch the documents its posts name: ${error.message}`);
        }
      }
      return documentsIn(folder);
    },
    files: () => walk(folder).map((path) => relative(folder, path)).filter((path) => !path.startsWith('media/') && !path.startsWith('documents/')).map((path) => ({ path, contents: readFileSync(join(folder, path), 'utf8') })),
    originals: () => walk(folder).map((path) => relative(folder, path)).filter((path) => path.startsWith('media/')).map((path) => ({ path, contents: () => readFileSync(join(folder, path)) })),
  };
}
