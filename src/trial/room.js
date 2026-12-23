// The room a trial build takes on the server, looked at before it copies anything (ADR 0005,
// ADR 0013): it runs beside the live site, whose own work it is never to take the disk or the
// memory from. On the disk, what it copies of the live builder's work, the pages it makes in each
// place they are put before the switch, its own copy of them as a build and as a release, and the
// one handed to the live builder, and a margin for the images and pages new to it; in memory, what
// a build holds, by the number of posts, as ADR 0005 measured it at 1,000 articles.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statfsSync } from 'node:fs';

const GIB = 2 ** 30;
const MARGIN = GIB;
const PLACES = 3;
// What the images of a new version take of the disk before a trial of it, at the most: each image
// anew, but for the layers it shares with the version the site runs.
const IMAGES = 2 * GIB;
const LEAST_MEMORY = GIB;
const MEMORY_OF_A_POST = 1.5 * 2 ** 20;
// What the trial's container may hold (compose.yaml), which no more helps.
const MOST_MEMORY = 3 * GIB;

const shown = (bytes) => `${(bytes / 1e9).toFixed(1)} GB`;

// Why there is no room for a trial build, or null where there is: `copied`, the size of what it
// copies, `release`, that of the release in use, `posts`, how many the site has, `free` and
// `memory`, what the server has free of each, in bytes, and `first`, whether the new version's
// images are still to be fetched.
export function noRoom({ copied, release, posts, free, memory, first = false }) {
  const disk = copied + PLACES * release + MARGIN + (first ? IMAGES : 0);
  const held = Math.min(MOST_MEMORY, LEAST_MEMORY + posts * MEMORY_OF_A_POST);
  const lacking = [
    ...(free < disk ? [`${first ? 'the new version and its trial build take' : 'the trial build takes'} ${shown(disk)} of the server's disk, and ${shown(free)} is free`] : []),
    ...(memory < held ? [`the trial build takes ${shown(held)} of the server's memory, and ${shown(memory)} is free`] : []),
  ];
  return lacking.length === 0 ? null : lacking.join('; and ');
}

// How much memory a new program can have without anything being swapped out, in bytes, from what
// Linux says in /proc/meminfo, `text`, which in a container too is the server's; without end where
// it says nothing.
export function memoryAvailable(text) {
  const [, kilobytes] = /^MemAvailable:\s+(\d+) kB$/m.exec(text) ?? [];
  return kilobytes === undefined ? Infinity : Number(kilobytes) * 1024;
}

// The size of `path` on the disk, in bytes, nothing where there is none.
export const sizeOf = (path) => (existsSync(path) ? Number(execFileSync('du', ['-sk', path], { encoding: 'utf8', maxBuffer: 2 ** 20 }).split(/\s/)[0]) * 1024 : 0);

// What the server has free: { free, memory }, the disk `folder` is on.
export function freeOn(folder) {
  const { bavail, bsize } = statfsSync(folder);
  return { free: bavail * bsize, memory: memoryAvailable(existsSync('/proc/meminfo') ? readFileSync('/proc/meminfo', 'utf8') : '') };
}
