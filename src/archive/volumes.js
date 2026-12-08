// What the export and the import do inside a throwaway container of the core's own image, with a
// project's volumes mounted, each at the folder its services mount it at: the builds held while an
// export copies, as a purge holds them (ADR 0078), and a purge that waits, runs or is unfinished
// named; the service's data copied through SQLite's backup API while both its roles run (ADR 0006);
// and the release in use, read and put back. in-container.js runs each by its name.

import { mkdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

import { buildControl } from '../build/record.js';
import { purgeControl } from '../purge/control.js';

// How a purge stands, in the folder the service and the purge's program share, where it holds an
// export back: { standing: 'waits' | 'runs' | 'unfinished', what }, `what` the entry's path or `a
// passage`, or null where none does. `snapshot` is all of it as it stands, which an export reads
// again once it has copied, so that one that began meanwhile refuses it too.
export function purgeStanding(folder) {
  const control = purgeControl(folder);
  const request = control.purgeRequest();
  const state = control.purgeState();
  const progress = control.progress();
  const snapshot = JSON.stringify({ request, state, progress });
  const what = (asked) => (typeof asked?.path === 'string' ? asked.path : 'a passage');
  if (progress?.steps?.includes('source')) return { standing: 'unfinished', what: what(progress.request), snapshot };
  if (state?.state === 'running') return { standing: 'runs', what: what(request ?? progress?.request), snapshot };
  if (request !== null) return { standing: 'waits', what: what(request), snapshot };
  return { standing: null, snapshot };
}

// Holds the builds back in the folder the builder shares, `/control`, and waits until none runs,
// as a purge does: gives { wroteMark, building }, whether it wrote the mark, which only then is
// taken away again, and whether a build still ran when it gave up waiting, its mark then taken
// away. A mark there already, a purge's or another export's, holds them as well. `mark`: what the
// mark says, the export's own words (export.js).
export async function holdBuilds(folder, { mark = '', every = 500, within = 15 * 60_000, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), now = Date.now } = {}) {
  const control = buildControl(folder);
  const wroteMark = !control.buildsHeld();
  if (wroteMark) control.holdBuilds(mark);
  const until = now() + within;
  while (control.isBuilding()) {
    if (now() > until) {
      if (wroteMark) control.releaseBuilds();
      return { wroteMark: false, building: true };
    }
    await sleep(every);
  }
  return { wroteMark, building: false };
}

// What the mark that holds the builds back in `folder` says, or null where none does.
export const buildsHeldBy = (folder) => buildControl(folder).buildsHeldBy();

// Takes away the mark that holds the builds back in `folder` where it says `mark`, and gives
// whether it did, so that an export takes away its own mark alone, and the mark a stopped one
// left only as it was read.
export function releaseBuilds(folder, mark) {
  const control = buildControl(folder);
  if (control.buildsHeldBy() !== mark) return false;
  control.releaseBuilds();
  return true;
}

// Copies the service's data in `from` into `to` through SQLite's backup API, page by page, while
// the service's roles write it, so that the copy is consistent (ADR 0006).
export async function copyServiceData(from, to) {
  const database = new DatabaseSync(from);
  try {
    database.exec('PRAGMA busy_timeout = 5000');
    await backup(database, to);
  } finally {
    database.close();
  }
}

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
