// The save that brings a coming version that has gone out into its post's own source file
// (ADR 0098): after a build that took one or more coming versions out and made its release
// current, each such post's own file gets its version's content, with the status published and
// without the keys only a coming version has, its date the moment the version went out where the
// version dated it so, and the date the post keeps where the version holds none, and the version's
// file is removed, with each coming version of the post
// that went out before it; and each coming version whose post was deleted since the version was
// last saved is removed, so that a post's deletion takes its coming versions with it, while one a
// person saved after its post went, as one restored from the *Deleted* page, or saved from a form
// that was open when the post went, stays. A machine account's save of a coming version's file, as
// a migration step's, is no such save. It
// is one commit by the version writer, each file against the version the build read, so that a
// file saved since is never written over: the save is then left for the build that reads it. The
// intake's rule gives the same site before and after it, so the build that follows makes no
// release.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { DATE_BY_MOMENT, NO_POST, postFileOf, REPLACED, VERSION_MOMENT, VERSION_OF } from '../format/coming-version.js';
import { PUBLISHED } from '../format/post-status.js';
import { TRIGGERS } from '../format/triggers.js';
import { saveMessage } from '../format/version-save.js';
import { postFieldsFrom } from '../intake/coming-versions.js';
import { savedText } from '../intake/content-folder.js';
import { textOf, valueOf } from '../migrations/files.js';
import { MACHINE_ACCOUNTS } from '../people.js';
import { forgejoSourceSave } from './source-save.js';

/**
 * A post's own source file with its coming version's content: the version's file, `version`, with
 * the status published, without the keys only a coming version has and what it waited for, and
 * with the translation set the post's own file, `own`, names; its date is `out`, the moment the
 * version went out, where the version dated the post by it, and `kept`, the date the post keeps,
 * where the version holds none. Each key that stays is as the version's file wrote it.
 */
export function broughtIn(version, own, out, kept = null) {
  const { data, body } = valueOf('posts', version);
  const { [VERSION_OF]: _post, [VERSION_MOMENT]: _moment, [DATE_BY_MOMENT]: dated, [TRIGGERS]: _triggers, ...fields } = postFieldsFrom(data, valueOf('posts', own)?.data ?? {});
  const date = dated === true ? out : kept;
  return textOf('posts', { data: { ...fields, status: PUBLISHED, ...(date === null ? {} : { date }) }, body }, version);
}

// Whether a post was deleted since a person last saved a coming version of it, by the history of
// the source's checkout in `folder`: of (versionFile, post), the two files' paths, whether the newest
// save that removed a file of the post, in any language, has behind it the newest save of the
// version's file that no machine account pushed, or the version's file has no such save. `pushers`:
// the file that says who pushed each commit, as roles.js writes it, or null, where every save counts
// as a person's. A post the history holds no deletion of was never there, and a checkout whose
// history cannot be read says of none that it was.
function deletedSince(folder, pushers) {
  const git = (...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  let pushed = null;
  const byMachine = (commit) => {
    pushed ??= pushers === null ? {} : JSON.parse(readFileSync(pushers, 'utf8'));
    return MACHINE_ACCOUNTS.includes(pushed[commit]);
  };
  return (versionFile, post) => {
    try {
      const [collection, name] = inAnyLanguage(post).split('/');
      const deleted = git('log', '-1', '--format=%H', '--no-renames', '--diff-filter=D', '--', `${collection}/${name}`, `${collection}/*/${name}`);
      if (deleted === '') return false;
      const saved = git('log', '--format=%H', '--', versionFile).split('\n').find((commit) => commit !== '' && !byMachine(commit));
      if (saved !== undefined) git('merge-base', '--is-ancestor', saved, deleted);
      return true;
    } catch {
      return false;
    }
  };
}

// What a build's report gives to save, as saveMessage() takes it, with `kept`, the date a post keeps
// where its coming version holds none, or null where it gives nothing. `versions`: each source
// file's version in Git as the build read it. A coming version that went out
// before the one its post is written from is removed with it, and none where the post is written
// from no coming version. One that names a post with no source file is removed where
// `deleted(versionFile, post)` says the post was deleted since the version was saved: a post that has
// no file in any language, since a post's languages are files of one ID, and unless the site
// refuses a file of that post as it stands, deleted by someone whose deletion it does not take.
function planOf(report, versions, deleted) {
  const coming = (report.posts ?? []).filter((one) => one.versionOf !== undefined && one.versionOf !== null).map((one) => ({ ...one, post: postFileOf(one.file, one.versionOf) }));
  const brought = coming.filter((one) => one.state === 'live').map(({ post, file, out, by = null, postDate = null }) => ({ post, version: file, out, by, kept: postDate }));
  const posts = new Set(brought.map(({ post }) => post));
  const replaced = coming.filter((one) => one.why === REPLACED && posts.has(one.post)).map(({ post, file }) => ({ post, version: file }));
  const standing = new Set([...Object.keys(versions), ...(report.refusals ?? []).map(({ file }) => file)].filter((path) => typeof path === 'string').map(inAnyLanguage));
  const gone = coming.filter((one) => one.why === NO_POST && !standing.has(inAnyLanguage(one.post)) && deleted(one.file, one.post)).map(({ file }) => file);
  return brought.length + gone.length === 0 ? null : { brought, replaced, gone };
}

// A source file's folder and name, without its language's folder, which a post's file has in
// every language.
const inAnyLanguage = (path) => {
  const parts = path.split('/');
  return `${parts[0]}/${parts.at(-1)}`;
};

/**
 * `save({ files, message })`: one commit of `files`, each { path, text, sha }, `sha` the version it
 * was read at and `text` null for a file to remove, giving { saved: true }, or { conflict: true }
 * where another save came first.
 *
 * Gives a function of { folder, versions, report, pushers }, the source's checkout, each file's
 * version in Git in it, the intake's report of the build that read it and the file that says who pushed
 * each commit, as roles.js writes it, which gives { saved: false } where the
 * build left nothing to save, { saved: true } once the save is made, or { conflict: true } where a
 * file has changed since the build read it, and nothing is saved.
 */
export function versionSave({ save }) {
  return async ({ folder, versions, report, pushers = null }) => {
    const plan = planOf(report, versions, deletedSince(folder, pushers));
    if (plan === null) return { saved: false };
    const read = (path) => savedText(folder, path).contents;
    // Each coming version's file the save removes: the one brought into its post, each that went
    // out before it, and each whose post is gone.
    const versionFiles = [...[...plan.brought, ...plan.replaced].map((one) => one.version), ...plan.gone];
    const files = [
      ...plan.brought.map(({ post, version: versionFile, out, kept }) => ({ path: post, text: broughtIn(read(versionFile), read(post), out, kept), sha: versions[post] })),
      ...versionFiles.map((versionFile) => ({ path: versionFile, text: null, sha: versions[versionFile] })),
    ];
    const answer = await save({ files, message: saveMessage(plan) });
    return answer.conflict ? { conflict: true } : { saved: true };
  };
}

// The version writer's save through Forgejo's contents API (source-save.js). `token`: the version
// writer's credential.
export const forgejoVersionSave = (options) => forgejoSourceSave({ ...options, whose: 'the version writer\'s' });
