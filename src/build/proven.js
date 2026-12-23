// The pages an update's trial build made (ADR 0013), which the builder of the new version takes over
// at its first build, where that build would make the very same, so that the site is not built
// twice. `konzilo update` has them put in the builder's work folder, beside the site's code, once the
// trial has passed and before the new version is started:
//
//   trial/pages       the pages, as Astro built them
//   trial/cache       what the trial's build added to the copy of Astro's cache it began with, so
//                     that the next build is as quick as if the builder had built these pages
//   trial/made.json   { fingerprint, code }: what they were made of, as a build's record says it
//                     (build.js), and the site's code alone
//
// They are taken where the fingerprint is the build's own, content, code, origin, launch and data
// sources alike: a post saved since the trial's copy changes the content, and the build makes the
// pages itself. Whatever becomes of them, they go after the first build, and at a purge, as they may
// hold what it took (ADR 0078), and with them `trial.new`, in which a hand-over that was killed left
// what it had put there.

import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { join } from 'node:path';

export const TRIAL_FOLDER = 'trial';
// Where they are put together before they are put there (src/trial/hand-over.js).
export const TRIAL_MAKING = `${TRIAL_FOLDER}.new`;
// What is on its way out.
const TRIAL_GOING = `${TRIAL_FOLDER}.gone-`;
export const TRIAL_PAGES = 'pages';
export const TRIAL_CACHE = 'cache';
export const TRIAL_MADE = 'made.json';
// Astro's cache in the site's code (build.js).
export const ASTRO_CACHE = 'node_modules/.astro';

// `work`: the builder's work folder. `siteFolder`: the site's code in it. `code`: what names that
// code. Gives { warm(), take(fingerprint), forget() }: `warm()` puts what the trial added to Astro's
// cache in the builder's own, where it was built by the same code; `take(fingerprint)` gives the
// folder of the pages, or null where there are none of that fingerprint; and `forget()` removes all,
// each folder first named otherwise, in one step, so that a hand-over that runs meanwhile finds all of
// what it has put there gone, or none.
export function provenPages({ work, siteFolder, code }) {
  const folder = join(work, TRIAL_FOLDER);
  const made = () => {
    try {
      return JSON.parse(readFileSync(join(folder, TRIAL_MADE), 'utf8'));
    } catch {
      return null;
    }
  };
  return {
    async warm() {
      if (made()?.code !== code || !existsSync(join(folder, TRIAL_CACHE))) return;
      await cp(join(folder, TRIAL_CACHE), join(siteFolder, ASTRO_CACHE), { recursive: true, preserveTimestamps: true });
    },
    take: (fingerprint) => (JSON.stringify(made()?.fingerprint) === JSON.stringify(fingerprint) && existsSync(join(folder, TRIAL_PAGES)) ? join(folder, TRIAL_PAGES) : null),
    forget() {
      for (const name of existsSync(work) ? readdirSync(work) : []) {
        if (name !== TRIAL_FOLDER && name !== TRIAL_MAKING && !name.startsWith(TRIAL_GOING)) continue;
        const going = join(work, name.startsWith(TRIAL_GOING) ? name : `${TRIAL_GOING}${randomBytes(4).toString('hex')}`);
        try {
          if (going !== join(work, name)) renameSync(join(work, name), going);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        rmSync(going, { recursive: true, force: true });
      }
    },
  };
}
