import { closeSync, openSync, readSync } from 'node:fs';

// Whether two files hold the same: not where either cannot be read.
export function alike(one, other) {
  const files = [];
  try {
    for (const path of [one, other]) files.push(openSync(path, 'r'));
    const chunks = files.map(() => Buffer.alloc(1 << 16));
    for (;;) {
      const [first, second] = files.map((file, at) => readSync(file, chunks[at], 0, chunks[at].length, null));
      if (first !== second || !chunks[0].subarray(0, first).equals(chunks[1].subarray(0, second))) return false;
      if (first === 0) return true;
    }
  } catch {
    return false;
  } finally {
    files.forEach(closeSync);
  }
}
