// The releases of a raise (raise/lib/plan.js): the release before, fetched and checked before anything
// of the checkout's is made, by whoever starts the raise, and handed to the test that makes it; and,
// for a release address on the loopback, that release, or the one this checkout made where the raise
// is within its own major, which alone is listed until the raise publishes the next, and what this
// checkout made, the release raised to and the one that does not come up, as server/lib/release.js
// makes them.

import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { VERSIONS } from '../../server/lib/candidate.js';
import { releaseAddress } from '../../tests/lib/launcher-releases.js';
import { raiseOf } from './plan.js';
import { LINE, listedAgain, takeRelease, unpackRelease, wantedImages } from './release-before.js';

// Plans the raise by the releases that are out, and fetches the release before into `folder`, checked
// against the public key of the checkout `core`: { raise, listed, before }, `raise` as raiseOf() gives
// it, `listed` the folder that holds the release's files as an address serves them, and `before` the
// release unpacked, as unpackRelease() gives it; both null `within` the checkout's own major, whose
// release before it makes itself.
export async function takenBefore({ within = false, core, folder, say }) {
  if (within) return { raise: raiseOf({ versions: VERSIONS, listed: [], within }), listed: null, before: null };
  const out = await listedAgain({ say });
  const raise = raiseOf({ versions: VERSIONS, listed: out.map(({ version }) => version) });
  say(`taking Konzilo ${raise.from}, the release before, from its release address`);
  const listed = join(folder, 'listed');
  await takeRelease({ release: out.find(({ version }) => version === raise.from), listed, say });
  return { raise, listed, before: unpackRelease({ version: raise.from, listed, into: folder, key: readFileSync(join(core, 'compose/image-signing-key.pub'), 'utf8') }) };
}

// Hands what takenBefore() gave, `taken`, to a test in another process, by a file in `folder`: its path,
// which handedBefore() reads.
export function handBefore(taken, folder) {
  const file = join(folder, 'before.json');
  writeFileSync(file, `${JSON.stringify(taken, null, 2)}\n`);
  return file;
}
export const handedBefore = (file) => JSON.parse(readFileSync(file, 'utf8'));

// The releases of the raise that takenBefore() gave as `taken`, laid out in the folder `work`, `made`
// what makeReleases() made for it, and `core` the checkout: { open(), before, images, keys }. `open()`
// opens a release address, as releaseAddress() gives it, one for each site raised, the release before
// alone published at it; `before` that release unpacked, as unpackRelease() gives it; `images` the
// image each release gives each service, { before, to }, as wantedImages() reads them; and `keys` the
// public keys' files, { before, to }, the core's maintainers' for a release fetched, and the one that
// checks what this checkout made.
export function releasesOf({ taken: { raise, listed: fetched, before: unpacked }, made, core, work }) {
  const listed = join(work, 'listed');
  mkdirSync(listed);
  const keys = { before: fetched ? join(core, 'compose/image-signing-key.pub') : made.publicKey, to: made.publicKey };
  const tag = `v${raise.from}`;
  if (fetched) symlinkSync(join(fetched, tag), join(listed, tag));
  else {
    mkdirSync(join(listed, tag));
    for (const name of readdirSync(join(made.releases, tag))) copyFileSync(join(made.releases, tag, name), join(listed, tag, name));
    for (const name of [LINE, `${LINE}.sigstore.json`]) copyFileSync(join(dirname(made.releases), `images-${raise.from}`, name), join(listed, tag, name));
  }
  const before = unpacked ?? unpackRelease({ version: raise.from, listed, into: work, key: readFileSync(keys.before, 'utf8') });
  // The key the line holds, by which install() (server/lib/prepare.js) finds it to put another in its place.
  copyFileSync(join(core, 'compose/image-signing-key.pub'), join(before.line, 'compose/image-signing-key.pub'));
  for (const version of [raise.to.version, raise.broken]) if (made.made[version]) symlinkSync(join(made.releases, `v${version}`), join(listed, `v${version}`));
  const compose = join(work, 'to');
  mkdirSync(compose);
  const done = spawnSync('tar', ['-x', '-z', '-f', join(listed, `v${raise.to.version}`, `konzilo-compose-${raise.to.version}.tgz`), '-C', compose], { encoding: 'utf8' });
  if (done.status !== 0) throw new Error(`cannot unpack the Compose files of ${raise.to.version}: ${done.stderr}`);
  const images = { before: wantedImages(before.core), to: wantedImages(compose) };
  return { images, keys, before, open: () => releaseAddress({ folder: listed, published: [tag] }) };
}
