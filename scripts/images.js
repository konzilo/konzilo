#!/usr/bin/env node
// The release's images (ADR 0005, ADR 0011): the core's images, one per role, as compose.yaml builds
// them, for each platform of PLATFORMS under one index digest, pushed to a registry, each with a
// list of its contents and scanned, the release stopped on a known vulnerability rated critical or
// high for which a fix is available, unless compose/accepted-vulnerabilities.json lets it through
// for a time and a reason; then signed by the core's maintainers' key, the list of each platform's
// contents attested by the same key; and the release's Compose files, the core's with each image by
// its digest, in a tarball with every file of the core they name, which a site keeps in its
// vendor/ (site-template/README.md). docs/agents/release.md runs it at a release, against GitHub's
// registry, and the server test against a registry of its own (server/site.test.js).
//
// The tools run from their images, which versions.env pins by digest: cosign signs and verifies,
// syft lists, grype scans. Signatures and attestations are written to the registry beside each
// image, in no transparency log, so that checking one needs the registry and the public key alone.
//
//   images.js release --registry <registry> --version <X.Y.Z> --out <folder> --key <cosign.key>
//                     [--network <a container's network>] [--auth <folder>] [--platforms <list>]
//   images.js build | list | scan | sign | compose   one step, with the same options
//   images.js verify --key <cosign.pub> [--network …] <reference>...
//
// `--registry` is where the images go, such as ghcr.io/konzilo or 127.0.0.1:5000/konzilo, the
// latter's plain HTTP being taken for a registry on the loopback alone. `--network` runs each tool
// in another's network, such as `container:<registry>` for a registry in a container whose ports
// are those of this machine's loopback. `--auth` is a folder with a Docker config.json that signs
// the tools in to the registry. The signing key's password is COSIGN_PASSWORD in the environment.
// `--out` gets images.json, what was pushed; lists/ and scans/, each platform's list of contents
// and grype's findings; and konzilo-compose-<version>.tgz.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

export const PLATFORMS = Object.freeze(['linux/amd64', 'linux/arm64']);

// By code units, since a sort by the machine's language would differ between machines.
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The pins of a versions.env, KEY to value, as scripts/versions reads them.
export function versionsOf(text) {
  const pins = {};
  for (const line of text.split('\n')) {
    const match = /^([A-Z][A-Z0-9_]*)=([0-9A-Za-z.+~-]+)$/.exec(line);
    if (match) pins[match[1]] = match[2];
  }
  return pins;
}

// `text` with each `${NAME}` put in from `pins`.
const pinned = (text, pins) => String(text).replace(/\$\{([A-Z][A-Z0-9_]*)\}/g, (_, name) => {
  if (!Object.hasOwn(pins, name)) throw new Error(`versions.env pins no ${name}`);
  return pins[name];
});

// The images the core's Compose file `text` builds, each once, in the order of the services that
// first build it: { name, dockerfile, args, services }, `name` the image's name before its tag.
export function imagesOf(text, pins) {
  const images = new Map();
  for (const [service, { build, image }] of Object.entries(parse(text, { merge: true }).services)) {
    if (!build) continue;
    const name = /^(konzilo-[a-z]+):\$\{KONZILO_SITE\}$/.exec(image ?? '')?.[1];
    if (!name) throw new Error(`${service} builds an image it does not name konzilo-<role>:\${KONZILO_SITE}: ${image}`);
    const args = Object.fromEntries(Object.entries(build.args ?? {}).map(([key, value]) => [key, pinned(value, pins)]));
    const known = images.get(name);
    if (known && (known.dockerfile !== build.dockerfile || JSON.stringify(known.args) !== JSON.stringify(args))) throw new Error(`${service} builds ${name} otherwise than ${known.services[0]}`);
    if (known) known.services.push(service);
    else images.set(name, { name, dockerfile: build.dockerfile, args, services: [service] });
  }
  return [...images.values()];
}

// A line's indentation.
const indentOf = (line) => /^ */.exec(line)[0].length;

