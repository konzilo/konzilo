// What an update lost at the new version's first build on the live site, of what its trial proved (ADR
// 0013): the live site's last record against it (lostSince() of verdict.js), with whether that build
// read what the trial did. The migration steps' save is on top of the source the trial read, so that
// the two are of different commits, and say the same where nothing but what the steps left, as the trial
// has it too, tells one from the other.

import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { buildControl } from '../build/record.js';
import { lostSince } from './verdict.js';

const run = promisify(execFile);

// Each file that is not the same in the commits `from` and `to` of the checkout `folder`, which another
// account may own: its version in `to`, by its path. Null where they cannot be compared, as where a
// purge has written the history anew.
async function changedBetween(folder, from, to) {
  try {
    const { stdout } = await run('git', ['-c', 'safe.directory=*', 'diff-tree', '-r', '-z', '--no-renames', from, to], { cwd: folder, maxBuffer: 1 << 28 });
    const parts = stdout.split('\0').filter(Boolean);
    return Object.fromEntries(parts.flatMap((about, at) => (at % 2 === 0 ? [[parts[at + 1], about.split(' ')[3]]] : [])));
  } catch {
    return null;
  }
}

// Whether the source at `commit` is the one the trial proved, with what its migration steps changed.
async function isProven(folder, { source, steps = {} }, commit) {
  if (typeof source !== 'string' || typeof commit !== 'string') return false;
  if (source === commit) return true;
  const changed = await changedBetween(folder, source, commit);
  return changed !== null && Object.keys(changed).length === Object.keys(steps).length && Object.entries(steps).every(([path, version]) => changed[path] === version);
}

// What the live site in `live`, { work, control }, as copyLive() of copy.js takes them, lost at its last
// build of what the trial `proven`, as provenIn() of verdict.js gives it, proved, a phrase each.
export async function lostOn(live, proven) {
  const record = buildControl(live.control).record();
  return lostSince(proven, record, { same: await isProven(join(live.work, 'source'), proven, record?.source) });
}
