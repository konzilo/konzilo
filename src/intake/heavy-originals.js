// Which originals took more memory or time than there is for one (images.js), by the SHA-256 of each, with
// the reason it was refused, kept in a file of the program's own beside the content folder, never in it, so
// that a drawing that takes the optimiser half a minute does so once and not at every build. Another
// release tries each anew, as its limits may be others.

import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { coreVersion } from '../archive/version.js';

// Where a program that works in the folder `work` keeps them.
export const heavyFileIn = (work) => join(work, 'heavy-originals.json');

const isReason = (value) => typeof value?.name === 'string' && typeof value.values === 'object' && value.values !== null;

function kept(file, release) {
  try {
    const { release: by, originals } = JSON.parse(readFileSync(file, 'utf8'));
    return by === release ? new Map(Object.entries(originals).filter(([, reason]) => isReason(reason))) : new Map();
  } catch {
    return new Map();
  }
}

/**
 * What the file at `file` keeps, for one run.
 * @returns {{ reasonOf: (hash: string) => object | null, note: (hash: string, reason: object) => void, settle: () => void }}
 *   Why an original was refused, or null; that one is, kept at once, for a run that is stopped before its
 *   end; and the run's end, which lets go of each original it has not asked about, as one deleted since.
 */
export function heavyOriginals(file, { release = coreVersion(), warn = console.error } = {}) {
  const reasons = kept(file, release);
  const asked = new Set();
  const write = () => {
    try {
      writeFileSync(`${file}.part`, JSON.stringify({ release, originals: Object.fromEntries(reasons) }));
      renameSync(`${file}.part`, file);
    } catch (error) {
      warn(`Which originals took too much could not be kept, so the next run tries them again: ${error.message}`);
    }
  };
  return {
    reasonOf(hash) {
      asked.add(hash);
      return reasons.get(hash) ?? null;
    },
    note(hash, reason) {
      asked.add(hash);
      reasons.set(hash, reason);
      write();
    },
    settle() {
      const gone = [...reasons.keys()].filter((hash) => !asked.has(hash));
      for (const hash of gone) reasons.delete(hash);
      if (gone.length > 0) write();
    },
  };
}
