// Small pictures of originals, for what an editor chooses among (ADR 0055): an original can be
// 30 MB, and a library shows many at once. An original is private, so a picture goes only to
// whoever the service has asked Forgejo about, and is kept by the version of the file it is of. How much
// memory a file takes to open its size does not say, so each is made in a process of its own (src/apart),
// and one that takes too much is said to be too large, which is kept too.
//
// A page of the library asks for all it shows at once, so nothing is held for each: what Forgejo says of a
// file is asked for a few at a time, one original at a time is fetched and made a picture of, and a picture is
// read from the disk no faster than the browser takes it. The rest wait their turn.

import { createReadStream, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

// How many files Forgejo is asked about at once, since it holds the whole of one that is not in Git LFS, up to
// 10 MB, more than once as it answers.
const ASKED_AT_ONCE = 4;
// What Forgejo says of a file is far less than this, in characters, before the file itself.
const MOST_ABOUT = 100_000;

const inMediaFolder = (name) => typeof name === 'string' && name !== '' && name.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
const pathOf = (name) => [MEDIA_FOLDER, ...name.split('/')].map(encodeURIComponent).join('/');

// What `contents` answers of a file, as far as the file itself, which stands in it where it is not in Git LFS,
// and is not read; or null of a folder, or of what is none. A quote within a name is written with a backslash
// before it, so nothing but the file is found by its own.
async function aboutOf(answer) {
  const decoder = new TextDecoder();
  let text = '';
  for await (const piece of answer.body) {
    text += decoder.decode(piece, { stream: true });
    const file = text.indexOf(',"content":');
    if (text.startsWith('[') || (file === -1 && text.length > MOST_ABOUT)) return null;
    if (file !== -1) return JSON.parse(`${text.slice(0, file)}}`);
  }
  return JSON.parse(text);
}

// Gives a function that runs each piece of work it is given, `most` at once, the rest in the order they came.
function fewAtOnce(most) {
  const waiting = [];
  let running = 0;
  const next = () => {
    if (running === most || waiting.length === 0) return;
    running += 1;
    waiting.shift()();
  };
  return (work) => new Promise((go) => {
    waiting.push(go);
    next();
  }).then(work).finally(() => {
    running -= 1;
    next();
  });
}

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
  const inTurn = fewAtOnce(1);
  const asking = fewAtOnce(ASKED_AT_ONCE);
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
        const file = join(folder, `${version}.${extension}`);
        const { size } = statSync(file);
        return { status: 200, type, version, size, read: () => createReadStream(file) };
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

  // What Forgejo says of the original `name`: { sha, type }, or { status } for why there is nothing to say.
  const aboutFile = async (name) => {
    const answer = await get(`${repo}/contents/${pathOf(name)}?ref=main`, { headers });
    if (answer.ok) return await aboutOf(answer) ?? { status: 404 };
    await answer.body?.cancel();
    return { status: answer.status === 404 ? 404 : 502 };
  };

  const make = async (name, version) => {
    const kept = readKept(version);
    if (kept !== null) return kept;
    const asked = await get(`${repo}/media/${pathOf(name)}?ref=main`, { headers });
    if (!asked.ok) {
      await asked.body?.cancel();
      return { status: asked.status === 404 ? 404 : 502 };
    }
    const bytes = await bytesOf(asked);
    if (bytes === null) return { status: 413 };
    const kind = kindOf(bytes);
    // An SVG shows only as an image, where nothing in it runs.
    if (kind === 'svg') {
      keep(version, 'svg', bytes);
      // Let go of at once, as in bytesOf().
      bytes.buffer.transfer(0);
      return readKept(version);
    }
    if (!TAKEN.has(kind)) return { status: 415 };
    const { picture, tooLarge = false, uncertain = false } = await smallPicture(version, bytes);
    if (tooLarge) {
      if (!uncertain) keep(version, 'too-large', coreVersion());
      return { status: 413 };
    }
    if (picture === undefined) return { status: 415 };
    keep(version, 'webp', picture);
    return readKept(version);
  };

  return {
    // The picture of the original `name` below the media folder: { status: 200, type, version, size, read() },
    // `read()` a stream of its bytes, or { status } for why there is none, 413 for one too large to show.
    async of(name) {
      if (!inMediaFolder(name)) return { status: 400 };
      const { status, sha, type } = await asking(() => aboutFile(name));
      if (status !== undefined) return { status };
      if (type !== 'file' || !/^[0-9a-f]+$/.test(sha ?? '')) return { status: 404 };
      return readKept(sha) ?? inTurn(() => make(name, sha));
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
