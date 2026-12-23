// What the gate's acceptance files run on, read from the gate's clone and the machine, so that the
// gate can tell whether a file's pass still holds (scripts/gate-passes.js, ADR 0102): each part a
// value, or null where it cannot be read, which runs the file.
//
//   own       each acceptance file's text, with the acceptance files it imports
//   shared    the rest of the tree, every other acceptance file and the files' time budgets apart
//   resolved  the versions a site's code runs on, the core's dependencies by the core's lock, as
//             the builder's image installs them for every site, whose own files list neither
//   images    the digests of the five images a site builds, by their layers and configuration
//   packages  the distribution's packages those images hold, by their package managers' records
//   node, docker, browsers, system
//
// The images are read from a site `konzilo new-site` makes in the clone, its images built and
// removed by name, which needs the machine's turn (scripts/turn.js); the rest needs no Docker.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { release, tmpdir } from 'node:os';
import { join } from 'node:path';

import { siteCompose, siteComposeEnvironment } from '../src/site-compose.js';
import { BUDGETS_FILE } from './gate-budgets.js';
import { removeByName } from './teardown.js';

const hash = (lines) => createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);

const read = (command, args, options = {}) => {
  const run = spawnSync(command, args, { encoding: 'utf8', ...options });
  return run.status === 0 ? run.stdout.trim() : null;
};

// Docker's command `args`, in `cwd` with `env`: { status, stdout, stderr }, its output text unless
// `encoding` is 'buffer'.
const onThisMachine = (args, { cwd, env, encoding = 'utf8' } = {}) => spawnSync('docker', args, { cwd, env, encoding, maxBuffer: 256 * 1024 * 1024 });

// An acceptance test file, which runs alone, in a process of its own.
export const ACCEPTANCE_FILE = /^acceptance\/[^/]+\.test\.[cm]?js$/;

