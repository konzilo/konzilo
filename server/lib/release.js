// The server test's releases (ADR 0011, ADR 0005), each made as docs/agents/release.md makes one,
// but for where it publishes, by scripts/images.js: the package `npm pack` makes, with the
// release's version, and its twin, made of it (scripts/package-twin.js); the core's images built
// from this checkout for both platforms, labelled with that version, listed and scanned in the
// release's own registry, copied by their digests into a registry the test runs on this machine,
// signed there by the key the environment names, and tagged; and the release's Compose files, which
// name the images by their digests, the package, its twin, the Compose files and the line that
// installs a site each signed by the same key; checked then as the release checks them, signed out,
// against the public key; in a folder laid out as GitHub lays out a release's files, which the
// test's release address lists and a server's launcher fetches from, whichever of the package and
// its twin it knows (tests/lib/launcher-releases.js). Versions built of the same files so differ by their
// digests. The newer major and the release after it change a little of the core's code, by files of
// their own beside the Compose files, as server/lib/changed-core.js says, and the release after,
// which does not come up, has its `editors` broken in its Compose files, as BROKEN_EDITORS says,
// each before they are signed. The server reaches the registry through a
// tunnel, by the same address as this machine, 127.0.0.1 and the registry's port. The registries
// and the folder go at remove().
//
//   KONZILO_SIGNING_KEY          the file of the private key the release is signed by, cosign's,
//                                whose password is COSIGN_PASSWORD; the maintainers' at a release
//   KONZILO_SIGNING_PUBLIC_KEY   the file of its public half, where it is not the maintainers',
//                                compose/image-signing-key.pub, which a release never sets

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { check, localRegistry, release as makeImages, STEPS } from '../../scripts/images.js';
import { runFolder } from '../../scripts/run-folders.js';
import { takeTurn } from '../../scripts/turn.js';
import { ROLES } from './candidate.js';
import { changedFiles, CHANGES, mountChanged } from './changed-core.js';
import { timedEach } from './record.js';

// Whether this machine's tar is libarchive's, macOS's own, which writes a file's own metadata as
// files of their own unless told not to.
const BSD_TAR = /bsdtar/.test(execFileSync('tar', ['--version'], { encoding: 'utf8' }));

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

