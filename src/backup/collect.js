// The one way a site's parts are collected for an archive (ADR 0006, ADR 0099), from within its
// Compose project, by the backup's container, which mounts each volume an archive takes something
// of: the backup at its level's times, and `konzilo export`, which asks the project for them. No
// container gets Docker's socket, and nothing is put on the host.
//
//   site.bundle         the site repository, its folder's every ref, by `git bundle`
//   forgejo/…           Forgejo's database, copied by SQLite's backup API while the saves are held
//                       and then written by `VACUUM INTO`; each repository bundled afterwards from
//                       its refs as they stood while the saves were held; each LFS object listed
//                       then, copied afterwards and checked against its ID; its pictures; and, of a
//                       whole archive, its keys (archive/forgejo-data.js)
//   service/…           the service's data, copied by SQLite's backup API while the saves are held
//   state/…             the seed's keys and the instance's token, of a whole archive
//   release/…           the release in use
//
// While it collects, a collection holds the builds by the mark a purge holds them by (ADR 0078),
// taken at once, so that a purge waits for it and it refuses while a purge holds them; and, for the
// seconds a consistent point of the site is taken, every save (marks.js): the web server holds a
// request that would write to Forgejo, and the service writes nothing of its own, so that a save
// waits and then goes through. That point is each of Forgejo's repositories' refs, its database
// and the service's, and the list of LFS objects, so that the hold does not grow with the site; a
// hold that lasts longer than a save waits, or that its holder was kept from renewing until the
// point was taken, is given up, and the collection refused. It refuses while a purge waits, but for an
// update's own, which goes before a purge that waits for that update; while one runs or is unfinished;
// and where one ran while it collected. It waits while another collection runs, the backup's and one
// asked for by `konzilo-backup now` told apart. It never refuses for what only a build can end, which
// would leave a site whose builds keep failing with no backup: a release in use built before the last
// purge was done, which may hold what the purge took, or none yet, it leaves out, collecting the rest.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

import { releaseMade } from '../build/release.js';
import { momentOf } from '../format/moment.js';
import { buildControl } from '../build/record.js';
import { walk } from '../archive/files.js';
import { forgejoBundles, forgejoDatabase, forgejoKeys, forgejoObjects, forgejoRefs, lfsObjectsIn } from '../archive/forgejo-data.js';
import { Refusal } from '../archive/refusal.js';
import { copyDatabase, copyServiceData, holdBuilds, purgeStanding, releaseInUse } from '../archive/volumes.js';
import { NONE_KEPT } from './diagnostics.js';
import { LOOK, RENEW, WAIT_FOR_OTHER } from './limits.js';
import { backupMarks, collectionMark, HOLDER, holderOf, STALE } from './marks.js';
import { REASON } from './reasons.js';
import { waitTeller } from './waiting.js';

const run = promisify(execFile);

// Where the backup's container mounts each volume, and the site's folder.
export const FOLDERS = Object.freeze({
  site: '/site',
  forgejo: '/forgejo-data',
  service: '/service-data',
  state: '/state',
  public: '/public',
  control: '/control',
  purgeControl: '/purge-control',
  backupControl: '/backup-control',
  work: '/backup-work',
});

const RUNS = 'runs';
// The folder of a run of the backup's program of its own in the backup's work, `work`, by its
// collection's identity, for the parts it collects and the archive it writes, apart from another
// run's; renewed every RENEW while the run lives, so that sweepLeft() takes away one a killed run
// left.
export const runFolder = (work, collection) => join(work, RUNS, collection.id);

