// The server test's release (ADR 0011, ADR 0005), made as docs/agents/release.md makes one, but for
// where it publishes: the core's images built from this checkout for both platforms and pushed to a
// registry the test runs on this machine, each listed, scanned and signed by the key the environment
// names, by scripts/images.js; the package `npm pack` makes; and the release's Compose files, which
// name the images by their digests, in a folder laid out as GitHub lays out a release's files, which
// `new-site --release` fetches from. The server reaches the registry through a tunnel, by the same
// address as this machine, 127.0.0.1 and the registry's port. The registry and the folder go at
// remove().
//
//   KONZILO_SIGNING_KEY   the file of the private key the images are signed by, cosign's, whose
//                         password is COSIGN_PASSWORD; the maintainers' at a release, whose public
//                         half is compose/image-signing-key.pub

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { build, composeAsset, list, scan, sign } from '../../scripts/images.js';

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
  probe.on('error', reject);
});

const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// Makes the release of this checkout `core`, its registry's container named `name`, saying each step
// by `say`: { port, registry, tag, releases, images, remove() }, `releases` the folder new-site
// fetches from, `images` what images.json records of each image.
export async function makeRelease({ core, name, say = () => {} }) {
  const key = process.env.KONZILO_SIGNING_KEY;
  if (!key || !process.env.COSIGN_PASSWORD) throw new Error('KONZILO_SIGNING_KEY names the key the release\'s images are signed by, and COSIGN_PASSWORD holds its password');
  const version = (pin) => execFileSync('sh', [join(core, 'scripts/versions'), pin], { encoding: 'utf8' }).trim();
  const { version: release } = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-server-release-'));
  const port = await freePort();
  const container = `${name}-registry`;
  const remove = () => {
    spawnSync('docker', ['rm', '--force', '--volumes', container], { stdio: 'ignore' });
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
    const out = join(folder, 'images');
    say(`building the images for both platforms, and pushing them to ${registry}`);
    build({ registry, version: release, out });
    say('listing what each image holds');
    list({ out, network });
    say('scanning the lists');
    const said = scan({ out });
    if (said.stops.length > 0 || said.stale.length > 0) throw new Error(`the scan stops the release:\n${said.text}`);
    say('signing the images and attesting their lists, by the key KONZILO_SIGNING_KEY names');
    sign({ out, key, network });
    const tag = `v${release}`;
    const releases = join(folder, 'releases');
    mkdirSync(join(releases, tag), { recursive: true });
    execFileSync('npm', ['pack', '--pack-destination', join(releases, tag)], { cwd: core, stdio: 'ignore' });
    const asset = composeAsset({ out });
    renameSync(asset, join(releases, tag, asset.split('/').at(-1)));
    const { images } = JSON.parse(readFileSync(join(out, 'images.json'), 'utf8'));
    return { port, registry, tag, releases, images, remove };
  } catch (error) {
    remove();
    throw error;
  }
}
