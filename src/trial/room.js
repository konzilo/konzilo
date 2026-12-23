// The room a trial build takes on the server, looked at before it copies anything (ADR 0005,
// ADR 0013): it runs beside the live site, whose own work it is never to take the disk or the
// memory from. On the disk, what it copies of the live builder's work, the pages it makes in each
// place they are put before the switch, its own copy of them as a build and as a release, and the
// one handed to the live builder, a margin for the images and pages new to it, and what the update
// itself writes beside it, the new version's images and a backup; in memory, what a
// build holds, by the number of posts, as ADR 0005 measured it at 1,000 articles. And, once a build has
// failed, whether it was for want of either, which says nothing of the new version.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statfsSync } from 'node:fs';

const GIB = 2 ** 30;
const MARGIN = GIB;
const PLACES = 3;
// What the images of a new version take of the disk before a trial of it, at the most: each image
// anew, but for the layers it shares with the version the site runs.
const IMAGES = 2 * GIB;
const LEAST_MEMORY = GIB;
const MEMORY_OF_A_POST = 1.5 * 2 ** 20;
// What the trial's container may hold, which no more helps, where the site gives its builder no other
// limit (compose.yaml).
export const MOST_MEMORY = 3 * GIB;
// The disk counts as full with less than this free, whatever a program that failed says of it, since
// one that ends takes its own temporary files away.
const FULL = GIB / 8;

// Whether a program that failed said, in `text`, that the disk was full: Linux's words, Node's and
// SQLite's.
export const isFull = (text) => /ENOSPC|no space left on device|database or disk is full/i.test(text);

const shown = (bytes) => `${(bytes / 1e9).toFixed(1)} GB`;
const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

// Why there is no room for a trial build, { refused, what }, `what` the name of the refusal, `room`,
// the disk, which waits for a person, or `memory`, which comes back by itself; or null where there is
// room. `copied`: the size of what it copies, `release`, that of the release in use, `posts`, how
// many the site has, `free` and `memory`, what the server has free of each, in bytes; `first`,
// whether the new version's images are still to be fetched; `beside`, what the backup taken meanwhile
// writes on the same disk; and `most`, what its container may hold.
export function noRoom({ copied, release, posts, free, memory, first = false, beside = 0, most = MOST_MEMORY }) {
  const disk = copied + PLACES * release + MARGIN + (first ? IMAGES : 0) + beside;
  const held = Math.min(most, LEAST_MEMORY + posts * MEMORY_OF_A_POST);
  const taking = [...(first ? ['the new version'] : []), `${first ? 'its' : 'the'} trial build`, ...(beside > 0 ? ['the backup beside it'] : [])];
  const lacking = [
    ...(free < disk ? [`${LIST.format(taking)} ${taking.length === 1 ? 'takes' : 'take'} ${shown(disk)} of the server's disk, and ${shown(free)} is free`] : []),
    ...(memory < held ? [`the trial build takes ${shown(held)} of the server's memory, and ${shown(memory)} is free`] : []),
  ];
  return lacking.length === 0 ? null : { refused: lacking.join('; and '), what: free < disk ? 'room' : 'memory' };
}

// What a backup writes on the server's disk at the most, in bytes, of a site whose Forgejo's data takes
// `forgejo` and whose release in use takes `release`: both twice, as the parts it collects and as the
// archive made of them, which goes to the backup's destinations or, where the site names none, stays as
// the backup. The parts are bundled and packed, but for the originals of images and files, which most
// of it is.
export const backupBeside = ({ forgejo, release }) => 2 * (forgejo + release);

// Why a build that failed did so for want of room, as noRoom() gives it, or null where it did not:
// `said`, each thing it said of why; `free`, what the disk has free now, in bytes; and `events`, what
// Linux says has befallen the container's memory, its memory.events.
export function endedForRoom({ said, free, events }) {
  if (free < FULL || said.some(isFull)) return { refused: 'the server\'s disk filled as the trial build ran', what: 'room' };
  if (Number(/^oom_kill (\d+)$/m.exec(events)?.[1] ?? 0) > 0) return { refused: 'the trial build took more memory than it may', what: 'memory' };
  return null;
}

// How much memory a new program can have without anything being swapped out, in bytes, from what
// Linux says in /proc/meminfo, `text`, which in a container too is the server's; without end where
// it says nothing.
export function memoryAvailable(text) {
  const [, kilobytes] = /^MemAvailable:\s+(\d+) kB$/m.exec(text) ?? [];
  return kilobytes === undefined ? Infinity : Number(kilobytes) * 1024;
}

// What a container may hold, in bytes, from what Linux says is its limit, `text`, its memory.max.
export const memoryLimit = (text) => (/^\d+$/.test(text.trim()) ? Number(text) : Infinity);

// The size of `path` on the disk, in bytes, nothing where there is none, but for what of it cannot be
// read, or is gone by then, as a file of a program that runs, for which `du` fails with the size said.
export function sizeOf(path) {
  if (!existsSync(path)) return 0;
  const { stdout, stderr, error } = spawnSync('du', ['-sk', path], { encoding: 'utf8', maxBuffer: 2 ** 24 });
  const [, kilobytes] = /^(\d+)\s/.exec(stdout ?? '') ?? [];
  if (kilobytes === undefined) throw error ?? new Error(`the size of ${path} could not be read: ${stderr.trim()}`);
  return Number(kilobytes) * 1024;
}

const linuxSays = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

// What the server has free, { free, memory }, the disk `folder` is on; `most`, what this container
// may hold; and `events`, what has befallen its memory, as endedForRoom() takes it.
export function freeOn(folder) {
  const { bavail, bsize } = statfsSync(folder);
  const limit = linuxSays('/sys/fs/cgroup/memory.max');
  return { free: bavail * bsize, memory: memoryAvailable(linuxSays('/proc/meminfo')), most: limit === '' ? MOST_MEMORY : memoryLimit(limit), events: linuxSays('/sys/fs/cgroup/memory.events') };
}
