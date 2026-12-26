#!/usr/bin/env node
// The release's images (ADR 0005, ADR 0011): the core's images, one per role, as compose.yaml builds
// them, for each platform of PLATFORMS under one index digest, each with a list of its contents
// and scanned, the release stopped on a known vulnerability rated critical or high for which a fix
// is available, unless compose/accepted-vulnerabilities.json lets it through for a time and a
// reason; then pushed to a registry, signed by the core's maintainers' key, the list of each
// platform's contents attested by the same key, and tagged with the version; and the release's
// Compose files, the core's with each image by its digest, in a tarball with every file of the
// core they name, which the release store keeps as the release's core/, and Konzilo's command runs
// every Compose command on a site with (src/site-compose.js), signed by the same key as the
// release's package, the twin of it that a release below 1.0.0 carries, the line that installs a
// site and the script that gives a developer's computer Konzilo's command are, each signature a
// bundle beside its file, `<file>.sigstore.json`.
// docs/agents/release.md runs it at a release, against GitHub's registry, and the server test
// against a registry of its own (server/site.test.js).
//
// Nothing reaches the registry before the scan passes, and nothing there bears the version's tag
// before it is signed, so that a release the scan stops leaves no tag anywhere. Docker's own
// builder pushes by a tag alone, so each image is built into a registry of the release's own on
// this machine, the stage, which goes when the release ends; listed there and scanned; then copied
// into the registry by its digest alone, signed there, and only then tagged.
//
// The tools run from their images, which versions.env pins by digest: cosign signs, syft lists,
// grype scans, and the stage is Docker's registry. Signatures and attestations are written to the
// registry beside each image, in no transparency log, so that checking one needs the registry and
// the public key alone (src/core-signatures.js).
//
//   images.js release --registry <registry> --version <X.Y.Z> --out <folder> --key <cosign.key>
//                     [--package <konzilo-core-X.Y.Z.tgz>] [--network <network>] [--auth <folder>]
//   images.js check --key <cosign.pub> --out <folder> [--network <network>] [<file>...]
//   images.js scan [--out <folder>]
//
// `--registry` is where the images go, such as ghcr.io/konzilo or 127.0.0.1:5000/konzilo, the
// latter's plain HTTP being taken for a registry on the loopback alone. `--network` runs each tool
// that reaches the registry in another's network, such as `container:<registry>` for a registry in
// a container whose ports are those of this machine's loopback. `--auth` is a folder with a Docker
// config.json that signs the tools in to the registry; Docker's own copy and tag go by Docker's
// own sign-in. The signing key's password is COSIGN_PASSWORD in the environment. `--out` gets
// images.json, what was pushed; lists/ and scans/, each platform's list of contents, as SPDX, with
// what syft found of its distribution, and grype's findings; konzilo-compose-<version>.tgz;
// konzilo-install.sh, the line that installs a site; and konzilo-computer.sh, the script that gives a
// developer's computer Konzilo's command; each with the bundle of its signature beside it.
// `--package` names the release's package, whose signature goes beside it, and beside it too, below
// 1.0.0, its twin under its former name, made of it here (scripts/package-twin.js), with its own.
//
// `check` reads what the release `--out` records as anyone does, signed out: with a Docker config
// of its own and empty, it pulls each image for each platform, checks each signature and each
// list's attestation against the public key, that the version's tag names the image signed, and
// each of the files given against the bundle of its signature.
//
// `scan` is the release's scan alone, for before the gate, so that what would stop the release is
// found before hours are spent on what a raise makes run again: it asks each maker's registry for
// a newer patch of the images the core takes as their makers build them, those no scan here reads
// among them (scripts/makers-images.js), and then builds, lists and scans the core's images as
// `release` does, in a registry of its own, publishes nothing and needs no key. It exits 0 where
// nothing found would stop a release, a newer patch being told and no more, and 1 where the scan
// would, or where it cannot tell of a maker's image. `--out` keeps lists/ and scans/, which else go
// with the run.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isCollection, isPair, parse, parseDocument, visit } from 'yaml';

import { cosignImage, dockerHere, howItEnded, manifestOf, onLoopback, PLATFORMS, toolRun, verifyFiles, verifyImages } from '../src/core-signatures.js';
import { askMakers, makersImages } from './makers-images.js';
import { makeTwin } from './package-twin.js';
import { onPinnedNode } from './pinned-node.js';
import { pinsNow } from './pins.js';
import { runFolder, sweepFolders } from './run-folders.js';
import { takeTurn } from './turn.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

export { PLATFORMS };

// By code units, since a sort by the machine's language would differ between machines.
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Runs `command` with `args`, its output to this one's, or, with `capture`, gives what it printed;
// where it fails, an error that says `what` it did and how it ended, what the command said on
// standard error being this one's. It runs in the core's folder, or in `cwd`.
export function run(command, args, { capture = false, input, env, cwd = ROOT, what = `${command} ${args[0] ?? ''}`.trim() } = {}) {
  const done = spawnSync(command, args, { cwd, input, env: env ?? process.env, encoding: 'utf8', maxBuffer: 1 << 30, stdio: [input === undefined ? 'ignore' : 'pipe', capture ? 'pipe' : 'inherit', 'inherit'] });
  if (done.error) throw new Error(`${what}: ${done.error.message}`);
  if (done.status !== 0) throw new Error(`${what}: ${howItEnded(done.status, done.signal)}`);
  return done.stdout;
}

