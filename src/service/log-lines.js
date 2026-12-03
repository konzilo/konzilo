// The lines a log the web server writes holds since a fold last read it, as the service folds the
// log of addresses not found (ADR 0040) and the log of searches without results (ADR 0053): each
// line once, by where the last fold stopped reading, its file known by its inode, which a roll
// keeps; a roll leaves the older file beside the one written now, which is read to its end first.
// Each line is an object of JSON, its time in seconds, with a fraction, in `ts`.

import { closeSync, fstatSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The most of one file a fold reads, which is more than the web server writes before a roll.
const READ_AT_MOST = 64 * 1024 * 1024;

// A file's identity, which a roll keeps and a new file has another of.
const identityOf = (status) => `${status.dev}:${status.ino}`;

const statOf = (path) => {
  try {
    return statSync(path);
  } catch {
    return null;
  }
};

// The bytes of `path` from `from`, to the end of its last whole line: { text, next }, `next`
// where the next read starts.
function linesOf(path, from) {
  let descriptor;
  try {
    descriptor = openSync(path, 'r');
  } catch {
    return { text: '', next: from };
  }
  try {
    const size = Math.min(fstatSync(descriptor).size - from, READ_AT_MOST);
    if (size <= 0) return { text: '', next: from };
    const bytes = Buffer.alloc(size);
    const read = readSync(descriptor, bytes, 0, size, from);
    const end = bytes.subarray(0, read).lastIndexOf(0x0a) + 1;
    return { text: bytes.subarray(0, end).toString('utf8'), next: from + end };
  } finally {
    closeSync(descriptor);
  }
}

/**
 * The lines of the log `file` in the folder `folder` written since `position`, where the last fold
 * stopped, in the file it stopped in, which a roll may have moved beside the one written now, its
 * name matching `rolled`: { lines, position }, `position` where the next fold starts, or as given
 * where there is no log yet.
 */
export function unreadLines({ folder, file, rolled }, position) {
  const current = join(folder, file);
  const status = statOf(current);
  if (status === null) return { lines: [], position };
  const here = identityOf(status);
  const texts = [];
  let from = 0;
  if (position?.file === here) {
    from = status.size < position.at ? 0 : position.at;
  } else if (position) {
    const older = readdirSync(folder).filter((name) => rolled.test(name)).find((name) => {
      const other = statOf(join(folder, name));
      return other !== null && identityOf(other) === position.file;
    });
    if (older) texts.push(linesOf(join(folder, older), position.at).text);
  }
  const read = linesOf(current, from);
  texts.push(read.text);
  return { lines: texts.join('').split('\n').filter((line) => line !== ''), position: { file: here, at: read.next } };
}

/**
 * What a line of such a log says: what it holds, with its time in whole seconds in `at`, or null
 * for a line that is no object with a time.
 */
export function lineOf(line) {
  let given;
  try {
    given = JSON.parse(line);
  } catch {
    return null;
  }
  if (given === null || typeof given !== 'object' || Array.isArray(given) || typeof given.ts !== 'number' || !Number.isFinite(given.ts)) return null;
  return { ...given, at: Math.floor(given.ts) };
}
