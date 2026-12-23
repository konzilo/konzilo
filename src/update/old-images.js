// The core's images a server lets go of (ADR 0013): a release's come to gigabytes, and one that takes
// each release by itself would fill its disk with them. Those of the releases in use and of the
// ones before them stay, since a bring-back needs them, and of one an unfinished update took; every
// other image of the core's goes, by the names the releases' Compose files have for them, a failed
// release's among them, and those of releases this server ran before it began to, whose files are gone.
// Nothing else Docker holds does: no other project's image, and never a prune. An image Docker
// refuses to remove while a container uses it, as another account's site may, goes at a later update.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { coreOf, standingReleases, storedReleases } from '../launcher/store.js';
import { lastWords } from './refusals.js';
import { imagesIn, RELEASE_COMPOSE_FILES } from './release-images.js';

// An image's reference without its tag, as Docker lists it by its digest; and its name alone.
export const byDigest = (reference) => reference.replace(/:[^/@]+@/, '@');
const nameOf = (reference) => byDigest(reference).split('@')[0];

// The core's images of the release `version` in the store `store`, none where its files are gone.
const imagesOf = (store, version) => imagesIn(RELEASE_COMPOSE_FILES.map((path) => join(coreOf(store, version), path)).filter((path) => existsSync(path)).map((path) => readFileSync(path, 'utf8'))).map(byDigest);

// Removes from Docker, as `docker`, dockerOf()'s, reaches it, each image of the core's that none of the
// sites of the store `store` needs, once an update has gone through, failed its trial or been brought
// back; `log` is told how many. Nothing that goes wrong here fails an update: it is said, and tried
// again after the next.
export function removeOldImages({ store, docker, log }) {
  try {
    // This process holds the release it took, which it is done with. What runs outside a site's
    // folder, as the install line's first command does, needs a release's files and none of its images.
    const { staying } = standingReleases(store, { but: process.pid, outside: false });
    const needed = new Set([...staying].flatMap((version) => imagesOf(store, version)));
    const names = new Set(storedReleases(store).flatMap((version) => imagesOf(store, version)).map(nameOf));
    let removed = 0;
    for (const reference of new Set(docker.images())) {
      if (!names.has(nameOf(reference)) || needed.has(reference)) continue;
      try {
        docker.removeImage(reference);
        removed += 1;
      } catch (error) {
        log(`the image ${reference}, of a release no longer needed, could not be removed, so it takes up room until a later update: ${lastWords(error)}`);
      }
    }
    if (removed > 0) log(`removed ${removed} ${removed === 1 ? 'image' : 'images'} of Konzilo's that no release in use here needs any more`);
  } catch (error) {
    log(`the images of earlier releases could not be removed, so they take up room until a later update: ${lastWords(error)}`);
  }
}
