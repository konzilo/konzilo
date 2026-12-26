// The folders that a run here makes in the system's temporary folder, each named with the number of
// the process that made it: one goes as its process ends, and one whose process was killed outright
// is known by its number, and goes at the next run of the tests, of the server test or of a
// release's images. A folder of any other name is nobody's here, and stays.

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { alive } from './alive.js';

const NUMBERED = /^konzilo-[a-z-]+-(\d+)-[A-Za-z0-9]{6}$/;

// Takes `folder` away, whatever is in it: a test of what may not be written, stopped half way,
// leaves folders that hold on to what they have.
function remove(folder) {
  if (!existsSync(folder)) return;
  spawnSync('chmod', ['-R', 'u+rwX', folder], { stdio: 'ignore' });
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
}

const made = new Set();
const removeMade = () => {
  for (const folder of made) remove(folder);
};

// A new folder of this process's own, `konzilo-<name>-<its number>-` and six signs, which goes as the
// process exits, where nothing took it away before.
export function runFolder(name) {
  if (made.size === 0) process.on('exit', removeMade);
  const folder = mkdtempSync(join(tmpdir(), `konzilo-${name}-${process.pid}-`));
  made.add(folder);
  return folder;
}

// Takes away each folder of this account's in the temporary folder whose process runs no more. One
// that cannot be taken away stays, since it is no fault of the run that finds it.
export function sweepFolders() {
  for (const left of readdirSync(tmpdir())) {
    const pid = NUMBERED.exec(left)?.[1];
    if (!pid || alive(Number(pid))) continue;
    const folder = join(tmpdir(), left);
    try {
      if (lstatSync(folder).uid === process.getuid()) remove(folder);
    } catch {
      // It stays.
    }
  }
}
