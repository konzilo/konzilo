// What a collection of the site's parts (src/backup/collect.js) and the import do inside a
// container, with a project's volumes mounted, each at the folder its services mount it at: the
// builds held while the parts are copied, as a purge holds them (ADR 0078), and a purge that waits,
// runs or is unfinished named; the service's data copied through SQLite's backup API while both its
// roles run (ADR 0006); and the release in use, read and put back.

import { mkdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

import { HOLDER, holderOf } from '../backup/marks.js';
import { buildControl } from '../build/record.js';
import { isUnfinished, purgeControl } from '../purge/control.js';

// How a purge stands, in the folder the service and the purge's program share, where it holds an
// export back: { standing: 'waits' | 'runs' | 'unfinished', what }, `what` the entry's path or `a
// passage`, or null where none does. `snapshot` is all of it as it stands, and `ran` what a purge
// that runs changes of it, which a collection reads again once it has copied, so that one that
// ran meanwhile refuses it too.
export function purgeStanding(folder) {
  const control = purgeControl(folder);
  const request = control.purgeRequest();
  const state = control.purgeState();
  const progress = control.progress();
  const snapshot = JSON.stringify({ request, state, progress });
  const ran = JSON.stringify({ state, progress });
  const what = (asked) => (typeof asked?.path === 'string' ? asked.path : 'a passage');
  if (isUnfinished(progress)) return { standing: 'unfinished', what: what(progress.request), snapshot, ran };
  if (state?.state === 'running') return { standing: 'runs', what: what(request ?? progress?.request), snapshot, ran };
  if (request !== null) return { standing: 'waits', what: what(request), snapshot, ran };
  return { standing: null, snapshot, ran };
}

// Holds the builds back in the folder the builder shares, `/control`, and waits until none runs,
// as a purge does: gives { wroteMark, building, purging, collecting }, whether it wrote the mark,
// which its caller then holds, renewing it while this waits, as a build may run for longer than a
// mark stands unrenewed, and lets go of where it is still its own; whether a build still ran when
// it gave up waiting; whether a purge's mark holds them, which a collection leaves the purge's and
// waits for, as a purge waits for a collection's (ADR 0099); and whether another collection's that
// runs holds them, which it leaves as it is. The mark is taken at once where there is none, so that
// of the two one alone holds them, and a collection's that was stopped is taken over. `mark`: what
// the mark says, whose it is (src/backup/marks.js). `onWait({ holder, atMost })`: told once, as it
// begins to wait for a build, `holder` then `build`, and for how long at the most, in ms, so that a
// command says what it waits for (src/backup/waiting.js). `onTaken()`: called as soon as the mark is
// its own, before it waits for a build; what that throws, this throws, the mark left to its caller to
// let go of. A build whose builder was killed is no build that runs, however its mark stands
// (src/build/record.js).
export async function holdBuilds(folder, { mark = '', every = 500, within = 15 * 60_000, onWait = () => {}, onTaken = () => {}, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), now = Date.now } = {}) {
  const control = buildControl(folder);
  let wroteMark = control.takeBuilds(mark);
  while (!wroteMark) {
    const read = control.buildsHeldBy();
    const holder = holderOf(read, now());
    if (holder === HOLDER.purge) return { wroteMark: false, building: false, purging: true, collecting: false };
    if (holder === HOLDER.collection) return { wroteMark: false, building: false, purging: false, collecting: true };
    // One left behind is taken away where it still says what was read, and then taken as where
    // none holds them, so that of two that would take it over, one alone does.
    if (holder === HOLDER.left) control.releaseBuildsIf(read);
    wroteMark = control.takeBuilds(mark);
  }
  onTaken();
  const until = now() + within;
  if (control.isBuilding()) onWait({ holder: 'build', atMost: within });
  while (control.isBuilding()) {
    if (now() > until) return { wroteMark, building: true, purging: false, collecting: false };
    await sleep(every);
  }
  return { wroteMark, building: false, purging: false, collecting: false };
}

// Copies the SQLite database in `from` into `to` through SQLite's backup API, page by page, while
// others write it, so that the copy is consistent (ADR 0006). `readOnly`: whether it is opened
// read-only, as a database in its rollback journal's mode may be. `signal`: what stops it.
export async function copyDatabase(from, to, { readOnly = false, signal } = {}) {
  const database = new DatabaseSync(from, { readOnly });
  try {
    database.exec('PRAGMA busy_timeout = 5000');
    await backup(database, to, { progress: () => signal?.throwIfAborted() });
  } finally {
    database.close();
  }
}

// Copies the service's data in `from` into `to` while the service's roles write it, which the
// service keeps in WAL mode, whose reader marks its place in the log's shared index, so that it is
// opened to write.
export const copyServiceData = (from, to, { signal } = {}) => copyDatabase(from, to, { signal });

const RELEASES = 'releases';
const CURRENT = 'current';
const BY_RULES = 'by-rules';
const RULES = 'web-rules.caddy';

// The name of the release in use in the releases' folder `folder`, or null before a first build.
export function releaseInUse(folder) {
  try {
    return basename(readlinkSync(join(folder, CURRENT)));
  } catch {
    return null;
  }
}

// Makes the release `name`, already in `releases/` of the releases' folder `folder`, the one in
// use, with the link its rules name its pages by (build/release.js), as a build leaves it.
export function useRelease(folder, name) {
  const rules = readFileSync(join(folder, RELEASES, name, RULES), 'utf8');
  const key = new RegExp(`/${BY_RULES}/([0-9a-f]{16})/`).exec(rules.split('\n')[0])?.[1];
  if (!key) throw new Error(`The release ${name}'s rules name no link to its pages`);
  mkdirSync(join(folder, BY_RULES), { recursive: true });
  for (const [path, to] of [[join(folder, BY_RULES, key), join('..', RELEASES, name)], [join(folder, CURRENT), join(RELEASES, name)]]) {
    const making = `${path}.new`;
    rmSync(making, { force: true });
    symlinkSync(to, making);
    renameSync(making, path);
  }
  return key;
}
