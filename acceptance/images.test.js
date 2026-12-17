// The core's images, one per role (ADR 0005), built as Compose and a release build them, for this
// machine's platform, and read file by file: the service's, which `editors` and `visitors` run,
// holds Node and the service's code alone; no image holds a compiler, or a package manager where
// its role allows none, the builder keeping npm alone, which installs a site's dependencies; and
// the web server's Caddy has no file capability, so that it starts with every capability dropped.
// Caddy and Git LFS are built from their makers' tagged source by the Go versions.env pins, and the
// backup holds no shell and no Perl. The images go by this run's name, and are removed by it.

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { serviceFiles } from '../compose/service/files.js';
import { imagesOf, versionsOf } from '../scripts/images.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const TAG = `images-${process.pid}`;
const images = imagesOf(readFileSync(`${core}compose/compose.yaml`, 'utf8'), versionsOf(readFileSync(`${core}versions.env`, 'utf8')));
const named = (name) => `${name}:${TAG}`;
// A pin, as scripts/versions reads it, and as a pattern of its own text.
const pinned = (key) => execFileSync('sh', [`${core}scripts/versions`, key], { encoding: 'utf8' }).trim();
const literally = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const docker = (args) => {
  const done = spawnSync('docker', args, { cwd: core, encoding: 'utf8', maxBuffer: 1 << 28 });
  assert.equal(done.status, 0, `docker ${args.slice(0, 3).join(' ')}: ${done.stderr}`);
  return done.stdout;
};

// Every entry of the image's file system, by its path from the root, with its type, from a
// container made of it and never started: { path, type, link }.
const entriesOf = (image) => new Promise((resolve, reject) => {
  const container = docker(['create', image, 'none']).trim();
  const exported = spawn('docker', ['export', container], { stdio: ['ignore', 'pipe', 'inherit'] });
  const listed = spawn('tar', ['-t', '-v', '-f', '-'], { stdio: ['pipe', 'pipe', 'inherit'] });
  exported.stdout.pipe(listed.stdin);
  const chunks = [];
  listed.stdout.on('data', (chunk) => chunks.push(chunk));
  listed.on('close', (status) => {
    docker(['rm', container]);
    if (status !== 0) return reject(new Error(`tar said ${status}`));
    return resolve(Buffer.concat(chunks).toString('utf8').split('\n').filter(Boolean).map((line) => {
      // `-rwxr-xr-x 0/0 12 2026-12-17 12:00 usr/bin/x`, a link with ` -> ` or ` link to `.
      const [, mode, rest] = /^(\S+)\s+\S+\s+\d+\s+\S+\s+\S+\s+(.*)$/.exec(line) ?? [];
      const [path, link] = rest.split(/ -> | link to /);
      return { path: path.replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/$/, ''), type: mode[0], executable: /x/.test(mode), link };
    }));
  });
});

const COMPILERS = new Set(['cc', 'c++', 'gcc', 'g++', 'clang', 'clang++', 'make', 'ld', 'as', 'go', 'rustc', 'cargo']);
// Perl's among them, which Git brings, each also by its name with Perl's version and the platform,
// such as `cpan5.36-x86_64-linux-gnu`.
const PACKAGE_MANAGERS = new Set(['apt', 'apt-get', 'aptitude', 'dpkg', 'apk', 'yum', 'dnf', 'rpm', 'pip', 'pip3', 'npm', 'npx', 'yarn', 'pnpm', 'corepack', 'gem', 'cpan', 'cpanp', 'cpanm', 'instmodsh']);
const unversioned = (program) => program.replace(/\d+(\.\d+)*-[a-z0-9_]+-linux-gnu$/, '');
const PROGRAM_FOLDERS = /^(bin|sbin|usr\/bin|usr\/sbin|usr\/local\/bin|usr\/local\/sbin)\/[^/]+$/;
// What Docker puts in every container's file system, which no image holds.
const DOCKER_OWN = /^(dev|proc|sys)(\/|$)|^\.dockerenv$|^etc\/(hosts|hostname|resolv\.conf|mtab)$/;

