// The two repositories a build works with: the source repository, read as a whole, since who
// last changed a file takes its history (ADR 0027), and the content repository, which holds
// the published files, is written by the build alone, and lies where the site's build reads
// them. A checkout is derived: lost, it comes back from Forgejo.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { checkoutGit, clearLocks } from '../checkout-git.js';
import { DOCUMENT_TYPES, DOCUMENTS_FOLDER } from '../format/documents.js';
import { MEDIA_FOLDER } from '../format/masters.js';
import { POST_IDS_FILE } from '../format/write.js';
import { sourceFilesIn } from '../intake/content-folder.js';
import { namedDocumentOriginals } from '../intake/document-originals.js';
import { filesOfTree, sourceCheckout } from '../source-checkout.js';

// The name and address a commit Konzilo makes itself is written with, which names no one (ADR 0008).
export const IDENTITY = ['-c', 'user.name=Konzilo', '-c', 'user.email=konzilo@localhost.invalid'];

// What the content repository keeps in Git LFS: a document's published file, of every type, which
// can be large and which a correction replaces, so that no version of it stays in plain Git's
// history for good. Its facts and the masters stay plain Git.
export const CONTENT_ATTRIBUTES = DOCUMENT_TYPES.map((type) => `${DOCUMENTS_FOLDER}/*.${type} filter=lfs diff=lfs merge=lfs -text\n`).join('');

export function sourceRepository({ remote, folder, access, command }) {
  const checkout = sourceCheckout({ remote, folder, access, command, options: ['--force'] });
  const { git } = checkout;
  return {
    folder,
    // Brings the checkout to what stands in the repository, and gives its commit. A document's
    // original is left as its LFS pointer, which says its size and hash, and the objects of the
    // documents a source file names are fetched into the checkout's own store of them, which the
    // intake reads a published one's bytes from (source-checkout.js): never one nothing names.
    async refresh() {
      const commit = await checkout.refresh();
      await checkout.fetchDocuments(namedDocumentOriginals(sourceFilesIn(folder)));
      return commit;
    },
    // The commit the checkout stands at, as it is.
    head: async () => (await git('rev-parse', 'HEAD')).trim(),
    // Each file's version: Git's name for what it holds, as Forgejo's tree of it also gives it.
    async versions() {
      return Object.fromEntries(filesOfTree(await git.bytes('ls-tree', '-r', '-z', 'HEAD')).map(({ path, oid }) => [path, oid]));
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

export function contentRepository({ remote, folder, access, command }) {
  const git = checkoutGit({ remote, folder, access, command });
  const isBorn = () => git('rev-parse', '--verify', '--quiet', 'HEAD^{commit}').then(() => true, () => false);
  // Whether this program has seen to what makes the folder a checkout.
  let isMade = false;
  // Why the last commit was made, for one made again.
  let reason = null;

  // Makes the folder a checkout at what Forgejo has, if anything, the files there replaced, `--hard`, or
  // left as they are, `--mixed`.
  async function takeAnew(how) {
    await git.make();
    if ((await git('ls-remote', '--heads', 'origin', 'main')).trim() !== '') {
      await git('fetch', '--quiet', 'origin', 'main');
      await git('reset', '--quiet', how, 'FETCH_HEAD');
    }
    isMade = true;
  }

  // Puts back what the last commit holds, and removes what it does not, but for `kept`, a pattern of Git's;
  // before the first commit, every other file.
  async function putBack(...kept) {
    if (await isBorn()) await git('reset', '--quiet', '--hard', 'HEAD');
    else await git('rm', '--quiet', '--cached', '-r', '--ignore-unmatch', '.');
    await git('clean', '--quiet', '--force', '-d', ...kept.map((pattern) => `--exclude=${pattern}`));
  }
  // What a program that has just started finds there beside the last commit goes, since the disk may not have
  // had all that an intake wrote as the server lost its power, and a file left empty would be published so. The
  // masters stay, which take long to make: the intake makes one again that is not whole (writeContent()).
  const startOver = () => putBack(`/${MEDIA_FOLDER}/`);

  async function record() {
    await git('add', '--all');
    if ((await git('status', '--porcelain')).trim() !== '') await git(...IDENTITY, 'commit', '--quiet', '--message', reason);
  }

  // `work()`, and, where it fails since Git cannot read what it holds of the history, as after the
  // server lost its power, once more with that taken anew, `how` as takeAnew() has it. `then`: what is done
  // once it is taken anew, before `work()` again.
  async function mending(work, how, then = () => {}) {
    try {
      return await work();
    } catch (error) {
      if (!await git.isBroken()) throw error;
      rmSync(join(folder, '.git'), { recursive: true, force: true });
      await takeAnew(how);
      await then();
      return work();
    }
  }

  return {
    folder,
    // A folder that is no repository is what something else left there, as a developer's copy of
    // the demo content: this build's files are what a site publishes. One with no commit is what a builder
    // left that was stopped before it had taken the history in, or had made any, or one whose history Git
    // cannot read: it takes the history in. A document's file is kept in Git LFS (CONTENT_ATTRIBUTES), in a
    // checkout made before as in a new one.
    async prepare() {
      clearLocks(join(folder, '.git'));
      const isRepository = existsSync(join(folder, '.git'));
      const hasStarted = isMade;
      if (!isRepository || !await isBorn()) {
        rmSync(isRepository ? join(folder, '.git') : folder, { recursive: true, force: true });
        await takeAnew('--hard');
        if (!hasStarted) await startOver();
      } else if (!hasStarted) {
        await git.make();
        await mending(startOver, '--hard');
        isMade = true;
      }
      const attributes = join(folder, '.gitattributes');
      if (!existsSync(attributes) || readFileSync(attributes, 'utf8') !== CONTENT_ATTRIBUTES) writeFileSync(attributes, CONTENT_ATTRIBUTES);
    },
    // Commits what the intake wrote, when it changed anything, and gives what names what a
    // site is built from, which leaves out the ledger: a source file saved otherwise changes
    // that and nothing a visitor can see.
    async commit(message) {
      reason = message;
      // The files are this build's, and stay.
      const listed = await mending(async () => {
        await record();
        return git('ls-tree', '-r', 'HEAD');
      }, '--mixed');
      return createHash('sha256').update(listed.split('\n').filter((line) => !line.endsWith(`\t${POST_IDS_FILE}`)).join('\n')).digest('hex');
    },
    // Undoes what an intake that was stopped may have written in part.
    async undo() {
      if (!existsSync(join(folder, '.git'))) return;
      clearLocks(join(folder, '.git'));
      await putBack();
    },
    // Its LFS objects first, by name, since the checkout runs no hooks, and then the branch.
    push: () => mending(async () => {
      await git('lfs', 'push', 'origin', 'main');
      await git('push', '--quiet', 'origin', 'main');
    }, '--mixed', record),
    // Lets the checkout go, as after a purge, which rewrote the history it holds (ADR 0078); the
    // next build takes it anew from the repository.
    forget: () => rmSync(folder, { recursive: true, force: true }),
  };
}
