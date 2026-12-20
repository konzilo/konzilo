// The server test's candidate and the releases beside it: the versions each file needs, and the
// releases one invocation of the test makes once, on this machine, and hands to both its files
// (scripts/server.js), so that both prove the same images and files. Each file refuses releases
// made of other files than the checkout holds, signed by another key than it checks against, or
// lacking a version, its role, its scan, a platform or an image's digest; and it removes nothing
// of them, since the invocation does once both are done. A file run by itself makes its own
// (server/lib/release.js).

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PLATFORMS } from '../../scripts/images.js';
import { coreImagesIn } from '../../src/core-signatures.js';

const core = fileURLToPath(new URL('../../', import.meta.url));

// The release this checkout is, and the release before it, whose site the site test installs and
// `konzilo update` takes to this one. No release before 0.41.0, the first that carries the core's
// images, has any, so at 0.41.0 the test made a stand-in for it from this checkout, under a
// version before this one's, its images labelled with that version so that their digests differ.
// From the release after it on, this names the last release, 'v0.41.0' first, and the test takes
// its files from GitHub's release and its images from GitHub's registry, as a site that pins it does.
export const RELEASE_BEFORE = 'v0.41.0';
export const THIS = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8')).version;
export const BEFORE = RELEASE_BEFORE ? RELEASE_BEFORE.slice(1) : `${THIS}-rc.1`;
// A version after this one that does not come up, made from this checkout too, its images labelled
// with its version, so that a rollback is seen to run this release's images again.
export const AFTER = THIS.replace(/^(\d+)\.(\d+)\.(\d+)$/, (whole, major, minor, patch) => `${major}.${minor}.${Number(patch) + 1}-rc.1`);
export const VERSIONS = Object.freeze({ before: BEFORE, this: THIS, after: AFTER });

const ROLES = { before: 'the release before', candidate: 'the candidate', after: 'the release after' };

const sha256 = (...parts) => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part).update('\0');
  return hash.digest('hex');
};

// What the checkout `folder` holds, as a release is made of it: { commit, clean, digest }, `digest`
// of the commit, every change to a tracked file and every file beside them that is not ignored, by
// what each holds; `clean` where there are none.
export function inputOf(folder) {
  const git = (...args) => execFileSync('git', args, { cwd: folder, maxBuffer: 1024 ** 3 });
  try {
    const commit = git('rev-parse', 'HEAD').toString().trim();
    const status = git('status', '--porcelain=v1', '--untracked-files=all', '-z').toString();
    const others = git('ls-files', '--others', '--exclude-standard', '-z').toString().split('\0').filter(Boolean).sort();
    const digest = sha256(commit, git('diff', 'HEAD', '--binary'), ...others.flatMap((file) => [file, readFileSync(join(folder, file))]));
    return { commit, clean: status === '', digest };
  } catch {
    return { commit: null, clean: false, digest: null };
  }
}

// Writes what `releases` made, as makeReleases() gives it, with the `input` it was made of, into
// `folder`/releases.json, for the files of the invocation to read: its path.
export function handOver(releases, { folder, input }) {
  const { port, registry, releases: files, publicKey, made } = releases;
  const file = join(folder, 'releases.json');
  writeFileSync(file, `${JSON.stringify({ port, registry, releases: files, publicKey, made, input }, null, 2)}\n`);
  return file;
}

// Why the releases `manifest` records are not those a file that needs `wanted`, [{ version, role,
// scan }], made of `input` and checking signatures against the key in the file `publicKey`, may
// take: none where it may.
export function refusalsOf(manifest, { wanted, input, publicKey }) {
  const refusals = [];
  if (manifest.input?.digest !== input.digest) refusals.push('they were made of other files than this checkout now holds');
  if (sha256(readFileSync(manifest.publicKey)) !== sha256(readFileSync(publicKey))) refusals.push('they are signed by another key than the one checked against');
  for (const { version, role, scan } of wanted) {
    const made = manifest.made?.[version];
    if (!made) {
      refusals.push(`no release ${version} was made`);
      continue;
    }
    if (made.role !== role) refusals.push(`${version} was made as ${ROLES[made.role] ?? made.role}, not as ${ROLES[role] ?? role}`);
    if (scan && !made.scanned) refusals.push(`${version} was not scanned`);
  }
  for (const [version, { images = {} }] of Object.entries(manifest.made ?? {})) {
    for (const [name, { reference, platforms = {} }] of Object.entries(images)) {
      if (!/@sha256:[0-9a-f]{64}$/.test(reference)) refusals.push(`${version}: ${name} is not named by its digest`);
      const has = Object.keys(platforms).sort();
      if (JSON.stringify(has) !== JSON.stringify([...PLATFORMS].sort())) refusals.push(`${version}: ${name} is for ${has.join(' and ') || 'no platform'}, not ${PLATFORMS.join(' and ')}`);
    }
  }
  return refusals;
}

// The releases the invocation recorded in `file`, checked as refusalsOf() says, or an error that
// says why they are refused: as makeReleases() gives them, with `handed`, and a remove() that
// leaves them be.
export function handedReleases(file, { wanted, input, publicKey }) {
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  const refusals = refusalsOf(manifest, { wanted, input, publicKey });
  if (refusals.length > 0) throw new Error(`the releases the invocation made, in ${file}, are refused: ${refusals.join('; ')}`);
  return { ...manifest, handed: true, remove: () => {} };
}

// What a site repository made from the release `version` holds of it, as `new-site --release`
// fetched it: { version, package, images }, the SHA-256 of its package and its core's images, by
// digest, as its Compose file names them.
export function reachedOf(repository, version) {
  return {
    version,
    package: createHash('sha256').update(readFileSync(join(repository.work, 'vendor', `kntnt-konzilo-${version}.tgz`))).digest('hex'),
    images: coreImagesIn(repository.read('vendor/konzilo/compose/compose.yaml')),
  };
}

// Where what reached each file, `reached`, [{ file, version, package, images }], is not what the
// invocation made, as `manifest` records it: none where both files took the same.
export function unlikeMade(manifest, reached) {
  const unlike = [];
  for (const { file, version, package: packed, images } of reached) {
    const made = manifest.made?.[version];
    if (!made) {
      unlike.push(`${file}: ${version} was not made`);
      continue;
    }
    if (made.package.sha256 !== packed) unlike.push(`${file}: the package of ${version} is not the one made`);
    if (JSON.stringify([...images].sort()) !== JSON.stringify(Object.values(made.images).map(({ reference }) => reference).sort())) unlike.push(`${file}: the images of ${version} are not those made`);
  }
  return unlike;
}