// The core's Compose file `text`, as a release carries it: each image it builds by `references`,
// name to its reference by digest, no build, and no mount of a checkout of the core, a core pinned
// by a release being the package in the site's own folder; every other line as it is.
function released(text, references) {
  const out = [];
  const lines = text.split('\n');
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at];
    if (/^\s+build:/.test(line)) {
      const depth = indentOf(line);
      while (at + 1 < lines.length && lines[at + 1].trim() !== '' && indentOf(lines[at + 1]) > depth) at += 1;
      continue;
    }
    if (/^\s+- \$\{KONZILO_CORE\}:\$\{KONZILO_CORE\}:ro$/.test(line)) continue;
    const image = /^(\s+image: )(konzilo-[a-z]+):\$\{KONZILO_SITE\}$/.exec(line);
    if (image) {
      const reference = references[image[2]];
      if (!reference) throw new Error(`no reference by digest for ${image[2]}`);
      if (!/^[^\s@]+:[^\s@:/]+@sha256:[0-9a-f]{64}$/.test(reference)) throw new Error(`${image[2]}'s reference has no tag and digest: ${reference}`);
      out.push(`${image[1]}${reference}`);
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

// The release's Compose files, `compose.yaml` and the server overlay `server.yaml`, from the core's
// texts `compose` and `server`, each image the core builds by `references`, for the release `version`.
export function releaseCompose({ compose, server, references, version }) {
  const header = (what) => [
    `# ${what} of Konzilo ${version}'s release: the core's, with each image it builds named by the`,
    '# digest the release pushed, signed and scanned, and nothing built or mounted from a checkout of',
    '# the core. A site keeps it in vendor/konzilo/ with the files of the core it names, and raises it',
    '# with the package (site-template/README.md, A site that pins a release).',
    '#',
  ].join('\n');
  const made = { compose: `${header('The Compose file')}\n${released(compose, references)}`, server: `${header('The server overlay')}\n${released(server, references)}` };
  for (const [name, service] of Object.entries(parse(made.compose, { merge: true }).services)) {
    if (service.build) throw new Error(`${name} still builds`);
  }
  return made;
}

// The core's images that the release's Compose file `text` runs, each once, by the reference it
// names it by, for a server to check their signatures before it starts them; a vendor's, such as
// Forgejo's, is none of them.
export function coreImagesIn(text) {
  const services = parse(text, { merge: true, customTags: [{ tag: '!override', collection: 'seq', resolve: (seq) => seq }] }).services ?? {};
  const found = new Set();
  for (const [name, { build, image }] of Object.entries(services)) {
    if (build) throw new Error(`${name} builds its image, which no release's Compose file does`);
    if (/\/konzilo-[a-z]+:[^/@]+@sha256:[0-9a-f]{64}$/.test(image ?? '')) found.add(image);
  }
  return [...found].sort(byText);
}

// The paths, from the checkout `root`, of what a release carries beside its package for Compose:
// versions.env, the Compose files, and every other file below compose/ that they name, none of
// what an image is built of.
export function releaseFiles(root) {
  const files = ['versions.env'];
  const below = (folder) => {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true }).sort((a, b) => byText(a.name, b.name))) {
      const path = `${folder}/${entry.name}`;
      if (entry.isDirectory()) below(path);
      else if (entry.isFile()) files.push(path);
    }
  };
  files.push('compose/compose.yaml', 'compose/server.yaml');
  const text = `${readFileSync(join(root, 'compose/compose.yaml'), 'utf8')}\n${readFileSync(join(root, 'compose/server.yaml'), 'utf8')}`;
  for (const [, path] of text.matchAll(/\$\{KONZILO_CORE\}\/([^\s:}]+)/g)) {
    if (files.includes(path) || files.some((file) => file.startsWith(`${path}/`))) continue;
    if (statSync(join(root, path)).isDirectory()) below(path);
    else files.push(path);
  }
  return files;
}

const SERIOUS = new Set(['Critical', 'High']);

// The scan's verdict on `scans`, [{ image, platform, matches }] as grype finds them, with what the
// maintainers accepted, `accepted`, on `today`, an ISO date: { stops, stale, text }, `stops` each
// vulnerability rated critical or high for which a fix is available and that no acceptance in force
// lets through, `stale` each acceptance that meets nothing, and `text` what to say of both.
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
  const lines = [];
  if (stops.length > 0) {
    lines.push('A known vulnerability rated critical or high, for which a fix is available, stops the release:');
    for (const stop of stops) lines.push(`- ${stop.image}, ${stop.platform}: ${stop.package} ${stop.version}, ${stop.id}, ${stop.severity}, fixed in ${stop.fixed.join(', ') || 'a later version'}${stop.until ? `, accepted until ${stop.until}, which has passed` : ''}`);
  }
  if (stale.length > 0) {
    lines.push('An acceptance in compose/accepted-vulnerabilities.json meets nothing any more; remove it:');
    for (const entry of stale) lines.push(`- ${entry.image}: ${entry.package} ${entry.version}, ${entry.vulnerabilities.join(', ')}`);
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
  return { stops, stale, text: lines.join('\n') };
}

