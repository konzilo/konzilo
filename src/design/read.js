// A design from outside, a zip of a design's file and the files it names or the design's file alone,
// read and checked whole before anything of it is kept (ADR 0100). Every fault is a refusal by a name
// of the catalogues with its values (refusals.js), so that the command and the editor say the same.
//
// The files are told by what they are, not by their names: a site serves them from its own address,
// where a browser would run a page or a script that came as a licence or a picture.

import { extname } from 'node:path/posix';

import { kindOf } from '../format/originals.js';
import { quoted } from '../refusals.js';
import { checkDesign } from './check.js';
import { readValue } from './css-value.js';
import { broughtForward, DESIGN_STEPS, isNewer, namesRelease, runningRelease } from './steps.js';
import { isZip, MOST_UNPACKED, unzip, ZipRefusal } from './zip.js';

/** The name of a design's file, in a zip and in the source repository. */
export const DESIGN_FILE = 'design.json';

/** The images of a design's that become the site's own, by their names among its assets. */
export const SITE_IMAGES = Object.freeze(['logo', 'logo-dark', 'icon']);

const refusal = (name, values = {}) => ({ name, values });
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

class Refused extends Error {
  constructor(refusals) {
    super(refusals.map(({ name }) => name).join(', '));
    this.refusals = refusals;
  }
}
const refuse = (...given) => {
  throw new Refused([refusal(...given)]);
};

// The path of the design's file in a zip: the one nearest the top, since a zip may hold the design's
// folder rather than what is in it.
function designIn(names) {
  const found = names.filter((name) => name.split('/').at(-1) === DESIGN_FILE);
  if (found.length === 0) refuse('refusal.design-zip-none', { file: DESIGN_FILE });
  const depth = (name) => name.split('/').length;
  const least = Math.min(...found.map(depth));
  const nearest = found.filter((name) => depth(name) === least);
  if (nearest.length > 1) refuse('refusal.design-zip-several', { files: { and: nearest.map(quoted) } });
  return nearest[0];
}

// The design's file and the files that came with it, by their paths from it.
function opened(bytes) {
  if (!isZip(bytes)) {
    if (bytes.length > MOST_UNPACKED) refuse('refusal.design-shape');
    return { file: bytes, files: new Map() };
  }
  const all = unzip(bytes);
  const path = designIn([...all.keys()]);
  const folder = path.slice(0, -DESIGN_FILE.length);
  const beside = [...all].filter(([name]) => name !== path && name.startsWith(folder));
  return { file: all.get(path), files: new Map(beside.map(([name, held]) => [name.slice(folder.length), held])) };
}

// The JSON of a design's file. One that begins as a design does and then breaks is told the line.
function parsed(bytes) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return refuse('refusal.design-shape');
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    const line = Number(/\(line (\d+) column \d+\)/.exec(error.message)?.[1] ?? text.split('\n').length);
    return text.trimStart().startsWith('{') ? refuse('refusal.design-json', { line }) : refuse('refusal.design-shape');
  }
}

/** Every file a design names, by its path, each once: its images', its typefaces' and its values'. */
export function filesNamed({ values = {}, assets = {} }) {
  const { typefaces = [], ...images } = assets;
  return [...new Set([
    ...Object.values(images),
    ...typefaces.flatMap(({ upright, italic, license }) => [upright, ...(italic === undefined ? [] : [italic]), license]),
    ...picturesIn(values),
  ])];
}

// The files the values lead to.
const picturesIn = (values) => [...new Set(Object.values(values).flatMap((value) => readValue(value).addresses))];

// Why the site's settings would not take an image as `asset`, or null: by the check they make of an
// image an Admin chooses. `images`: the widths the site's description asks of one.
async function imageProblem(asset, bytes, images) {
  // Only where a design brings one, since the checks load the code that draws pictures.
  const { originalFacts } = await import('../intake/images.js');
  const { masterFor } = await import('../intake/hands.js');
  const facts = await originalFacts(bytes);
  return masterFor({ images: () => facts, site: { images } }, `/media/${asset}`, '', { icon: asset === 'icon', stem: asset }).reason ?? null;
}

const ENDINGS = { '.svg': 'svg', '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp' };

async function pictureProblem(path, bytes) {
  if (ENDINGS[extname(path)] === undefined || kindOf(bytes) !== ENDINGS[extname(path)]) return refusal('refusal.design-picture', { file: path });
  const why = await imageProblem('picture', bytes, null);
  return why === null ? null : refusal('refusal.design-image', { file: path, why });
}

