// The design a site is drawn in (ADR 0100).

import { fileURLToPath } from 'node:url';

import { DEFAULT_DESIGN, wholeDesign } from './whole.js';

const DEFAULT_FOLDER = new URL('./default/', import.meta.url);

// Every path a design names an asset by.
const pathsOf = ({ typefaces, ...images }) => [...Object.values(images), ...typefaces.flatMap(({ upright, italic, license }) => [upright, italic, license])].filter((path) => path !== undefined);

/**
 * The design of the site at `root`, whole: Konzilo's default design.
 * @param {string | URL} root The site's own files.
 * @returns {{ values: object, settings: object, assets: object, files: object }} Every value and every
 *   setting there is, the assets the design is drawn with, each by its path from the design's file,
 *   and the file on disk each such path leads to.
 */
export function siteDesign(root) {
  const design = wholeDesign(DEFAULT_DESIGN);
  return { ...design, files: Object.fromEntries(pathsOf(design.assets).map((path) => [path, fileURLToPath(new URL(path, DEFAULT_FOLDER))])) };
}
