// The site repository, the site's code, as an archive holds it (ADR 0006, ADR 0011): a Git bundle
// of every ref, never a copy of `.git`, made from the site's folder, which holds no change Git
// tracks, since a bundle holds only what is committed; at an import, the site's folder told apart
// from another site's by its commit against the bundle's; and on a server, a site's folder that
// holds nothing but what `konzilo new-site` made given the archive's files in their place.

import { existsSync, lstatSync, readdirSync, statSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isMajor } from '../launcher/pick.js';
import { git } from './git.js';

// The paths in `folder`, the site's, whose changes Git tracks and no commit holds, staged or not:
// a file renamed or copied by both its paths, the new one first. In Git's porcelain, each entry is
// `XY <path>`, and a rename's or a copy's, `R` or `C` in either column, is followed by its old path
// as a field of its own, with no status before it.
export async function trackedChanges(folder) {
  const { stdout } = await git(folder, ['status', '--porcelain=v1', '-z', '--untracked-files=no']);
  const fields = stdout.split('\0');
  const paths = [];
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    if (field === '') continue;
    paths.push(field.slice(3));
    if (/[RC]/.test(field.slice(0, 2))) paths.push(fields[(index += 1)]);
  }
  return paths;
}

// Writes the bundle of every ref of the site's folder `folder`, HEAD among them, into `file`.
export async function bundleSite(folder, file) {
  await git(folder, ['bundle', 'create', '--quiet', file, '--all']);
}

// The commit HEAD names in the bundle `file`.
export async function bundleHead(file, cwd) {
  const { stdout } = await git(cwd, ['bundle', 'list-heads', file]);
  const head = stdout.split('\n').map((line) => line.split(' ')).find(([, ref]) => ref === 'HEAD');
  if (!head) throw new Error('The archive\'s site repository names no HEAD');
  return head[0];
}

// Whether the site's folder `folder` is at `commit`, or after it: the site the archive was made of.
// So it is at one of the same files on the same commit, as `konzilo update --major` makes anew once
// it has been brought back, which an earlier release made another commit each time.
export async function holdsCommit(folder, commit) {
  try {
    await git(folder, ['merge-base', '--is-ancestor', commit, 'HEAD']);
    return true;
  } catch {
    return madeAnew(folder, commit);
  }
}

// Whether the folder's history holds a commit of the files and the parents of `commit`, which Git
// has kept there though no branch holds it any longer.
async function madeAnew(folder, commit) {
  const made = async (...revisions) => (await git(folder, ['log', '--no-show-signature', '--format=%T %P', ...revisions])).stdout.split('\n').filter(Boolean);
  try {
    const [own] = await made('--max-count=1', commit);
    return / \S/.test(own) && (await made('HEAD')).includes(own);
  } catch {
    // Another site, which never had it.
    return false;
  }
}

// The repository at the address `url`, the same however it is reached, by SSH or HTTPS: its host, and
// its path there without `.git`. A server that HTTP reaches at a port of its own is one of its own.
function repositoryAt(url) {
  const [, name, below] = /^(?:[^@/]+@)?([^/:]+):(?!\/\/)(.+)$/.exec(url) ?? [];
  const { protocol, host, hostname, pathname } = name ? { host: name, pathname: below } : new URL(url);
  return `${(protocol === 'ssh:' ? hostname : host).toLowerCase()}/${pathname.replace(/^\/+/, '').replace(/(?:\.git)?\/*$/, '')}`;
}