// --- What runs Docker. ---

const PINS = () => versionsOf(readFileSync(join(ROOT, 'versions.env'), 'utf8'));
const tool = (name) => {
  const pins = PINS();
  const images = {
    cosign: `ghcr.io/sigstore/cosign/cosign:v${pins.COSIGN}@sha256:${pins.COSIGN_DIGEST}`,
    syft: `docker.io/anchore/syft:v${pins.SYFT}@sha256:${pins.SYFT_DIGEST}`,
    grype: `docker.io/anchore/grype:v${pins.GRYPE}@sha256:${pins.GRYPE_DIGEST}`,
  };
  return images[name];
};

// Runs `command` with `args`, its output to this one's, or, with `capture`, gives what it printed.
function run(command, args, { capture = false, input, env } = {}) {
  const done = spawnSync(command, args, { cwd: ROOT, input, env: env ?? process.env, encoding: 'utf8', maxBuffer: 1 << 30, stdio: [input === undefined ? 'ignore' : 'pipe', capture ? 'pipe' : 'inherit', 'inherit'] });
  if (done.error) throw done.error;
  if (done.status !== 0) throw new Error(`${command} ${args.slice(0, 3).join(' ')} … failed (${done.status})`);
  return done.stdout;
}

// Whether `registry` is on the loopback, which is reached by plain HTTP.
const onLoopback = (registry) => /^(localhost|127\.[0-9.]+|\[::1\])(:\d+)?(\/|$)/.test(registry);

// `docker run` of a tool, in the network `network` where given, signed in by `auth` where given.
const toolRun = (name, { network, auth, mounts = [], env = [], user } = {}) => [
  'run', '--rm',
  ...(network ? ['--network', network] : []),
  ...(user ? ['--user', user] : []),
  ...(auth ? ['--volume', `${resolve(auth)}:/auth:ro`, '--env', 'DOCKER_CONFIG=/auth'] : []),
  ...mounts.flatMap((mount) => ['--volume', mount]),
  ...env.flatMap((pair) => ['--env', pair]),
  tool(name),
];

const own = () => `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`;

const record = (out) => JSON.parse(readFileSync(join(out, 'images.json'), 'utf8'));
const listName = (name, platform) => `${name}.${platform.replaceAll('/', '-')}.spdx.json`;

// Builds each image for `platforms` and pushes it to `registry` as `<name>:<version>`, and writes
// what was pushed to `out`/images.json: each image's reference by its index's digest, and the
// digest of each platform's image under it. Each is labelled with the version, as OCI's annotation
// names it, so that two versions built of the same files are two images. Each takes its distribution's updates as they are on
// `today`, rather than from what an earlier build left in Docker's cache. The local copies go once
// pushed.
export function build({ registry, version, out, platforms = PLATFORMS, today = new Date().toISOString().slice(0, 10) }) {
  mkdirSync(out, { recursive: true });
  const images = {};
  for (const image of imagesOf(readFileSync(join(ROOT, 'compose/compose.yaml'), 'utf8'), PINS())) {
    const tagged = `${registry}/${image.name}:${version}`;
    const metadata = join(mkdtempSync(join(tmpdir(), 'konzilo-images-')), 'metadata.json');
    run('docker', ['buildx', 'build', '--platform', platforms.join(','), '--provenance=false', '--sbom=false', '--file', image.dockerfile,
      ...Object.entries({ ...image.args, UPDATED: today }).flatMap(([key, value]) => ['--build-arg', `${key}=${value}`]),
      '--label', `org.opencontainers.image.version=${version}`, '--tag', tagged, '--push', '--metadata-file', metadata, '.']);
    const digest = JSON.parse(readFileSync(metadata, 'utf8'))['containerimage.digest'];
    rmSync(dirname(metadata), { recursive: true, force: true });
    const index = JSON.parse(run('docker', ['buildx', 'imagetools', 'inspect', '--raw', `${registry}/${image.name}@${digest}`], { capture: true }));
    const under = Object.fromEntries(index.manifests.filter(({ platform }) => platform && platform.os !== 'unknown').map(({ digest: one, platform }) => [`${platform.os}/${platform.architecture}`, one]));
    if (JSON.stringify(Object.keys(under).sort()) !== JSON.stringify([...platforms].sort())) throw new Error(`${tagged} holds ${Object.keys(under).join(', ')}, not ${platforms.join(', ')}`);
    images[image.name] = { reference: `${tagged}@${digest}`, platforms: under };
    spawnSync('docker', ['image', 'rm', tagged], { stdio: 'ignore' });
  }
  writeFileSync(join(out, 'images.json'), `${JSON.stringify({ registry, version, images }, null, 2)}\n`);
  return images;
}

