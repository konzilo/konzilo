// The server test's own preparation of a throwaway server, step by step, until the line that
// installs a server stands in its place: Docker from Docker's own packages, this checkout of the
// core, a site repository as new-site makes one, pinned to that checkout, its secrets and its
// `server.env`, and a start that builds the core's images from the checkout. Each step is a
// function of its own, so that a later test can take another in its place, released images for
// those built here among them.

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Where the server keeps what the test brings.
export const PLACES = Object.freeze({
  core: '/srv/konzilo/core',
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

// This checkout of the core as it stands, every file Git keeps or would keep, at PLACES.core.
export async function uploadCore(remote, core) {
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: core }).toString('utf8').split('\0').filter((path) => path && existsSync(join(core, path)));
  const list = join(mkdtempSync(join(tmpdir(), 'konzilo-server-test-')), 'files');
  writeFileSync(list, listed.join('\n'));
  try {
    await upload(remote, core, ['-T', list], PLACES.core);
  } finally {
    rmSync(join(list, '..'), { recursive: true, force: true });
  }
}

// A site repository named `name`, as new-site makes it from this checkout, pinned to the core at
// PLACES.core, where the server has it, at PLACES.sites/<name>.
export async function uploadSite(remote, core, name) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-server-site-'));
  try {
    execFileSync(join(core, 'bin/new-site'), [name], { cwd: folder, stdio: 'pipe' });
    const site = join(folder, name);
    for (const file of ['.env', 'compose.yaml', 'package.json']) {
      writeFileSync(join(site, file), readFileSync(join(site, file), 'utf8').replaceAll(core.replace(/\/$/, ''), PLACES.core));
    }
    await upload(remote, folder, [name], PLACES.sites);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  return `${PLACES.sites}/${name}`;
}

// The site's `server.env`, of `settings`, readable by its owner alone, since Compose reads it and
// no container does, and the instance's password, which the seed and Forgejo's first start read,
// in PLACES.secrets, owned by the containers' user.
export async function writeSettings(remote, site, settings) {
  await remote.run(`mkdir -p ${PLACES.secrets} && head -c 24 /dev/urandom | base64 | tr -d '/+=' > ${PLACES.secrets}/instance-password && chown -R 1000:1000 ${PLACES.secrets} && chmod 0700 ${PLACES.secrets} && chmod 0600 ${PLACES.secrets}/instance-password`, { quiet: true });
  await remote.write(`${site}/server.env`, `${Object.entries({ KONZILO_SECRETS: PLACES.secrets, ...settings }).map(([setting, value]) => `${setting}=${value}`).join('\n')}\n`, '0600');
}

// Starts the site, building the core's images from the checkout, and returns once its hosts
// answer, or throws with what Compose said.
export const start = (remote, site, more = '') => remote.run(`cd ${site} && ${COMPOSE} up --wait --wait-timeout 1200 ${more}`);

// What `docker compose` says on the server, in the site's folder.
export const compose = (remote, site, args, options) => remote.run(`cd ${site} && ${COMPOSE} ${args}`, options);
