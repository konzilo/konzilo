// Git and Git LFS, run with a credential in a checkout of one of the site's repositories.
//
// Whoever may push to the source repository decides every file in it, and Git LFS takes settings from
// one of them, `.lfsconfig`: which host it asks, and which objects it fetches. It is run so that it
// never sees that file: it is told that the checkout's working tree is a folder of the core's own,
// beside what Git keeps of the checkout, which holds an empty one and nothing else. Its settings are
// the core's, and its one address the repository's own (gitEnvironment() of forgejo.js).

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { gitEnvironment } from './forgejo.js';

const run = promisify(execFile);
const MOST_SAID = 1024 * 1024 * 256;

// The folder Git LFS takes for the working tree, below the checkout.
const APART = join('.git', 'konzilo-lfs');

// Git LFS as the filter of a checkout's files, for a shell Git runs at the checkout's top: it reads
// what the checkout's own store of objects holds, and asks no one for any other.
export const LFS_FILTER = `GIT_WORK_TREE="$PWD/${APART}" git-lfs filter-process --skip`;

// What runs Git in the checkout at `folder` of the repository at `remote`, with the credential
// `access`, { user, token, home }, and Git's `settings` beside the core's own: `(...args)`, which gives
// what it says as text, and `bytes(...args)`, as bytes, both rejecting where it fails. `command`: what
// runs a program, as execFile() made a promise.
export function checkoutGit({ remote, folder, access, settings = {}, command = run }) {
  const lfsUrl = /^https?:/.test(remote) ? { 'lfs.url': `${remote}/info/lfs` } : {};
  const environment = gitEnvironment({ ...access, to: remote, settings: { ...lfsUrl, ...settings } });
  const apart = join(folder, APART);
  const asked = async (args, options) => {
    if (existsSync(join(folder, '.git')) && !existsSync(join(apart, '.lfsconfig'))) {
      mkdirSync(apart, { recursive: true });
      writeFileSync(join(apart, '.lfsconfig'), '');
    }
    const env = args[0] === 'lfs' ? { ...environment, GIT_WORK_TREE: apart } : environment;
    return (await command('git', args, { cwd: folder, env, maxBuffer: MOST_SAID, ...options })).stdout;
  };
  return Object.assign((...args) => asked(args, {}), { bytes: async (...args) => Buffer.from(await asked(args, { encoding: 'buffer' })) });
}
