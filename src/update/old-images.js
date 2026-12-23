// The core's images a server lets go of (ADR 0013): a release's come to gigabytes, and one that takes
// each release by itself would fill its disk with them. Those of the releases in use and of the
// ones before them stay, since a bring-back needs them, and of one an unfinished update took; any
// other release's go, a failed one's among them, by the digests its Compose files name, and nothing
// else Docker holds: no other project's image, and never a prune. The digests are kept in the store,
// since a release's own files go at the next command (src/launcher/store.js), and an image Docker
// refuses to remove while a container uses it goes at a later update.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { writeWhole } from '../launcher/files.js';
import { coreOf, standingReleases, storedReleases } from '../launcher/store.js';
import { lastWords } from './refusals.js';
import { imagesIn, RELEASE_COMPOSE_FILES } from './release-images.js';

// An image's reference without its tag, as Docker lists it by its digest.
export const byDigest = (reference) => reference.replace(/:[^/@]+@/, '@');

// The file the images of the releases the store has held are noted in, by the release.
const notesOf = (store) => join(store, 'images.json');

// The core's images of each release the store holds, or has held while they were not all removed:
// a version to its images, each by its digest.
function knownImages(store) {
  let known = {};
  try {
    known = JSON.parse(readFileSync(notesOf(store), 'utf8'));
  } catch {
    // None noted yet.
  }
  for (const version of storedReleases(store)) {
    const files = RELEASE_COMPOSE_FILES.map((path) => join(coreOf(store, version), path)).filter((path) => existsSync(path));
    known[version] = imagesIn(files.map((path) => readFileSync(path, 'utf8'))).map(byDigest);
  }
  return known;
}

// Removes from Docker, as `docker`, dockerOf()'s, reaches it, the core's images of each release the
// store `store` knows that none of its sites needs, once an update has ended, however it did; `log`
// is told how many. Nothing that goes wrong here fails an update: it is said, and tried again after
// the next.
export function removeOldImages({ store, docker, log }) {
  try {
    const known = knownImages(store);
    writeWhole(notesOf(store), `${JSON.stringify(known)}\n`);
    // This process holds the release it took, which it is done with.
    const { staying } = standingReleases(store, { but: process.pid });
    const needed = new Set([...staying].flatMap((version) => known[version] ?? []));
    const held = new Set(docker.images());
    const old = [...new Set(Object.values(known).flat())].filter((reference) => !needed.has(reference) && held.has(reference));
    let removed = 0;
    for (const reference of old) {
      try {
        docker.removeImage(reference);
        held.delete(reference);
        removed += 1;
      } catch (error) {
        log(`the image ${reference}, of a release no longer needed, could not be removed, so it takes up room until a later update: ${lastWords(error)}`);
      }
    }
    if (removed > 0) log(`removed ${removed} ${removed === 1 ? 'image' : 'images'} of Konzilo's that no release in use here needs any more`);
    // A release whose files are gone, and its images too, is noted no longer.
    const stored = new Set(storedReleases(store));
    const left = Object.entries(known).filter(([version, images]) => stored.has(version) || images.some((reference) => held.has(reference)));
    writeWhole(notesOf(store), `${JSON.stringify(Object.fromEntries(left))}\n`);
  } catch (error) {
    log(`the images of earlier releases could not be removed, so they take up room until a later update: ${lastWords(error)}`);
  }
}
