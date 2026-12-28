// Git and Git LFS, run with a credential in a checkout of one of the site's repositories.
//
// Whoever may push to the source repository decides every file in it, and Git LFS takes settings from
// one of them, `.lfsconfig`: which host it asks, and which objects it fetches. It is run so that it
// never sees that file: it is told that the checkout's working tree is a folder of the core's own,
// beside what Git keeps of the checkout, which holds an empty one and nothing else. Its settings are
// the core's, and its one address the repository's own (gitEnvironment() of forgejo.js).
//
// A checkout is one program's, which runs one command at a time that writes in it, and Git tidies up
// before a command ends rather than in the background after it. So whoever has just taken a checkout up
// knows that no Git works there, and takes away what one that was killed left locked (clearLocks()).
// It is derived from the repository, so that one Git can read no more is made anew (isBroken()).

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { gitEnvironment } from './forgejo.js';

const run = promisify(execFile);
const MOST_SAID = 1024 * 1024 * 256;

// The folder Git LFS takes for the working tree, below the checkout.
const APART = join('.git', 'konzilo-lfs');

// The core's settings of every Git that writes in a checkout: it tidies up in the command that finds it
// due, by the setting's name in each version of Git, and has the disk keep all that it writes of its own
// before the command ends, so that a server that loses its power leaves no file there empty. Each file is
// waited for by itself, since Git promises its quicker way, `batch`, for no file system of Linux's.
export const SETTINGS = Object.freeze({ 'gc.autoDetach': 'false', 'maintenance.autoDetach': 'false', 'core.fsync': 'all', 'core.fsyncMethod': 'fsync' });

// What Git makes beside a file it is to write: a lock, by the file's name with `.lock`, as no branch's
// name ends, and the packed refs' own.
const LOCK = /(?:\.lock|^packed-refs\.new)$/;
// Folders below `.git` whose files are named by what they hold, written beside and renamed, with no lock:
// Git LFS's, and those of Git's objects that are not packed.
const UNLOCKED = /^(?:lfs|objects\/[0-9a-f]{2})$/;

/**
 * Takes away each lock that a Git killed in the midst of its work left in the folder `git`, where Git
 * keeps a repository, for which every later one would refuse what it is asked. Only for whoever has the
 * repository alone, while no Git of its own writes there. Does nothing where there is no such folder.
 */
export function clearLocks(git) {
  const clearIn = (below) => {
    for (const entry of readdirSync(join(git, below), { withFileTypes: true })) {
      const path = below === '' ? entry.name : `${below}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!UNLOCKED.test(path)) clearIn(path);
      } else if (LOCK.test(entry.name)) rmSync(join(git, path), { force: true });
    }
  };
  if (existsSync(git)) clearIn('');
}

// What runs Git in the checkout at `folder` of the repository at `remote`, with the credential
// `access`, { user, token, home }, and Git's `settings` beside the core's own: `(...args)`, which gives
// what it says as text, and `bytes(...args)`, as bytes, both rejecting where it fails; `make()`, which
// makes the folder a repository whose origin is `remote`, or sees to it that it is one, each step of
// which may be taken again, since a program before this one may have been killed as it took them; and
// `isBroken()`, whether it is what the folder holds that is at fault for a command that failed: the
// repository answers, and Git finds what it cannot read there. `command`: what runs a program, as
// execFile() made a promise.
export function checkoutGit({ remote, folder, access, settings = {}, command = run }) {
  const lfsUrl = /^https?:/.test(remote) ? { 'lfs.url': `${remote}/info/lfs` } : {};
  const environment = gitEnvironment({ ...access, to: remote, settings: { ...SETTINGS, ...lfsUrl, ...settings } });
  const apart = join(folder, APART);
  const asked = async (args, options) => {
    if (existsSync(join(folder, '.git')) && !existsSync(join(apart, '.lfsconfig'))) {
      mkdirSync(apart, { recursive: true });
      writeFileSync(join(apart, '.lfsconfig'), '');
    }
    const env = args[0] === 'lfs' ? { ...environment, GIT_WORK_TREE: apart } : environment;
    return (await command('git', args, { cwd: folder, env, maxBuffer: MOST_SAID, ...options })).stdout;
  };
  const git = (...args) => asked(args, {});
  const isRight = (...args) => git(...args).then(() => true, () => false);
  return Object.assign(git, {
    bytes: async (...args) => Buffer.from(await asked(args, { encoding: 'buffer' })),
    async make() {
      mkdirSync(folder, { recursive: true });
      await git('init', '--quiet', '--initial-branch=main');
      await git('config', 'remote.origin.url', remote);
      await git('config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*');
      await git('lfs', 'install', '--local', '--skip-repo');
    },
    isBroken: async () => await isRight('ls-remote', '--quiet', remote, 'refs/heads/main') && !await isRight('fsck', '--no-dangling', '--no-progress'),
  });
}
