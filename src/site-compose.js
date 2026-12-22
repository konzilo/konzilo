// How Compose runs a site's project (ADR 0011). A site's own files hold no Compose file of
// Konzilo's: every Compose command of a site, from its folder, is given the environment that
// names the release's Compose file, from the release in use, which Konzilo's command names in
// KONZILO_CORE (src/launcher), else this checkout, for the core's own development; the site's
// folder, KONZILO_SITE_DIR, which the release's file mounts and finds a local copy's secrets in;
// and the settings Compose reads, the site's `.env`, a server's `server.env` after it, with the
// release's server overlay, and then the release's pins, `versions.env`, so that a pin is the
// release's whatever the site sets. The site's own override, `compose.override.yaml`, goes after
// the release's file, as Compose takes one beside its file by itself; a server's own Compose files,
// which its `server.env` names as COMPOSE_FILE, after that, since Compose takes the environment's
// COMPOSE_FILE before any that a file of settings names; and then any file the environment names.
//
// On a Linux computer the containers' user is another than most people, and may not read what a
// person keeps to themselves. For whom userOn() gives a user of their own (src/developer/person.js),
// the release's overlay `person.yaml` goes last of all, by which a container of the person's own
// copies the site and its passwords into volumes the services mount in place of the folder: every
// Compose command of the site has it, so that each finds one project, with the user, KONZILO_PERSON,
// and how the site's files stand, KONZILO_SITE_STATE, by which a start makes the containers that
// read them anew where they have changed. A server never has it.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

import { filesOf } from './developer/follow.js';
import { userOn } from './developer/person.js';

// This checkout, or the package this module is in.
const HERE = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

// The names Compose takes a project's override under, in its order.
const OVERRIDES = ['compose.override.yaml', 'compose.override.yml'];

// The release in use's files, by KONZILO_CORE in `env`, else this checkout.
export const coreOf = (env = process.env) => env.KONZILO_CORE || HERE;

// The release's pins, which Compose reads after a site's own settings.
export const pinsOf = (env = process.env) => join(coreOf(env), 'versions.env');

// The server's own Compose files, which the server.env in `site` names as COMPOSE_FILE, by `read`,
// each from the site's folder where it is not absolute; none where it cannot be read, since Compose
// says why where it reads the file.
function serverFiles(site, read) {
  let named;
  try {
    named = parseEnv(read(join(site, 'server.env'))).COMPOSE_FILE ?? '';
  } catch {
    return [];
  }
  return named.split(':').filter(Boolean).map((file) => resolve(site, file));
}

// The Compose files of the site at `site` from the release at `core`: the release's, its server
// overlay where the site's folder holds a server's settings, `server.env`, then the site's own
// override, where `exists` finds one, and then the server's own, which `server.env` names as
// COMPOSE_FILE, read by `read`, each from the site's folder where it is not absolute.
export function siteComposeFiles({ site, core, exists = existsSync, read = (file) => readFileSync(file, 'utf8') }) {
  const override = OVERRIDES.find((name) => exists(join(site, name)));
  const onServer = exists(join(site, 'server.env'));
  const server = onServer ? [join(core, 'compose/server.yaml')] : [];
  const own = onServer ? serverFiles(site, read) : [];
  return [join(core, 'compose/compose.yaml'), ...server, ...(override ? [join(site, override)] : []), ...own];
}

// Compose's arguments for its command `args` on the site at `site`, the site's folder its project's
// folder: Compose takes every relative path from there, by default the first file's folder, the
// release's, and reads no setting of it from the environment, so that a relative path in the site's
// own override would be the release's.
export const siteCompose = (site, args) => ['compose', '--project-directory', site, ...args];

// How the files of the site at `site` stand, each by its path, size and moment, but those no
// container reads (src/developer/follow.js): another word once one is changed, new or gone.
const stateOf = (site) => createHash('sha256').update(JSON.stringify([...filesOf(site)].sort(([a], [b]) => (a < b ? -1 : 1)))).digest('hex').slice(0, 16);

// The environment `env` every Compose command of the site at `site` runs in, from its folder:
// as it is, with the release's files, the site's folder and the settings Compose reads named, as
// above, the files and the env files `env` names kept after them. `user`: the user the person has in
// a container, { uid, gid }, or null where the image's own reads their files, as userOn() gives it,
// and which alone says whether a person is named: one that `env` names is not kept.
export function siteComposeEnvironment({ site, env = process.env, exists = existsSync, read, user = userOn({ site, env, exists }) }) {
  const core = coreOf(env);
  const own = siteComposeFiles({ site, core, exists, ...(read ? { read } : {}) });
  const overlay = join(core, 'compose/person.yaml');
  const person = exists(join(site, 'server.env')) ? null : user;
  const named = (env.COMPOSE_FILE ?? '').split(':').filter((file) => file !== '' && file !== overlay && !own.includes(file));
  const pins = pinsOf(env);
  const { KONZILO_PERSON, KONZILO_SITE_STATE, ...given } = env;
  const settings = env.COMPOSE_ENV_FILES ? env.COMPOSE_ENV_FILES.split(',').filter(Boolean) : ['.env', 'server.env'].filter((file) => exists(join(site, file)));
  return {
    ...given,
    KONZILO_CORE: core,
    KONZILO_SITE_DIR: site,
    COMPOSE_FILE: [...own, ...named, ...(person ? [overlay] : [])].join(':'),
    COMPOSE_ENV_FILES: [...settings.filter((file) => file !== pins), pins].join(','),
    ...(person ? { KONZILO_PERSON: `${person.uid}:${person.gid}`, KONZILO_SITE_STATE: stateOf(site) } : {}),
  };
}
