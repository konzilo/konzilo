// The two repositories a build works with: the source repository, read as a whole, since who
// last changed a file takes its history (ADR 0027), and the content repository, which holds
// the published files, is written by the build alone, and lies where the site's build reads
// them. A checkout is derived: lost, it comes back from Forgejo.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { gitEnvironment } from '../forgejo.js';
import { DOCUMENT_TYPES, DOCUMENTS_FOLDER } from '../format/documents.js';
import { POST_IDS_FILE } from '../format/write.js';
import { sourceFilesIn } from '../intake/content-folder.js';
import { namedDocumentOriginals } from '../intake/document-originals.js';
import { checkOutLeavingDocuments, fetchDocuments } from '../source-checkout.js';
import { BIG } from './command.js';

const run = promisify(execFile);
// The name and address a commit Konzilo makes itself is written with, which names no one (ADR 0008).
export const IDENTITY = ['-c', 'user.name=Konzilo', '-c', 'user.email=konzilo@localhost.invalid'];

function gitIn(folder, access, command) {
  const environment = gitEnvironment(access);
  return async (...args) => (await command('git', args, { cwd: folder, env: environment, maxBuffer: BIG })).stdout;
}

const asNew = async (folder, remote, git) => {
  mkdirSync(folder, { recursive: true });
  await git('init', '--quiet', '--initial-branch=main');
  await git('remote', 'add', 'origin', remote);
};

// What the content repository keeps in Git LFS: a document's published file, of every type, which
// can be large and which a correction replaces, so that no version of it stays in plain Git's
// history for good. Its facts and the masters stay plain Git.
export const CONTENT_ATTRIBUTES = DOCUMENT_TYPES.map((type) => `${DOCUMENTS_FOLDER}/*.${type} filter=lfs diff=lfs merge=lfs -text\n`).join('');

export function sourceRepository({ remote, folder, access, command = run }) {
  const git = gitIn(folder, access, command);
  return {
    folder,
    // Brings the checkout to what stands in the repository, and gives its commit. A document's
    // original is left as its LFS pointer, which says its size and hash, and the objects of the
    // documents a source file names are fetched into the checkout's own store of them, which the
    // intake reads a published one's bytes from (source-checkout.js): never one nothing names.
    async refresh() {
      if (!existsSync(join(folder, '.git'))) {
        await asNew(folder, remote, git);
        await git('lfs', 'install', '--local', '--skip-repo');
      }
      await checkOutLeavingDocuments(git, ['--force']);
      await fetchDocuments(git, namedDocumentOriginals(sourceFilesIn(folder)));
      return (await git('rev-parse', 'HEAD')).trim();
    },
    // The commit the checkout stands at, as it is.
    head: async () => (await git('rev-parse', 'HEAD')).trim(),
    // Each file's version: Git's name for what it holds, as Forgejo's tree of it also gives it.
    async versions() {
      const listed = await git('ls-tree', '-r', '-z', 'HEAD');
      return Object.fromEntries(listed.split('\0').filter(Boolean).map((line) => {
        const [about, path] = line.split('\t');
        return [path, about.split(' ')[2]];
      }));
    },
    // Lets the checkout go, as after a purge, which may have taken what it holds (ADR 0078); the
    // next refresh makes it anew.
    forget: () => rmSync(folder, { recursive: true, force: true }),
    // Whether the commit the checkout stands at is `commit`, or comes after it: false for one it
    // does not hold, of another branch or not yet fetched.
    async holds(commit) {
      try {
        await git('merge-base', '--is-ancestor', commit, 'HEAD');
        return true;
      } catch {
        return false;
      }
    },
    // The newest commit of the checkout's history at which the file at `path` was what `hash` is the
    // SHA-256 of, the commits `first` looked at before the rest, or null where none is.
    async commitWith(path, hash, first = []) {
      const heldAt = async (commit) => {
        try {
          return createHash('sha256').update(await git('show', `${commit}:${path}`)).digest('hex') === hash;
        } catch {
          return false;
        }
      };
      for (const commit of new Set(first.filter((one) => typeof one === 'string'))) if (await this.holds(commit) && await heldAt(commit)) return commit;
      const changed = (await git('log', '--format=%H', 'HEAD', '--', path).catch(() => '')).split('\n').filter(Boolean);
      for (const commit of changed) if (await heldAt(commit)) return commit;
      return null;
    },
    // The commits a push brought, of those this checkout has: none of another branch's.
    async commitsOf(after, before) {
      try {
        const listed = await git('rev-list', after, ...(before ? [`^${before}`] : []));
        return listed.split('\n').filter(Boolean);
      } catch {
        return [];
      }
    },
  };
}

export function contentRepository({ remote, folder, access, command = run }) {
  const git = gitIn(folder, access, command);
  return {
    folder,
    // A folder with no history is what something else left there, as a developer's copy of
    // the demo content: this build's files are what a site publishes. A document's file is kept
    // in Git LFS (CONTENT_ATTRIBUTES), in a checkout made before as in a new one.
    async prepare() {
      if (!existsSync(join(folder, '.git'))) {
        rmSync(folder, { recursive: true, force: true });
        await asNew(folder, remote, git);
        await git('lfs', 'install', '--local', '--skip-repo');
        if ((await git('ls-remote', '--heads', 'origin', 'main')).trim() !== '') {
          await git('fetch', '--quiet', 'origin', 'main');
          await git('reset', '--quiet', '--hard', 'FETCH_HEAD');
        }
      } else if ((await git('config', '--get', 'filter.lfs.process').catch(() => '')).trim() === '') {
        await git('lfs', 'install', '--local', '--skip-repo');
      }
      const attributes = join(folder, '.gitattributes');
      if (!existsSync(attributes) || readFileSync(attributes, 'utf8') !== CONTENT_ATTRIBUTES) writeFileSync(attributes, CONTENT_ATTRIBUTES);
    },
    // Commits what the intake wrote, when it changed anything, and gives what names what a
    // site is built from, which leaves out the ledger: a source file saved otherwise changes
    // that and nothing a visitor can see.
    async commit(message) {
      await git('add', '--all');
      if ((await git('status', '--porcelain')).trim() !== '') await git(...IDENTITY, 'commit', '--quiet', '--message', message);
      const listed = await git('ls-tree', '-r', 'HEAD');
      return createHash('sha256').update(listed.split('\n').filter((line) => !line.endsWith(`\t${POST_IDS_FILE}`)).join('\n')).digest('hex');
    },
    // Puts back what the last commit holds, and removes what it does not, as what an intake that
    // was stopped may have written in part; before the first commit, every file.
    async undo() {
      if (!existsSync(join(folder, '.git'))) return;
      const committed = await git('rev-parse', '--verify', '--quiet', 'HEAD').then(() => true, () => false);
      if (committed) await git('reset', '--quiet', '--hard', 'HEAD');
      else await git('rm', '--quiet', '--cached', '-r', '--ignore-unmatch', '.');
      await git('clean', '--quiet', '--force', '-d');
    },
    // Its LFS objects first, by name, since the checkout runs no hooks, and then the branch.
    async push() {
      await git('lfs', 'push', 'origin', 'main');
      await git('push', '--quiet', 'origin', 'main');
    },
    // Lets the checkout go, as after a purge, which rewrote the history it holds (ADR 0078); the
    // next build takes it anew from the repository.
    forget: () => rmSync(folder, { recursive: true, force: true }),
  };
}
