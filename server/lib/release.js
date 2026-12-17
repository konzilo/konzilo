// The server test's releases (ADR 0011, ADR 0005), made as docs/agents/release.md makes one, but for
// where they are published: for each version, the core's images built from this checkout for both
// platforms and pushed to a registry the test runs on this machine, each listed and signed by the
// key the environment names, and scanned where the version asks for it, by scripts/images.js; the
// package `npm pack` makes, with that version; and the release's Compose files, which name the
// images by their digests, in a folder laid out as GitHub lays out a release's files, which
// `new-site --release` fetches from. Each version's images are labelled with it, so that two
// versions built of the same files differ by their digests. The server reaches the registry
// through a tunnel, by the same address as this machine, 127.0.0.1 and the registry's port. The
// registry and the folder go at remove().
//
//   KONZILO_SIGNING_KEY   the file of the private key the images are signed by, cosign's, whose
//                         password is COSIGN_PASSWORD; the maintainers' at a release, whose public
//                         half is compose/image-signing-key.pub

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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

// Whether this machine's tar is libarchive's, macOS's own, which writes a file's own metadata as
// files of their own unless told not to.
const BSD_TAR = /bsdtar/.test(execFileSync('tar', ['--version'], { encoding: 'utf8' }));

// The package of the checkout `core`, as `npm pack` makes it, with the version `version`, into the
// folder `into`.
function pack(core, version, into) {
  const work = mkdtempSync(join(tmpdir(), 'konzilo-server-pack-'));
  try {
    execFileSync('npm', ['pack', '--pack-destination', work], { cwd: core, stdio: 'ignore' });
    const [packed] = execFileSync('ls', [work], { encoding: 'utf8' }).trim().split('\n');
    execFileSync('tar', ['-x', '-z', '-f', join(work, packed), '-C', work]);
    const manifest = JSON.parse(readFileSync(join(work, 'package/package.json'), 'utf8'));
    writeFileSync(join(work, 'package/package.json'), `${JSON.stringify({ ...manifest, version }, null, 2)}\n`);
    execFileSync('tar', ['-c', '-z', '-f', join(into, `kntnt-konzilo-${version}.tgz`), ...(BSD_TAR ? ['--no-mac-metadata', '--no-xattrs'] : []), '-C', work, 'package'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// Makes a release of this checkout `core` for each of `versions`, [{ version, scan }], in that
// order, into one registry, its container named `name`, saying each step by `say`: { port,
// registry, releases, made, remove() }, `releases` the folder new-site fetches from, and `made`
// each version's { tag, images }, `images` what images.json records of each image.
export async function makeReleases({ core, name, versions, say = () => {} }) {
  const key = process.env.KONZILO_SIGNING_KEY;
  if (!key || !process.env.COSIGN_PASSWORD) throw new Error('KONZILO_SIGNING_KEY names the key the release\'s images are signed by, and COSIGN_PASSWORD holds its password');
  const pin = (one) => execFileSync('sh', [join(core, 'scripts/versions'), one], { encoding: 'utf8' }).trim();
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
      `docker.io/library/registry:${pin('REGISTRY')}@sha256:${pin('REGISTRY_DIGEST')}`], { stdio: 'ignore' });
    for (let tries = 0; ; tries += 1) {
      if (await fetch(`http://127.0.0.1:${port}/v2/`).then((answer) => answer.ok, () => false)) break;
      if (tries > 60) throw new Error('the registry did not answer');
      await wait(500);
    }
    const registry = `127.0.0.1:${port}/konzilo`;
    const network = `container:${container}`;
    const releases = join(folder, 'releases');
    const made = {};
    for (const { version, scan: scanned } of versions) {
      const out = join(folder, `images-${version}`);
      say(`building the images of ${version} for both platforms, and pushing them to ${registry}`);
      build({ registry, version, out });
      say(`listing what each image of ${version} holds`);
      list({ out, network });
      if (scanned) {
        say(`scanning the lists of ${version}`);
        const said = scan({ out });
        if (said.stops.length > 0 || said.stale.length > 0) throw new Error(`the scan stops the release:\n${said.text}`);
      }
      say(`signing the images of ${version} and attesting their lists, by the key KONZILO_SIGNING_KEY names`);
      sign({ out, key, network });
      const tag = `v${version}`;
      mkdirSync(join(releases, tag), { recursive: true });
      pack(core, version, join(releases, tag));
      const asset = composeAsset({ out });
      renameSync(asset, join(releases, tag, asset.split('/').at(-1)));
      made[version] = { tag, images: JSON.parse(readFileSync(join(out, 'images.json'), 'utf8')).images };
    }
    return { port, registry, releases, made, remove };
  } catch (error) {
    remove();
    throw error;
  }
}
