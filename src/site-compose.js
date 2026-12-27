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
// On a Linux computer the containers' user, 1000, may not read what a person of another user ID
// keeps to themselves, and is nobody of the computer's where Docker runs rootless. For whom
// userOn() gives a user of their own (src/developer/person.js), the release's overlay `person.yaml`
// goes last of all, by which a container of the person's own copies the site and its passwords into
// volumes the services mount in place of the folder: every Compose command of the site has it, so
// that each finds one project, with the user, KONZILO_PERSON_USER, and how the site's files stand,
// KONZILO_SITE_STATE, by which a start makes the containers that read them anew where they have
// changed. A server never has it.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

import { stateOf } from './developer/site-standing.js';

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

// The environment `env` every Compose command of the site at `site` runs in, from its folder:
// as it is, with the release's files, the site's folder and the settings Compose reads named, as
// above, the files and the env files `env` names kept after them. `user`: the user the person has in
// a container, { uid, gid }, or null where the image's own reads their files, as userOn() gives it,
// which every caller says, since to ask it runs Docker, and which alone says whether a person is
// named: one that `env` names is not kept.
export function siteComposeEnvironment({ site, env = process.env, exists = existsSync, read, user }) {
  if (user === undefined) throw new TypeError('siteComposeEnvironment() is told the user the person has in a container, or null');
  const core = coreOf(env);
  const own = siteComposeFiles({ site, core, exists, ...(read ? { read } : {}) });
  const overlay = join(core, 'compose/person.yaml');
  const inContainer = exists(join(site, 'server.env')) ? null : user;
  const named = (env.COMPOSE_FILE ?? '').split(':').filter((file) => file !== '' && file !== overlay && !own.includes(file));
  const pins = pinsOf(env);
  const { KONZILO_PERSON_USER, KONZILO_SITE_STATE, ...given } = env;
  const settings = env.COMPOSE_ENV_FILES ? env.COMPOSE_ENV_FILES.split(',').filter(Boolean) : ['.env', 'server.env'].filter((file) => exists(join(site, file)));
  return {
    ...given,
    KONZILO_CORE: core,
    KONZILO_SITE_DIR: site,
    COMPOSE_FILE: [...own, ...named, ...(inContainer ? [overlay] : [])].join(':'),
    COMPOSE_ENV_FILES: [...settings.filter((file) => file !== pins), pins].join(','),
    ...(inContainer ? { KONZILO_PERSON_USER: `${inContainer.uid}:${inContainer.gid}`, KONZILO_SITE_STATE: stateOf(site) } : {}),
  };
}

// Whether the release's Compose files are the only ones the site at `site` is run by, in the shell's
// environment `env`, the overlay for a person's own user left out.
export const releaseAlone = (site, env) => siteComposeEnvironment({ site, env, user: null }).COMPOSE_FILE.split(':').length === 1;

// The project of the site at `site` as Compose resolves it from the shell's environment `env`, that
// overlay left out, with Compose's `options`; or null where Compose cannot read it, which is Compose's
// to tell of.
export function composedProject(site, env, options = []) {
  const done = spawnSync('docker', siteCompose(site, [...options, 'config', '--format', 'json']), { cwd: site, env: siteComposeEnvironment({ site, env, user: null }), encoding: 'utf8', maxBuffer: 1 << 28 });
  return done.status === 0 ? JSON.parse(done.stdout) : null;
}
