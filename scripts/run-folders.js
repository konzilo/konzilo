// The folders that a run here makes in the system's temporary folder, each named with the number of
// the process that made it: one goes as its process ends, and one whose process was killed outright
// is known by its number, and goes at the next run of the tests, of the server test or of a
// release's images. So does one that a unit test's file run bare by `node --test` left as it was
// stopped, which tells no process, once nothing has touched it for a day: it is known by the name the
// file gives it. A folder of any other name is nobody's here, and stays.

import { spawnSync } from 'node:child_process';
import { existsSync, globSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { alive } from './alive.js';

const CORE = fileURLToPath(new URL('../', import.meta.url));
const NUMBERED = /^konzilo-[a-z-]+-(\d+)-[A-Za-z0-9]{6}$/;
// Far longer than any file of tests runs.
const UNTOUCHED = 24 * 60 * 60_000;

// The names, of two words or more, that the unit tests' files and their helpers give the folders they
// make in the temporary folder, such as `prepare-site-`, each before the six signs of its own.
function testsNames() {
  const names = new Set();
  for (const file of globSync('tests/{,lib/}*.{js,mjs}', { cwd: CORE })) {
    for (const [, name] of readFileSync(join(CORE, file), 'utf8').matchAll(/mkdtemp(?:Sync)?\(join\(tmpdir\(\), '([a-z]+(?:-[a-z0-9]+)+-)'\)/g)) names.add(name);
  }
  return names;
}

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

// Takes away each folder of this account's in the temporary folder whose process runs no more, or that
// a test's file run alone has left. One that cannot be taken away stays, since it is no fault of the
// run that finds it.
export function sweepFolders() {
  const names = testsNames();
  for (const left of readdirSync(tmpdir())) {
    const pid = NUMBERED.exec(left)?.[1];
    if (pid ? alive(Number(pid)) : !(/-[A-Za-z0-9]{6}$/.test(left) && names.has(left.slice(0, -6)))) continue;
    const folder = join(tmpdir(), left);
    try {
      const { uid, mtimeMs } = lstatSync(folder);
      if (uid === process.getuid() && (pid || Date.now() - mtimeMs > UNTOUCHED)) remove(folder);
    } catch {
      // It stays.
    }
  }
}