// The package of the checkout `core`, as `npm pack` makes it, with the version `version`, into the
// folder `into`: its path. The checkout's own version keeps the bytes `npm pack` made, which a
// release publishes; a stand-in's version is written into the package's manifest.
export function pack(core, version, into) {
  const work = runFolder('server-pack');
  try {
    execFileSync('npm', ['pack', '--pack-destination', work], { cwd: core, stdio: 'ignore' });
    const [packed] = readdirSync(work);
    const file = join(into, `konzilo-core-${version}.tgz`);
    const own = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8')).version;
    if (version === own) {
      copyFileSync(join(work, packed), file);
      return file;
    }
    execFileSync('tar', ['-x', '-z', '-f', join(work, packed), '-C', work]);
    const manifest = JSON.parse(readFileSync(join(work, 'package/package.json'), 'utf8'));
    writeFileSync(join(work, 'package/package.json'), `${JSON.stringify({ ...manifest, version }, null, 2)}\n`);
    execFileSync('tar', ['-c', '-z', '-f', file, ...(BSD_TAR ? ['--no-mac-metadata', '--no-xattrs'] : []), '-C', work, 'package'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
    return file;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// What a version's release is, as said in its progress: the candidate, scanned or not, or a
// stand-in, never scanned.
const AS = Object.fromEntries(Object.entries(ROLES).map(([role, said]) => [role, role === 'candidate' ? said : `${said}, a stand-in`]));

// What `editors` of the release after runs in place of the service: it moves the service's data
// forward, as a new release's step would, and stops, as a release with a fault would, so that an
// update to it is seen to bring the files and the release before it back, with the backup taken
// before it, since the data had moved.
export const BROKEN_EDITORS = "const { DatabaseSync } = require('node:sqlite'); new DatabaseSync('/service-data/service.sqlite').exec('PRAGMA user_version = 999'); console.error('a version that moved the service\\'s data forward, and does not start'); process.exit(1);";

// The Compose file `text` with its `editors` running BROKEN_EDITORS, never restarted.
export function breakEditors(text) {
  const from = text.indexOf('\n  editors:\n');
  const to = text.indexOf('\n  visitors:\n', from);
  if (from < 0 || to < 0) throw new Error('the Compose file has no editors before visitors to break');
  const block = text.slice(from, to)
    .replace('restart: unless-stopped', 'restart: "no"')
    .replace('command: ["node", "/konzilo/bin/konzilo-service.js", "editors"]', `command: ["node", "-e", ${JSON.stringify(BROKEN_EDITORS)}]`);
  if (!/restart: "no"[\s\S]*command: \["node", "-e"/.test(block)) throw new Error('the Compose file\'s editors has no restart and command to break');
  return `${text.slice(0, from)}${block}${text.slice(to)}`;
}

// Writes the Compose asset `asset`, a release's konzilo-compose-<version>.tgz, again with its
// compose/compose.yaml as `change(text)` gives it, every other file as it was, in its order, and
// `more`, each { path, body }, after them.
export function rewriteCompose(asset, change, more = []) {
  const work = runFolder('server-compose');
  try {
    const files = execFileSync('tar', ['-t', '-z', '-f', asset], { encoding: 'utf8' }).trim().split('\n');
    execFileSync('tar', ['-x', '-z', '-f', asset, '-C', work]);
    const file = join(work, 'compose/compose.yaml');
    writeFileSync(file, change(readFileSync(file, 'utf8')));
    for (const { path, body } of more) {
      mkdirSync(dirname(join(work, path)), { recursive: true });
      writeFileSync(join(work, path), body);
    }
    execFileSync('tar', ['-c', '-z', '-f', asset, ...(BSD_TAR ? ['--no-mac-metadata', '--no-xattrs'] : []), '-C', work, ...files, ...more.map(({ path }) => path)], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// Makes a release of this checkout `core` for each of `versions`, [{ version, role, scan }], in
// that order, into one registry, its container named `name`, saying each step by `say`, a version
// not scanned where it says so, which its progress says, the release after broken as BROKEN_EDITORS
// says, and timing each step by `timer` where one is given (server/lib/record.js): { port,
// registry, releases, made, publicKey, remove() }, `releases` the folder of each release's files,
// by its tag, which the test's release address serves, `made` each version's { tag, role, scanned,
// images, package }, `images` what images.json records of each image, `package` its file and
// SHA-256, and its twin's SHA-256, `twin`, or null where it has none, and `publicKey` the file of the
// key its signatures are checked against. The images are built in the machine's one turn, which it
// gives back once they are made (scripts/turn.js, ADR 0014), since the
// rest of the test runs on the servers it makes.
export async function makeReleases({ core, name, versions, say = () => {}, timer = null }) {
  const key = process.env.KONZILO_SIGNING_KEY;
  if (!key || !process.env.COSIGN_PASSWORD) throw new Error('KONZILO_SIGNING_KEY names the key the release\'s images are signed by, and COSIGN_PASSWORD holds its password');
  const publicKey = process.env.KONZILO_SIGNING_PUBLIC_KEY || join(core, 'compose/image-signing-key.pub');
  const turn = await takeTurn();
  // Made in the turn, so that a run that stops while it waits for it leaves nothing.
  const folder = runFolder('server-release');
  const stageName = `${name}-stage`;
  // Each registry by its name, which goes whether or not this run made it.
  const remove = () => {
    for (const made of [`${name}-registry`, stageName]) spawnSync('docker', ['rm', '--force', '--volumes', made], { stdio: 'ignore' });
    rmSync(folder, { recursive: true, force: true });
  };
  const timed = (version, steps) => (timer ? timedEach(steps, timer, { part: 'setup', of: version }) : steps);
  try {
    const { port, registry, network } = await (timer ? timer.time('setup', 'registry', () => localRegistry(`${name}-registry`)) : localRegistry(`${name}-registry`));
    const releases = join(folder, 'releases');
    const made = {};
    for (const { version, role = 'candidate', scan } of versions) {
      // A signal that came while the release before was made, by commands waited for one by one, is
      // answered here.
      await new Promise((go) => setImmediate(go));
      const tag = `v${version}`;
      const tell = (text) => say(`${version}, ${AS[role] ?? role}: ${text === 'scanning the lists' && !scan ? `leaving the lists unscanned, as ${role === 'candidate' ? 'a focused check certifies no release' : 'a stand-in is no release'}` : text}`);
      mkdirSync(join(releases, tag), { recursive: true });
      const { pack: packed } = timed(version, { pack: () => pack(core, version, join(releases, tag)) });
      const file = packed();
      const out = join(folder, `images-${version}`);
      const steps = timed(version, {
        ...STEPS,
        ...(scan ? {} : { scan: () => ({ passed: true, text: '' }) }),
        ...(CHANGES[role] ? { compose: (given) => {
          const asset = STEPS.compose(given);
          rewriteCompose(asset, (text) => mountChanged(role === 'after' ? breakEditors(text) : text, CHANGES[role]), changedFiles(core, CHANGES[role], version));
          return asset;
        } } : {}),
      });
      const { images, files: [asset, line, , , twin] } = await makeImages({ registry, version, out, key, package: file, network, stageName, say: tell }, steps);
      const compose = join(releases, tag, basename(asset));
      for (const suffix of ['', '.sigstore.json']) renameSync(`${asset}${suffix}`, `${compose}${suffix}`);
      await timed(version, { check }).check({ out, key: publicKey, network, files: [file, ...(twin ? [twin] : []), compose, line], say: tell });
      made[version] = { tag, role, scanned: Boolean(scan), images, package: { file, sha256: sha256(file), twin: twin ? sha256(twin) : null } };
    }
    return { port, registry, releases, made, publicKey, remove };
  } catch (error) {
    remove();
    throw error;
  } finally {
    turn.release();
  }
}
