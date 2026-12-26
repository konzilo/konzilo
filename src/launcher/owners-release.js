// The release a server's site runs, for a command by which another account than the one that owns the
// site's folder does not change the site, such as `konzilo compose logs`, `konzilo export` or
// `konzilo restore --list`: read out of the owner's own release store, the only one that knows it
// (store.js), and run out of it, with nothing written there or in the store of the account that asks.
// By that account's own store it would run by the newest release out, whose Compose files and commands
// may not be those the site runs by, and leave a release there. Where that account cannot read it, or
// nobody but its owner is to run what it holds, the command is refused, saying which, with the whole
// command to run instead.
//
// What is run is thus of the owner's making, by an account that may be root. That gives the owner
// nothing it has not already only where it may use Docker, as the install line's account may, since
// whoever may use Docker may do all root does there. Else a folder made to look like a site's would
// have whoever runs a command there run what its owner put in a store.

import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { asOwner, doesToSite, shownAccount } from './owner.js';
import { LauncherRefusal } from './site.js';
import { commandOf, coreOf, keptNode, recordFile, releaseFolder } from './store.js';

// What refuses `konzilo` with `args`, which does not change the site, in its folder `folder`, which
// the account `owner` owns, to another that cannot read what it needs, `why` what that is: the words.
export function cannotRead(folder, args, owner, why) {
  const refused = doesToSite(args) === 'lists' ? 'konzilo restore --list cannot list the site\'s backups' : `${['konzilo', ...args.slice(0, 1)].join(' ')} cannot run`;
  return `${refused} as this account: ${why}. Nothing is changed. Run it as the account that owns the site's folder, ${shownAccount(owner)}:\n  ${asOwner(folder, owner, args)}`;
}

// Why the file `path` cannot be read, or `done` to it, for `error`, said.
const whyNot = (path, error, done = 'read') => (error.code === 'ENOENT' ? `${path} is not there` : `${path} cannot be ${done}, ${error.code === 'EACCES' ? 'permission denied' : error.message}`);

// The first of `paths` this process cannot read, or, where `run` is set, run, said; or null.
export function firstUnreadable(paths, { run = false } = {}) {
  for (const path of paths) {
    try {
      accessSync(path, run ? constants.X_OK : constants.R_OK);
    } catch (error) {
      return whyNot(path, error, run ? 'run' : 'read');
    }
  }
  return null;
}

// Whether the release store `store` is the account `owner`'s.
export function isOwners(store, owner) {
  try {
    return statSync(store).uid === owner.uid;
  } catch {
    return false;
  }
}

// The release store of the account `owner`, in its home, as the system's list of accounts has it, or
// the one `env` names; null where it has no home.
function storeOfOwner(owner, env) {
  if (env.KONZILO_STORE) return env.KONZILO_STORE;
  const found = spawnSync('getent', ['passwd', String(owner.uid)], { encoding: 'utf8' });
  const home = found.status === 0 ? found.stdout.trim().split(':')[5] : null;
  return home ? join(home, '.local', 'share', 'konzilo') : null;
}

// Why nothing out of the release store `store` of the account `owner` is run by another, by whether
// `owner` may use Docker, by the socket `env` names, or Docker's own; null where it may.
function dockerRefuses(store, owner, env) {
  const keptBack = `nothing out of its release store, ${store}, is run by another`;
  const untold = `whether ${shownAccount(owner)} may use Docker cannot be told, and ${keptBack}`;
  const socket = env.DOCKER_HOST ? /^unix:\/\/(\/.*)$/.exec(env.DOCKER_HOST)?.[1] : '/var/run/docker.sock';
  if (!socket) return `DOCKER_HOST names no socket of this server, so ${untold}`;
  let of;
  try {
    of = statSync(socket);
  } catch (error) {
    return error.code === 'ENOENT' ? `Docker is not running, since its socket, ${socket}, is not there: start Docker first` : `${whyNot(socket, error)}, so ${untold}`;
  }
  const inGroup = () => owner.name !== null && spawnSync('id', ['-G', owner.name], { encoding: 'utf8' }).stdout.trim().split(' ').includes(String(of.gid));
  return [0, of.uid].includes(owner.uid) || inGroup() ? null : `${shownAccount(owner)} may not use Docker, as an account that owns a site may, so ${keptBack}`;
}

// What has Git, asked by another account than its owner, in the environment `env`, read the site's
// repository in `folder`, as an export does for the site's changes: Git refuses one that another
// account owns, since what its settings name may be run, which the owner's release is here already;
// and it writes nothing there, where it would write its index anew as that account.
function readsRepository(folder, env) {
  const at = Number(env.GIT_CONFIG_COUNT) || 0;
  return { GIT_CONFIG_COUNT: String(at + 1), [`GIT_CONFIG_KEY_${at}`]: 'safe.directory', [`GIT_CONFIG_VALUE_${at}`]: folder, GIT_OPTIONAL_LOCKS: '0' };
}

// The release the site in `folder`, which the account `owner` owns, runs, for `konzilo` with `args`
// by another account: { store, version, core, command, node, git }, each out of the owner's store,
// but `git`, what Git's environment then holds besides; or a LauncherRefusal.
export function ownersRelease({ folder, args, owner, env }) {
  const refused = (why) => new LauncherRefusal(cannotRead(folder, args, owner, why));
  const store = storeOfOwner(owner, env);
  if (store === null) throw refused(`the release the site runs is in the release store of ${shownAccount(owner)}, which has no home on this server`);
  if (existsSync(store) && !isOwners(store, owner)) throw refused(`the release store ${store} is not ${shownAccount(owner)}'s, so nothing out of it is run by another`);
  let version;
  try {
    ({ release: version } = JSON.parse(readFileSync(recordFile(store, folder), 'utf8')));
  } catch (error) {
    throw refused(error.code === 'ENOENT' ? `the release store ${store} does not say which release the site runs` : whyNot(recordFile(store, folder), error));
  }
  const docker = dockerRefuses(store, owner, env);
  if (docker) throw refused(docker);
  const core = coreOf(store, version);
  const command = commandOf(store, version);
  const files = firstUnreadable([join(releaseFolder(store, version), 'ready'), command, join(core, 'versions.env'), join(core, 'scripts', 'versions'), join(core, 'compose', 'compose.yaml')]);
  if (files) throw refused(files);
  const node = keptNode(store, core);
  const program = firstUnreadable([node], { run: true });
  if (program) throw refused(program);
  return { store, version, core, command, node, git: readsRepository(folder, env) };
}
