// The server test's own preparation of a throwaway server, step by step, until the line that
// installs a server stands in its place: Docker from Docker's own packages, a site repository as
// `new-site --release` makes one from the test's release (release.js), with no checkout of the core,
// its secrets and its `server.env`, and a start that pulls the release's images by their digests.
// Each step is a function of its own, so that a later test can take another in its place.

import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Where the server keeps what the test brings.
export const PLACES = Object.freeze({
  sites: '/srv/konzilo/sites',
  secrets: '/srv/konzilo/secrets',
  test: '/srv/konzilo/test',
});

// What `docker compose` is run with on the server: the site's `.env`, then its `server.env`.
export const COMPOSE = 'COMPOSE_ENV_FILES=.env,server.env docker compose';

// Docker Engine and its Compose plugin, from Docker's own packages for the server's release.
export async function installDocker(remote) {
  await remote.run(`
cloud-init status --wait >/dev/null 2>&1 || true
export DEBIAN_FRONTEND=noninteractive
apt-get -o DPkg::Lock::Timeout=600 update -qq
apt-get -o DPkg::Lock::Timeout=600 install -qq -y ca-certificates curl >/dev/null
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release; echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
apt-get -o DPkg::Lock::Timeout=600 update -qq
apt-get -o DPkg::Lock::Timeout=600 install -qq -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
docker version --format '{{.Server.Version}}'
docker compose version --short`);
}

// Whether this machine's tar is libarchive's, macOS's own, which writes a file's own metadata as
// files of their own unless told not to.
const BSD_TAR = /bsdtar/.test(execFileSync('tar', ['--version'], { encoding: 'utf8' }));

// Streams the files `tar` writes, run here in `folder` with `paths`, into `place` on the server.
export function upload(remote, folder, paths, place) {
  const plain = BSD_TAR ? ['--no-mac-metadata', '--no-xattrs'] : [];
  const tar = spawn('tar', ['-c', '-f', '-', ...plain, ...paths], { cwd: folder, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, COPYFILE_DISABLE: '1' } });
  return remote.run(`mkdir -p ${place} && tar -x -f - -C ${place} --no-same-owner`, { input: tar.stdout });
}

// A site repository named `name`, as `new-site --release <tag>` makes it from this checkout `core`
// and the folder of releases `releases`, at PLACES.sites/<name>, with no checkout of the core
// beside it; and the release's Compose file in it, which names the images it runs.
export async function uploadSite(remote, core, name, { releases, tag }) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-server-site-'));
  let compose;
  try {
    execFileSync(join(core, 'bin/new-site'), ['--release', tag, name], { cwd: folder, stdio: 'pipe', env: { ...process.env, KONZILO_RELEASES: pathToFileURL(releases).href } });
    compose = readFileSync(join(folder, name, 'vendor/konzilo/compose/compose.yaml'), 'utf8');
    await upload(remote, folder, [name], PLACES.sites);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  return { site: `${PLACES.sites}/${name}`, compose };
}

// The site's `server.env`, of `settings`, readable by its owner alone, since Compose reads it and
// no container does, and the instance's password, which the seed and Forgejo's first start read,
// in PLACES.secrets, owned by the containers' user.
export async function writeSettings(remote, site, settings) {
  await remote.run(`mkdir -p ${PLACES.secrets} && head -c 24 /dev/urandom | base64 | tr -d '/+=' > ${PLACES.secrets}/instance-password && chown -R 1000:1000 ${PLACES.secrets} && chmod 0700 ${PLACES.secrets} && chmod 0600 ${PLACES.secrets}/instance-password`, { quiet: true });
  await remote.write(`${site}/server.env`, `${Object.entries({ KONZILO_SECRETS: PLACES.secrets, ...settings }).map(([setting, value]) => `${setting}=${value}`).join('\n')}\n`, '0600');
}

// Starts the site, pulling the images its Compose files name, and returns once its hosts answer, or
// throws with what Compose said.
export const start = (remote, site, more = '') => remote.run(`cd ${site} && ${COMPOSE} up --wait --wait-timeout 1200 ${more}`);

// What `docker compose` says on the server, in the site's folder.
export const compose = (remote, site, args, options) => remote.run(`cd ${site} && ${COMPOSE} ${args}`, options);