// Lists each platform's image's contents, as SPDX, into `out`/lists.
export function list({ out, network, auth }) {
  const { registry, images } = record(out);
  mkdirSync(join(out, 'lists'), { recursive: true });
  for (const [name, { platforms }] of Object.entries(images)) {
    for (const [platform, digest] of Object.entries(platforms)) {
      const said = run('docker', [...toolRun('syft', { network, auth, env: ['SYFT_CHECK_FOR_APP_UPDATE=false', ...(onLoopback(registry) ? ['SYFT_REGISTRY_INSECURE_USE_HTTP=true'] : [])] }),
        'scan', `registry:${registry}/${name}@${digest}`, '--output', 'spdx-json', '--quiet'], { capture: true });
      writeFileSync(join(out, 'lists', listName(name, platform)), said);
    }
  }
}

// Scans each list of contents with grype, into `out`/scans, and gives the verdict, with what
// compose/accepted-vulnerabilities.json lets through, on `today`.
export function scan({ out, today = new Date().toISOString().slice(0, 10) }) {
  const { images } = record(out);
  const database = mkdtempSync(join(out, 'scanner-'));
  mkdirSync(join(out, 'scans'), { recursive: true });
  const scans = [];
  try {
    for (const [name, { platforms }] of Object.entries(images)) {
      for (const platform of Object.keys(platforms)) {
        const file = listName(name, platform);
        const said = run('docker', [...toolRun('grype', { user: own(), mounts: [`${resolve(out, 'lists')}:/lists:ro`, `${resolve(database)}:/database`], env: ['GRYPE_DB_CACHE_DIR=/database', 'TMPDIR=/database', 'GRYPE_CHECK_FOR_APP_UPDATE=false'] }),
          `sbom:/lists/${file}`, '--output', 'json', '--quiet'], { capture: true });
        writeFileSync(join(out, 'scans', file.replace(/\.spdx\.json$/, '.grype.json')), said);
        scans.push({ image: name, platform, matches: JSON.parse(said).matches ?? [] });
      }
    }
  } finally {
    rmSync(database, { recursive: true, force: true });
  }
  return verdict({ scans, accepted: JSON.parse(readFileSync(join(ROOT, 'compose/accepted-vulnerabilities.json'), 'utf8')), today });
}

// A signing configuration with no transparency log and no timestamp authority, so that a signature
// is made and checked with the key alone, written by cosign itself into `folder`.
function signingConfig(folder) {
  const file = join(folder, 'signing-config.json');
  writeFileSync(file, run('docker', [...toolRun('cosign'), 'signing-config', 'create'], { capture: true }));
  return file;
}

