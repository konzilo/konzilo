// The server test's preparation of a throwaway server: the line that installs a site,
// compose/konzilo-install.sh from this checkout, run with flags as anyone runs it, with no terminal,
// which makes a site of the server's own on the built-in templates, or clones the site repository
// the test serves (site-repository.js), and takes its release from the test's release address;
// and what the test then runs there, as root, or as the account that owns the site, as the line
// says to, Compose by Konzilo's command, which names the release's Compose files.

import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { shellWords } from '../../acceptance/lib/own-server.js';
import { PACKAGE_NAMES, packageFile } from '../../src/launcher/release-package.js';
import { reachedOf } from './candidate.js';

// Where the line keeps the site, its secrets and the account's release store, where the test keeps
// what it brings for the line, which root alone reads, and what it brings for the account that owns
// the site, such as its own Compose file, which that account reads.
export const PLACES = Object.freeze({
  site: '/srv/konzilo/site',
  secrets: '/srv/konzilo/secrets',
  store: '/srv/konzilo/.local/share/konzilo',
  test: '/root/konzilo-test',
  shared: '/opt/konzilo-test',
});

// What `docker compose` is run as on the server, in the site's folder: Konzilo's command, as the
// account that owns the site, whose release store it reads, never root's.
export const COMPOSE = 'sudo -u konzilo -H konzilo compose';

// Whether this machine's tar is libarchive's, macOS's own, which writes a file's own metadata as
// files of their own unless told not to.
const BSD_TAR = /bsdtar/.test(execFileSync('tar', ['--version'], { encoding: 'utf8' }));

// Streams the files `tar` writes, run here in `folder` with `paths`, into `place` on the server.
export function upload(remote, folder, paths, place) {
  const plain = BSD_TAR ? ['--no-mac-metadata', '--no-xattrs'] : [];
  const tar = spawn('tar', ['-c', '-f', '-', ...plain, ...paths], { cwd: folder, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, COPYFILE_DISABLE: '1' } });
  return remote.run(`mkdir -p ${place} && tar -x -f - -C ${place} --no-same-owner`, { input: tar.stdout });
}

// Runs this checkout's line on the server with `flags`, as root, with no terminal: { status, said },
// what it wrote on both its outputs. `publicKey`, where given, is the key the line checks the
// images' signatures against, in place of the core's maintainers', where another key signs them.
export async function install(remote, core, flags, { publicKey } = {}) {
  let line = readFileSync(join(core, 'compose/konzilo-install.sh'), 'utf8');
  if (publicKey) line = line.replace(readFileSync(join(core, 'compose/image-signing-key.pub'), 'utf8').trim(), publicKey.trim());
  await remote.write('/root/konzilo-install.sh', line, '0755');
  const said = await remote.run(`set +e; bash /root/konzilo-install.sh ${shellWords(flags)} 2>&1; echo "status=$?"`);
  const [, status] = /status=(\d+)\n?$/.exec(said);
  return { status: Number(status), said: said.replace(/status=\d+\n?$/, '') };
}

// Runs `command` in the site's folder as the account that owns it, as the line says to: { status,
// said }, what it wrote on both its outputs.
export async function asOwner(remote, command) {
  const said = await remote.run(`set +e; sudo -u konzilo -i sh -c ${shellWords([`cd site && ${command}`])} 2>&1; echo "status=$?"`);
  const [, status] = /status=(\d+)\n?$/.exec(said);
  return { status: Number(status), said: said.replace(/status=\d+\n?$/, '') };
}

// Starts the site, pulling the images its Compose files name, and returns once its hosts answer, or
// throws with what Compose said.
export const start = (remote, site, more = '') => remote.run(`cd ${site} && ${COMPOSE} up --wait --wait-timeout 1200 ${more}`);

// What `docker compose` says on the server, in the site's folder.
export const compose = (remote, site, args, options) => remote.run(`cd ${site} && ${COMPOSE} ${args}`, options);

// What reached the server of the release `version`, as the account's release store holds it:
// { version, package, images } (server/lib/candidate.js).
export async function reached(remote, version) {
  const at = `${PLACES.store}/releases/${version}`;
  return reachedOf({
    version,
    sha256sum: await remote.run(PACKAGE_NAMES.map((name) => `${at}/${packageFile(name, version)}`).map((file) => `if [ -f ${file} ]; then sha256sum ${file}; fi`).join('; '), { quiet: true }),
    compose: await remote.run(`cat ${at}/core/compose/compose.yaml`, { quiet: true }),
  });
}
