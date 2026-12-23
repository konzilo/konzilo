// The copy of the live site a trial build is made from (ADR 0013), taken from the live builder's own
// work, which the trial's container mounts read-only: the source's checkout, the site's prepared code
// with its content repository and Astro's cache, what the role check last learned, and what the last
// build recorded; with the addresses the release in use answers. The builds are held while it is
// taken, by the mark a collection of the site's parts holds them by (src/backup/marks.js), so that all
// of it is of one build, and so that a purge waits: a mark whose holder is gone lapses by itself.

import { existsSync } from 'node:fs';
import { cp, mkdir, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

import { holdBuilds, releaseInUse } from '../archive/volumes.js';
import { collectionFor, collectionMark } from '../backup/marks.js';
import { shareWorkFolders } from '../build/build.js';
import { buildControl } from '../build/record.js';
import { RELEASE_PAGES } from '../build/release.js';
import { rolesFolderOf } from '../build/roles-folder.js';
import { siteFolderIn } from '../build/site-commands.js';
import { walk } from '../intake/content-folder.js';

// What of the live builder's folder of marks and records a build of the trial's own reads: the last
// build's record, when each data source last succeeded, and the Admins' yeses not yet spent.
const RECORDS = ['published.json', 'source-successes.json', 'granted', 'confirmed-deletion', 'purged'];
const RENEW = 10_000;
const LOOK = 2000;
// How long the trial waits for a purge, or a collection of the site's parts, that holds the builds.
const WAIT_FOR_OTHER = 30 * 60_000;

// Why the copy could not be taken, though nothing is wrong with the new version.
export class CopyRefused extends Error {}

const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// Does `work` while the builds are held in the folder the live builder shares, `control`.
export async function whileBuildsHeld(control, work, { now = Date.now, sleep = wait, renewEvery = RENEW, within = WAIT_FOR_OTHER } = {}) {
  const marks = buildControl(control);
  const collection = collectionFor('update');
  let mark = collectionMark(collection, now());
  const renewing = setInterval(() => {
    if (marks.buildsHeldBy() !== mark) return;
    mark = collectionMark(collection, now());
    marks.holdBuilds(mark);
  }, renewEvery);
  try {
    for (const until = now() + within; ;) {
      const held = await holdBuilds(control, { mark, sleep, now });
      if (held.building) throw new CopyRefused('a build of the live site has run for longer than an update waits for one');
      if (held.wroteMark) return await work();
      if (now() > until) throw new CopyRefused(`${held.purging ? 'a purge' : 'a backup or an export'} has held the live site's builds for longer than an update waits for one`);
      await sleep(LOOK);
    }
  } finally {
    clearInterval(renewing);
    marks.releaseBuildsIf(mark);
  }
}

// The addresses of the pages in the folder `pages`, a release's or a build's, sorted: each HTML file
// as a visitor asks for it, but the core's own below its reserved prefix, which are no page of the
// site's.
export const addressesIn = (pages) => walk(pages)
  .map((path) => `/${relative(pages, path)}`)
  .filter((path) => path.endsWith('.html') && !path.startsWith('/_konzilo/'))
  .map((path) => (basename(path) === 'index.html' ? path.slice(0, -'index.html'.length) : path))
  .sort();

// The pages of the release in use in the releases' folder `folder`, or null before a first build.
export const pagesInUse = (folder) => (releaseInUse(folder) === null ? null : join(folder, 'releases', releaseInUse(folder), RELEASE_PAGES));

// Copies `from` to `to` where it is there, each file with its times, and sharing what it holds where
// the file system can.
async function copied(from, to, leaveOut = []) {
  if (!existsSync(from)) return;
  await mkdir(dirname(to), { recursive: true });
  await cp(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE, filter: (path) => !leaveOut.includes(path) });
}

// Copies the live site into the work folder `work`, from `live`, { work, control, public }, the live
// builder's work folder, the one it shares its records in and the releases': gives { record,
// addresses, control }, the last build's record, the addresses of the release in use, and the folder
// of the copied records; or null where the live site has had no build, which a trial is compared with.
export async function copyLive({ live, work, ...held }) {
  await mkdir(work, { recursive: true });
  return whileBuildsHeld(live.control, async () => {
    const pages = pagesInUse(live.public);
    const record = buildControl(live.control).record();
    if (pages === null || record === null || !existsSync(rolesFolderOf(live.work))) return null;
    const site = siteFolderIn(live.work);
    const control = join(work, 'control');
    for (const folder of ['source', 'site', 'roles', 'control', 'public']) await rm(join(work, folder), { recursive: true, force: true });
    await copied(join(live.work, 'source'), join(work, 'source'));
    await copied(site, siteFolderIn(work), [join(site, 'dist'), ...shareWorkFolders(site)]);
    await copied(rolesFolderOf(live.work), rolesFolderOf(work));
    for (const name of RECORDS) await copied(join(live.control, name), join(control, name));
    return { record, addresses: addressesIn(pages), control };
  }, held);
}