describe('the core\'s images', () => {
  const entries = {};

  before(async () => {
    for (const image of images) {
      docker(['build', '--quiet', '--file', image.dockerfile, ...Object.entries(image.args).flatMap(([key, value]) => ['--build-arg', `${key}=${value}`]), '--tag', named(image.name), '.']);
      entries[image.name] = await entriesOf(named(image.name));
    }
  }, { timeout: 1_800_000 });

  after(() => {
    spawnSync('docker', ['image', 'rm', ...images.map(({ name }) => named(name))], { stdio: 'ignore' });
  });

  test('builds the service\'s image, which editors and visitors run, and the builder\'s, web\'s, Typesense\'s and the backup\'s', () => {
    assert.deepEqual(images.map(({ name }) => name).sort(), ['konzilo-backup', 'konzilo-builder', 'konzilo-service', 'konzilo-typesense', 'konzilo-web']);
    assert.deepEqual(images.find(({ name }) => name === 'konzilo-service').services, ['editors', 'visitors']);
  });

  test('holds Node and the service\'s code alone in the image visitors run', () => {
    const files = entries['konzilo-service'].filter(({ type, path }) => type !== 'd' && !DOCKER_OWN.test(path));
    // The service's code: what its program loads, and nothing beside it. A package built for one
    // platform, such as sharp's or Sätteri's, is Linux's in the image and this machine's here, so
    // such a package is the same by its name without the platform, and every other file by its path.
    const PLATFORM = /^(node_modules\/(?:@[^/]+\/)?[^/]+?)-(?:darwin|linux|linuxmusl|win32|freebsd|android|wasm32)(?:-[a-z0-9]+)*\/.*$/;
    const plainly = (list) => [...new Set(list.map((path) => path.replace(PLATFORM, '$1-<platform>')))].sort();
    const code = files.filter(({ path }) => path.startsWith('konzilo/')).map(({ path }) => path.slice('konzilo/'.length));
    assert.deepEqual(plainly(code), plainly(serviceFiles(core, ['bin/konzilo-service.js'])));
    assert.ok(code.some((path) => /^node_modules\/@img\/sharp-linux-/.test(path)), 'sharp built for Linux');
    // Node, and the distribution's libraries it runs on, each with its record.
    const rest = files.filter(({ path }) => !path.startsWith('konzilo/'));
    const records = rest.filter(({ path }) => path.startsWith('var/lib/dpkg/status.d/')).map(({ path }) => path.split('/').at(-1)).sort();
    assert.deepEqual(records, ['base-files', 'gcc-12-base', 'libatomic1', 'libc6', 'libgcc-s1', 'libstdc++6']);
    const programs = rest.filter(({ path, executable, type }) => PROGRAM_FOLDERS.test(path) && (executable || type === 'l')).map(({ path }) => path);
    assert.deepEqual(programs, ['usr/local/bin/node']);
    for (const { path } of rest) assert.match(path, /^(usr\/local\/bin\/node|etc\/|lib|usr\/lib|usr\/share\/|var\/lib\/dpkg\/status\.d\/|usr\/libexec\/)/, path);
    assert.ok(!rest.some(({ path }) => /(^|\/)(sh|bash|dash|busybox|git|npm)$/.test(path)), 'no shell, Git or npm');
  });

  test('holds no compiler in any image, and no package manager but the builder\'s npm, which installs a site\'s dependencies', () => {
    for (const { name } of images) {
      const programs = entries[name].filter(({ path }) => PROGRAM_FOLDERS.test(path)).map(({ path }) => path.split('/').at(-1));
      assert.deepEqual(programs.filter((program) => COMPILERS.has(program)), [], `${name}: a compiler`);
      const managers = [...new Set(programs.map(unversioned).filter((program) => PACKAGE_MANAGERS.has(program)))].sort();
      assert.deepEqual(managers, name === 'konzilo-builder' ? ['npm', 'npx'] : [], `${name}: a package manager`);
      // Nor Perl's CPAN module, which installs a module as `cpan` does, by `perl -MCPAN`.
      assert.deepEqual(entries[name].filter(({ path }) => /(^|\/)CPAN\.pm$/.test(path)).map(({ path }) => path), [], `${name}: Perl's CPAN`);
    }
  });

  // The backup runs Node, which runs Git, restic, and restic OpenSSH's client or rclone, each by its
  // path and none through a shell, so that it keeps neither a shell nor Perl, which Git brings, and
  // starts each of them by no shell either.
  test('holds no shell and no Perl in the backup\'s image, and starts each of its programs without one', () => {
    const programs = entries['konzilo-backup'].filter(({ path }) => PROGRAM_FOLDERS.test(path)).map(({ path }) => path.split('/').at(-1));
    assert.deepEqual(programs.filter((program) => /^(sh|bash|rbash|dash|ash|busybox)$|^perl/.test(program)), []);
    // Perl's own library; a program's modules may stay, such as Git's, which nothing can run.
    assert.deepEqual(entries['konzilo-backup'].filter(({ path }) => /^usr\/(share|lib\/[^/]+)\/perl(-base)?\//.test(path)).map(({ path }) => path), [], 'Perl\'s library');
    for (const [program, ...args] of [['node', '--version'], ['git', '--version'], ['restic', 'version'], ['rclone', 'version'], ['ssh', '-V']]) {
      const done = spawnSync('docker', ['run', '--rm', named('konzilo-backup'), program, ...args], { encoding: 'utf8' });
      assert.equal(done.status, 0, `${program}: ${done.stderr}`);
    }
  });

  // Each by the Go versions.env pins, from the makers' tag as Go's module proxy serves it, as the
  // makers build it, so that the scan finds the fixes of that Go's standard library.
  test('builds Caddy and Git LFS from their makers\' tagged source with the pinned Go', () => {
    const caddy = docker(['run', '--rm', named('konzilo-web'), 'caddy', 'build-info']);
    assert.match(caddy, new RegExp(`^go\\tgo${literally(pinned('GO'))}$`, 'm'));
    assert.match(caddy, new RegExp(`^dep\\tgithub\\.com/caddyserver/caddy/v2\\tv${literally(pinned('CADDY'))}\\th1:`, 'm'));
    assert.match(docker(['run', '--rm', named('konzilo-web'), 'caddy', 'version']), new RegExp(`^v${literally(pinned('CADDY'))} h1:`));
    assert.match(caddy, /^build\t-tags=nobadger,nomysql,nopgx$/m);
    assert.match(caddy, /^build\tCGO_ENABLED=0$/m);
    const lfs = docker(['run', '--rm', named('konzilo-builder'), 'git', 'lfs', 'version']);
    assert.match(lfs, new RegExp(`^git-lfs/${literally(pinned('GIT_LFS'))} \\(GitHub; linux [a-z0-9]+; go ${literally(pinned('GO'))}\\)$`, 'm'));
  });

  // Caddy's own image gives its program a file capability, to bind a low port, which a container
  // with every capability dropped cannot start (ADR 0005).
  test('starts the web server\'s Caddy with every capability dropped, since it has no file capability', () => {
    const said = docker(['run', '--rm', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true', '--read-only', named('konzilo-web'), 'caddy', 'version']);
    assert.match(said, /^v\d+\.\d+\.\d+/);
  });
});
