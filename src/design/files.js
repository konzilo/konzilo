// The files of a design (ADR 0100): the design's own and those it names, by their paths from it, and
// where a site keeps them, in its source repository and in its content folder alike.

import { createHash } from 'node:crypto';

import { readValue } from './css-value.js';

/** The name of a design's file, in a zip and in the source repository. */
export const DESIGN_FILE = 'design.json';
/** The folder of the source repository, and of the content folder, that holds the site's design. */
export const DESIGN_FOLDER = 'design';
/** The design's file there. */
export const DESIGN_PATH = `${DESIGN_FOLDER}/${DESIGN_FILE}`;

/**
 * What marks each save of a design in that folder, in the source repository alone: the commit the save
 * was made on, which no other save has. So the folder's history tells one design from the next whatever
 * part of it differs, an image of the site's settings too.
 */
export const SAVED_PATH = `${DESIGN_FOLDER}/saved.json`;

/** The images of a design's that become the site's own, by their names among its assets. */
export const SITE_IMAGES = Object.freeze(['logo', 'logo-dark', 'icon']);

/** The files the values of a design lead to, each once. */
export const picturesIn = (values) => [...new Set(Object.values(values).flatMap((value) => readValue(value).addresses))];

/** Every file a design names, by its path, each once: its images', its typefaces' and its values'. */
export function filesNamed({ values = {}, assets = {} }) {
  const { typefaces = [], ...images } = assets;
  return [...new Set([
    ...Object.values(images),
    ...typefaces.flatMap(({ upright, italic, license }) => [upright, ...(italic === undefined ? [] : [italic]), license]),
    ...picturesIn(values),
  ])];
}

/** The version Git gives a file, by its bytes. */
export const versionOf = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

/**
 * What tells a design as somebody saved it from every other, by which a build says which designs the site
 * has taken: the versions of its file and of each file it names, with the account that saved it, in one
 * hash, so that no name stands where it is kept.
 * @param {string} by The account.
 * @param {string | null} text The design's file, null for none, which is Konzilo's default design.
 * @param {Map<string, string>} versions The version of each file beside it, by its path from it.
 * @returns {string | null} null where it is no design, or lacks a file it names.
 */
export function savedMark(by, text, versions) {
  let named = [];
  try {
    if (text !== null) named = filesNamed(JSON.parse(text)).sort();
  } catch {
    return null;
  }
  if (!named.every((path) => versions.has(path))) return null;
  const files = text === null ? [] : [[DESIGN_FILE, versionOf(Buffer.from(text))], ...named.map((path) => [path, versions.get(path)])];
  return createHash('sha256').update(JSON.stringify([by, files])).digest('hex');
}

/** The text of a design's file, as Konzilo writes it. */
export const designText = (design) => `${JSON.stringify(design, null, 2)}\n`;

// How many lists and objects may stand inside one another in a design, itself among them: several times
// what a design tool writes, and far fewer than what ends a program that walks through them.
const MOST_DEEP = 50;
/** Whether what a design's file holds is nested deeper than any design is. */
export function isTooDeep(given) {
  const holding = (all) => all.filter((one) => one !== null && typeof one === 'object');
  let within = holding([given]);
  for (let deep = 1; deep <= MOST_DEEP && within.length > 0; deep += 1) within = holding(within.flatMap(Object.values));
  return within.length > 0;
}

const PARTS = ['$schema', 'konzilo', 'values', 'settings', 'assets', 'tool'];
/** A design with its parts in the order Konzilo writes them, without those it lacks. */
export const inOrder = (design) => Object.fromEntries(PARTS.filter((part) => design[part] !== undefined).map((part) => [part, design[part]]));

/** A design as a site keeps it: without the images, which are the site's settings'. */
export function keptDesign(design) {
  const assets = Object.fromEntries(Object.entries(design.assets ?? {}).filter(([name]) => !SITE_IMAGES.includes(name)));
  return inOrder({ ...design, assets: Object.keys(assets).length === 0 ? undefined : assets });
}

/**
 * The files a site keeps a design as.
 * @param {object} design A design in which checkedDesign() finds no fault.
 * @param {Map<string, Buffer>} files The files it names, by their paths from it.
 * @returns {Map<string, Buffer>} Each file by its path in the source repository.
 */
export function storedFiles(design, files) {
  const own = keptDesign(design);
  return new Map([
    [DESIGN_PATH, Buffer.from(designText(own))],
    ...filesNamed(own).map((path) => [`${DESIGN_FOLDER}/${path}`, files.get(path)]),
  ]);
}
