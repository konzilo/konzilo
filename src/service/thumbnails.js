// Small pictures of originals, for what an editor chooses among (ADR 0055): an original can be
// 30 MB, and a library shows many at once. An original is private, so a picture goes only to
// whoever the service has asked Forgejo about, and is kept by the version of the file it is of. How much
// memory a file takes to open its size does not say, so each is made in a process of its own (src/apart),
// and one that takes too much is said to be too large, which is kept too.

import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { apart, TookTooMuch } from '../apart/index.js';
import { coreVersion } from '../archive/version.js';
import { MEDIA_FOLDER } from '../format/masters.js';
import { kindOf, MOST_BYTES } from '../format/originals.js';

const TAKEN = new Set(['jpeg', 'png', 'webp']);
// What the process that makes them may take (src/apart). The most memory, in MB, is as much as the service's
// container of 384 MB has beside the service itself, and lets a photograph of 100 megapixels through, but as
// a progressive JPEG only one of about 50, and a PNG saved as interlaced of about 60: such a file is opened
// whole before it is made smaller. The time is that of the processors, in ms, and then by the clock, for a
// picture that waits for a busy server. It rests a while between them, since a library shows many.
const LIMITS = { memory: 304, heap: 96, work: 20_000, within: 60_000, rests: 10_000 };

const inMediaFolder = (name) => typeof name === 'string' && name !== '' && name.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
const pathOf = (name) => [MEDIA_FOLDER, ...name.split('/')].map(encodeURIComponent).join('/');

// What an answer holds, or null where that is more than an original's bytes, of which no more is read.
async function bytesOf(answer) {
  const length = Number(answer.headers.get('content-length') ?? 0);
  if (length <= MOST_BYTES) {
    // Each piece is copied in its place and let go of at once: Node would keep them, a library's pictures one
    // after another, until they took the room the next picture needs to be opened in.
    let bytes = Buffer.allocUnsafeSlow(length || 1024 * 1024);
    let size = 0;
    for await (const piece of answer.body) {
      if (size + piece.length > MOST_BYTES) return null;
      if (size + piece.length > bytes.length) {
        const larger = Buffer.allocUnsafeSlow(Math.min(MOST_BYTES, Math.max(2 * bytes.length, size + piece.length)));
        bytes.copy(larger, 0, 0, size);
        bytes.buffer.transfer(0);
        bytes = larger;
      }
      bytes.set(piece, size);
      size += piece.length;
      if (piece.byteLength === piece.buffer.byteLength) piece.buffer.transfer(0);
    }
    return size === bytes.length ? bytes : bytes.subarray(0, size);
  }
  await answer.body.cancel();
  return null;
}

// `folder`: where pictures are kept, which can be lost at any time. `token`: can read the source.
// `limits`: LIMITS by default.
export function thumbnails({ forgejo, repository, token, folder, get = fetch, limits = {} }) {
  const making = apart(new URL('./small-picture.js', import.meta.url), { ...LIMITS, ...limits, alone: true, gives: true });
  let turn = Promise.resolve();
  const repo = `${forgejo}/api/v1/repos/${repository}`;
  const headers = { authorization: `token ${token}` };

  // That a picture takes too much to open, kept by the release that found it so, whose limits it is by.
  const tooLargeFile = (version) => join(folder, `${version}.too-large`);
  const isTooLarge = (version) => {
    try {
      return readFileSync(tooLargeFile(version), 'utf8') === coreVersion();
    } catch {
      return false;
    }
  };

  const readKept = (version) => {
    for (const [extension, type] of [['webp', 'image/webp'], ['svg', 'image/svg+xml']]) {
      try {
        return { status: 200, type, version, bytes: readFileSync(join(folder, `${version}.${extension}`)) };
      } catch { /* Not this one. */ }
    }
    return isTooLarge(version) ? { status: 413 } : null;
  };

  const keep = (version, extension, bytes) => {
    mkdirSync(folder, { recursive: true });
    const named = join(folder, `${version}.${extension}`);
    writeFileSync(`${named}.part`, bytes);
    renameSync(`${named}.part`, named);
  };

  // The versions whose process the system has ended once, which it may do for what the service itself holds.
  const endedOnce = new Set();

  // The small picture, or that the file takes too much to open, `uncertain` where the system has ended its
  // process and had not before. One that ran out of time by the clock may do better when the server has less
  // to do, and is told of as a fault.
  const smallPicture = async (version, bytes) => {
    try {
      const made = await making.call('smallPicture', bytes);
      endedOnce.delete(version);
      return made;
    } catch (error) {
      if (!(error instanceof TookTooMuch) || error.by === 'clock') throw error;
      const uncertain = error.by === 'system' && !endedOnce.has(version);
      if (uncertain) endedOnce.add(version);
      return { tooLarge: true, uncertain };
    }
  };

  const make = async (name, version) => {
    const kept = readKept(version);
    if (kept !== null) return kept;
    const asked = await get(`${repo}/media/${pathOf(name)}?ref=main`, { headers });
    if (!asked.ok) return { status: asked.status === 404 ? 404 : 502 };
    const bytes = await bytesOf(asked);
    if (bytes === null) return { status: 413 };
    const kind = kindOf(bytes);
    // An SVG is small, and shows only as an image, where nothing in it runs.
    if (kind === 'svg') {
      keep(version, 'svg', bytes);
      return { status: 200, type: 'image/svg+xml', version, bytes };
    }
    if (!TAKEN.has(kind)) return { status: 415 };
    const { picture, tooLarge = false, uncertain = false } = await smallPicture(version, bytes);
    if (tooLarge) {
      if (!uncertain) keep(version, 'too-large', coreVersion());
      return { status: 413 };
    }
    if (picture === undefined) return { status: 415 };
    keep(version, 'webp', picture);
    return { status: 200, type: 'image/webp', version, bytes: picture };
  };

  return {
    // The picture of the original `name` below the media folder: { status: 200, type, version,
    // bytes }, or { status } for why there is none, 413 for one too large to show. One is made at a
    // time, since each can take an original's whole size and more in memory.
    async of(name) {
      if (!inMediaFolder(name)) return { status: 400 };
      const about = await get(`${repo}/contents/${pathOf(name)}?ref=main`, { headers });
      if (!about.ok) return { status: about.status === 404 ? 404 : 502 };
      const { sha, type } = await about.json();
      if (type !== 'file' || !/^[0-9a-f]+$/.test(sha ?? '')) return { status: 404 };
      const kept = readKept(sha);
      if (kept !== null) return kept;
      const made = turn.then(() => make(name, sha));
      turn = made.catch(() => {});
      return made;
    },

    // Forgets every picture, as after a purge (ADR 0078), which may have taken an original one is
    // of; each is made again as it is next asked for.
    forget() {
      let names = [];
      try {
        names = readdirSync(folder);
      } catch {
        return;
      }
      for (const name of names) rmSync(join(folder, name), { recursive: true, force: true });
    },
  };
}
