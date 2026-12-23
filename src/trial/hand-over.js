// The trial's pages put in the live builder's work folder, for the builder of the new version to take
// over at its first build (src/build/proven.js, ADR 0013): the pages as Astro built them, what the
// trial added to its copy of Astro's cache, and what they were made of. They are put there whole or
// not at all, whatever breaks, and replace any an update that was stopped left there. The live site's builds go on while
// the trial builds, and a purge with them, which may have taken what the pages or the cache hold: then
// nothing is handed over, nor left of what was, and the first build makes the pages itself.

import { existsSync } from 'node:fs';
import { cp, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import { ASTRO_CACHE, TRIAL_CACHE, TRIAL_FOLDER, TRIAL_MADE, TRIAL_MAKING, TRIAL_PAGES } from '../build/proven.js';
import { buildControl } from '../build/record.js';
import { siteFolderIn } from '../build/site-commands.js';
import { walk } from '../intake/content-folder.js';

// Whether a purge has come since the trial's copy in `work` was made, or is under way, by the live
// site's folder of marks and records, `control`: a purge holds the builds by a mark that says nothing.
function purgedSince(work, control) {
  const live = buildControl(control);
  return live.buildsHeldBy() === '' || live.purgedAt() !== buildControl(join(work, 'control')).purgedAt();
}

// `work`: the trial's work folder. `to`: the live builder's. `control`: the folder it shares its marks
// and records in. `made`: what the pages were made of, as trialBuild() gives it. `since`: when the
// copy of the live site had been taken, in ms: a file of Astro's cache written then or later is the
// trial's own.
export async function handOver({ work, to, control, made, since }) {
  const making = join(to, TRIAL_MAKING);
  const nothing = async () => {
    for (const folder of [making, join(to, TRIAL_FOLDER)]) await rm(folder, { recursive: true, force: true });
  };
  if (purgedSince(work, control)) return nothing();
  try {
    await rm(making, { recursive: true, force: true });
    await mkdir(making, { recursive: true });
    // Goes with the folder where a build lets go of it meanwhile, and does not come back with one made
    // anew under its name, whose inode may be the same on Linux.
    const begun = join(making, 'begun');
    await writeFile(begun, '');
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
    // A purge may have come while they were copied, or a build of the live site's ended, which lets
    // go of what is there.
    if (purgedSince(work, control) || !existsSync(begun)) return await nothing();
    await rm(begun);
    await rm(join(to, TRIAL_FOLDER), { recursive: true, force: true });
    await rename(making, join(to, TRIAL_FOLDER));
  } catch (error) {
    // What of them was put there takes up room the switch may need, and may hold what a purge is to
    // take.
    await rm(making, { recursive: true, force: true });
    throw error;
  }
}
