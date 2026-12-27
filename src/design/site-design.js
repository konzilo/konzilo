// The design a site is drawn in (ADR 0100).

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { contentFolder } from '../astro/languages.js';
import { DESIGN_FOLDER, DESIGN_PATH, filesNamed } from './files.js';
import { DEFAULT_DESIGN, FILLED_IN, wholeDesign } from './whole.js';

const DEFAULT_FOLDER = new URL('./default/', import.meta.url);
const inDefault = (path) => fileURLToPath(new URL(path, DEFAULT_FOLDER));

/**
 * The design of the site at `root`, whole: the one in its content folder, which the intake checked
 * and put there, else Konzilo's default design.
 * @param {string | URL} root The site's own files.
 * @returns {{ values: object, settings: object, assets: object, files: object }} Every value and every
 *   setting there is, the assets the design is drawn with, each by its path from the design's file,
 *   and the file on disk each path the design names leads to, a value's picture among them.
 */
export function siteDesign(root) {
  const content = resolve(root instanceof URL || String(root).startsWith('file:') ? fileURLToPath(root) : root, contentFolder());
  const file = join(content, DESIGN_PATH);
  const own = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const design = wholeDesign(own ?? DEFAULT_DESIGN);
  const brought = new Set(own === null ? [] : filesNamed(own));
  const onDisk = (path) => (brought.has(path) ? join(content, DESIGN_FOLDER, path) : inDefault(path.startsWith(FILLED_IN) ? path.slice(FILLED_IN.length) : path));
  return { ...design, files: Object.fromEntries(filesNamed(design).map((path) => [path, onDisk(path)])) };
}
