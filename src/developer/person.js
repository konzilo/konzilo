// As whom a developer's `konzilo dev`, `konzilo build` and `konzilo run <script>` run in Konzilo's
// image (ADR 0011), so that what they read and write in the site's folder is the person's own. The
// image's user has the user ID 1000. On macOS Docker gives the person what a container writes in a
// mounted folder, whoever wrote it; on Linux a file belongs to a user ID, so that a person of another
// one would be refused each file, and the container runs by the person's user and group IDs instead.
// Where Docker itself runs as the person, rootless, a container's root is the person, with no more
// right than theirs, and 1000 is nobody of the computer's. Under user namespaces, as on a server, no
// ID is the person's, and the image's own stays. Docker Desktop for Linux gives the person what a
// container of any user writes, as on macOS, and does not say so, so that it is taken for a
// computer's own Docker, run by root, which does no harm there.
//
// The work volume, where the site's code is copied, is the image's user's. That user first makes a
// folder there that anyone may write in, as /tmp is, for the person's copy, so that no container
// needs a right it is not given (ADR 0005), and two people on one computer never meet in one copy.
// A folder, since Docker gives the volume itself the image's owner and mode again at each start
// that finds it empty.

import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The user every program of the image runs as (compose/builder/Dockerfile).
const IMAGE_USER = 1000;
// The folder of `develop`'s work volume, which Compose mounts at /work (compose/compose.yaml), that
// every copy this release's commands make lies in. A release whose commands share a copy in another way
// (shared-copy.js) gives it another name, here and nowhere else. A person may leave a `konzilo dev` of an
// earlier release open while their site goes to a later one, and neither knows by what the other tells
// who is in the copy: in one folder, a script that ends while the other empties the copy would seem to
// have removed the whole site. The folder of an earlier release, or the volume itself, where the first
// had their copies, is read by nobody, and costs its disk until `konzilo down --volumes`.
const WORK = '/work/shared-1';

// The folder of the work volume for the user of ID `uid` in the container.
export const workFolderOf = (uid) => (uid === IMAGE_USER ? WORK : `${WORK}/${uid}`);

// Compose's options and the container's arguments by which the image's user makes that folder, or
// finds it made (one-off.js).
export const makingWorkFolder = (uid) => ({ options: ['--entrypoint', 'mkdir'], args: ['--parents', '--mode=1777', workFolderOf(uid)] });

// The person who runs this: { platform, uid, gid }.
export const thisPerson = () => ({ platform: process.platform, uid: process.getuid(), gid: process.getgid() });

// How long Docker has to say how it runs, in milliseconds.
const PATIENCE = 5000;

// The user and group in the container, { uid, gid }, it runs as for `person` by the Docker that `env`
// reaches, or null where that is the image's own. A Docker that does not say within `patience` how
// it runs is taken for the computer's own, run by root, as one that cannot say is: where something is
// wrong with it, Compose tells of it next.
export function userFor({ platform, uid, gid }, env, { patience = PATIENCE } = {}) {
  if (platform !== 'linux') return null;
  const docker = spawnSync('docker', ['info', '--format', '{{.SecurityOptions}}'], { env, encoding: 'utf8', timeout: patience, killSignal: 'SIGKILL' }).stdout ?? '';
  if (/\bname=rootless\b/.test(docker)) return { uid: 0, gid: 0 };
  if (uid === IMAGE_USER || /\bname=userns\b/.test(docker)) return null;
  return { uid, gid };
}

// Whose the files of the site at `site` are, for `person`, who runs a command on it: theirs, or, where
// that is root, as under `sudo`, the folder's `owner`'s, whose files a container's root may neither
// read nor write.
export function whoseFiles({ site, person, owner = () => statSync(site) }) {
  if (person.platform !== 'linux' || person.uid !== 0) return person;
  const { uid, gid } = owner();
  return { ...person, uid, gid };
}

// The user, as userFor() gives one, who reads the files of the site at `site` for the services of its
// local copy that `person` starts, by the environment `env` (compose/person.yaml). Null on a server,
// a site's folder that holds `server.env`, whose Docker is not asked: none of its containers is a
// person's. `exists` says whether a file is there, and `owner` whose the folder is.
export function userOn({ site, env, person = thisPerson(), exists = existsSync, owner }) {
  if (exists(join(site, 'server.env'))) return null;
  return userFor(whoseFiles({ site, person, owner }), env);
}