// The acceptance files of the commit checked out in `clone`, each by its own text and the texts of
// the acceptance files it imports, which `texts` names, and the rest of the tree as one: { files,
// own, texts, shared }, or null where git cannot list it.
export function treeOf(clone) {
  const listing = read('git', ['ls-tree', '-r', '--full-tree', 'HEAD'], { cwd: clone, maxBuffer: 64 * 1024 * 1024 });
  if (listing === null) return null;
  const blobs = new Map();
  const rest = [];
  for (const line of listing.split('\n').filter(Boolean)) {
    const path = line.slice(line.indexOf('\t') + 1);
    if (ACCEPTANCE_FILE.test(path)) blobs.set(path, line.split(/\s+/)[2]);
    // A file's time budget is what the gate holds its run to, and nothing the run reads (ADR 0106).
    else if (path !== BUDGETS_FILE) rest.push(line);
  }
  // What a file imports of the other acceptance files, which then is no other independent file.
  const imports = (file) => {
    let text = '';
    try {
      text = readFileSync(join(clone, file), 'utf8');
    } catch {
      return [];
    }
    return [...text.matchAll(/(?:from\s*|import\s*\(\s*)['"]\.\/([^'"/]+\.test\.[cm]?js)['"]/g)].map(([, name]) => `acceptance/${name}`).filter((path) => blobs.has(path));
  };
  const own = {};
  const texts = {};
  for (const file of blobs.keys()) {
    const seen = new Set([file]);
    for (const path of seen) for (const next of imports(path)) seen.add(next);
    texts[file] = [...seen].sort();
    own[file] = hash(texts[file].map((path) => `${path} ${blobs.get(path)}`));
  }
  return { files: [...blobs.keys()].sort(), own, texts, shared: hash(rest) };
}

// The versions a lock names, each package by its place, version and integrity, as one value; a
// package that a path names, such as the core in a site of its checkout, by its place alone, since
// its bytes and its version are the tree's, which the files' reach compares (scripts/gate-reach.js).
export function resolvedFrom(lock) {
  const entries = Object.entries(lock?.packages ?? {}).filter(([place]) => place !== '');
  if (entries.length === 0) return null;
  return hash(entries.map(([place, { version, integrity, resolved }]) => (String(resolved ?? '').startsWith('file:') ? place : `${place}@${version ?? ''}@${integrity ?? ''}`)).sort());
}

// Where an image keeps the record of its distribution's packages: Debian's, as dpkg writes it or
// as an image with no package manager keeps it, and Alpine's.
const PACKAGE_RECORDS = ['/var/lib/dpkg/status', '/var/lib/dpkg/status.d', '/lib/apk/db/installed'];

// The regular files of a tar, each { name, bytes }, by its headers alone.
export function tarFiles(bytes) {
  const files = [];
  let at = 0;
  let longName = null;
  while (at + 512 <= bytes.length) {
    const header = bytes.subarray(at, at + 512);
    if (header.every((byte) => byte === 0)) break;
    const text = (from, to) => header.subarray(from, to).toString('utf8').replace(/\0.*$/s, '');
    const size = Number.parseInt(text(124, 136).trim() || '0', 8);
    const type = text(156, 157) || '0';
    const prefix = text(345, 500);
    const name = longName ?? (prefix ? `${prefix}/${text(0, 100)}` : text(0, 100));
    const body = bytes.subarray(at + 512, at + 512 + size);
    longName = null;
    if (type === 'L') longName = body.toString('utf8').replace(/\0.*$/s, '');
    else if (type === '0') files.push({ name, bytes: Buffer.from(body) });
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

// The distribution's packages each of `images` holds, by the record its package manager keeps, as
// one value, or null where an image could not be read: what a build of an image from a cache that
// lost its layers changes, apart from the tree's files in it, which the files' reach compares.
// `docker` runs Docker's command.
export function packagesOf(images, { docker = onThisMachine } = {}) {
  const records = [];
  for (const [at, image] of images.entries()) {
    const name = `${image.replace(/[^a-z0-9]+/gi, '-')}-packages-${process.pid}-${at}`;
    if (docker(['create', '--name', name, image, '/nonexistent']).status !== 0) return null;
    try {
      for (const path of PACKAGE_RECORDS) {
        const copied = docker(['cp', `${name}:${path}`, '-'], { encoding: 'buffer' });
        if (copied.status !== 0) continue;
        for (const file of tarFiles(copied.stdout)) records.push(`${image.split(':')[0]} ${path} ${file.name} ${createHash('sha256').update(file.bytes).digest('hex')}`);
      }
    } finally {
      removeByName({ containers: [name] }, { docker });
    }
  }
  return hash(records.sort());
}

// The Node this run's processes run on, by its version alone, as the gate record holds it in what a
// gate read and in runs of a file alone, so that the two can be compared (scripts/gate-passes.js).
export const nodeOf = () => process.version;

// What an entry of the record says of its Node, by what onPinnedNode() gave: that version, and
// beside it, for a person to read and compared with nothing, its program and how it was chosen
// (scripts/pinned-node.js).
export const nodeEntry = ({ path, chosen, why }) => ({ node: nodeOf(), nodeProgram: { path, chosen, why } });

// The browsers a clone's Playwright installs, by name, revision and version.
export function browsersOf(clone) {
  try {
    const { browsers } = JSON.parse(readFileSync(join(clone, 'node_modules/playwright-core/browsers.json'), 'utf8'));
    return browsers.map(({ name, revision, browserVersion }) => `${name} ${revision}${browserVersion ? ` (${browserVersion})` : ''}`).sort().join('; ');
  } catch {
    return null;
  }
}

// Docker as this machine runs it: its engine, Compose, its machine's system, kernel, processors and
// memory, any of which can change how a test runs.
export function dockerOf() {
  const engine = read('docker', ['version', '--format', '{{.Server.Version}} {{.Server.Platform.Name}}']);
  const compose = read('docker', ['compose', 'version', '--short']);
  const machine = read('docker', ['info', '--format', '{{.OperatingSystem}}; kernel {{.KernelVersion}}; {{.NCPU}} processors; {{.MemTotal}} bytes']);
  return engine && compose && machine ? `${engine}; Compose ${compose}; ${machine}` : null;
}

// The system the gate runs on, its version and build, and the processor's kind.
export function systemOf() {
  if (process.platform !== 'darwin') return `${process.platform} ${release()} ${process.arch}`;
  const version = read('sw_vers', ['-productVersion']);
  const build = read('sw_vers', ['-buildVersion']);
  return version && build ? `macOS ${version} (${build}) ${process.arch}` : null;
}

const ROLES = ['web', 'builder', 'service', 'typesense', 'backup'];

// What an image holds, from what `docker image inspect` says of it: its layers and its
// configuration, without the labels Compose gives an image it builds, which name the project that
// built it and, of the services that share the image, whichever Compose built it for last, rather
// than anything in it.
export function digestOf(inspected) {
  const config = { ...(inspected?.Config ?? {}) };
  config.Labels = Object.fromEntries(Object.entries(config.Labels ?? {}).filter(([label]) => !label.startsWith('com.docker.compose.')));
  return JSON.stringify([inspected?.RootFS?.Layers ?? null, config]);
}

// The versions a site's code runs on, by the core's lock in `clone`, and the images' digests and
// packages, from a site `konzilo new-site` makes in `clone`: its five images built by Compose with
// the clone's Compose file and the site's own settings, as a site's start builds them, once the
// site's folder holds them (src/site-compose.js), read by their layers and configuration, which a
// build from Docker's cache keeps, and by their packages, and removed by name. { resolved, images,
// packages, ms }, each null where it could not be read. `keep({ directory, env })`, where given, is
// handed the probe site, its folder and the environment its Compose commands run in, once its
// images are read, so that the run can keep them as its candidate's (scripts/candidate-images.js).
// `docker` runs Docker's command.
export function probeOf(clone, { say = (line) => process.stderr.write(`${line}\n`), keep, docker = onThisMachine } = {}) {
  const began = Date.now();
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-gate-probe-')));
  const name = `gate-probe-${process.pid}`;
  const directory = join(folder, name);
  const shell = { ...process.env, KONZILO_CORE: clone };
  for (const setting of ['KONZILO_PEOPLE', 'KONZILO_ACCOUNT', 'KONZILO_LOCAL_HOST', 'COMPOSE_PROJECT_NAME', 'COMPOSE_FILE', 'COMPOSE_ENV_FILES', 'KONZILO_SITE_DIR', 'KONZILO_RELEASE']) delete shell[setting];
  const images = ROLES.map((role) => `konzilo-${role}:${name}`);
  const inspect = (image) => {
    const run = docker(['image', 'inspect', image, '--format', '{{json .}}']);
    return run.status === 0 ? run.stdout.trim() : null;
  };
  let resolved = null;
  let built = null;
  let packages = null;
  try {
    if (spawnSync(process.execPath, [join(clone, 'bin/konzilo.js'), 'new-site', name], { cwd: folder, stdio: 'pipe', env: shell }).status !== 0) {
      say('gate: konzilo new-site failed, so what a site builds cannot be told');
      return { resolved: null, images: null, packages: null, ms: Date.now() - began };
    }
    // The site's settings, which name its project and its images, are read once its folder holds
    // them. The images are the same whoever builds them, so the person is not asked after.
    const env = siteComposeEnvironment({ site: directory, env: shell, user: null });
    try {
      resolved = resolvedFrom(JSON.parse(readFileSync(join(clone, 'package-lock.json'), 'utf8')));
    } catch {
      resolved = null;
    }
    if (resolved === null) say('gate: the versions a site\'s code runs on could not be read');
    // What the build says goes to the gate's output only where it failed.
    const build = docker(siteCompose(directory, ['build', '--quiet']), { cwd: directory, env });
    if (build.status !== 0) say(`gate: the probe site's images did not build:\n${String(build.stderr ?? '').split('\n').slice(-20).join('\n')}`);
    else {
      const digests = images.map((image) => {
        const inspected = inspect(image);
        return inspected && digestOf(JSON.parse(inspected));
      });
      built = digests.every(Boolean) ? hash(digests.map((digest, at) => `${ROLES[at]} ${digest}`)) : null;
      packages = packagesOf(images, { docker });
    }
    if (built === null) say("gate: the images' digests could not be read");
    else if (keep && !keep({ directory, env })) say('gate: the images could not be kept for the sites, so each site builds its own');
    if (packages === null) say("gate: the images' packages could not be read");
    return { resolved, images: built, packages, ms: Date.now() - began };
  } finally {
    removeByName({ images: existsSync(directory) ? images : [], folders: [folder] }, { docker });
  }
}

// What the files of `clone` run on now: { files, own, texts, parts }, `parts` the gate's, the same for
// every file; with `probe`, the versions a site resolves and the images' digests too, which need
// the turn, else neither, which runs every file.
export function identityOf(clone, { probe = true, say, keep } = {}) {
  const tree = treeOf(clone);
  const probed = probe ? probeOf(clone, { say, keep }) : { resolved: null, images: null, packages: null, ms: 0 };
  return {
    files: tree?.files ?? [],
    own: tree?.own ?? {},
    texts: tree?.texts ?? {},
    probeMs: probed.ms,
    parts: {
      shared: tree?.shared ?? null,
      resolved: probed.resolved,
      images: probed.images,
      packages: probed.packages,
      node: nodeOf(),
      docker: dockerOf(),
      browsers: browsersOf(clone),
      system: systemOf(),
    },
  };
}
