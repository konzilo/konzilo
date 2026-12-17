// The one way a site's parts are collected for an archive (ADR 0006, ADR 0099), from within its
// Compose project, by the backup's container, which mounts each volume an archive takes something
// of: the backup at its level's times, and `konzilo export`, which asks the project for them. No
// container gets Docker's socket, and nothing is put on the host.
//
//   site.bundle         the site repository, its folder's every ref, by `git bundle`
//   forgejo/…           Forgejo's database, copied by SQLite's backup API while the saves are held
//                       and then written by `VACUUM INTO`; each repository bundled while they are
//                       held; each LFS object checked against its ID; its pictures; and, of a whole
//                       archive, its keys (archive/forgejo-data.js)
//   service/…           the service's data, copied by SQLite's backup API while the saves are held
//   state/…             the seed's keys and the instance's token, of a whole archive
//   release/…           the release in use
//
// While it collects, a collection holds the builds by the mark a purge holds them by (ADR 0078),
// and, for the seconds Forgejo's data and the service's are copied, every save (marks.js): the web
// server holds a request that would write to Forgejo, and the service writes nothing of its own,
// so that a save waits and then goes through. It refuses while a purge waits, runs or is
// unfinished, and where one began while it copied, and waits while another collection runs.

import { execFile } from 'node:child_process';
import { cp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';

import { buildControl } from '../build/record.js';
import { walk } from '../archive/files.js';
import { forgejoDatabase, forgejoKeys, forgejoObjects, forgejoRepositories } from '../archive/forgejo-data.js';
import { Refusal } from '../archive/refusal.js';
import { copyServiceData, holdBuilds, purgeStanding, releaseInUse } from '../archive/volumes.js';
import { backupMarks, collectionMark, staleCollection } from './marks.js';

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
});

// Why a collection is not made, said in plain words, by a reason a backup's state names it by:
// `purge` where a purge waits, runs, is unfinished or ran meanwhile, `building` where a build runs
// longer than a collection waits for one, and `busy` where another collection does.
export class CollectRefusal extends Refusal {
  constructor(reason, message) {
    super(message);
    this.reason = reason;
  }
}

// How long a collection waits for another, and how often it looks.
const WAIT_FOR_OTHER = 30 * 60_000;
const LOOK = 2000;
// Who collects, as a line names them.
const WHO = { backup: 'a backup', export: 'an export', restore: 'a restore' };
const who = (by) => WHO[by] ?? `a collection by ${by}`;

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

// The parts in the folder `parts`, each { path, file }, in the order an archive holds them.
export async function partsIn(parts) {
  const listed = [];
  for await (const entry of walk(parts)) if (!entry.folder) listed.push({ path: entry.path, file: join(parts, entry.path) });
  return listed.sort((a, b) => rank(a.path) - rank(b.path) || (a.path < b.path ? -1 : 1));
}

