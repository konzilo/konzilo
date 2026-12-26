// Git in a server's site's folder, as `konzilo update` takes its files by it, and the addresses it
// takes them from (ADR 0013).

import { spawnSync } from 'node:child_process';
import { constants, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { UPDATE_REMOTE } from '../archive/site-repository.js';
import { ANYWHERE, AT_TOP, CONTENT } from '../site-left-out.js';

// Whether the repository `address` is reached by SSH, as Git reads one: neither a URL of another
// scheme nor a folder, as the install line reads it too (compose/konzilo-install.sh).
export const bySsh = (address) => !/^(?:https?|file|git):\/\//.test(address) && !address.startsWith('/');

// Whether the repository `address` holds a password, or over HTTP or HTTPS a name, which Git would
// keep in the folder's settings, which other accounts on a server read, and an update would show;
// a name alone over SSH, such as git@, is how a repository is reached by SSH.
export const holdsCredentials = (address) => {
  const userinfo = /^[a-z][a-z0-9+.-]*:\/\/([^/@]*)@/i.exec(address)?.[1];
  return userinfo !== undefined && (userinfo.includes(':') || /^https?:/i.test(address));
};

// The remote a repository named by --repository is fetched as, beside the folder's own, until the
// update has passed.
export const NAMED = UPDATE_REMOTE;

// What the builder leaves out of the site's folder as it takes the site's code from it, the server's
// settings and secrets among it (src/site-left-out.js), as Git is told to pass it over.
const LEFT_OUT = [
  ...[...AT_TOP, ...CONTENT].map((name) => `:(top,exclude,literal)${name}`),
  ...ANYWHERE.flatMap((name) => [`:(top,exclude,glob)**/${name}`, `:(top,exclude,glob)**/${name}/**`]),
];

// What a disk gives a file its room by, in bytes.
const BLOCK = 4096;

// Whether `path` can be laid in the folder `to` beside what is there: nothing is at it, and each folder
// it is in, where it is there, is a folder of its own and no link, which may lead out of `to`.
function isFree(to, path) {
  const at = (one) => lstatSync(join(to, one), { throwIfNoEntry: false });
  for (let parent = dirname(path); parent !== '.'; parent = dirname(parent)) if (at(parent) && !at(parent).isDirectory()) return false;
  return at(path) === undefined;
}

// Lays the files `paths` of the site's folder `folder`, which its repository does not hold, in `to`,
// where the files of a commit are, which stay as they are. One that cannot be read, or has gone
// meanwhile, is passed over, as the builder's copy passes it over.
function layBeside(folder, to, paths) {
  for (const path of paths) {
    if (!isFree(to, path)) continue;
    try {
      // A repository of its own, which Git gives as one path, is taken whole, but for the same.
      cpSync(join(folder, path), join(to, path), { recursive: true, filter: (from) => !ANYWHERE.includes(basename(from)), verbatimSymlinks: true, preserveTimestamps: true, mode: constants.COPYFILE_FICLONE });
    } catch (error) {
      if (!['EACCES', 'EPERM', 'ENOENT'].includes(error.code)) throw error;
    }
  }
}

// Git in the site's folder `folder`, as the account `home` is the home of, whose SSH key reaches a
// repository named by SSH.
export function gitOf(folder, { home = homedir() } = {}) {
  const runWith = (options, ...args) => {
    const done = spawnSync('git', args, { cwd: folder, encoding: 'utf8', ...options });
    if (done.error) throw done.error;
    if (done.status !== 0) throw new Error(`git ${args[0]} failed (${done.status}): ${done.stderr.trim()}`);
    return done.stdout;
  };
  const run = (...args) => runWith({}, ...args);
  const quiet = (...args) => spawnSync('git', args, { cwd: folder, encoding: 'utf8' });
  const branch = () => run('symbolic-ref', '--short', 'HEAD').trim();
  // The files of the site's folder that the builder takes, by what `which` has `git ls-files` list.
  const laid = (which) => runWith({ maxBuffer: 1 << 28 }, 'ls-files', ...which, '-z', '--', '.', ...LEFT_OUT).split('\0').filter(Boolean).map((path) => path.replace(/\/$/, ''));
  return {
    changes: () => run('status', '--porcelain', '--untracked-files=no').split('\n').filter(Boolean),
    // The address of the repository the site's files come from, `origin`, or null.
    remote: () => {
      const done = quiet('remote', 'get-url', 'origin');
      return done.status === 0 ? done.stdout.trim() : null;
    },
    // Names `address` as the repository an update takes the site's files from, beside the folder's
    // own, which stays as it was until follow() or unname(); one an update that was stopped left is
    // named again.
    name: (address) => {
      quiet('remote', 'remove', NAMED);
      run('remote', 'add', NAMED, address);
      // By SSH, the host's key taken at the first connection, as the install line takes it.
      if (bySsh(address) && quiet('config', 'core.sshCommand').status !== 0) run('config', 'core.sshCommand', 'ssh -o StrictHostKeyChecking=accept-new');
    },
    // Makes the repository named the one the site's files come from, in place of the folder's own,
    // its branch the one the folder's follows; nothing where none is named.
    follow: () => {
      if (quiet('remote', 'get-url', NAMED).status !== 0) return;
      quiet('remote', 'remove', 'origin');
      run('remote', 'rename', NAMED, 'origin');
      run('branch', `--set-upstream-to=${run('symbolic-ref', '--short', 'refs/remotes/origin/HEAD').trim()}`);
    },
    // Lets the repository named go, and what was fetched of it, the folder's own as it was.
    unname: () => {
      quiet('remote', 'remove', NAMED);
    },
    // The fingerprints of the host keys the account trusts, each as `<fingerprint> (<type>)`.
    hostKeys: () => {
      const known = join(home, '.ssh', 'known_hosts');
      if (!existsSync(known)) return [];
      const done = spawnSync('ssh-keygen', ['-l', '-f', known], { encoding: 'utf8' });
      return done.status === 0 ? done.stdout.split('\n').filter(Boolean).map((line) => line.split(/\s+/)).map((words) => `${words[1]} ${words.at(-1)}`) : [];
    },
    fetch: (remote = 'origin') => run('fetch', '--quiet', '--prune', remote),
    head: () => run('rev-parse', 'HEAD').trim(),
    upstream: () => {
      const done = quiet('rev-parse', '--verify', '--quiet', '@{upstream}');
      return done.status === 0 ? done.stdout.trim() : null;
    },
    // The commit of the branch the own HEAD of the repository `remote` names.
    remoteHead: (remote = 'origin') => {
      run('remote', 'set-head', remote, '--auto');
      return run('rev-parse', run('symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`).trim()).trim();
    },
    contains: (ancestor, commit) => quiet('merge-base', '--is-ancestor', ancestor, commit).status === 0,
    show: (commit, path) => run('show', `${commit}:${path}`),
    // How much of the disk the files that filesAt() lays take, by those the folder has now, in bytes.
    laidSize: () => laid(['--cached', '--others']).map((path) => lstatSync(join(folder, path), { throwIfNoEntry: false })).reduce((sum, stat) => sum + (stat?.isFile() ? Math.ceil(stat.size / BLOCK) * BLOCK : 0), 0),
    // Lays the files of `commit` in the folder `to`, made anew, as a checkout would, by an index of its
    // own, with those the site's folder holds beside its repository, which the builder takes too, the
    // ones Git ignores among them; the site's folder stays as it is.
    filesAt: (commit, to) => {
      rmSync(to, { recursive: true, force: true });
      mkdirSync(to);
      const work = mkdtempSync(join(tmpdir(), 'konzilo-update-index-'));
      try {
        const env = { ...process.env, GIT_INDEX_FILE: join(work, 'index') };
        runWith({ env }, 'read-tree', commit);
        runWith({ env }, 'checkout-index', '--all', `--prefix=${to}/`);
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
      layBeside(folder, to, laid(['--others']));
    },
    forward: (commit) => run('merge', '--ff-only', '--quiet', commit),
    // Brings the folder, its branch and its files, to `commit`, whatever history it is of.
    reset: (commit) => run('reset', '--hard', '--quiet', commit),
    // Makes a commit on the folder's own that names `major` as engines.konzilo in the site's
    // package.json, and gives it, the folder's branch and files as they were until it is taken, so
    // that an update marks it as its own before it is there, and a refused import or restore gives the
    // command that takes it (hand-over.js). It is the same commit each time it is made on the same
    // one, whoever makes it and when, so that an archive made at it is still of this site once the
    // update has been brought back and made again: by Konzilo's own name, of the moment of the commit
    // it stands on, and in UTF-8. A release that writes another breaks that.
    writeMajor: (major) => {
      const manifest = JSON.parse(run('show', 'HEAD:package.json'));
      manifest.engines = { ...manifest.engines, konzilo: major };
      const written = runWith({ input: `${JSON.stringify(manifest, null, 2)}\n` }, 'hash-object', '-w', '--stdin').trim();
      // The files' tree with that one in it, by an index of its own.
      const work = mkdtempSync(join(tmpdir(), 'konzilo-update-index-'));
      let tree;
      try {
        const env = { ...process.env, GIT_INDEX_FILE: join(work, 'index') };
        runWith({ env }, 'read-tree', 'HEAD');
        runWith({ env }, 'update-index', '--cacheinfo', `100644,${written},package.json`);
        tree = runWith({ env }, 'write-tree').trim();
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
      const date = run('show', '--no-show-signature', '--no-patch', '--format=%cI', 'HEAD').trim();
      const env = { ...process.env };
      for (const who of ['AUTHOR', 'COMMITTER']) Object.assign(env, { [`GIT_${who}_NAME`]: 'konzilo update', [`GIT_${who}_EMAIL`]: 'update@konzilo.invalid', [`GIT_${who}_DATE`]: date });
      return runWith({ env }, '-c', 'i18n.commitEncoding=UTF-8', 'commit-tree', '-p', 'HEAD', '-m', `Name Konzilo ${major}, the major the site runs, by konzilo update --major`, tree).trim();
    },
    // The public half of the account's SSH key, made where there is none, for a repository named by SSH.
    publicKey: () => {
      const key = join(home, '.ssh', 'id_ed25519');
      if (!existsSync(key)) {
        mkdirSync(dirname(key), { recursive: true, mode: 0o700 });
        const made = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key], { encoding: 'utf8' });
        if (made.status !== 0) return null;
      }
      return readFileSync(`${key}.pub`, 'utf8').trim();
    },
  };
}
