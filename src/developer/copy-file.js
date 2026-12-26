// A file copied while somebody may be writing it, as a developer's commands copy between a site's folder
// and their copy of it. Node's own copyFile() goes by the size a file had as it began, and asks without
// end for the rest of one that is made shorter meanwhile, as an editor or a script does that writes it
// anew. These go to where the file ends, so that whoever copies can see that it has changed, and copy it
// again. The copy may be read, written and run by whom the file may.

import { closeSync, fchmodSync, fstatSync, openSync, readSync, writeSync } from 'node:fs';
import { open } from 'node:fs/promises';

const CHUNK = 1 << 18;
const modeOf = (stat) => stat.mode & 0o777;
// A file system that has no such modes, as a network drive's, refuses to set one.
const unlessRefused = (error) => {
  if (error.code !== 'EPERM') throw error;
};

// Copies the file at `from` to `to`, over what is there.
export async function copyTo(from, to) {
  const source = await open(from, 'r');
  try {
    const mode = modeOf(await source.stat());
    const target = await open(to, 'w', mode);
    try {
      await target.chmod(mode).catch(unlessRefused);
      const chunk = Buffer.allocUnsafe(CHUNK);
      for (;;) {
        const { bytesRead } = await source.read(chunk, 0, CHUNK, null);
        if (bytesRead === 0) break;
        for (let at = 0; at < bytesRead;) at += (await target.write(chunk, at, bytesRead - at, null)).bytesWritten;
      }
    } finally {
      await target.close();
    }
  } finally {
    await source.close();
  }
}

// The same, done as it returns.
export function copyToSync(from, to) {
  const source = openSync(from, 'r');
  try {
    const mode = modeOf(fstatSync(source));
    const target = openSync(to, 'w', mode);
    try {
      try {
        fchmodSync(target, mode);
      } catch (error) {
        unlessRefused(error);
      }
      const chunk = Buffer.allocUnsafe(CHUNK);
      for (let read = readSync(source, chunk, 0, CHUNK, null); read > 0; read = readSync(source, chunk, 0, CHUNK, null)) {
        for (let at = 0; at < read;) at += writeSync(target, chunk, at, read - at, null);
      }
    } finally {
      closeSync(target);
    }
  } finally {
    closeSync(source);
  }
}