// Git, in the site's folder, which the backup's user does not own.
const siteGit = (folder, args) => run('git', ['-c', 'safe.directory=*', ...args], { cwd: folder, maxBuffer: 1 << 26, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' } });

// Copies Forgejo's database, the file `from`, which Forgejo writes, into `to` by SQLite's backup
// API, page by page, so that the copy is consistent.
async function copyDatabase(from, to) {
  const database = new DatabaseSync(from, { readOnly: true });
  try {
    database.exec('PRAGMA busy_timeout = 5000');
    await backup(database, to);
  } finally {
    database.close();
  }
}

// Collects the site's parts into the folder `into`, with `work` a folder of its own for what is
// passed through, and gives them as partsIn() does. `by`: who collects, `backup` or `export`, as
// the marks say. `holds`: ['site'], ['release'] or both. `whole`: whether Forgejo's keys and
// `state` are taken, as of a whole archive. `settle`: how long the saves are held before the copy
// begins, so that the web server has seen the mark and a save under way has ended. `onHeld()`: what
// runs while the saves are held, before anything is copied. `log`: a line for whoever runs it.
// Throws a CollectRefusal where it is not made.
export async function collectParts({ into, work, by, holds = ['site', 'release'], whole = true, folders = FOLDERS, settle = 3000, onHeld = async () => {}, renewEvery = 10_000, now = Date.now, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), log = () => {} }) {
  const marks = backupMarks(folders.backupControl, { now });
  for (const until = now() + WAIT_FOR_OTHER; ;) {
    const { taken, left } = marks.take(by);
    if (left) log(`the collection of ${who(left.by)} that was stopped before it ended, last renewed ${left.at}, is taken over`);
    if (taken) break;
    if (now() > until) throw new CollectRefusal('busy', `${who(marks.collecting()?.by ?? 'backup')} has collected the site's parts for longer than another waits for it. Try again once it is done`);
    await sleep(LOOK);
  }
  const control = buildControl(folders.control);
  let buildsMark = collectionMark(by, now());
  let wroteMark = false;
  const renewing = setInterval(() => {
    marks.renew(by);
    if (wroteMark && control.buildsHeldBy() === buildsMark) {
      buildsMark = collectionMark(by, now());
      control.holdBuilds(buildsMark);
    }
  }, renewEvery);
  try {
    await mkdir(into, { recursive: true });
    await mkdir(work, { recursive: true });
    const left = control.buildsHeldBy();
    if (left !== null && staleCollection(left, now()) === true) {
      control.releaseBuilds();
      log('the builds were held back by a collection that was stopped before it ended: its mark is taken away');
    }
    const before = purgeStanding(folders.purgeControl);
    if (holds.includes('site') && before.standing) throw new CollectRefusal('purge', purgeWords(before));
    const held = await holdBuilds(folders.control, { mark: buildsMark, sleep, now });
    if (held.building) throw new CollectRefusal('building', 'a build has run for longer than a collection waits for one. Try again once it is done');
    wroteMark = held.wroteMark;
    if (holds.includes('site')) {
      log('bundling the site repository');
      await siteGit(folders.site, ['-c', 'pack.threads=1', 'bundle', 'create', '--quiet', join(into, 'site.bundle'), '--all']);

      log('holding the saves while Forgejo\'s data and the service\'s are copied');
      const database = join(work, 'forgejo.db');
      await rm(database, { force: true });
      marks.holdSaves(by);
      try {
        await sleep(settle);
        await onHeld();
        await copyDatabase(join(folders.forgejo, 'data/gitea.db'), database);
        await forgejoRepositories(folders.forgejo, into);
        await mkdir(join(into, 'service'), { recursive: true });
        await copyServiceData(join(folders.service, 'service.sqlite'), join(into, 'service/service.sqlite'));
      } finally {
        marks.releaseSaves();
      }
      const after = purgeStanding(folders.purgeControl);
      if (after.snapshot !== before.snapshot) throw new CollectRefusal('purge', after.standing ? purgeWords(after) : 'a purge ran while the site\'s parts were copied, so they may hold what it took. Try again');

      log('copying Forgejo\'s LFS objects and pictures');
      await forgejoDatabase(database, into);
      await rm(database, { force: true });
      await forgejoObjects(folders.forgejo, into, { verify: true });
      if (whole) {
        await forgejoKeys(folders.forgejo, into);
        await cp(folders.state, join(into, 'state'), { recursive: true });
      }
    }
    if (holds.includes('release')) {
      const name = releaseInUse(folders.public);
      if (name === null) throw new CollectRefusal('no-release', 'the site has no release yet: start it, and try again once its first build is done');
      log('copying the release in use');
      await cp(join(folders.public, 'releases', name), join(into, 'release'), { recursive: true });
    }
    return await partsIn(into);
  } finally {
    clearInterval(renewing);
    if (wroteMark && control.buildsHeldBy() === buildsMark) control.releaseBuilds();
    marks.release(by);
  }
}
