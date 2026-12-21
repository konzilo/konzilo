// The images a release's Compose files name, and the check of their signatures before any of them
// runs on a server (ADR 0013).

import { coreImagesIn } from '../core-signatures.js';
import { UpdateRefusal } from './refusals.js';

// The release's Compose files, in the folder of the release's own, which name the core's images.
export const RELEASE_COMPOSE_FILES = Object.freeze(['compose/compose.yaml', 'compose/server.yaml']);

// The release the Compose file `text` is of, as its first line names it, or null.
export const releaseOf = (text) => /^# The Compose file of Konzilo (\S+)'s release/.exec(text)?.[1] ?? null;

// The core's images the release's Compose files `texts` name, each once.
export const imagesIn = (texts) => [...new Set(texts.filter((text) => text.trim()).flatMap((text) => coreImagesIn(text)))].sort();

// Checks the signatures of the images of the release whose Compose files are in `at`, and the
// lists of their contents, before any of them runs, `server` as serverOf() gives it, and says so
// with `what` said of it: its Compose files.
export async function checkedImages(server, at, { log, what }) {
  if (!at) throw new UpdateRefusal('no release of Konzilo is in use here: run it by Konzilo\'s command, konzilo, which takes the newest release of the major the site\'s files name');
  const files = server.composeFiles(at);
  const references = imagesIn(files);
  if (references.length === 0) throw new UpdateRefusal(`the release at ${at} names no image of the core's that a server pulls: a server runs a release of Konzilo, as Konzilo's command takes it`);
  log(`checking the signatures of the ${references.length} images of ${what}`);
  await server.verify(references, at);
  return files;
}

// Checks the signatures of the core's images of the release the site of `server`, as serverOf()
// gives it, runs, and the lists of their contents, before any of them runs: its Compose files.
export async function checkImages(server, { log = () => {} } = {}) {
  const files = server.composeFiles(server.core);
  return checkedImages(server, server.core, { log, what: releaseOf(files[0]) ? `Konzilo ${releaseOf(files[0])}` : 'the core' });
}