// The mark in a run's own folder of an archive it holds and has yet to send to every destination
// due, saying when it began to collect it, so that no other run lets go of a purge that archive,
// older than the purge, still needs at a destination it has yet to reach (ADR 0099).
const IN_HAND = 'archive-in-hand';
export const holdArchive = (run, since) => writeFileSync(join(run, IN_HAND), `${since.toISOString()}\n`);
export const letArchiveGo = (run) => rmSync(join(run, IN_HAND), { force: true });
// When the earliest archive a run in the backup's work `work` holds began to be collected, or null.
export function archivesInHandSince(work) {
  let names = [];
  try {
    names = readdirSync(join(work, RUNS));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  let earliest = null;
  for (const name of names) {
    let since;
    try {
      since = Date.parse(readFileSync(join(work, RUNS, name, IN_HAND), 'utf8').trim());
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
      throw error;
    }
    if (!Number.isNaN(since) && (earliest === null || since < earliest)) earliest = since;
  }
  return earliest === null ? null : new Date(earliest);
}

// Why a collection is not made, said in plain words, by a reason a backup's state names it by
// (reasons.js).
export class CollectRefusal extends Refusal {
  constructor(reason, message) {
    super(message);
    this.reason = reason;
  }
}

// How long the saves are held at most: well under the minute and a half the web server holds a
// save before it refuses it (compose/web/Caddyfile, `lb_try_duration`).
const HOLD_AT_MOST = 30_000;
// How often the saves' hold is renewed, well within the seconds it is written ahead.
const RENEW_SAVES = 500;

// A collection as a line names it, by whom it collects for.
const NAMED = { backup: 'a backup', export: 'an export' };
const named = (by) => NAMED[by] ?? 'a collection';

function purgeWords({ standing, what }) {
  const purge = what === 'a passage' ? 'the purge of a passage' : `the purge of ${what}`;
  if (standing === 'waits') return `${purge} waits to run, and an archive made now would hold what it is to take. Try again once it is done, as the Purge page says`;
  if (standing === 'runs') return `${purge} runs, and an archive made now would hold half of it. Try again once it is done, as the Purge page says`;
  return `${purge} is unfinished, and an archive made now would hold a purge no import can finish. Finish it on the Purge page first`;
}

// The order the parts go into the archive in, by where they lie: the site's code, Forgejo's data,
// the service's, `state`, then the release.
const ORDER = ['site.bundle', 'forgejo/forgejo.db', 'forgejo/', 'service/', 'state/', 'release/'];
const rank = (path) => ORDER.findIndex((start) => (start.endsWith('/') ? path.startsWith(start) : path === start));

// `parts`, each by its `path`, in the order an archive holds them.
export const inOrder = (parts) => [...parts].sort((a, b) => rank(a.path) - rank(b.path) || (a.path < b.path ? -1 : 1));

// The parts in the folder `parts`, each { path, file }, in the order an archive holds them.
export async function partsIn(parts) {
  const listed = [];
  for await (const entry of walk(parts)) if (!entry.folder) listed.push({ path: entry.path, file: join(parts, entry.path) });
  return inOrder(listed);
}

// The parts an archive that holds `holds`, whole where `whole`, cannot be without, which a
// collection stopped before its end would leave out.
const REQUIRED = { site: ['site.bundle', 'forgejo/forgejo.db', 'service/service.sqlite'], whole: ['state/'], release: ['release/'] };

// Each part of REQUIRED that `parts`, by their paths, lack, for an archive that holds `holds`.
export function partsMissing(parts, { holds, whole = false }) {
  const required = [...(holds.includes('site') ? [...REQUIRED.site, ...(whole ? REQUIRED.whole : [])] : []), ...(holds.includes('release') ? REQUIRED.release : [])];
  const paths = parts.map((part) => part.path ?? part);
  return required.filter((part) => !paths.some((path) => (part.endsWith('/') ? path.startsWith(part) : path === part)));
}

// Takes away what a collection that was stopped left in `folders`: its mark, once it has not been
// renewed for long, and the seconds of the saves' hold, and its mark on the builds; and the folder
// of each run of the backup's program that has not renewed it for as long, with what it held; says
// each on `log`.
export function sweepLeft({ folders = FOLDERS, now = Date.now, log = () => {} } = {}) {
  const left = backupMarks(folders.backupControl, { now }).sweep();
  if (left) log(`the collection of ${named(left.by)} that was stopped before it ended, last renewed ${left.at}, is taken away`);
  const control = buildControl(folders.control);
  const builds = control.buildsHeldBy();
  if (holderOf(builds, now()) === HOLDER.left && control.releaseBuildsIf(builds)) log('the builds were held back by a collection that was stopped before it ended: its mark is taken away');
  const runs = join(folders.work, RUNS);
  let names = [];
  try {
    names = readdirSync(runs);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  for (const name of names) {
    const renewed = statSync(join(runs, name), { throwIfNoEntry: false })?.mtimeMs;
    if (renewed !== undefined && now() - renewed > STALE) {
      rmSync(join(runs, name), { recursive: true, force: true });
      log(`what a run of the backup's program that was stopped before it ended left in its work, ${name}, is taken away`);
    }
  }
}

// Git, in the site's folder, which the backup's user does not own.
const siteGit = (folder, args) => run('git', ['-c', 'safe.directory=*', ...args], { cwd: folder, maxBuffer: 1 << 26, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' } });

// What Git says of a repository's refs, a line each, as one short text that is another where any of
// them is.
const digestOf = (text) => createHash('sha256').update(text).digest('hex');
const refsDigest = (lines) => digestOf(lines.split('\n').filter(Boolean).sort().join('\n'));

async function fileDigest(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

// What the archive before this one holds, `earlier`, { madeOf, parts }, to be held against the site
// as it stands, or null, where there is none: `sameRepository(path, made, now)` and `sameObject(path)`,
// whether the part at `path`, a repository's bundle or an LFS object, is in it as the site has it, and
// `sameFile(path, file)`, whether `file` is; each that is, is kept, by its path.
function heldBefore(earlier) {
  const parts = new Map((earlier?.parts ?? []).map((part) => [part.path, part]));
  const kept = [];
  const keep = (path) => {
    kept.push(path);
    return true;
  };
  return {
    kept,
    sameRepository: (path, made, now) => parts.has(path) && made === now && keep(path),
    sameObject: (path) => parts.has(path) && keep(path),
    async sameFile(path, file) {
      const part = parts.get(path);
      return part !== undefined && (await stat(file)).size === part.size && await fileDigest(file) === part.sha256 && keep(path);
    },
  };
}

// Holds the saves for `collection` by `marks`, renewed, while `take(signal)` takes a consistent
// point, and gives the point it took, once it has checked that the hold held unbroken until then;
// lets them go as soon as it is taken, or at `atMost` ms, when it is given up. A hold its holder
// was kept from renewing is given up too, as a save may have gone through.
async function holdingSaves(marks, collection, { atMost, take }) {
  const stop = new AbortController();
  const giveUp = (refusal) => {
    marks.releaseSaves();
    stop.abort(refusal);
  };
  const lapsed = () => new CollectRefusal(REASON.lapsed, 'the saves\' hold broke, as the backup was kept from renewing it or its files were taken away, so a save may have gone through as the site was copied. Try again');
  marks.holdSaves(collection);
  const renewing = setInterval(() => {
    if (!stop.signal.aborted && !marks.renewSaves(collection)) giveUp(lapsed());
  }, RENEW_SAVES);
  const bound = setTimeout(() => giveUp(new CollectRefusal(REASON.held, `${named(collection.by)} held the saves for longer than ${atMost / 1000} seconds, so it let them go before a save waiting for it was refused, and made nothing. Try again; if it happens again, the server is too slow or too busy to copy the site's databases in that time`)), atMost);
  const stopped = new Promise((go, fail) => stop.signal.addEventListener('abort', () => fail(stop.signal.reason), { once: true }));
  stopped.catch(() => {});
  try {
    const taking = take(stop.signal);
    taking.catch(() => {});
    const point = await Promise.race([taking, stopped]);
    if (!marks.heldUnbroken(collection)) throw lapsed();
    return point;
  } finally {
    clearInterval(renewing);
    clearTimeout(bound);
    marks.releaseSaves();
  }
}

// Collects the site's parts into the folder `into`, with `work` a folder of its own for what is
// passed through, and gives { parts, kept, madeOf, at, holds, withoutRelease }: the parts as partsIn()
// does; the paths of those left out of them since `earlier` holds them as the site does; what they
// are all made of, by which the next collection tells what has changed; when the consistent point
// was taken, which dates the archive; what of `holds` they hold; and, where they leave out the
// release in use, why, else null. `earlier`: what the archive before this one holds, { madeOf,
// parts: [{ path, size, sha256 }] }, or null (beyond.js). `onNoneKept()`: told, before anything is
// collected, where nothing of that one is taken, as a purge was done since, so that it may go first and
// the two never take more of the disk than an archive made whole does. `collection`: which it is, as
// collectionFor() gives it, by which the marks say whose they are. `holds`: ['site'], ['release'] or both. `whole`:
// whether Forgejo's keys and `state` are taken, as of a whole archive. `settle`: how long the saves
// are held before the copy begins, so that the web server has seen the mark and a save under way
// has ended. `holdAtMost`: how long the saves are held at most. `onHeld()`: what runs while the
// saves are held, before anything is copied. `ofUpdate`: whether an update takes it for itself, which
// alone may while the update has a claim on the builds (src/trial/claim.js), also over a purge that
// waits for that claim to end. `log`: a line for whoever runs it. Throws a CollectRefusal where it is
// not made.
export async function collectParts({ into, work, collection, ofUpdate = false, holds = ['site', 'release'], whole = true, earlier = null, onNoneKept = async () => {}, folders = FOLDERS, settle = 3000, holdAtMost = HOLD_AT_MOST, onHeld = async () => {}, renewEvery = RENEW, now = Date.now, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), log = () => {} }) {
  const marks = backupMarks(folders.backupControl, { now });
  const onWait = waitTeller(log);
  const control = buildControl(folders.control);
  // Asked before it takes or waits for anything, and again as soon as it holds the builds, so that it and
  // an update that claims them meanwhile never pass each other by. Not once it has waited for a build:
  // an update that claims them during that wait sees that it holds them, and waits for it.
  const refusedForUpdate = () => {
    if (!ofUpdate && control.isUpdating()) throw new CollectRefusal(REASON.busy, 'an update of the site is starting its new version, whose first build would wait for this. Try again once it is done');
  };
  for (const until = now() + WAIT_FOR_OTHER; ;) {
    refusedForUpdate();
    const { taken, left } = marks.take(collection);
    if (left) log(`the collection of ${named(left.by)} that was stopped before it ended, last renewed ${left.at}, is taken over`);
    if (taken) break;
    if (now() > until) throw new CollectRefusal(REASON.busy, `${named(marks.collecting()?.by)} has collected the site's parts for longer than another waits for it. Try again once it is done`);
    onWait({ holder: marks.collecting()?.by, atMost: WAIT_FOR_OTHER });
    await sleep(LOOK);
  }
  // Its mark on the builds, renewed from the moment holdBuilds() takes it, while it waits for a
  // build too, so that it never stands unrenewed for long enough to be taken for one left behind.
  let buildsMark = collectionMark(collection, now());
  const renewing = setInterval(() => {
    marks.renew(collection);
    if (control.buildsHeldBy() === buildsMark) {
      buildsMark = collectionMark(collection, now());
      control.holdBuilds(buildsMark);
    }
  }, renewEvery);
  try {
    await mkdir(into, { recursive: true });
    await mkdir(work, { recursive: true });
    const before = purgeStanding(folders.purgeControl);
    if (holds.includes('site') && before.standing && !(ofUpdate && before.standing === 'waits' && control.isUpdating())) throw new CollectRefusal(REASON.purge, purgeWords(before));
    const held = await holdBuilds(folders.control, { mark: buildsMark, sleep, now, onWait, onTaken: refusedForUpdate });
    if (held.purging) throw new CollectRefusal(REASON.purge, 'a purge holds the builds, and an archive made now could hold half of it. Try again once it is done, as the Purge page says');
    if (held.building) throw new CollectRefusal(REASON.building, 'a build has run for longer than a collection waits for one. Try again once it is done');
    if (held.collecting) throw new CollectRefusal(REASON.busy, 'another collection holds the builds. Try again once it is done');
    // The release in use, which no build changes while the builds are held, left out where there is
    // none yet, or where a purge done since it was built may have taken what it holds and the build
    // the purge asked for, which makes it anew, has not run yet, or keeps failing.
    const release = holds.includes('release') ? releaseInUse(folders.public) : null;
    const purged = control.purgedAt();
    let withoutRelease = null;
    if (holds.includes('release') && release === null) withoutRelease = 'the site has none yet; its first build makes one';
    else if (release !== null && Date.parse(purged ?? '') >= (releaseMade(release) ?? -Infinity)) withoutRelease = `it was built before the purge done at ${momentOf(purged)}, and may hold what the purge took; the site's next build makes it anew`;
    const taken = withoutRelease === null ? holds : holds.filter((part) => part !== 'release');
    // A purge takes words out of a repository's history, the databases and what was uploaded: once
    // one has been done, or has begun, nothing an archive from before it holds is kept.
    const madeOf = { purges: digestOf(JSON.stringify([before.ran, purged])), site: null, repositories: {} };
    const purgedSince = earlier !== null && earlier.madeOf.purges !== madeOf.purges;
    if (purgedSince) {
      log(NONE_KEPT);
      await onNoneKept();
    }
    const made = purgedSince ? null : earlier?.madeOf;
    const keeps = heldBefore(purgedSince ? null : earlier);
    let at = new Date(now());
    if (holds.includes('site')) {
      const bundle = join(into, 'site.bundle');
      madeOf.site = refsDigest((await siteGit(folders.site, ['show-ref', '--head'])).stdout);
      if (!keeps.sameRepository('site.bundle', made?.site, madeOf.site)) {
        log('bundling the site repository');
        await siteGit(folders.site, ['-c', 'pack.threads=1', 'bundle', 'create', '--quiet', bundle, '--all']);
        // Of what it holds, whatever has been committed since its refs were read.
        madeOf.site = refsDigest((await siteGit(folders.site, ['bundle', 'list-heads', bundle])).stdout);
      }

      log('holding the saves while a consistent point of Forgejo\'s data and the service\'s is taken');
      const database = join(work, 'forgejo.db');
      await rm(database, { force: true });
      const point = await holdingSaves(marks, collection, {
        atMost: holdAtMost,
        async take(signal) {
          await sleep(settle);
          await onHeld();
          signal.throwIfAborted();
          const taken = new Date(now());
          const refs = await forgejoRefs(folders.forgejo, { signal });
          await copyDatabase(join(folders.forgejo, 'data/gitea.db'), database, { readOnly: true, signal });
          await mkdir(join(into, 'service'), { recursive: true });
          await copyServiceData(join(folders.service, 'service.sqlite'), join(into, 'service/service.sqlite'), { signal });
          const lfs = await lfsObjectsIn(folders.forgejo, { signal });
          return { at: taken, refs, lfs };
        },
      });
      at = point.at;
      // A purge waits for the collection, so none runs while it copies; one that did, as where the
      // collection's mark on the builds went stale, is told by how the purge stands.
      const after = purgeStanding(folders.purgeControl);
      if (after.ran !== before.ran) throw new CollectRefusal(REASON.purge, after.standing ? purgeWords(after) : 'a purge ran while the site\'s parts were copied, so they may hold what it took. Try again');

      log('bundling Forgejo\'s repositories as they stood, and copying its LFS objects and pictures');
      const changed = point.refs.filter(({ owner, name, head, refs }) => {
        const repository = `${owner}/${name}`;
        madeOf.repositories[repository] = digestOf(JSON.stringify([head, refs]));
        return !keeps.sameRepository(`forgejo/repositories/${repository}.bundle`, made?.repositories[repository], madeOf.repositories[repository]);
      });
      await forgejoBundles(folders.forgejo, into, changed, { work });
      await forgejoDatabase(database, into, { keysOf: whole ? folders.forgejo : null });
      await rm(database, { force: true });
      await forgejoObjects(folders.forgejo, into, { verify: true, listed: point.lfs.filter((path) => !keeps.sameObject(`forgejo/lfs/${path.replaceAll('/', '')}`)) });
      if (whole) {
        await forgejoKeys(folders.forgejo, into);
        await cp(folders.state, join(into, 'state'), { recursive: true });
      }
    }
    if (taken.includes('release')) {
      log('copying the release in use');
      const from = join(folders.public, 'releases', release);
      await cp(from, join(into, 'release'), { recursive: true, filter: async (file) => !await keeps.sameFile(`release/${relative(from, file)}`, file) });
    }
    return { parts: await partsIn(into), kept: keeps.kept, madeOf, at, holds: taken, withoutRelease };
  } finally {
    clearInterval(renewing);
    // Its own mark alone, which no other run writes: one a purge or another collection took over
    // stays.
    control.releaseBuildsIf(buildsMark);
    marks.release(collection);
  }
}