// A WOFF2 says its own length, so that one cut short is told from one that is whole.
const isWoff2 = (bytes) => bytes.length > 48 && bytes.toString('latin1', 0, 4) === 'wOF2' && bytes.readUInt32BE(8) === bytes.length;

function isLicense(path, bytes) {
  if (!['', '.txt', '.md'].includes(extname(path).toLowerCase())) return false;
  try {
    return !new TextDecoder('utf-8', { fatal: true }).decode(bytes).includes('\0');
  } catch {
    return false;
  }
}

// The faults of the files a design names, each of which came with it.
async function fileRefusals({ values = {}, assets = {} }, files, images) {
  const found = [];
  for (const asset of SITE_IMAGES.filter((one) => assets[one] !== undefined)) {
    const why = await imageProblem(asset, files.get(assets[asset]), images);
    if (why !== null) found.push(refusal('refusal.design-image', { file: assets[asset], why }));
  }
  const { typefaces = [] } = assets;
  const fonts = new Set(typefaces.flatMap(({ upright, italic }) => [upright, ...(italic === undefined ? [] : [italic])]));
  for (const path of fonts) if (!isWoff2(files.get(path))) found.push(refusal('refusal.design-font', { file: path }));
  for (const path of new Set(typefaces.map(({ license }) => license))) if (!isLicense(path, files.get(path))) found.push(refusal('refusal.design-license', { file: path }));
  for (const path of picturesIn(values)) found.push(await pictureProblem(path, files.get(path)));
  return found.filter((one) => one !== null);
}

/**
 * A design, checked, as the release that runs reads it.
 * @param {Buffer} file The design's file.
 * @param {Map<string, Buffer>} files The files beside it, each by its path from it.
 * @param {{ runs?: string, steps?: object[], images?: object | null }} [options] The release that
 *   runs and the steps before it, as steps.js has them; and the widths the site's description asks of
 *   an image, `{ smallestWidth, displayWidth }`.
 * @returns {Promise<{ design: object, files: Map<string, Buffer> } | { refusals: { name: string, values: object }[] }>}
 *   The design and the files it names, or every fault there is.
 */
export async function checkedDesign(file, files, { runs = runningRelease(), steps = DESIGN_STEPS, images = null } = {}) {
  try {
    const given = parsed(file);
    if (namesRelease(given) && isNewer(given.konzilo, runs)) refuse('refusal.design-newer', { needs: given.konzilo, runs });
    const readable = namesRelease(given) && ['values', 'settings', 'assets'].every((part) => given[part] === undefined || isObject(given[part]));
    const design = readable ? broughtForward(given, { runs, steps }) : given;
    const faults = checkDesign(design, files.keys());
    // The files of a design whose own file has a fault are looked at as far as it names them.
    const broken = await fileRefusals(readable ? namedOnly(design, files) : {}, files, images);
    if (faults.length + broken.length > 0) return { refusals: [...faults, ...broken] };
    return { design, files: new Map(filesNamed(design).map((path) => [path, files.get(path)])) };
  } catch (error) {
    if (error instanceof Refused) return { refusals: error.refusals };
    throw error;
  }
}

// What of a design names a file that came with it, so that a file can be told faulty beside other
// faults of the design's.
function namedOnly({ values = {}, assets = {} }, files) {
  const came = (path) => typeof path === 'string' && files.has(path);
  return {
    values: Object.fromEntries(Object.entries(values).filter(([, value]) => typeof value === 'string' && readValue(value).addresses.every(came))),
    assets: {
      ...Object.fromEntries(SITE_IMAGES.filter((asset) => came(assets[asset])).map((asset) => [asset, assets[asset]])),
      typefaces: (Array.isArray(assets.typefaces) ? assets.typefaces : []).filter((one) => isObject(one) && came(one.upright) && came(one.license) && (one.italic === undefined || came(one.italic))),
    },
  };
}

/**
 * A design from outside: a zip of its file and the files it names, or its file alone.
 * @param {Buffer} bytes The zip or the file.
 * @param {object} [options] As checkedDesign() takes them.
 * @returns {ReturnType<typeof checkedDesign>}
 */
export async function readDesign(bytes, options) {
  let given;
  try {
    given = opened(bytes);
  } catch (error) {
    if (error instanceof ZipRefusal) return { refusals: [error.refusal] };
    if (error instanceof Refused) return { refusals: error.refusals };
    throw error;
  }
  return checkedDesign(given.file, given.files, options);
}