// Signs each image, its index and each platform's image, with the key `key`, and attests each
// platform's list of contents with it, in the registry beside them.
export function sign({ out, key, network, auth }) {
  if (!existsSync(key)) throw new Error(`no signing key at ${key}`);
  if (!process.env.COSIGN_PASSWORD) throw new Error('COSIGN_PASSWORD holds the signing key\'s password');
  const { registry, images } = record(out);
  const work = mkdtempSync(join(tmpdir(), 'konzilo-signing-'));
  try {
    copyFileSync(key, join(work, 'cosign.key'));
    signingConfig(work);
    const plain = onLoopback(registry) ? ['--allow-http-registry'] : [];
    const cosign = (...args) => run('docker', [...toolRun('cosign', { network, auth, user: own(), mounts: [`${work}:/signing:ro`, `${resolve(out, 'lists')}:/lists:ro`], env: ['COSIGN_PASSWORD'] }), ...args]);
    for (const [name, { reference, platforms }] of Object.entries(images)) {
      cosign('sign', '--key', '/signing/cosign.key', '--signing-config', '/signing/signing-config.json', '--recursive', '--yes', ...plain, reference);
      for (const [platform, digest] of Object.entries(platforms)) {
        cosign('attest', '--key', '/signing/cosign.key', '--signing-config', '/signing/signing-config.json', '--type', 'spdxjson', '--predicate', `/lists/${listName(name, platform)}`, '--yes', ...plain, `${registry}/${name}@${digest}`);
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// The argument list of `docker` that checks the signatures of `references` against the public key
// in the file `key` and of each platform's list of contents, with the pinned cosign.
export function verifyCommand(references, { key, network, plain = references.every((reference) => onLoopback(reference)) }) {
  return [...toolRun('cosign', { network, mounts: [`${key}:/cosign.pub:ro`] }), 'verify', '--key', '/cosign.pub', '--insecure-ignore-tlog=true', '--output', 'text', ...(plain ? ['--allow-http-registry'] : []), ...references];
}

// Checks the signatures of `references` against the public key `key`.
export function verify({ references, key, network }) {
  if (references.length === 0) throw new Error('no image to check');
  run('docker', verifyCommand(references, { key: resolve(key), network }));
}

// Writes the Compose files of the release `version`, each image the core builds by `references`,
// name to its reference by digest, with every file of the core they name and versions.env, as
// `out`/konzilo-compose-<version>.tgz, which a site unpacks into vendor/konzilo/.
export function writeComposeAsset({ out, version, references }) {
  const made = releaseCompose({ compose: readFileSync(join(ROOT, 'compose/compose.yaml'), 'utf8'), server: readFileSync(join(ROOT, 'compose/server.yaml'), 'utf8'), references, version });
  const stage = mkdtempSync(join(tmpdir(), 'konzilo-compose-'));
  try {
    const files = releaseFiles(ROOT);
    for (const file of files) {
      mkdirSync(join(stage, dirname(file)), { recursive: true });
      copyFileSync(join(ROOT, file), join(stage, file));
    }
    writeFileSync(join(stage, 'compose/compose.yaml'), made.compose);
    writeFileSync(join(stage, 'compose/server.yaml'), made.server);
    mkdirSync(out, { recursive: true });
    const asset = join(resolve(out), `konzilo-compose-${version}.tgz`);
    const plain = /bsdtar/.test(run('tar', ['--version'], { capture: true })) ? ['--no-mac-metadata', '--no-xattrs'] : [];
    run('tar', ['-c', '-z', '-f', asset, ...plain, '-C', stage, ...files], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
    return asset;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

// The release's Compose files of what `out`/images.json says was pushed.
export function composeAsset({ out }) {
  const { version, images } = record(out);
  return writeComposeAsset({ out, version, references: Object.fromEntries(Object.entries(images).map(([name, { reference }]) => [name, reference])) });
}

// The command line: `<step> --option value …`, each step in the order a release takes them.
function options(argv) {
  const given = { references: [] };
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at];
    if (!arg.startsWith('--')) {
      given.references.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (!['registry', 'version', 'out', 'key', 'network', 'auth', 'platforms'].includes(name) || at + 1 >= argv.length) throw new Error(`unknown option or no value: ${arg}`);
    given[name] = argv[(at += 1)];
  }
  if (given.platforms) given.platforms = given.platforms.split(',');
  return given;
}

const need = (given, ...names) => {
  for (const name of names) if (!given[name]) throw new Error(`--${name} is needed`);
};

const STEPS = {
  build: (given) => {
    need(given, 'registry', 'version', 'out');
    build(given);
  },
  list: (given) => {
    need(given, 'out');
    list(given);
  },
  scan: (given) => {
    need(given, 'out');
    const said = scan(given);
    if (said.text) console.error(said.text);
    if (said.stops.length > 0 || said.stale.length > 0) throw new Error('the scan stops the release');
    console.log('images: the scan found nothing that stops the release');
  },
  sign: (given) => {
    need(given, 'out', 'key');
    sign(given);
  },
  compose: (given) => {
    need(given, 'out');
    console.log(`images: ${composeAsset(given)}`);
  },
  release: (given) => {
    need(given, 'registry', 'version', 'out', 'key');
    for (const step of ['build', 'list', 'scan', 'sign', 'compose']) {
      console.log(`images: ${step}`);
      STEPS[step](given);
    }
  },
  verify: (given) => {
    need(given, 'key');
    verify(given);
  },
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [step, ...rest] = process.argv.slice(2);
    if (!STEPS[step]) throw new Error(`usage: images.js ${Object.keys(STEPS).join(' | ')} [--option value]…`);
    STEPS[step](options(rest));
  } catch (error) {
    console.error(`images: ${error.message}`);
    process.exitCode = 1;
  }
}

