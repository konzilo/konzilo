// The server test's release (ADR 0011, ADR 0005), made as docs/agents/release.md makes one, but for
// where it publishes, by scripts/images.js: the package `npm pack` makes; the core's images built
// from this checkout for both platforms, listed and scanned in the release's own registry, copied
// by their digests into a registry the test runs on this machine, signed there by the key the
// environment names, and tagged; and the release's Compose files, which name the images by their
// digests, the package and the Compose files each signed by the same key; checked then as the
// release checks them, signed out, against the public key; in a folder laid out as GitHub lays out
// a release's files, which `new-site --release` fetches from. The server reaches the registry
// through a tunnel, by the same address as this machine, 127.0.0.1 and the registry's port. The
// registries and the folder go at remove().
//
//   KONZILO_SIGNING_KEY          the file of the private key the release is signed by, cosign's,
//                                whose password is COSIGN_PASSWORD; the maintainers' at a release
//   KONZILO_SIGNING_PUBLIC_KEY   the file of its public half, where it is not the maintainers',
//                                compose/image-signing-key.pub, which a release never sets

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { check, release as makeImages } from '../../scripts/images.js';

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
  probe.on('error', reject);
});

const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// Makes the release of this checkout `core`, its registry's container named `name`, saying each step
// by `say`: { port, registry, tag, releases, images, publicKey, remove() }, `releases` the folder
// new-site fetches from, `images` what images.json records of each image, and `publicKey` the file
// of the key its signatures are checked against.
export async function makeRelease({ core, name, say = () => {} }) {
  const key = process.env.KONZILO_SIGNING_KEY;
  if (!key || !process.env.COSIGN_PASSWORD) throw new Error('KONZILO_SIGNING_KEY names the key the release\'s images are signed by, and COSIGN_PASSWORD holds its password');
  const publicKey = process.env.KONZILO_SIGNING_PUBLIC_KEY || join(core, 'compose/image-signing-key.pub');
  const version = (pin) => execFileSync('sh', [join(core, 'scripts/versions'), pin], { encoding: 'utf8' }).trim();
  const { version: release } = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-server-release-'));
  const port = await freePort();
  const container = `${name}-registry`;
  const stageName = `${name}-stage`;
  const remove = () => {
    for (const made of [container, stageName]) spawnSync('docker', ['rm', '--force', '--volumes', made], { stdio: 'ignore' });
    rmSync(folder, { recursive: true, force: true });
  };
  try {
    // The registry listens on the same port in its container as on this machine's loopback, so that
    // a tool in its network and Docker here reach it by one address.
    execFileSync('docker', ['run', '--detach', '--name', container, '--env', `REGISTRY_HTTP_ADDR=:${port}`, '--publish', `127.0.0.1:${port}:${port}`,
      `docker.io/library/registry:${version('REGISTRY')}@sha256:${version('REGISTRY_DIGEST')}`], { stdio: 'ignore' });
    for (let tries = 0; ; tries += 1) {
      if (await fetch(`http://127.0.0.1:${port}/v2/`).then((answer) => answer.ok, () => false)) break;
      if (tries > 60) throw new Error('the registry did not answer');
      await wait(500);
    }
    const registry = `127.0.0.1:${port}/konzilo`;
    const network = `container:${container}`;
    const tag = `v${release}`;
    const releases = join(folder, 'releases');
    mkdirSync(join(releases, tag), { recursive: true });
    execFileSync('npm', ['pack', '--pack-destination', join(releases, tag)], { cwd: core, stdio: 'ignore' });
    const pack = join(releases, tag, `kntnt-konzilo-${release}.tgz`);
    const out = join(folder, 'images');
    const { images, files: [asset] } = await makeImages({ registry, version: release, out, key, package: pack, network, stageName, say });
    const compose = join(releases, tag, basename(asset));
    for (const suffix of ['', '.sigstore.json']) renameSync(`${asset}${suffix}`, `${compose}${suffix}`);
    await check({ out, key: publicKey, network, files: [pack, compose], say });
    return { port, registry, tag, releases, images, publicKey, remove };
  } catch (error) {
    remove();
    throw error;
  }
}
