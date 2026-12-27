// The seam the intake reaches images through. The function itself stays free of input
// and output: it asks `images(path)` what an original is, and gets its facts and its
// master. This module makes that from the originals, with sharp at the version Astro
// takes and SVGO, before the function runs: a master already in the content folder is
// used as it is, since the same original always gives the same bytes.
//
// An original comes from whoever may write to the source, and may be cut short, may open to more than
// there is room for, or may take the optimiser minutes, so each new master is made in a process of its own
// (src/apart), within limits, and whatever goes wrong with one refuses that original alone.

import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { optimize } from 'svgo';
import { apart, TookTooMuch, WorkFailed } from '../apart/index.js';
import { SHARING_SIZE } from '../format/article-parts.js';
import { DOCUMENT_LIBRARY_FOLDER } from '../format/documents.js';
import { drawSvg } from '../format/draw-svg.js';
import { MOST_PIXELS, pixelsOf } from '../format/pixels.js';
import { atOnce } from '../processors.js';
import { hashDigits, IMAGE_LIBRARY_FOLDER } from '../format/masters.js';
import { isLosslessWebp, kindOf, LONGEST_SIDE, MOST_BYTES } from '../format/originals.js';
import { asText, inFolder, namedEntries } from './document-originals.js';
import { svgFacts } from './svg.js';
import { withoutPhotographs } from './svg-photographs.js';
import { say } from './words.js';

export { pixelsOf };