// The pins of versions.env, KEY to value, read once.
let pinsRead;
export const pins = () => (pinsRead ??= pinsNow());

// `text` with each `${NAME}` put in from `given`, KEY to value.
const withPins = (text, given) => String(text).replace(/\$\{([A-Z][A-Z0-9_]*)\}/g, (_, name) => {
  if (!Object.hasOwn(given, name)) throw new Error(`versions.env pins no ${name}`);
  return given[name];
});

// The images the core's Compose file `text` builds, each once, in the order of the services that
// first build it: { name, dockerfile, args, services }, `name` the image's name before its tag.
export function imagesOf(text, given) {
  const images = new Map();
  for (const [service, { build, image }] of Object.entries(parse(text, { merge: true }).services)) {
    if (!build) continue;
    const name = /^(konzilo-[a-z]+):\$\{KONZILO_SITE\}$/.exec(image ?? '')?.[1];
    if (!name) throw new Error(`${service} builds an image it does not name konzilo-<role>:\${KONZILO_SITE}: ${image}`);
    const args = Object.fromEntries(Object.entries(build.args ?? {}).map(([key, value]) => [key, withPins(value, given)]));
    const known = images.get(name);
    if (known && (known.dockerfile !== build.dockerfile || JSON.stringify(known.args) !== JSON.stringify(args))) throw new Error(`${service} builds ${name} otherwise than ${known.services[0]}`);
    if (known) known.services.push(service);
    else images.set(name, { name, dockerfile: build.dockerfile, args, services: [service] });
  }
  return [...images.values()];
}

// The image the service `service` of the core's Compose file `text` runs, by the reference it names
// it by, each `${NAME}` put in from `given`, such as Forgejo's, which no release builds.
export function serviceImageOf(text, service, given) {
  const { image } = parse(text, { merge: true }).services[service] ?? {};
  if (!image) throw new Error(`the Compose file has no service ${service} that names its image`);
  return withPins(image, given);
}

// The core's Compose file `text` as YAML that knows where each part of it stands, or an error that
// says what in it is none.
const composeDocument = (text) => {
  const document = parseDocument(text, { merge: true });
  if (document.errors.length > 0) throw document.errors[0];
  return document;
};

// Where a node of such a document ends, its last part's end where it is written over lines, since
// what YAML counts to the whole may hold the comments after it.
const endOf = (node) => {
  const last = isCollection(node) && !node.flow ? node.items.at(-1) : null;
  if (!last) return node.range[1];
  return endOf(isPair(last) ? last.value ?? last.key : last);
};

// The core's Compose file `text`, as a release carries it: each image it builds by `references`,
// name to its reference by digest, no build, and no mount of a checkout of the core, a core pinned
// by a release being the package in the site's own folder; every other character as it is. What to
// change is found in the YAML the text is, as Compose reads it, whatever its comments and its
// layout, since a change to those alone runs no acceptance file again (scripts/gate-effect.js).
function released(text, references) {
  const cuts = [];
  // The whole lines from `start` to `end`, which nothing else but a comment may share.
  const cutLines = (start, end, what) => {
    const from = text.lastIndexOf('\n', start - 1) + 1;
    const to = text.indexOf('\n', end);
    const after = text.slice(end, to === -1 ? undefined : to);
    if (!/^\s*(?:-\s+)?$/.test(text.slice(from, start)) || !/^\s*(?:#.*)?$/.test(after)) throw new Error(`${what} shares a line with something else, which the release's Compose file could not keep`);
    cuts.push([from, to === -1 ? text.length : to + 1, '']);
  };
  visit(composeDocument(text), {
    Pair(_, { key, value }, path) {
      if (key?.value !== 'build' || !value || path.length < 3) return undefined;
      cutLines(key.range[0], endOf(value), 'a build');
      return visit.SKIP;
    },
    Scalar(key, node) {
      if (typeof node.value !== 'string') return;
      if (key !== 'key' && node.value === '${KONZILO_CORE}:${KONZILO_CORE}:ro') cutLines(node.range[0], node.range[1], 'the mount of the core');
      const image = /^(konzilo-[a-z]+):\$\{KONZILO_SITE\}$/.exec(node.value)?.[1];
      if (!image) return;
      const reference = references[image];
      if (!reference) throw new Error(`no reference by digest for ${image}`);
      if (!/^[^\s@]+:[^\s@:/]+@sha256:[0-9a-f]{64}$/.test(reference)) throw new Error(`${image}'s reference has no tag and digest: ${reference}`);
      cuts.push([node.range[0], node.range[1], reference]);
    },
  });
  let made = text;
  for (const [from, to, put] of cuts.sort(([one], [other]) => other - one)) made = `${made.slice(0, from)}${put}${made.slice(to)}`;
  return made;
}

// Holds the Compose file `text` made for a release to what a release is: nothing built, each of the
// core's images by its digest, and no checkout of the core mounted.
function assertReleased(text) {
  const core = /^\$(?:KONZILO_CORE|\{KONZILO_CORE[^}]*\})(?:\/\.?)?(?::|$)/;
  for (const [name, service] of Object.entries(composeDocument(text).toJS().services ?? {})) {
    if (service?.build) throw new Error(`${name} still builds, in the release's Compose file`);
    if (/konzilo-/.test(service?.image ?? '') && !/@sha256:[0-9a-f]{64}$/.test(service.image)) throw new Error(`${name} runs ${service.image}, not the release's image by its digest`);
    if ((service?.volumes ?? []).some((mount) => core.test(mount?.source ?? mount))) throw new Error(`${name} still mounts the core, in the release's Compose file`);
  }
}

// The core's own Compose files, by what releaseCompose() and writeComposeAsset() call each: the
// file every site runs, the server overlay, and the overlay of a local copy for a person on
// Linux of another user ID than 1000, or whose Docker runs rootless, which no server uses (ADR 0011).
const COMPOSE_FILES = { compose: 'compose/compose.yaml', server: 'compose/server.yaml', person: 'compose/person.yaml' };

// The release's Compose files, `compose.yaml`, `server.yaml` and `person.yaml`, from the core's
// texts `compose`, `server` and `person`, each image the core builds by `references`, for the
// release `version`.
export function releaseCompose({ compose, server, person, references, version }) {
  const header = (what) => [
    `# ${what} of Konzilo ${version}'s release: the core's, with each image it builds named by the`,
    '# digest the release pushed, signed and scanned, and nothing built or mounted from a checkout of',
    '# the core. The release store keeps it, with the files of the core it names, as the release\'s',
    '# core/, and Konzilo\'s command runs every Compose command on a site with it, so that a site holds',
    '# no Compose file of Konzilo\'s (compose/README.md, Konzilo\'s command on a computer).',
    '#',
  ].join('\n');
  const made = {
    compose: `${header('The Compose file')}\n${released(compose, references)}`,
    server: `${header('The server overlay')}\n${released(server, references)}`,
    person: `${header('The overlay for a person\'s own files')}\n${released(person, references)}`,
  };
  for (const text of Object.values(made)) assertReleased(text);
  return made;
}

// The paths of the core that the Compose files `texts` name, each once, in their order: by what the
// files say, and by no comment in them.
export function filesNamed(texts) {
  const paths = new Set();
  for (const text of texts) {
    visit(composeDocument(text), {
      Scalar(_, { value }) {
        for (const [, path] of String(value).matchAll(/\$\{KONZILO_CORE\}\/([^\s:}]+)/g)) paths.add(path);
      },
    });
  }
  return [...paths];
}

