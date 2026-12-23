// The releases of a raise (raise/lib/plan.js), for a release address on the loopback: the release
// before, fetched and checked, or made by this checkout where the raise is within its own major,
// which alone is listed until the raise publishes the next; and what this checkout made, the release
// raised to and the one that does not come up, as server/lib/release.js makes them.

import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { VERSIONS } from '../../server/lib/candidate.js';
import { releaseAddress } from '../../tests/lib/launcher-releases.js';
import { raiseOf } from './plan.js';
import { LINE, listedAgain, takeRelease, unpackRelease, wantedImages } from './release-before.js';

// What a raise goes from and to, by the releases that are out: { from, made, to, broken, release },
// `release` the release before as the address lists it, null where this checkout makes it.
export async function planned({ within = false, say }) {
  const listed = within ? [] : await listedAgain({ say });
  const raise = raiseOf({ versions: VERSIONS, listed: listed.map(({ version }) => version), within });
  return { ...raise, release: listed.find(({ version }) => version === raise.from) ?? null };
}

// The releases of the raise `raise`, as planned() gives it, laid out in the folder `work`, `made` what
// makeReleases() made for it, and `core` the checkout: { open(), before, images, keys }. `open()`
// opens a release address, as releaseAddress() gives it, one for each site raised, the release before
// alone published at it; `before` that release unpacked, as unpackRelease() gives it; `images` the
// image each release gives each service, { before, to }, as wantedImages() reads them; and `keys` the
// public keys' files, { before, to }, the core's maintainers' for a release fetched, and the one that
// checks what this checkout made.
export async function releasesOf({ raise, made, core, work, say }) {
  const listed = join(work, 'listed');
  mkdirSync(listed);
  const keys = { before: raise.release ? join(core, 'compose/image-signing-key.pub') : made.publicKey, to: made.publicKey };
  const tag = `v${raise.from}`;
  if (raise.release) {
    say(`taking Konzilo ${raise.from}, the release before, from its release address`);
    await takeRelease({ release: raise.release, listed, say });
  } else {
    mkdirSync(join(listed, tag));
    for (const name of readdirSync(join(made.releases, tag))) copyFileSync(join(made.releases, tag, name), join(listed, tag, name));
    for (const name of [LINE, `${LINE}.sigstore.json`]) copyFileSync(join(dirname(made.releases), `images-${raise.from}`, name), join(listed, tag, name));
  }
  const before = unpackRelease({ version: raise.from, listed, into: work, key: readFileSync(keys.before, 'utf8') });
  // The key the line holds, by which install() (server/lib/prepare.js) finds it to put another in its place.
  copyFileSync(join(core, 'compose/image-signing-key.pub'), join(before.line, 'compose/image-signing-key.pub'));
  for (const version of [raise.to.version, raise.broken]) if (made.made[version]) symlinkSync(join(made.releases, `v${version}`), join(listed, `v${version}`));
  const compose = join(work, 'to');
  mkdirSync(compose);
  const unpacked = spawnSync('tar', ['-x', '-z', '-f', join(listed, `v${raise.to.version}`, `konzilo-compose-${raise.to.version}.tgz`), '-C', compose], { encoding: 'utf8' });
  if (unpacked.status !== 0) throw new Error(`cannot unpack the Compose files of ${raise.to.version}: ${unpacked.stderr}`);
  const images = { before: wantedImages(before.core), to: wantedImages(compose) };
  return { images, keys, before, open: () => releaseAddress({ folder: listed, published: [tag] }) };
}
