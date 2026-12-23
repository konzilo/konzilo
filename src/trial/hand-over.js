// The trial's pages put in the live builder's work folder, for the builder of the new version to take
// over at its first build (src/build/proven.js, ADR 0013): the pages as Astro built them, what the
// trial added to its copy of Astro's cache, and what they were made of. They are put there whole or
// not at all, and replace any an update that was stopped left there.

import { existsSync } from 'node:fs';
import { cp, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import { ASTRO_CACHE, TRIAL_CACHE, TRIAL_FOLDER, TRIAL_MADE, TRIAL_PAGES } from '../build/proven.js';
import { siteFolderIn } from '../build/site-commands.js';
import { walk } from '../intake/content-folder.js';

// `work`: the trial's work folder. `to`: the live builder's. `made`: what the pages were made of, as
// trialBuild() gives it. `since`: when the copy of the live site had been taken, in ms: a file of
// Astro's cache written then or later is the trial's own.
export async function handOver({ work, to, made, since }) {
  const making = join(to, `${TRIAL_FOLDER}.new`);
  await rm(making, { recursive: true, force: true });
  await mkdir(making, { recursive: true });
  await cp(join(siteFolderIn(work), 'dist'), join(making, TRIAL_PAGES), { recursive: true });
  const cache = join(siteFolderIn(work), ASTRO_CACHE);
  await mkdir(join(making, TRIAL_CACHE));
  for (const file of existsSync(cache) ? walk(cache) : []) {
    if ((await stat(file)).mtimeMs < since) continue;
    const target = join(making, TRIAL_CACHE, relative(cache, file));
    await mkdir(dirname(target), { recursive: true });
    await cp(file, target, { preserveTimestamps: true });
  }
  await writeFile(join(making, TRIAL_MADE), JSON.stringify(made));
  await rm(join(to, TRIAL_FOLDER), { recursive: true, force: true });
  await rename(making, join(to, TRIAL_FOLDER));
}