// The paths, from the checkout `root`, of what a release carries beside its package for Compose:
// versions.env, with scripts/versions, its one reader, by which a server reads the pins of the
// release its site pins; the lock of the package's dependencies, by which the `konzilo` command on
// a server installs them, each checked against its integrity (ADR 0012); the Compose files, and
// every other file below compose/ that they name, none of what an image is built of.
export function releaseFiles(root) {
  const files = ['versions.env', 'scripts/versions', 'package-lock.json'];
  const below = (folder) => {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true }).sort((a, b) => byText(a.name, b.name))) {
      const path = `${folder}/${entry.name}`;
      if (entry.isDirectory()) below(path);
      else if (entry.isFile()) files.push(path);
    }
  };
  files.push(...Object.values(COMPOSE_FILES));
  for (const path of filesNamed(Object.values(COMPOSE_FILES).map((file) => readFileSync(join(root, file), 'utf8')))) {
    if (files.includes(path) || files.some((file) => file.startsWith(`${path}/`))) continue;
    if (statSync(join(root, path)).isDirectory()) below(path);
    else files.push(path);
  }
  return files;
}

const SERIOUS = new Set(['Critical', 'High']);

// How far ahead of a release's day an acceptance may run: six weeks, by when it is looked at again.
const ACCEPTED_DAYS = 42;

// The ISO date `days` after the ISO date `day`.
const daysAfter = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