const QUALITY = 90;
// The longest side of the picture a raster is looked at by, in pixels.
const GLANCE = 64;
// How far into a drawing its first tag has to end for the site's build to measure it, in bytes, as Astro
// does, and that tag, as Astro and the site's image service know one.
const FIRST_TAG_WITHIN = 1000;
const FIRST_TAG = /<svg\s([^>"']|"[^"]*"|'[^']*')*>/;

// The master of a still raster: a WebP at quality 90, its longest side at most 2520
// pixels, scaled down only, upright, in sRGB by the original's own profile, and without
// any metadata, which sharp drops unless told otherwise. An original that is a lossless WebP,
// as an editor's upload with *Lossless compression* is, gets a lossless master.
export function rasterMaster(bytes) {
  return sharp(bytes)
    .rotate()
    .resize({ width: LONGEST_SIDE, height: LONGEST_SIDE, fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb')
    .webp(isLosslessWebp(bytes) ? { lossless: true } : { quality: QUALITY })
    .toBuffer();
}

// The master of an SVG, which has passed the check: optimised, with the same bytes each time.
export function svgMaster(text) {
  const drawing = withoutPhotographs(text);
  return Buffer.from(drawing.whole(optimize(drawing.text, { multipass: true }).data));
}

const svgRefusal = (name) => ({ reason: say('refusal.svg', { what: { name: `about.svg-${name}`, values: {} } }) });
const broken = () => ({ reason: say('refusal.image-broken') });
const tooMany = (pixels) => ({ reason: say('refusal.image-pixels', { pixels: { number: Math.ceil(pixels / 1_000_000) }, most: { number: Math.floor(MOST_PIXELS / 1_000_000) } }) });

// What sharp says of a raster that is an image it can open, or why it is none.
async function opened(bytes) {
  try {
    const meta = await sharp(bytes).metadata();
    return (meta.pages ?? 1) > 1 ? { reason: say('refusal.image-moving') } : { meta };
  } catch {
    const pixels = await pixelsOf(bytes);
    return pixels > MOST_PIXELS ? tooMany(pixels) : broken();
  }
}

// What a master already made of a raster says of it, or null for one that cannot be read.
async function rasterMade(master, hash) {
  try {
    const { width, height } = await sharp(master).metadata();
    return { hash, extension: 'webp', width, height, contents: master };
  } catch {
    return null;
  }
}

async function rasterFacts(bytes, hash) {
  const { reason } = await opened(bytes);
  if (reason) return { reason };
  try {
    return await rasterMade(await rasterMaster(bytes), hash) ?? broken();
  } catch {
    return broken();
  }
}

// What a master already made of a drawing says of it. The check is made anew each time, so that what a
// release has come to refuse goes.
function svgMade(bytes, hash, master) {
  const { reason, width, height } = svgFacts(bytes);
  return reason ? { reason } : { hash, extension: 'svg', svg: true, width, height, contents: master };
}

// An SVG the optimiser cannot get through, such as one whose style nests its selectors past what its
// parsers' call stacks hold, is refused, and so is one the site could not be built with: whose size Astro
// cannot read, or that sharp cannot draw as it draws a sharing image.
async function drawingFacts(bytes, hash) {
  const { reason } = svgFacts(bytes);
  if (reason) return { reason };
  let master;
  try {
    master = svgMaster(bytes.toString('utf8'));
  } catch {
    return svgRefusal('unoptimisable');
  }
  if (!FIRST_TAG.test(master.toString('utf8', 0, FIRST_TAG_WITHIN))) return svgRefusal('first-tag');
  try {
    await drawSvg(master, SHARING_SIZE);
  } catch {
    return svgRefusal('undrawable');
  }
  return svgMade(bytes, hash, master);
}

// Why an original is no image of the site's by its size and its first bytes, or null.
function kindProblem(bytes) {
  if (bytes.length > MOST_BYTES) return say('refusal.image-large');
  const kind = kindOf(bytes);
  if (['GIF', 'HEIC', 'TIFF', 'BMP'].includes(kind)) return say('refusal.image-kind', { kind: say('about.image-format', { format: kind }) });
  if (kind === 'pointer') return say('refusal.image-pointer');
  return kind === 'unknown' ? say('refusal.image-kind', { kind: say('about.this-file') }) : null;
}

const hashOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

// What a master already made of the original says of it, as originalFacts() gives it, or null for one that
// cannot be read. It costs next to nothing, whatever the original is.
const factsMade = (bytes, hash, master) => (kindOf(bytes) === 'svg' ? svgMade(bytes, hash, master) : rasterMade(master, hash));

// What one original is: { hash, extension, width, height, svg, contents }, the width
// measured as the master's, or { reason }. `existing`, the master already made of this
// hash, if any.
export async function originalFacts(bytes, existing = null) {
  const reason = kindProblem(bytes);
  if (reason !== null) return { reason };
  const hash = hashOf(bytes);
  const made = existing === null ? null : await factsMade(bytes, hash, existing);
  return made ?? (kindOf(bytes) === 'svg' ? drawingFacts(bytes, hash) : rasterFacts(bytes, hash));
}

// What originalFacts() says of a raster but its master, `contents`, for whoever asks only whether the
// site can use it: it is read to its end but drawn at a fraction of its size, which takes less memory
// than a master does. One that cannot be read to its end is not whole.
export async function rasterLook(bytes) {
  const reason = kindProblem(bytes);
  if (reason !== null) return { reason };
  const { meta, reason: refused } = await opened(bytes);
  if (refused) return { reason: refused };
  try {
    await sharp(bytes).resize({ width: GLANCE, height: GLANCE, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').raw().toBuffer();
  } catch {
    return broken();
  }
  const { width, height } = meta.autoOrient;
  const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));
  return { hash: hashOf(bytes), extension: 'webp', width: Math.round(width * scale), height: Math.round(height * scale) };
}

// The originals some source file names, of a whole media folder: only those are read, since the
// image library (ADR 0055) holds many that no post uses, and a master of each at every build would
// take as long as a site can wait. It looks for a name in the text, with no escapes, whatever
// form the text gives it in, so a name found by chance costs a read and nothing else. A document's
// cover is named by its entry in the document library, which counts only where another file names
// the entry by its ID, as a post that names the document does (namedEntries()).
export function namedOriginals(originals, files) {
  const named = files
    .filter(({ path }) => !inFolder(path, IMAGE_LIBRARY_FOLDER) && !inFolder(path, DOCUMENT_LIBRARY_FOLDER))
    .map(asText)
    .join('\n');
  const covers = namedEntries(files).map(asText);
  const text = [named, ...covers].join('\n').replaceAll('\\', '');
  return originals.filter(({ path }) => {
    const name = path.slice(path.indexOf('/') + 1);
    return text.includes(name) || text.includes(encodeURI(name));
  });
}

// What a process that makes masters may take of one original (src/apart): the most memory, in MB, which lets
// a photograph of 100 megapixels through whatever kind it is, beside the live preview in its 1.5 GB, whose
// container is the smaller of the two that make masters; the most of the processors' time, in ms, so that a
// busy server refuses nothing; and how long by the clock, for one that does nothing.
const LIMITS = { memory: 640, heap: 512, work: 60_000, within: 300_000 };

// What one master holds while it is made: its original, up to 30 MB, the master, sharp's work on it,
// and the process it is made in.
const MASTER_BYTES = 160 * 1024 * 1024;

// What the program that makes them holds beside them: the live preview, the smaller of the two that
// make a site's, held 465 MiB at rest on a server of two processors and 662 on one of four, with a
// thousand articles (ADR 0005), and is given a third more than the larger. In its 1.5 GB that makes
// four masters at most, and in the builder's 3 GB thirteen. Where they take more all the same, the system
// ends one of their processes, and that master is made again (imagesFrom()).
const PROGRAM_BYTES = 896 * 1024 * 1024;

// How many masters a program makes at once: one for each processor its container has, as many as
// its memory holds beside the program itself (ADR 0005), so that a larger server makes a site's
// masters sooner.
// `given`: { processors, memory }, as src/processors.js reads them by default.
export const mastersAtOnce = (given) => atOnce({ own: PROGRAM_BYTES, each: MASTER_BYTES }, given);

// Whether a master's bytes are all there, by the size a WebP says it has and the end of an SVG: not
// so of one a server had begun to write, under its own name, as it lost its power.
export function isWholeMaster(bytes) {
  const kind = kindOf(bytes);
  if (kind === 'webp') return bytes.length >= 12 && bytes.readUInt32LE(4) + 8 <= bytes.length;
  return kind === 'svg' && /(?:<\/svg>|^<svg[^>]*\/>)\s*$/.test(bytes.toString('utf8'));
}

// The seam for a set of originals, each { path, contents }: a function of a path below
// `media/`. `masters`, the content folder's, name to its bytes, so that a master already
// there is left alone, by the hash its name holds. Either's contents may be a function
// that reads them, so that a site's originals are in memory `atOnce` at a time, one by default,
// as they can be 30 MB each, and a master only when its original is at hand. Several at once
// make a site's masters in a fraction of the time, since sharp encodes each WebP on one thread.
// `made`, where it is given, is told of each master made here as it is made, { path, hash,
// extension, contents }, `path` its original's, and waited for before another original is read, so
// that a program that may be stopped on the way can keep what it has made (the live preview's). A
// master already there that is not whole is made again, to be put in its place.
//
// An original that cannot be read, or that takes more than there is for one, is refused, and no other. Where
// the system ended its process, as where several at once took all the memory there is, it is tried again
// once the others are done. `heavy`, where it is given, keeps which took too much (heavy-originals.js), so
// that they are not tried again at every run. `limits`: LIMITS by default. `warn` is told of an original
// refused for what nobody foresaw.
export async function imagesFrom(originals, masters = new Map(), { atOnce = 1, made = null, heavy = null, limits = {}, warn = console.error } = {}) {
  const read = (contents) => (typeof contents === 'function' ? contents() : Buffer.from(contents));
  const byHash = new Map();
  for (const [name, contents] of masters) {
    const hash = /-([0-9a-f]{10})\.(?:webp|svg)$/.exec(name)?.[1];
    if (hash) byHash.set(hash, contents);
  }
  const wholeMaster = (hash) => {
    try {
      const master = read(byHash.get(hashDigits(hash)) ?? '');
      return isWholeMaster(master) ? master : null;
    } catch {
      return null;
    }
  };

  // What one original is, its master made by `making` where there is none, or null where the system ended the
  // process and `last` does not say that no other is at work.
  const factOf = async ({ path, contents }, making, last) => {
    let bytes;
    try {
      bytes = read(contents);
    } catch (error) {
      warn(`The original ${path} could not be read, and is refused: ${error.message}`);
      return broken();
    }
    const reason = kindProblem(bytes);
    if (reason !== null) return { reason };
    const hash = hashOf(bytes);
    const there = wholeMaster(hash);
    const kept = there === null ? null : await factsMade(bytes, hash, there);
    if (kept !== null) return kept;
    const known = heavy?.reasonOf(hash) ?? null;
    if (known !== null) return { reason: known };
    try {
      const fact = await making.call('originalFacts', bytes);
      if (made !== null && fact.contents) await made({ path, hash, extension: fact.extension, contents: fact.contents });
      return fact;
    } catch (error) {
      if (error instanceof WorkFailed) {
        warn(`The original ${path} could not be made a master of, and is refused: ${error.message}`);
        return broken();
      }
      if (!(error instanceof TookTooMuch)) throw error;
      if (error.by === 'system' && !last) return null;
      const why = say(kindOf(bytes) === 'svg' ? 'refusal.svg-heavy' : 'refusal.image-heavy');
      if (error.by === 'memory' || error.by === 'work') heavy?.note(hash, why);
      return { reason: why };
    }
  };

  const facts = new Map();
  const again = [];
  // Goes through the originals that `queue` gives, in one process, started at the first that needs it.
  const work = async (queue, last) => {
    const making = apart(import.meta.url, { ...LIMITS, ...limits, rests: Infinity });
    try {
      for (let original = queue.shift(); original !== undefined; original = queue.shift()) {
        const fact = await factOf(original, making, last);
        if (fact === null) again.push(original);
        else facts.set(original.path, fact);
      }
    } catch (error) {
      // The run has failed, and nobody waits for the rest.
      queue.length = 0;
      throw error;
    } finally {
      await making.end();
    }
  };
  const queue = [...originals];
  await Promise.all(Array.from({ length: Math.max(1, Math.min(atOnce, originals.length)) }, () => work(queue, false)));
  await work(again, true);
  heavy?.settle();
  return (path) => facts.get(path) ?? null;
}
