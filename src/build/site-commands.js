// What a build runs over a prepared copy of a site's code (src/site-code.js), and what names that
// code: the same in the builder and in an update's trial build (ADR 0013), whose pages the builder
// takes over where both built the same content by the same code, so that neither ever builds the site
// otherwise than the other. A copy lies in `site` in a work folder, its content in `content` there.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { launchedOf } from '../astro/tag-manager.js';
import { walk } from '../intake/content-folder.js';
import { heavyFileIn } from '../intake/heavy-originals.js';
import { RENDER_WORKERS, renderWorkers, threadPool } from '../processors.js';
import { ANYWHERE, AT_TOP, CONTENT } from '../site-left-out.js';
import { astroBuild, intakeCommand } from './build.js';

export const siteFolderIn = (work) => join(work, 'site');
export const contentFolderIn = (work) => join(siteFolderIn(work), 'content');
export const homeIn = (work) => join(work, 'home');

// What names the site's code as it stands: the files it was given, none of what a local copy or a
// server keeps beside them, such as a server's settings, which only their owner reads, and the core
// it has installed. Not the folder it builds in, where a build leaves files of its own.
export function codeOf(site, core) {
  const hash = createHash('sha256');
  const own = readdirSync(site).filter((name) => ![...ANYWHERE, ...AT_TOP, ...CONTENT].includes(name) && !name.startsWith('.'));
  const isGiven = (path) => !relative(site, path).split(sep).some((name) => ANYWHERE.includes(name));
  const files = [
    ...own.flatMap((name) => (statSync(join(site, name)).isDirectory() ? walk(join(site, name)).filter(isGiven) : [join(site, name)])),
    ...walk(core).filter((path) => !relative(core, path).includes('node_modules')),
  ].sort();
  for (const path of files) hash.update(`${path}\0`).update(readFileSync(path)).update('\0');
  return hash.digest('hex');
}

// Gives { environment, intake, astro }, each command held to `limit`, in milliseconds: the
// environment the site's own build runs in, the intake as intakeCommand() gives it, and the site's
// build as astroBuild() does. `env`: the program's own environment, which Compose gives. `program`:
// the intake's.
//
// Each build is for the public host's origin, and for the launched domain where the server says so,
// which loads the tag manager (ADR 0050).
// Each runs with libuv's thread pool a thread for each processor the container has, so that sharp
// makes as many masters and image versions at once as there are processors, and a build draws its
// pages in workers of their own where the container has the processors and the memory for them
// (ADR 0005).
export function siteCommands({ work, limit, env = process.env, program = '/konzilo/bin/konzilo-intake.js' }) {
  const { KONZILO_ORIGIN: origin, KONZILO_ADMIN_ORIGIN: adminOrigin } = env;
  const HOME = homeIn(work);
  const workers = renderWorkers();
  const environment = { PATH: env.PATH, HOME, ASTRO_TELEMETRY_DISABLED: '1', KONZILO_ORIGIN: origin, ...threadPool(), ...(workers === null ? {} : { [RENDER_WORKERS]: String(workers) }), ...launchedOf(env) };
  return {
    environment,
    intake: intakeCommand({
      program,
      siteFolder: siteFolderIn(work),
      contentFolder: contentFolderIn(work),
      heavy: heavyFileIn(work),
      // A link to the admin host is refused, unless the site has the same name, as on a local copy;
      // and a service an Admin declares is refused the site's own host.
      // Whether a build asks a video's service what it says of the video (ADR 0090).
      environment: { PATH: env.PATH, HOME, KONZILO_ORIGIN: origin, ...threadPool(), ...(new URL(adminOrigin).hostname === new URL(origin).hostname ? {} : { KONZILO_ADMIN_ORIGIN: adminOrigin }), ...(env.KONZILO_VIDEO_SERVICES ? { KONZILO_VIDEO_SERVICES: env.KONZILO_VIDEO_SERVICES } : {}) },
      limit,
    }),
    astro: astroBuild({ folder: siteFolderIn(work), environment, limit }),
  };
}