// The scan's verdict on `scans`, [{ image, platform, matches, distribution, osPackages }], grype's
// findings in each platform's list of contents, the distribution the list names, or null, and how
// many of its packages, with what the maintainers accepted, `accepted`, on `today`, the release's
// day, an ISO date: { passed, stops, stale, ahead, blind, text }, `stops` each vulnerability rated
// critical or high for which a fix is available and that no acceptance in force lets through,
// `stale` each acceptance that meets nothing, `ahead` each that runs more than six weeks past
// `today`, `blind` each list that names its distribution and none of its packages, which a scan
// would find nothing in, `passed` whether the release goes on, with none of them, and `text` what
// to say of them.
export function verdict({ scans, accepted, today }) {
  const stops = [];
  const met = new Set();
  for (const { image, platform, matches } of scans) {
    for (const { vulnerability, artifact } of matches) {
      if (!SERIOUS.has(vulnerability.severity) || vulnerability.fix?.state !== 'fixed') continue;
      const finding = { image, platform, package: artifact.name, version: artifact.version, id: vulnerability.id, severity: vulnerability.severity, fixed: vulnerability.fix.versions ?? [] };
      const acceptance = accepted.find((entry) => entry.image === image && entry.package === artifact.name && entry.version === artifact.version && entry.vulnerabilities.includes(vulnerability.id));
      if (acceptance) met.add(acceptance);
      if (acceptance && acceptance.until >= today) continue;
      stops.push({ ...finding, until: acceptance?.until ?? null });
    }
  }
  const stale = accepted.filter((entry) => !met.has(entry));
  const latest = daysAfter(today, ACCEPTED_DAYS);
  const ahead = accepted.filter((entry) => entry.until > latest);
  const blind = scans.filter(({ distribution, osPackages }) => distribution && !(osPackages > 0)).map(({ image, platform, distribution }) => ({ image, platform, distribution }));
  const lines = [];
  if (blind.length > 0) {
    lines.push('A list of contents names its distribution and none of its packages, whose records the image has lost, so that a scan finds nothing of them:');
    for (const { image, platform, distribution } of blind) lines.push(`- ${image}, ${platform}: ${distribution}`);
  }
  if (stops.length > 0) {
    lines.push('A known vulnerability rated critical or high, for which a fix is available, stops the release:');
    for (const stop of stops) lines.push(`- ${stop.image}, ${stop.platform}: ${stop.package} ${stop.version}, ${stop.id}, ${stop.severity}, fixed in ${stop.fixed.join(', ') || 'a later version'}${stop.until ? `, accepted until ${stop.until}, which has passed` : ''}`);
  }
  if (stale.length > 0) {
    lines.push('An acceptance in compose/accepted-vulnerabilities.json meets nothing any more; remove it:');
    for (const entry of stale) lines.push(`- ${entry.image}: ${entry.package} ${entry.version}, ${entry.vulnerabilities.join(', ')}`);
  }
  if (ahead.length > 0) {
    lines.push(`An acceptance in compose/accepted-vulnerabilities.json runs more than six weeks after the release's day, ${today}; give it ${latest} at the latest:`);
    for (const entry of ahead) lines.push(`- ${entry.image}: ${entry.package} ${entry.version}, ${entry.vulnerabilities.join(', ')}, until ${entry.until}`);
  }
  if (stops.length > 0) {
    // What would let each package through, for a maintainer who takes the vulnerability rather than
    // a raise of the image, to give a reason and a day.
    const entries = new Map();
    for (const stop of stops) {
      const key = `${stop.image}\0${stop.package}\0${stop.version}`;
      const entry = entries.get(key) ?? { image: stop.image, package: stop.package, version: stop.version, vulnerabilities: [], until: 'YYYY-MM-DD', why: '' };
      if (!entry.vulnerabilities.includes(stop.id)) entry.vulnerabilities.push(stop.id);
      entries.set(key, entry);
    }
    for (const entry of entries.values()) entry.vulnerabilities.sort(byText);
    lines.push('Raise what holds it, or, where no raise is to be had, accept it for a time in compose/accepted-vulnerabilities.json, with a reason:');
    lines.push(JSON.stringify([...entries.values()], null, 2));
  }
  return { passed: stops.length + stale.length + ahead.length + blind.length === 0, stops, stale, ahead, blind, text: lines.join('\n') };
}

// The packages of a distribution, by their purls' types, which grype scans by its records.
const OS_PACKAGES = /^pkg:(deb|apk|rpm|alpm)\//;

// What `scan` gives the verdict of a platform's list of contents, from the list as SPDX, `spdx`,
// and syft's own record of the same scan, `syft`: { distribution, osPackages }, the distribution
// syft read from the image's os-release, or null, and how many of the list's packages are a
// distribution's.
export function contentsOf({ spdx, syft }) {
  const distro = syft.distro ?? {};
  const distribution = distro.prettyName || [distro.name ?? distro.id, distro.version ?? distro.versionID].filter(Boolean).join(' ') || null;
  const osPackages = (spdx.packages ?? []).filter(({ externalRefs = [] }) => externalRefs.some(({ referenceType, referenceLocator }) => referenceType === 'purl' && OS_PACKAGES.test(referenceLocator))).length;
  return { distribution, osPackages };
}

// --- What runs Docker. ---

// Has this run, stopped by a signal, take its own registry, the container `stageName`, with it, and
// end as the signal would have ended it; the folders it keeps for itself while it works, each made
// by runFolder(), go as it exits (run-folders.js).
export function endedBySignal(stageName, { once = (signal, end) => process.once(signal, end), exit = (status) => process.exit(status), removeContainer = (name) => spawnSync('docker', ['rm', '--force', '--volumes', name], { stdio: 'ignore' }) } = {}) {
  for (const [signal, number] of [['SIGHUP', 1], ['SIGINT', 2], ['SIGTERM', 15]]) {
    once(signal, () => {
      removeContainer(stageName);
      exit(128 + number);
    });
  }
}

// The image of the tool `name`, by the digest versions.env pins.
export const toolImage = (name) => {
  const all = pins();
  if (name === 'cosign') return cosignImage(all);
  const images = {
    syft: `docker.io/anchore/syft:v${all.SYFT}@sha256:${all.SYFT_DIGEST}`,
    grype: `docker.io/anchore/grype:v${all.GRYPE}@sha256:${all.GRYPE_DIGEST}`,
    registry: `docker.io/library/registry:${all.REGISTRY}@sha256:${all.REGISTRY_DIGEST}`,
  };
  return images[name];
};

// Runs the tool `name` with `args`, as `options` say (toolRun), and gives what it printed: `what`
// it does names it where it fails.
const runTool = (name, options, args, what) => run('docker', [...toolRun(toolImage(name), options), ...args], { capture: true, what: `${name}, ${what}` });

