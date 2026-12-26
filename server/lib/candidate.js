// The server test's candidate and the releases after it: the versions each file needs, and the
// releases one invocation of the test makes once, on this machine, and hands to all its files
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

// The release this checkout is, the candidate, which the line installs the test's sites from.
export const THIS = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8')).version;

// The releases after the candidate `version` that the site test makes of this checkout as
// stand-ins, each a plain version, as a release's is, so that a server takes it as it takes a
// release (src/launcher/pick.js), its images labelled with that version, so that their digests
// differ: the patch within the candidate's major, which `konzilo update` takes by itself; the first
// of the next major, which it takes only where the site's files, or the owner's --major, name that
// major; and that major's patch, which does not come up, so that the files and the release before
// it are seen to come back together. Below 1.0.0 the minor is the major. No release before the
// candidate is needed, since the site is installed from it (ADR 0013).
export function versionsAfter(version) {
  const [, major, minor, patch] = /^(\d+)\.(\d+)\.(\d+)/.exec(version).map(Number);
  const next = major === 0 ? `0.${minor + 1}.0` : `${major + 1}.0.0`;
  return { this: version, patch: `${major}.${minor}.${patch + 1}`, major: next, after: next.replace(/\.0$/, '.1') };
}
export const VERSIONS = Object.freeze(versionsAfter(THIS));

// What each role's release is, said, which the run's progress and its refusals name it by.
export const ROLES = Object.freeze({ candidate: 'the candidate', patch: 'the patch after it', minor: 'the minor after it', worse: 'the patch after that, which fails its trial', major: 'the newer major', after: 'the release after, which does not come up' });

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

// What reached a server of the release `version`, as its release store holds it: { version,
// package, images }, `package` the SHA-256 of the package, or of its twin, whichever the server's
// launcher took, as `sha256sum` says it, and `images` the core's images, by digest, as the Compose
// file `compose` names them.
export const reachedOf = ({ version, sha256sum, compose }) => ({ version, package: sha256sum.trim().split(/\s/)[0], images: coreImagesIn(compose) });

// Where what reached each file, `reached`, [{ file, version, package, images }], is not what the
// invocation made, as `manifest` records it: none where every file took the same.
export function unlikeMade(manifest, reached) {
  const unlike = [];
  for (const { file, version, package: packed, images } of reached) {
    const made = manifest.made?.[version];
    if (!made) {
      unlike.push(`${file}: ${version} was not made`);
      continue;
    }
    if (![made.package.sha256, made.package.twin].includes(packed)) unlike.push(`${file}: the package of ${version} is not the one made`);
    if (JSON.stringify([...images].sort()) !== JSON.stringify(Object.values(made.images).map(({ reference }) => reference).sort())) unlike.push(`${file}: the images of ${version} are not those made`);
  }
  return unlike;
}
