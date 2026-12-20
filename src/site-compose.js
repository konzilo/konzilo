// How Compose runs a site's project (ADR 0011). A site's own files hold no Compose file of
// Konzilo's: every Compose command of a site, from its folder, is given the environment that
// names the release's Compose file, from the release in use, which Konzilo's command names in
// KONZILO_CORE (src/launcher), else this checkout, for the core's own development; the site's
// folder, KONZILO_SITE_DIR, which the release's file mounts and finds a local copy's secrets in;
// and the settings Compose reads, the site's `.env`, a server's `server.env` after it, with the
// release's server overlay, and then the release's pins, `versions.env`, so that a pin is the
// release's whatever the site sets. The site's
// own override, `compose.override.yaml`, goes after the release's file, as Compose takes one
// beside its file by itself, and any file the environment names after that.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// This checkout, or the package this module is in.
const HERE = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

// The names Compose takes a project's override under, in its order.
const OVERRIDES = ['compose.override.yaml', 'compose.override.yml'];

// The release in use's files, by KONZILO_CORE in `env`, else this checkout.
export const coreOf = (env = process.env) => env.KONZILO_CORE || HERE;

// The Compose files of the site at `site` from the release at `core`: the release's, its server
// overlay where the site's folder holds a server's settings, `server.env`, and then the site's own
// override, where `exists` finds one.
export function siteComposeFiles({ site, core, exists = existsSync }) {
  const override = OVERRIDES.find((name) => exists(join(site, name)));
  const server = exists(join(site, 'server.env')) ? [join(core, 'compose/server.yaml')] : [];
  return [join(core, 'compose/compose.yaml'), ...server, ...(override ? [join(site, override)] : [])];
}

// Compose's arguments for its command `args` on the site at `site`, the site's folder its project's
// folder: Compose takes every relative path from there, by default the first file's folder, the
// release's, and reads no setting of it from the environment, so that a relative path in the site's
// own override would be the release's.
export const siteCompose = (site, args) => ['compose', '--project-directory', site, ...args];

// The environment `env` every Compose command of the site at `site` runs in, from its folder:
// as it is, with the release's files, the site's folder and the settings Compose reads named, as
// above, the files and the env files `env` names kept after them.
export function siteComposeEnvironment({ site, env = process.env, exists = existsSync }) {
  const core = coreOf(env);
  const own = siteComposeFiles({ site, core, exists });
  const named = (env.COMPOSE_FILE ?? '').split(':').filter((file) => file !== '' && !own.includes(file));
  const pins = join(core, 'versions.env');
  const settings = env.COMPOSE_ENV_FILES ? env.COMPOSE_ENV_FILES.split(',').filter(Boolean) : ['.env', 'server.env'].filter((file) => exists(join(site, file)));
  return {
    ...env,
    KONZILO_CORE: core,
    KONZILO_SITE_DIR: site,
    COMPOSE_FILE: [...own, ...named].join(':'),
    COMPOSE_ENV_FILES: [...settings.filter((file) => file !== pins), pins].join(','),
  };
}