// This machine's user and group, `uid:gid`, which a tool that writes here runs as, so that what it
// writes is this user's.
const userAndGroup = () => `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`;

const today = () => new Date().toISOString().slice(0, 10);
const record = (out) => JSON.parse(readFileSync(join(out, 'images.json'), 'utf8'));
const listName = (name, platform) => `${name}.${platform.replaceAll('/', '-')}`;
const plural = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`;

const freePort = () => new Promise((done, fail) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => done(port));
  });
  probe.on('error', fail);
});

// A registry of this machine's own, in a container named `name`, on a free port of its loopback,
// the same within the container, so that a tool in its network and Docker here reach it by one
// address: { port, registry, network, remove() }, `registry` its `konzilo` namespace. A release's
// stage is one, and the registry the server test publishes its release to another.
export async function localRegistry(name) {
  const port = await freePort();
  run('docker', ['run', '--detach', '--name', name, '--env', `REGISTRY_HTTP_ADDR=:${port}`, '--publish', `127.0.0.1:${port}:${port}`, toolImage('registry')], { capture: true, what: `docker, starting the registry ${name}` });
  const remove = () => spawnSync('docker', ['rm', '--force', '--volumes', name], { stdio: 'ignore' });
  for (let tries = 0; ; tries += 1) {
    if (await fetch(`http://127.0.0.1:${port}/v2/`).then((answer) => answer.ok, () => false)) break;
    if (tries > 60) {
      remove();
      throw new Error(`the registry ${name} did not answer`);
    }
    await new Promise((go) => setTimeout(go, 500));
  }
  return { port, registry: `127.0.0.1:${port}/konzilo`, network: `container:${name}`, remove };
}

// Builds each image for PLATFORMS and pushes it to the stage, `stage`, as `<name>:<version>`,
// taking its distribution's updates as they are on `day`, rather than from what an earlier build
// left in Docker's cache: each image's name to { digest, platforms }, its index's digest and the
// digest of each platform's image under it. Each is labelled with the version, as OCI's annotation
// names it, so that two versions built of the same files are two images. The local copies go once
// pushed.
function build({ stage: { registry }, version, day }) {
  const built = {};
  for (const image of imagesOf(readFileSync(join(ROOT, 'compose/compose.yaml'), 'utf8'), pins())) {
    const staged = `${registry}/${image.name}:${version}`;
    const metadata = join(runFolder('images'), 'metadata.json');
    run('docker', ['buildx', 'build', '--platform', PLATFORMS.join(','), '--provenance=false', '--sbom=false', '--file', image.dockerfile,
      ...Object.entries({ ...image.args, UPDATED: day }).flatMap(([key, value]) => ['--build-arg', `${key}=${value}`]),
      '--label', `org.opencontainers.image.version=${version}`, '--tag', staged, '--push', '--metadata-file', metadata, '.'], { what: `docker buildx, building ${image.name}` });
    const digest = JSON.parse(readFileSync(metadata, 'utf8'))['containerimage.digest'];
    rmSync(dirname(metadata), { recursive: true, force: true });
    const index = JSON.parse(run('docker', ['buildx', 'imagetools', 'inspect', '--raw', `${registry}/${image.name}@${digest}`], { capture: true, what: `docker buildx, reading ${image.name}'s index` }));
    const platforms = Object.fromEntries(index.manifests.filter(({ platform }) => platform && platform.os !== 'unknown').map(({ digest: one, platform }) => [`${platform.os}/${platform.architecture}`, one]));
    if (JSON.stringify(Object.keys(platforms).sort()) !== JSON.stringify([...PLATFORMS].sort())) throw new Error(`${staged} holds ${Object.keys(platforms).join(', ')}, not ${PLATFORMS.join(', ')}`);
    built[image.name] = { digest, platforms };
    spawnSync('docker', ['image', 'rm', staged], { stdio: 'ignore' });
  }
  return built;
}

// Lists each platform's image's contents in the stage, into `out`/lists: as SPDX, and syft's own
// record of the same scan, which names the distribution it read from the image's os-release.
function list({ stage: { registry, network }, built, out }) {
  mkdirSync(join(out, 'lists'), { recursive: true });
  for (const [name, { platforms }] of Object.entries(built)) {
    for (const [platform, digest] of Object.entries(platforms)) {
      const file = listName(name, platform);
      runTool('syft', { network, user: userAndGroup(), tmpfs: '/tmp', mounts: [`${resolve(out, 'lists')}:/lists`], env: ['TMPDIR=/tmp', 'SYFT_CACHE_DIR=/tmp/cache', 'SYFT_CHECK_FOR_APP_UPDATE=false', 'SYFT_REGISTRY_INSECURE_USE_HTTP=true'] },
        ['scan', `registry:${registry}/${name}@${digest}`, '--output', `spdx-json=/lists/${file}.spdx.json`, '--output', `syft-json=/lists/${file}.syft.json`, '--quiet'], `listing ${name} for ${platform}`);
    }
  }
}

