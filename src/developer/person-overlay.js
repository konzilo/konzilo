// What Konzilo's command sees to before it runs Compose on a local copy whose services read a copy
// of the person's files, by the overlay `compose/person.yaml` (ADR 0011), and how it tells that a
// project has something of that overlay's.

import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import { readableByAll } from '../launcher/readable.js';
import { coreOf, siteCompose, siteComposeEnvironment } from '../site-compose.js';
import { OWN_PASSWORD } from './person-copy.js';

// Has the containers' user read the Compose files of the release in use, where a launcher that kept
// them to the person took them. A checkout's stay as they are, and where the files are not the
// person's to change, the container that cannot read one says so.
export function letContainersRead(env) {
  if (!env.KONZILO_RELEASE) return;
  try {
    readableByAll(coreOf(env));
  } catch (error) {
    if (!['EPERM', 'EACCES', 'EROFS'].includes(error.code)) throw error;
  }
}

// The first version of Compose that takes `!override`, by which the overlay has the services take
// their passwords from the copy alone: 2.24.3 passes it over without a word, tried 2026-12-22.
const OVERRIDES_FROM = [2, 24, 4];

// Why the Compose that `env` reaches is too old for the overlay, or null: also where it does not say
// its version, since it then says what is wrong as it is run.
export function composeTooOld(env) {
  const said = (spawnSync('docker', ['compose', 'version', '--short'], { env, encoding: 'utf8' }).stdout ?? '').trim();
  const version = /^v?(\d+)\.(\d+)\.(\d+)/.exec(said)?.slice(1).map(Number);
  if (!version) return null;
  const differs = version.findIndex((number, at) => number !== OVERRIDES_FROM[at]);
  if (differs === -1 || version[differs] > OVERRIDES_FROM[differs]) return null;
  return `Docker Compose here is ${said}, and a local copy for your user on this computer takes ${OVERRIDES_FROM.join('.')} or later. Nothing is started. Update Compose, as Docker's guide says, and run konzilo up again`;
}

// Why an account's password of its own, which the Compose files of the site at `site` give the seed,
// would not reach it by the copy, or null: the copy takes such a password from the folder of the
// site's secrets alone, `secrets`, by its own name, and the overlay takes away every secret else
// given the seed. `env`: the shell's. Nothing is asked where the release's files are the only ones,
// and a project Compose cannot read is left to Compose to tell of.
export function passwordElsewhere({ site, env, secrets }) {
  const without = siteComposeEnvironment({ site, env, user: null });
  if (without.COMPOSE_FILE.split(':').length === 1) return null;
  const done = spawnSync('docker', siteCompose(site, ['--profile', '*', 'config', '--format', 'json']), { cwd: site, env: without, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (done.status !== 0) return null;
  const project = JSON.parse(done.stdout);
  const folderOf = (path) => {
    try {
      return realpathSync(path);
    } catch {
      return resolve(path);
    }
  };
  for (const { source, target = source } of project.services?.seed?.secrets ?? []) {
    const name = basename(target);
    const file = project.secrets?.[source]?.file;
    if (!OWN_PASSWORD.test(name) || (file && basename(file) === name && folderOf(dirname(file)) === folderOf(secrets))) continue;
    return `the site's Compose files give the seed ${name} from ${file ?? 'no file'}, and on this computer it is taken from the folder of the site's passwords alone. Nothing is started. Put the password in ${join(secrets, name)}, name that file in its place, and run konzilo up again`;
  }
  return null;
}

// Whether the Compose project `project` has something of the overlay's, whoever started it.
export function hasOverlay(project, env) {
  const listed = spawnSync('docker', ['volume', 'ls', '--filter', `label=com.docker.compose.project=${project}`, '--format', '{{.Label "com.docker.compose.volume"}}'], { env, encoding: 'utf8' }).stdout ?? '';
  return listed.split('\n').some((name) => ['person-site', 'person-secrets'].includes(name));
}
