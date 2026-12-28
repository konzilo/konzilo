// Git and Git LFS on the computer that runs the unit tests, where Git LFS need not be installed: a folder
// for the PATH with a stand-in for `git-lfs`, by which Git keeps and writes the files Git LFS holds, and
// which fetches their objects from a folder that stands in for Forgejo's store, as far as a checkout asks:
// each object once, by the first pointer to it, and none by a size it does not have; it sends none there;
// and with a `git` that can be stopped where it writes the core's own checkout, as a program that is ended
// there is.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const LFS = (objects) => `#!${process.execPath}
const { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { dirname, join } = require('node:path');
const git = (...args) => execFileSync('git', args, { maxBuffer: 1 << 28 });
const [, , asked, ...args] = process.argv;
const pointerIn = (bytes) => (bytes.length <= 1024 ? /^version https:\\/\\/git-lfs\\.github\\.com\\/spec\\/v1\\noid sha256:([0-9a-f]{64})\\nsize (\\d+)\\n$/.exec(bytes.toString()) : null) ?? [];
const under = (root, oid) => join(root, oid.slice(0, 2), oid.slice(2, 4), oid);
const held = (oid) => under(join(git('rev-parse', '--absolute-git-dir').toString().trim(), 'lfs/objects'), oid);
const isOf = (file, size) => existsSync(file) && statSync(file).size === Number(size);
const fetched = (oid, size) => {
  if (isOf(held(oid), size)) return true;
  const there = under(${JSON.stringify(objects)}, oid);
  if (!isOf(there, size)) return false;
  mkdirSync(dirname(held(oid)), { recursive: true });
  copyFileSync(there, held(oid));
  return true;
};
if (asked === 'install') {
  git('config', '--local', 'filter.lfs.clean', 'git-lfs clean -- %f');
  git('config', '--local', 'filter.lfs.smudge', 'git-lfs smudge -- %f');
  git('config', '--local', 'filter.lfs.required', 'true');
} else if (asked === 'clean') {
  const bytes = readFileSync(0);
  const oid = createHash('sha256').update(bytes).digest('hex');
  mkdirSync(dirname(held(oid)), { recursive: true });
  if (!isOf(held(oid), bytes.length)) writeFileSync(held(oid), bytes);
  process.stdout.write(pointerIn(bytes)[0] ?? 'version https://git-lfs.github.com/spec/v1\\noid sha256:' + oid + '\\nsize ' + bytes.length + '\\n');
} else if (asked === 'smudge') {
  const bytes = readFileSync(0);
  const [, oid, size] = pointerIn(bytes);
  let left = '';
  try { left = git('config', '--get', 'lfs.fetchexclude').toString().trim().replace('**', ''); } catch {}
  if (!oid || (left && args[1].startsWith(left))) process.stdout.write(bytes);
  else if (fetched(oid, size)) process.stdout.write(readFileSync(held(oid)));
  else process.exit(2);
} else if (asked === 'fetch') {
  const given = (name) => args.find((arg) => arg.startsWith('--' + name + '='))?.slice(name.length + 3) ?? '';
  const matches = (list, path) => list.split(',').filter(Boolean).some((one) => (one.endsWith('/**') ? path.startsWith(one.slice(0, -2)) : path === one));
  let missing = false;
  const asked = new Set();
  for (const line of git('ls-tree', '-r', '-z', 'HEAD').toString().split('\\0').filter(Boolean)) {
    const path = line.slice(line.indexOf('\\t') + 1);
    if ((given('include') && !matches(given('include'), path)) || matches(given('exclude'), path)) continue;
    const [, oid, size] = pointerIn(git('cat-file', 'blob', line.split(/\\s/)[2]));
    if (!oid || asked.has(oid)) continue;
    asked.add(oid);
    if (!fetched(oid, size)) missing = true;
  }
  if (missing) process.exit(2);
}
`;

const GIT = (git) => `#!/bin/sh
case "$KONZILO_STOP_GIT:$*" in
  before:*read-tree\\ --reset*) exit 1 ;;
  after:*read-tree\\ --reset*) ${git} "$@"; exit 1 ;;
esac
exec ${git} "$@"
`;

/** The pointer Git LFS keeps in Git for `bytes`. */
export const pointerOf = (bytes) => `version https://git-lfs.github.com/spec/v1\noid sha256:${createHash('sha256').update(bytes).digest('hex')}\nsize ${Buffer.byteLength(bytes)}\n`;

/**
 * Writes the two into the folder `bin`, and gives `keep(bytes)`, which has Forgejo's store, the folder
 * `objects`, hold them, and gives their pointer. `KONZILO_STOP_GIT` in the environment, `before` or
 * `after`, stops the `git` where it writes the core's own checkout.
 */
export function gitWithLfs({ bin, objects }) {
  const git = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  mkdirSync(bin, { recursive: true });
  for (const [name, text] of [['git', GIT(git)], ['git-lfs', LFS(objects)]]) {
    writeFileSync(join(bin, name), text);
    chmodSync(join(bin, name), 0o755);
  }
  return (bytes) => {
    const oid = createHash('sha256').update(bytes).digest('hex');
    const file = join(objects, oid.slice(0, 2), oid.slice(2, 4), oid);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
    return pointerOf(bytes);
  };
}