// Scans each list of contents with grype, into `out`/scans, and gives the verdict on `day`, with
// what compose/accepted-vulnerabilities.json lets through.
function scan({ built, out, day }) {
  const database = mkdtempSync(join(out, 'scanner-'));
  mkdirSync(join(out, 'scans'), { recursive: true });
  const scans = [];
  try {
    for (const [name, { platforms }] of Object.entries(built)) {
      for (const platform of Object.keys(platforms)) {
        const file = listName(name, platform);
        const said = runTool('grype', { user: userAndGroup(), mounts: [`${resolve(out, 'lists')}:/lists:ro`, `${resolve(database)}:/database`], env: ['GRYPE_DB_CACHE_DIR=/database', 'TMPDIR=/database', 'GRYPE_CHECK_FOR_APP_UPDATE=false'] },
          [`sbom:/lists/${file}.spdx.json`, '--output', 'json', '--quiet'], `scanning ${name} for ${platform}`);
        writeFileSync(join(out, 'scans', `${file}.grype.json`), said);
        const contents = contentsOf({ spdx: JSON.parse(readFileSync(join(out, 'lists', `${file}.spdx.json`), 'utf8')), syft: JSON.parse(readFileSync(join(out, 'lists', `${file}.syft.json`), 'utf8')) });
        scans.push({ image: name, platform, matches: JSON.parse(said).matches ?? [], ...contents });
      }
    }
  } finally {
    rmSync(database, { recursive: true, force: true });
  }
  return verdict({ scans, accepted: JSON.parse(readFileSync(join(ROOT, 'compose/accepted-vulnerabilities.json'), 'utf8')), today: day });
}

// Copies each image from the stage into `registry` by its digest alone, with no tag: each image's
// name to { reference, platforms }, `reference` the one the release's Compose file names it by.
function publish({ stage: { registry: from }, built, registry, version }) {
  const images = {};
  for (const [name, { digest, platforms }] of Object.entries(built)) {
    run('docker', ['buildx', 'imagetools', 'create', '--tag', `${registry}/${name}@${digest}`, `${from}/${name}@${digest}`], { what: `docker buildx, copying ${name} into ${registry} by its digest` });
    images[name] = { reference: `${registry}/${name}:${version}@${digest}`, platforms };
  }
  return images;
}

// A signing configuration with no transparency log and no timestamp authority, so that a signature
// is made and checked with the key alone, written by cosign itself into `folder`.
function signingConfig(folder) {
  const file = join(folder, 'signing-config.json');
  writeFileSync(file, runTool('cosign', {}, ['signing-config', 'create'], 'writing a signing configuration with no transparency log'));
  return file;
}

