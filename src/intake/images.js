// The seam the intake reaches images through. The function itself stays free of input
// and output: it asks `images(path)` what an original is, and gets its facts and its
// master. This module makes that from the originals, with sharp at the version Astro
// takes and SVGO, before the function runs: a master already in the content folder is
// used as it is, since the same original always gives the same bytes.

import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { optimize } from 'svgo';
import { DOCUMENT_LIBRARY_FOLDER } from '../format/documents.js';
import { atOnce } from '../processors.js';
import { hashDigits, IMAGE_LIBRARY_FOLDER } from '../format/masters.js';
import { isLosslessWebp, kindOf, LONGEST_SIDE, MOST_BYTES } from '../format/originals.js';
import { asText, inFolder, namedEntries } from './document-originals.js';
import { svgProblem, svgSize } from './svg.js';
import { say } from './words.js';

const QUALITY = 90;
// The longest side of the picture a raster is looked at by, in pixels.
const GLANCE = 64;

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
  return Buffer.from(optimize(text, { multipass: true }).data);
}

async function rasterFacts(bytes, hash, existing) {
  let meta;
  try {
    meta = await sharp(bytes).metadata();
  } catch {
    return { reason: say('refusal.image-kind', { kind: say('about.this-file') }) };
  }
  if ((meta.pages ?? 1) > 1) return { reason: say('refusal.image-moving') };
  const master = existing ?? await rasterMaster(bytes);
  const { width, height } = await sharp(master).metadata();
  return { hash, extension: 'webp', width, height, contents: master };
}

// An SVG the optimiser cannot get through, such as one whose style nests its selectors past
// what its parsers' call stacks hold, is refused, so that one file never stops the intake.
function svgFacts(bytes, hash, existing) {
  const problem = svgProblem(bytes);
  if (problem) return { reason: problem };
  const { width, height } = svgSize(bytes.toString('utf8'));
  let contents = existing;
  if (!contents) {
    try {
      contents = svgMaster(bytes.toString('utf8'));
    } catch {
      return { reason: say('refusal.svg', { what: { name: 'about.svg-unoptimisable', values: {} } }) };
    }
  }
  return { hash, extension: 'svg', svg: true, width, height, contents };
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

// What one original is: { hash, extension, width, height, svg, contents }, the width
// measured as the master's, or { reason }. `existing`, the master already made of this
// hash, if any.
export async function originalFacts(bytes, existing = null) {
  const reason = kindProblem(bytes);
  if (reason !== null) return { reason };
  return kindOf(bytes) === 'svg' ? svgFacts(bytes, hashOf(bytes), existing) : rasterFacts(bytes, hashOf(bytes), existing);
}

// How many pixels a raster has, as its own first bytes say, or null where they cannot be read.
export async function pixelsOf(bytes) {
  try {
    const { width, height } = await sharp(bytes, { limitInputPixels: false }).metadata();
    return width * height;
  } catch {
    return null;
  }
}

// What originalFacts() says of a raster but its master, `contents`, for whoever asks only whether the
// site can use it: it is read to its end but drawn at a fraction of its size, which takes less memory
// than a master does. One that cannot be read to its end is no image.
export async function rasterLook(bytes) {
  const reason = kindProblem(bytes);
  if (reason !== null) return { reason };
  let meta;
  try {
    meta = await sharp(bytes).metadata();
    if ((meta.pages ?? 1) > 1) return { reason: say('refusal.image-moving') };
    await sharp(bytes).resize({ width: GLANCE, height: GLANCE, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').raw().toBuffer();
  } catch {
    return { reason: say('refusal.image-kind', { kind: say('about.this-file') }) };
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

// What one master holds while it is made: its original, up to 30 MB, the master, and sharp's work
// on it.
const MASTER_BYTES = 128 * 1024 * 1024;

// What the program that makes them holds beside them: the live preview, the smaller of the two that
// make a site's, held 465 MiB at rest on a server of two processors and 662 on one of four, with a
// thousand articles (ADR 0005), and is given a third more than the larger. In its 1.5 GB that makes
// five masters at most, and in the builder's 3 GB seventeen.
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
// master already there that is not whole is then made again, and told of, to be put in its place;
// where nobody is told, it is used as it is, and a run that cannot read it stops.
export async function imagesFrom(originals, masters = new Map(), { atOnce = 1, made = null } = {}) {
  const read = (contents) => (typeof contents === 'function' ? contents() : Buffer.from(contents));
  const byHash = new Map();
  for (const [name, contents] of masters) {
    const hash = /-([0-9a-f]{10})\.(?:webp|svg)$/.exec(name)?.[1];
    if (hash) byHash.set(hash, contents);
  }
  const facts = new Map();
  let next = 0;
  const work = async () => {
    while (next < originals.length) {
      const { path, contents } = originals[next];
      next += 1;
      const bytes = read(contents);
      const existing = byHash.get(hashDigits(createHash('sha256').update(bytes).digest('hex')));
      const there = existing === undefined ? null : read(existing);
      const taken = there !== null && (made === null || isWholeMaster(there)) ? there : null;
      const fact = await originalFacts(bytes, taken);
      facts.set(path, fact);
      if (made !== null && taken === null && fact.contents && !(there && fact.contents.equals(there))) await made({ path, hash: fact.hash, extension: fact.extension, contents: fact.contents });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(atOnce, originals.length)) }, work));
  return (path) => facts.get(path) ?? null;
}
