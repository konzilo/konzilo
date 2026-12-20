// What the gate's acceptance files run on, read from the gate's clone and the machine, so that the
// gate can tell whether a file's pass still holds (scripts/gate-passes.js, ADR 0102): each part a
// value, or null where it cannot be read, which runs the file.
//
//   own       each acceptance file's text, with the acceptance files it imports
//   shared    the rest of the tree, every other acceptance file and the files' time budgets apart
//   resolved  the versions a site's install resolves now, by npm in a site new-site makes
//   images    the digests of the five images a site builds, by their layers and configuration
//   node, docker, browsers, system, profile
//
// The images and the versions are read from a site new-site makes in the clone, its images built
// and removed by name, which needs the machine's turn (scripts/turn.js); the rest needs no Docker.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { release, tmpdir } from 'node:os';
import { join } from 'node:path';

import { BUDGETS_FILE } from './gate-budgets.js';
import { removeByName } from './teardown.js';

const hash = (lines) => createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);

const read = (command, args, options = {}) => {
  const run = spawnSync(command, args, { encoding: 'utf8', ...options });
  return run.status === 0 ? run.stdout.trim() : null;
};

// An acceptance test file, which runs alone, in a process of its own.
export const ACCEPTANCE_FILE = /^acceptance\/[^/]+\.test\.[cm]?js$/;

// The acceptance files of the commit checked out in `clone`, each by its own text and the texts of
// the acceptance files it imports, and the rest of the tree as one: { files, own, shared }, or
// null where git cannot list it.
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
  for (const file of blobs.keys()) {
    const seen = new Set([file]);
    for (const path of seen) for (const next of imports(path)) seen.add(next);
    own[file] = hash([...seen].sort().map((path) => `${path} ${blobs.get(path)}`));
  }
  return { files: [...blobs.keys()].sort(), own, shared: hash(rest) };
}

// The versions a lock names, each package by its place, version and integrity, as one value; a
// package that a path names, such as the core in a site of its checkout, by its place and version,
// since its bytes are the tree's.
export function resolvedFrom(lock) {
  const entries = Object.entries(lock?.packages ?? {}).filter(([place]) => place !== '');
  if (entries.length === 0) return null;
  return hash(entries.map(([place, { version, integrity, resolved }]) => `${place}@${version ?? ''}${String(resolved ?? '').startsWith('file:') ? '' : `@${integrity ?? ''}`}`).sort());
}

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

// The profile the clone's harness makes its sites in (acceptance/lib/failure-watch.js).
export function profileOf(clone) {
  return read(process.execPath, ['--input-type=module', '-e', `const { PROFILE } = await import(${JSON.stringify(join(clone, 'acceptance/lib/failure-watch.js'))}); process.stdout.write(String(PROFILE ?? ''))`]) || null;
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

// The versions a site resolves now and its images' digests, from a site new-site makes in `clone`:
// its install resolved by npm, with no install, and its five images built by Compose, as a site's
// start builds them, read by their layers and configuration, which a build from Docker's cache
// keeps, and removed by name. { resolved, images, ms }, each null where it could not be read.
// `keep({ directory, env })`, where given, is handed the probe site once its images are read, so
// that the run can keep them as its candidate's (scripts/candidate-images.js).
export function probeOf(clone, { say = (line) => process.stderr.write(`${line}\n`), keep } = {}) {
  const began = Date.now();
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-gate-probe-')));
  const name = `gate-probe-${process.pid}`;
  const directory = join(folder, name);
  const env = { ...process.env };
  for (const setting of ['KONZILO_PEOPLE', 'KONZILO_ACCOUNT', 'KONZILO_LOCAL_HOST', 'COMPOSE_PROJECT_NAME']) delete env[setting];
  const images = ROLES.map((role) => `konzilo-${role}:${name}`);
  let resolved = null;
  let built = null;
  try {
    if (spawnSync(join(clone, 'bin/new-site'), [name], { cwd: folder, stdio: 'pipe', env }).status !== 0) {
      say('gate: new-site failed, so what a site resolves and builds cannot be told');
      return { resolved: null, images: null, ms: Date.now() - began };
    }
    if (spawnSync('npm', ['install', '--package-lock-only', '--install-links', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: directory, stdio: ['ignore', 'ignore', 'inherit'], env }).status === 0) {
      try {
        resolved = resolvedFrom(JSON.parse(readFileSync(join(directory, 'package-lock.json'), 'utf8')));
      } catch {
        resolved = null;
      }
    }
    if (resolved === null) say('gate: the versions a site resolves could not be read');
    // What the build says goes to the gate's output only where it failed.
    const build = spawnSync('docker', ['compose', 'build', '--quiet'], { cwd: directory, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
    if (build.status !== 0) say(`gate: the probe site's images did not build:\n${(build.stderr ?? '').split('\n').slice(-20).join('\n')}`);
    else {
      const digests = images.map((image) => {
        const inspected = read('docker', ['image', 'inspect', image, '--format', '{{json .}}']);
        return inspected && digestOf(JSON.parse(inspected));
      });
      built = digests.every(Boolean) ? hash(digests.map((digest, at) => `${ROLES[at]} ${digest}`)) : null;
    }
    if (built === null) say("gate: the images' digests could not be read");
    else if (keep && !keep({ directory, env })) say('gate: the images could not be kept for the sites, so each site builds its own');
    return { resolved, images: built, ms: Date.now() - began };
  } finally {
    removeByName({ images: existsSync(directory) ? images : [], folders: [folder] });
  }
}

// What the files of `clone` run on now: { files, own, parts }, `parts` the gate's, the same for
// every file; with `probe`, the versions a site resolves and the images' digests too, which need
// the turn, else neither, which runs every file.
export function identityOf(clone, { probe = true, say, keep } = {}) {
  const tree = treeOf(clone);
  const probed = probe ? probeOf(clone, { say, keep }) : { resolved: null, images: null, ms: 0 };
  return {
    files: tree?.files ?? [],
    own: tree?.own ?? {},
    probeMs: probed.ms,
    parts: {
      shared: tree?.shared ?? null,
      resolved: probed.resolved,
      images: probed.images,
      node: process.version,
      docker: dockerOf(),
      browsers: browsersOf(clone),
      system: systemOf(),
      profile: profileOf(clone),
    },
  };
}
