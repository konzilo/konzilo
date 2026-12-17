// Git, as the archive runs it on the machine `konzilo` runs on, in the site's folder and in the
// copies of Forgejo's repositories: never asking for a password, with its output whole, and,
// where `system` is false, without the machine's own settings, so that none reaches a repository
// that came from Forgejo.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Runs `git` with `args` in `cwd`, and gives { stdout, stderr }, or throws where it fails or
// `signal` stops it.
export const git = (cwd, args, { system = true, signal } = {}) => run('git', args, {
  cwd,
  signal,
  maxBuffer: 1 << 26,
  env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...(system ? {} : { GIT_CONFIG_NOSYSTEM: '1' }) },
});