// Runs `then` with the folder of a signing configuration of cosign's and a copy of the key `key`,
// made last, which goes as soon as `then` is done or fails.
function withKey(key, then) {
  if (!existsSync(key)) throw new Error(`no signing key at ${key}`);
  if (!process.env.COSIGN_PASSWORD) throw new Error('COSIGN_PASSWORD holds the signing key\'s password');
  const work = runFolder('signing');
  try {
    signingConfig(work);
    copyFileSync(key, join(work, 'cosign.key'));
    return then(work);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// Signs each image in `registry`, its index and each platform's image, with the key `key`, and
// attests each platform's list of contents with it, in the registry beside them.
function sign({ registry, images, out, key, network, auth }) {
  withKey(key, (work) => {
    const http = onLoopback(registry) ? ['--allow-http-registry'] : [];
    const cosign = (args, what) => runTool('cosign', { network, auth, user: userAndGroup(), mounts: [`${work}:/signing:ro`, `${resolve(out, 'lists')}:/lists:ro`], env: ['COSIGN_PASSWORD'] }, args, what);
    for (const [name, { reference, platforms }] of Object.entries(images)) {
      cosign(['sign', '--key', '/signing/cosign.key', '--signing-config', '/signing/signing-config.json', '--recursive', '--yes', ...http, reference], `signing ${name}`);
      for (const [platform, digest] of Object.entries(platforms)) {
        cosign(['attest', '--key', '/signing/cosign.key', '--signing-config', '/signing/signing-config.json', '--type', 'spdxjson', '--predicate', `/lists/${listName(name, platform)}.spdx.json`, '--yes', ...http, `${registry}/${name}@${digest}`], `attesting ${name}'s list for ${platform}`);
      }
    }
  });
}

// Tags each signed image in `registry` with `version`, the index as it is, and reads the tag back.
function tag({ registry, images, version }) {
  for (const [name, { reference }] of Object.entries(images)) {
    const digest = reference.slice(reference.indexOf('@') + 1);
    run('docker', ['buildx', 'imagetools', 'create', '--tag', `${registry}/${name}:${version}`, `${registry}/${name}@${digest}`], { what: `docker buildx, tagging ${name} ${version}` });
    const index = run('docker', ['buildx', 'imagetools', 'inspect', '--raw', `${registry}/${name}:${version}`], { capture: true, what: `docker buildx, reading ${name}:${version}` });
    const tagged = `sha256:${createHash('sha256').update(index).digest('hex')}`;
    if (tagged !== digest) throw new Error(`${registry}/${name}:${version} names ${tagged}, not the image signed, ${digest}`);
  }
}

// Signs each of `files` with the key `key`, the bundle of each signature beside its file, as
// `<file>.sigstore.json`.
export function signFiles({ files, key }) {
  withKey(key, (work) => {
    for (const file of files) {
      const name = basename(file);
      runTool('cosign', { network: 'none', user: userAndGroup(), mounts: [`${work}:/signing:ro`, `${resolve(dirname(file))}:/files`], env: ['COSIGN_PASSWORD'] },
        ['sign-blob', '--key', '/signing/cosign.key', '--signing-config', '/signing/signing-config.json', '--bundle', `/files/${name}.sigstore.json`, '--yes', `/files/${name}`], `signing ${name}`);
    }
  });
}

// Writes the Compose files of the release `version`, each image the core builds by `references`,
// name to its reference by digest, with every file of the core they name and versions.env, as
// `out`/konzilo-compose-<version>.tgz, which Konzilo's command unpacks into the release store as
// the release's core/.
export function writeComposeAsset({ out, version, references }) {
  const texts = Object.fromEntries(Object.entries(COMPOSE_FILES).map(([name, path]) => [name, readFileSync(join(ROOT, path), 'utf8')]));
  const made = releaseCompose({ ...texts, references, version });
  const folder = runFolder('compose');
  try {
    const files = releaseFiles(ROOT);
    for (const file of files) {
      mkdirSync(join(folder, dirname(file)), { recursive: true });
      copyFileSync(join(ROOT, file), join(folder, file));
    }
    for (const [name, path] of Object.entries(COMPOSE_FILES)) writeFileSync(join(folder, path), made[name]);
    mkdirSync(out, { recursive: true });
    const asset = join(resolve(out), `konzilo-compose-${version}.tgz`);
    // macOS's tar, libarchive's, writes a file's own metadata as files of their own unless told not to.
    // It runs in the folder it packs, and so reaches nothing else of the core (scripts/reach-recorder.js).
    const noMetadata = /bsdtar/.test(run('tar', ['--version'], { capture: true, cwd: folder })) ? ['--no-mac-metadata', '--no-xattrs'] : [];
    run('tar', ['-c', '-z', '-f', asset, ...noMetadata, ...files], { cwd: folder, env: { ...process.env, COPYFILE_DISABLE: '1' }, what: `tar, writing ${basename(asset)}` });
    return asset;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// Copies the line that installs a site, compose/konzilo-install.sh, into `out`, where the release
// signs it beside its other files: its path.
export function writeInstallLine({ out }) {
  mkdirSync(out, { recursive: true });
  const line = join(resolve(out), 'konzilo-install.sh');
  copyFileSync(join(ROOT, 'compose/konzilo-install.sh'), line);
  return line;
}

// Copies the script that gives a developer's computer Konzilo's command, compose/konzilo-computer.sh,
// into `out`, where the release signs it beside its other files: its path. The script carries the
// launcher as src/launcher/ holds it, which scripts/computer-script.js writes and a test holds.
export function writeComputerScript({ out }) {
  mkdirSync(out, { recursive: true });
  const script = join(resolve(out), 'konzilo-computer.sh');
  copyFileSync(join(ROOT, 'compose/konzilo-computer.sh'), script);
  return script;
}

// The release's steps, each a function, which a test may stand in for.
export const STEPS = {
  stage: localRegistry,
  build,
  list,
  scan,
  publish,
  sign,
  tag,
  compose: ({ out, version, images }) => writeComposeAsset({ out, version, references: Object.fromEntries(Object.entries(images).map(([name, { reference }]) => [name, reference])) }),
  installLine: writeInstallLine,
  computerScript: writeComputerScript,
  twin: ({ package: pack }) => makeTwin(resolve(pack)),
  signFiles,
};

// Builds the core's images into a registry of this run's own, the stage, lists what each holds and
// scans it, each step by `steps`, and gives what `then` makes of { staged, built, said }, `said` the
// scan's verdict, before the stage goes, as it does whatever happened.
async function scanned({ version, out, stageName, day, say }, steps, then) {
  mkdirSync(out, { recursive: true });
  say(`starting the run's own registry, ${stageName}`);
  const staged = await steps.stage(stageName);
  try {
    say(`building the images for ${PLATFORMS.join(' and ')} into ${staged.registry}`);
    const built = steps.build({ stage: staged, version, day });
    say('listing what each image holds');
    steps.list({ stage: staged, built, out });
    say('scanning the lists');
    return await then({ staged, built, said: steps.scan({ built, out, day }) });
  } finally {
    staged.remove();
  }
}

// The name of the stage's container, by this process, which its signals take it by.
const stageOf = () => `konzilo-release-stage-${process.pid}`;
const saying = (text) => console.log(`images: ${text}`);

// The release's scan alone, of the images as they would be released as `version` today: its verdict,
// { passed, text }, with nothing published.
export const scanAlone = ({ version, out, stageName = stageOf(), day = today(), say = saying }, steps = STEPS) => scanned({ version, out, stageName, day, say }, steps, ({ said }) => said);

// Makes the release `version` of the core's images into `registry`, as the header says, each step
// by `steps`, with `out` its folder, `key` the signing key's file, `package` the release's package
// where given, `network` and `auth` how a tool reaches the registry, `stageName` the stage's
// container's name, and `say` what tells of each step: { images, files }, what was pushed, as
// `out`/images.json records it, and the files signed.
export async function release({ registry, version, out, key, package: pack, network, auth, stageName = stageOf(), day = today(), say = saying }, steps = STEPS) {
  return scanned({ version, out, stageName, day, say }, steps, ({ staged, built, said }) => {
    if (!said.passed) throw new Error(`the scan stops the release:\n${said.text}`);
    say(`copying the images into ${registry} by their digests`);
    const images = steps.publish({ stage: staged, built, registry, version });
    writeFileSync(join(out, 'images.json'), `${JSON.stringify({ registry, version, images }, null, 2)}\n`);
    say('signing the images and attesting their lists');
    steps.sign({ registry, images, out, key, network, auth });
    say(`tagging the images ${version}`);
    steps.tag({ registry, images, version });
    const files = [steps.compose({ out, version, images }), steps.installLine({ out }), steps.computerScript({ out }), ...(pack ? [resolve(pack), steps.twin({ package: pack })] : [])].filter(Boolean);
    say(`signing ${files.map((file) => basename(file)).join(' and ')}`);
    steps.signFiles({ files, key });
    return { images, files };
  });
}

// The address of the Docker this machine's Docker config leads to, for a check run with a config of
// its own, which holds no context.
const dockerHost = () => process.env.DOCKER_HOST || run('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { capture: true, what: 'docker context, reading where Docker is' }).trim();

// Checks the release `out` records as anyone reads it, signed out, against the public key `key`, as
// the header says, with `network` how cosign reaches the registry, and each of `files` against the
// bundle of its signature beside it.
export async function check({ out, key, network, files = [], say = saying }) {
  const { version, images } = record(out);
  const references = Object.values(images).map(({ reference }) => reference);
  const config = runFolder('signed-out');
  const env = { ...process.env, DOCKER_CONFIG: config, DOCKER_HOST: dockerHost() };
  const byDigest = (reference) => reference.replace(/:[^:/@]+@/, '@');
  try {
    say(`pulling ${plural(references.length, 'image')} for ${PLATFORMS.join(' and ')}, signed out`);
    for (const reference of references) {
      for (const platform of PLATFORMS) run('docker', ['pull', '--quiet', '--platform', platform, byDigest(reference)], { capture: true, env, what: `docker, pulling ${reference} for ${platform} signed out` });
    }
    say('checking their signatures and their lists of contents');
    await verifyImages({ references, key: resolve(key), cosign: cosignImage(pins()), network, docker: (args, what) => dockerHere(args, what, { env }) });
    for (const reference of references) {
      const tagged = reference.replace(/@sha256:[0-9a-f]{64}$/, '');
      const { digest } = await manifestOf(tagged);
      if (`${tagged}@${digest}` !== reference) throw new Error(`${tagged} names ${digest}, not the image signed`);
    }
    if (files.length > 0) {
      say(`checking ${files.map((file) => basename(file)).join(' and ')}`);
      await verifyFiles({ files: files.map((file) => resolve(file)), key: resolve(key), cosign: cosignImage(pins()), docker: (args, what) => dockerHere(args, what, { env }) });
    }
    say(`${version}: every image pulled signed out, and every signature and list checked`);
  } finally {
    spawnSync('docker', ['image', 'rm', ...references.map(byDigest)], { stdio: 'ignore', env });
    rmSync(config, { recursive: true, force: true });
  }
}

// The command line: `<step> --option value …`, and what is not an option.
function options(argv) {
  const given = { rest: [] };
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at];
    if (!arg.startsWith('--')) {
      given.rest.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (!['registry', 'version', 'out', 'key', 'network', 'auth', 'package'].includes(name) || at + 1 >= argv.length) throw new Error(`unknown option or no value: ${arg}`);
    given[name] = argv[(at += 1)];
  }
  return given;
}

const need = (given, ...names) => {
  for (const name of names) if (!given[name]) throw new Error(`--${name} is needed`);
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await onPinnedNode();
  const stageName = stageOf();
  // What an earlier run that was killed outright left goes first, a copy of the key among it.
  sweepFolders();
  endedBySignal(stageName);
  try {
    const [step, ...rest] = process.argv.slice(2);
    const given = options(rest);
    if (step === 'release') {
      need(given, 'registry', 'version', 'out', 'key');
      // The builds in the machine's one turn (scripts/turn.js, ADR 0014).
      await takeTurn({ command: `node scripts/images.js release --version ${given.version}` });
      await release({ ...given, stageName });
      console.log(`images: ${resolve(given.out, `konzilo-compose-${given.version}.tgz`)}`);
    } else if (step === 'check') {
      need(given, 'out', 'key');
      await check({ ...given, files: given.rest });
    } else if (step === 'scan') {
      // The makers' registries first, outside the turn: what they say waits for no build.
      const { unknown, text } = await askMakers(makersImages(pins()));
      process.stdout.write(text);
      await takeTurn({ command: 'node scripts/images.js scan' });
      const out = given.out ?? runFolder('scan');
      try {
        const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
        const said = await scanAlone({ version, out, stageName });
        if (said.text) console.log(said.text);
        console.log(`images: ${said.passed ? 'the scan would let a release of these images through' : 'the scan would stop a release of these images'}${unknown.length > 0 ? `; of ${unknown.map(({ name }) => name).join(', ')} it cannot tell whether a newer patch is out` : ''}`);
        if (!said.passed || unknown.length > 0) process.exitCode = 1;
      } finally {
        if (!given.out) rmSync(out, { recursive: true, force: true });
      }
    } else {
      throw new Error('usage: images.js release | check | scan [--option value]… [file]…');
    }
  } catch (error) {
    console.error(`images: ${error.message}`);
    process.exitCode = 1;
  }
}
