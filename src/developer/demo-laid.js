// Which files of a developer's copy of a site's code are the demo content's, as whoever lays them in
// notes (demo-in-copy.js), and whether the site has content of its own instead. In a module by itself,
// since the program that readies the copy asks it at every start (compose/builder/site-copy.js).

import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const CONTENT_FOLDER = 'content';
const NOTE = 'demo-laid';

// The files of the demo content laid in the copy in the work folder `work`, by their paths in it; none
// where the site has content of its own.
export function demoIn(work) {
  try {
    return JSON.parse(readFileSync(join(work, NOTE), 'utf8'));
  } catch {
    return [];
  }
}

// Notes `files` as those.
export function noteDemo(work, files) {
  writeFileSync(join(work, `${NOTE}.new`), JSON.stringify([...files].sort()));
  renameSync(join(work, `${NOTE}.new`), join(work, NOTE));
}

// What the file at `path` holds, as one word, or null where none can be read there.
export function sumOf(path) {
  try {
    return createHash('sha256').update(readFileSync(path)).digest('hex');
  } catch {
    return null;
  }
}

// Whether the site's folder `site` has content of its own, a link to it among them, which leads out of
// the folder and nowhere in the image.
export function hasContent(site) {
  try {
    lstatSync(join(site, CONTENT_FOLDER));
    return true;
  } catch {
    return false;
  }
}
