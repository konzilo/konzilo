// The core's images, one per role (ADR 0005), built as Compose and a release build them, for this
// machine's platform, and read file by file: the service's, which `editors` and `visitors` run,
// holds Node and the service's code alone; no image holds a compiler, or a package manager where
// its role allows none, the builder keeping npm alone, which installs a site's dependencies; and
// the web server's Caddy has no file capability, so that it starts with every capability dropped.
// Caddy, Git LFS, restic and rclone are built from their makers' tags by the Go versions.env pins,
// and the backup holds no shell and no Perl. The images go by this run's name, and are removed by it.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { serviceFiles } from '../compose/service/files.js';
import { imagesOf, pins } from '../scripts/images.js';
import { takeTurn } from '../scripts/turn.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// The machine's one turn, before anything starts, where the run has none (scripts/turn.js).
await takeTurn();

const TAG = `images-${process.pid}`;
const images = imagesOf(readFileSync(`${core}compose/compose.yaml`, 'utf8'), pins());
const named = (name) => `${name}:${TAG}`;
// The build information Go writes into a program, read from its file in `image`: the Go it was
// built with, each module by its version, the module of its program first, and how it was built.
const goBuildOf = (image, path) => {
  const container = docker(['create', image, 'none']).trim();
  try {
    // A tar of the one file, whose bytes it holds as they are.
    const bytes = spawnSync('docker', ['cp', `${container}:${path}`, '-'], { maxBuffer: 1 << 28 }).stdout;
    // Its header, `\xff Go buildinf:` and 18 bytes more, then two strings, each after its length.
    let at = bytes.indexOf(Buffer.from('\xff Go buildinf:', 'latin1'));
    assert.ok(at >= 0, `${path} has Go's build information`);
    at += 32;
    const text = () => {
      let length = 0;
      for (let shift = 0; ; shift += 7) {
        const byte = bytes[at++];
        length |= (byte & 0x7f) << shift;
        if (byte < 0x80) break;
      }
      at += length;
      return bytes.subarray(at - length, at).toString('utf8');
    };
    const go = text();
    const info = text();
    return {
      go,
      modules: Object.fromEntries([...info.matchAll(/^(?:mod|dep)\t(\S+)\t(\S+)/gm)].map(([, module, version]) => [module, version])),
      build: [...info.matchAll(/^build\t(.+)$/gm)].map(([, setting]) => setting),
    };
  } finally {
    docker(['rm', container]);
  }
};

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

  // Each by the Go versions.env pins, from its makers' tag as Go's module proxy serves it, as its
  // makers build their release, so that the scan finds the fixes of that Go's standard library; and
  // with each module raised that versions.env raises, for a fix its makers have not released.
  test('builds Caddy, Git LFS, restic and rclone from their makers\' tags with the pinned Go, and raises the modules with a fix not yet released', () => {
    const pinned = pins();
    const programs = [
      { image: 'konzilo-web', path: '/usr/bin/caddy', module: 'github.com/caddyserver/caddy/v2', version: pinned.CADDY, raised: ['golang.org/x/net', 'github.com/klauspost/compress'], tags: 'nobadger,nomysql,nopgx', says: ['caddy', 'version'], saying: `v${pinned.CADDY} ` },
      { image: 'konzilo-builder', path: '/usr/local/bin/git-lfs', module: 'github.com/git-lfs/git-lfs/v3', version: pinned.GIT_LFS, raised: ['golang.org/x/net', 'github.com/klauspost/compress'], says: ['git', 'lfs', 'version'], saying: `git-lfs/${pinned.GIT_LFS} (GitHub; linux ` },
      { image: 'konzilo-backup', path: '/usr/local/bin/restic', module: 'github.com/restic/restic', version: pinned.RESTIC, raised: ['golang.org/x/net', 'github.com/pierrec/lz4/v4'], tags: 'selfupdate,disable_grpc_modules', says: ['restic', 'version'], saying: `restic ${pinned.RESTIC} compiled with go${pinned.GO} ` },
      { image: 'konzilo-backup', path: '/usr/local/bin/rclone', module: 'github.com/rclone/rclone', version: pinned.RCLONE, raised: ['golang.org/x/net', 'github.com/pierrec/lz4/v4', 'github.com/gabriel-vasile/mimetype'], says: ['rclone', 'version'], saying: `rclone v${pinned.RCLONE}\n` },
    ];
    const RAISED = { 'golang.org/x/net': pinned.X_NET, 'github.com/klauspost/compress': pinned.KLAUSPOST_COMPRESS, 'github.com/pierrec/lz4/v4': pinned.PIERREC_LZ4, 'github.com/gabriel-vasile/mimetype': pinned.MIMETYPE };
    for (const { image, path, module, version, raised, tags, says, saying } of programs) {
      const built = goBuildOf(named(image), path);
      assert.equal(built.go, `go${pinned.GO}`, path);
      assert.equal(built.modules[module], `v${version}`, path);
      for (const one of raised) assert.equal(built.modules[one], `v${RAISED[one]}`, `${path}: ${one}`);
      assert.ok(built.build.includes('CGO_ENABLED=0'), path);
      assert.ok(built.build.includes('-trimpath=true'), path);
      if (tags) assert.ok(built.build.includes(`-tags=${tags}`), `${path}: ${built.build.join(' ')}`);
      // And knows its own version, as its makers' release says it.
      assert.ok(docker(['run', '--rm', named(image), ...says]).startsWith(saying), `${path} says its version`);
    }
  });

  // Caddy's own image gives its program a file capability, to bind a low port, which a container
  // with every capability dropped cannot start (ADR 0005).
  test('starts the web server\'s Caddy with every capability dropped, since it has no file capability', () => {
    const said = docker(['run', '--rm', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true', '--read-only', named('konzilo-web'), 'caddy', 'version']);
    assert.match(said, /^v\d+\.\d+\.\d+/);
  });
});