// Whether the folder `other` holds another copy of the site in the folder `folder`, as a clone or a
// worktree is: at the same path in its repository, of one history, the one's holding a commit the
// other's began with, as a shallow clone's does too, and of one repository, the same `origin`, or the
// one the clone of the other. A site begun from a clone of another has its history, but a repository
// of its own, or none yet. Not where Git reads either of them not.
export async function isCopyOf(folder, other) {
  const said = async (at, ...args) => (await git(at, args)).stdout.trim();
  const began = async (at) => (await said(at, 'rev-list', '--max-parents=0', 'HEAD')).split('\n');
  const holds = async (at, commits) => {
    for (const commit of commits) {
      if (await said(at, 'merge-base', '--is-ancestor', commit, 'HEAD').then(() => true, () => false)) return true;
    }
    return false;
  };
  // Git's own folder, which the worktrees of a repository share.
  const kept = (at) => said(at, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const originOf = async (at) => {
    const url = await said(at, 'remote', 'get-url', 'origin').catch(() => null);
    if (url === null) return null;
    const path = url.startsWith('file://') ? fileURLToPath(url) : resolve(at, url);
    return kept(path).catch(() => repositoryAt(url));
  };
  try {
    const [here, there] = await Promise.all([folder, other].map(async (at) => ({ path: await said(at, 'rev-parse', '--show-prefix'), kept: await kept(at), origin: await originOf(at) })));
    const isOneRepository = here.kept === there.kept || here.origin === there.kept || there.origin === here.kept || (here.origin !== null && here.origin === there.origin);
    return here.path === there.path && isOneRepository && (await holds(other, await began(folder)) || await holds(folder, await began(other)));
  } catch {
    return false;
  }
}

// The remote a repository `konzilo update --repository` names is fetched as, beside the folder's
// own, until the update has passed (src/update/update.js).
export const UPDATE_REMOTE = 'konzilo-update';

// The message of the one commit `konzilo new-site` makes of the site `name`.
export const newSiteMessage = (name) => `Make the site ${name} with konzilo new-site`;
const NEW_SITE_MESSAGE = new RegExp(`^${newSiteMessage('\\S+')}$`);

// Whether the site's folder `folder` holds no commit but the one `konzilo new-site` made, whatever
// its refs, and follows no repository, but one an update named and did not pass with, as the
// install line makes one where no repository is named, whatever was changed in its files since, or
// set aside by `git stash`, which keeps it whatever files the folder takes.
export async function madeByNewSite(folder) {
  let remotes;
  let messages;
  try {
    ({ stdout: remotes } = await git(folder, ['remote']));
    ({ stdout: messages } = await git(folder, ['log', '--format=%s', '--max-count=2', 'HEAD', `--exclude=refs/remotes/${UPDATE_REMOTE}/*`, '--exclude=refs/stash', '--all']));
  } catch {
    // No repository, or one of no commit: nothing that command made.
    return false;
  }
  if (remotes.split('\n').some((remote) => remote !== '' && remote !== UPDATE_REMOTE)) return false;
  const [only, ...others] = messages.split('\n').slice(0, -1);
  return others.length === 0 && NEW_SITE_MESSAGE.test(only ?? '');
}

// Whether the site's folder `folder` holds nothing but what `konzilo new-site` made, so that taking
// an archive's files in their place replaces no one's work: as madeByNewSite() has it, with no
// change since that Git tracks.
export const holdsNewSiteAlone = async (folder) => await madeByNewSite(folder) && (await trackedChanges(folder)).length === 0;

// The commit HEAD names in the bundle `file`, fetched into the site's folder `folder` with its
// history, and the major its package.json names as engines.konzilo, or null where it names none:
// { commit, major }. Nothing of the folder's own is changed.
export async function archiveFiles(folder, file) {
  const commit = await bundleHead(file, folder);
  await git(folder, ['fetch', '--quiet', '--no-write-fetch-head', file, commit]);
  let major = null;
  try {
    major = JSON.parse((await git(folder, ['show', `${commit}:package.json`])).stdout)?.engines?.konzilo ?? null;
  } catch {
    // No package.json, or none that is JSON: no major.
  }
  return { commit, major: isMajor(major) ? major : null };
}

// Makes, in `into`, which is not there yet, the site's folder `folder` as takeArchiveFiles() leaves it
// with `commit`, which its Git holds: the commit's files, and beside them a link to each file or folder
// there that Git does not track, such as a server's settings, but where the commit has one in its place.
export async function folderAsTaken(folder, commit, into) {
  await git(folder, ['clone', '--quiet', '--shared', '--no-checkout', '--template=', folder, into]);
  await git(into, ['checkout', '--quiet', '--detach', commit]);
  const { stdout } = await git(folder, ['ls-files', '--others', '--directory', '--no-empty-directory', '-z']);
  const lay = (path) => {
    const [from, to] = [join(folder, path), join(into, path)];
    if (!lstatSync(to, { throwIfNoEntry: false })) symlinkSync(from, to);
    else if (statSync(from, { throwIfNoEntry: false })?.isDirectory() && lstatSync(to).isDirectory()) for (const name of readdirSync(from)) lay(join(path, name));
  };
  for (const path of stdout.split('\0').filter(Boolean)) lay(path.replace(/\/$/, ''));
}

// Moves the branch of the site's folder `folder` to `commit`, its files with it, what Git does not
// track left as it is, such as a server's settings.
export async function takeArchiveFiles(folder, commit) {
  await git(folder, ['reset', '--hard', '--quiet', commit]);
}
