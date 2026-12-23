// A core release's signatures, checked as a machine checks them before it takes the release
// (ADR 0005, ADR 0011): each core image a release's Compose file names, its index and each
// platform's image signed by the core's maintainers' key, and each platform's list of contents
// attested by it; and each of the release's files, its package and its Compose files, by the
// bundle of its signature beside it, `<file>.sigstore.json`. Each check runs the cosign
// versions.env pins, in a container, against the public key it is given,
// compose/image-signing-key.pub for the core's own. The signatures are in no transparency log, so
// that a check needs the key, and the registry for an image, and nothing else. The release checks
// its files and its images with it, and the server test and a server's update the images, before a
// release is taken; Konzilo's command checks a release's files by Node's own crypto instead
// (src/launcher/signatures.js).
//
//   <pins> | node src/core-signatures.js files --key <public key> <file>...
//   <pins> | node src/core-signatures.js images --key <public key> [--network <network>] <reference>...
//
// <pins> is what scripts/versions prints, KEY=value a line, which names the cosign. A reference is
// an image's by its index's digest, `<registry>/<name>:<tag>@sha256:<digest>`, as a release's
// Compose file names it, and `--network` the network cosign reaches the registry by, such as
// `host` for one on the loopback.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

// The platforms every core image is built for, under one index digest.
export const PLATFORMS = Object.freeze(['linux/amd64', 'linux/arm64']);

// By code units, since a sort by the machine's language would differ between machines.
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The pins in `text`, KEY=value a line, as scripts/versions prints them: KEY to value.
export function pinsFrom(text) {
  const pins = {};
  for (const line of String(text).split('\n')) {
    const at = line.indexOf('=');
    if (at > 0) pins[line.slice(0, at)] = line.slice(at + 1).trim();
  }
  return pins;
}

// The cosign `pins` name, by the digest of its image's index.
export function cosignImage(pins) {
  for (const pin of ['COSIGN', 'COSIGN_DIGEST']) if (!pins[pin]) throw new Error(`no ${pin} among the pins`);
  return `ghcr.io/sigstore/cosign/cosign:v${pins.COSIGN}@sha256:${pins.COSIGN_DIGEST}`;
}

// Whether `reference`'s registry is on the loopback, which is reached by plain HTTP.
export const onLoopback = (reference) => /^(localhost|127\.[0-9.]+|\[::1\])(:\d+)?(\/|$)/.test(reference);

// How a program ended that did not succeed: its exit status, or the signal that stopped it.
export const howItEnded = (status, signal) => (signal ? `stopped by ${signal}` : `exit status ${status}`);

// `docker run` of the tool `image`, in the network `network` where given, as `user` where given,
// with a folder in memory that anyone writes to at `tmpfs` where given, the Docker config in the
// folder `auth` where given, `mounts` and the environment `env`. In the machine's own network, it
// has the machine's own users too, which Docker asks for where it runs containers under user
// namespaces, as on a server.
export const toolRun = (image, { network, auth, mounts = [], env = [], user, tmpfs } = {}) => [
  'run', '--rm',
  ...(network ? ['--network', network] : []),
  ...(network === 'host' ? ['--userns', 'host'] : []),
  ...(user ? ['--user', user] : []),
  ...(tmpfs ? ['--tmpfs', `${tmpfs}:mode=1777`] : []),
  ...(auth ? ['--volume', `${resolve(auth)}:/auth:ro`, '--env', 'DOCKER_CONFIG=/auth'] : []),
  ...mounts.flatMap((mount) => ['--volume', mount]),
  ...env.flatMap((pair) => ['--env', pair]),
  image,
];

// Runs docker on this machine with `args`, what it says on standard error passed on: what it
// printed, or an error that says `what` it did and how it ended.
export const dockerHere = (args, what, { env } = {}) => new Promise((done, fail) => {
  const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'inherit'], env: env ?? process.env });
  const chunks = [];
  child.stdout.on('data', (chunk) => chunks.push(chunk));
  child.on('error', fail);
  child.on('close', (status, signal) => (status === 0 ? done(Buffer.concat(chunks).toString('utf8')) : fail(new Error(`${what}: ${howItEnded(status, signal)}`))));
});

// The core images that the release's Compose file `text` runs, each once, by the reference it
// names it by; a vendor's, such as Forgejo's, is none of them.
export function coreImagesIn(text) {
  const services = parse(text, { merge: true, customTags: [{ tag: '!override', collection: 'seq', resolve: (seq) => seq }] }).services ?? {};
  const found = new Set();
  for (const [name, { build, image }] of Object.entries(services)) {
    if (build) throw new Error(`${name} builds its image, which no release's Compose file does`);
    if (/\/konzilo-[a-z]+:[^/@]+@sha256:[0-9a-f]{64}$/.test(image ?? '')) found.add(image);
  }
  return [...found].sort(byText);
}

// A reference's registry, repository, tag where it has one, and digest where it has one.
const partsOf = (reference) => {
  const [, registry, repository, tag, digest] = /^([^/]+)\/(.+?)(?::([^:/@]+))?(?:@(sha256:[0-9a-f]{64}))?$/.exec(reference) ?? [];
  if (!registry || !(tag || digest)) throw new Error(`${reference} names no image by a tag or a digest`);
  return { registry, repository, tag, digest };
};

// The digest of `bytes`, as a registry names what it holds.
const digestOf = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

// The answer of `url`, asked by `method` as one signed out: where the registry answers with where to
// get a token, as GitHub's does, with the token it gives anyone.
export async function signedOut(url, { headers = {}, method = 'GET' } = {}, get = fetch) {
  const first = await get(url, { method, headers });
  const challenge = first.status === 401 ? first.headers.get('www-authenticate') ?? '' : '';
  if (!/^Bearer /i.test(challenge)) return first;
  const said = Object.fromEntries([...challenge.matchAll(/(\w+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
  const asking = new URL(said.realm);
  for (const name of ['service', 'scope']) if (said[name]) asking.searchParams.set(name, said[name]);
  const given = await get(asking, {});
  if (!given.ok) return first;
  const { token, access_token: access } = await given.json();
  return get(url, { method, headers: { ...headers, authorization: `Bearer ${token ?? access}` } });
}

// What a registry is asked for where an image's index, of all its platforms, is wanted.
export const INDEX_TYPES = 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json';

// The index `reference` names, by its digest where it has one, else by its tag, read from its
// registry signed out: { digest, index }, the digest of what the registry gave, which is the one
// named where one is.
export async function manifestOf(reference, { fetch: get = fetch } = {}) {
  const { registry, repository, tag, digest } = partsOf(reference);
  const answer = await signedOut(`${onLoopback(reference) ? 'http' : 'https'}://${registry}/v2/${repository}/manifests/${digest ?? tag}`, { headers: { accept: INDEX_TYPES } }, get);
  if (!answer.ok) throw new Error(`${reference}: its registry answered ${answer.status}`);
  const bytes = Buffer.from(await answer.arrayBuffer());
  if (digest && digestOf(bytes) !== digest) throw new Error(`${reference}: its registry gave an index whose digest is not the one named`);
  return { digest: digestOf(bytes), index: JSON.parse(bytes.toString('utf8')) };
}

// The digest of each platform's image under the index `reference` names, platform to digest, read
// from its registry signed out, and held to the digest.
export async function platformsOf(reference, { fetch: get = fetch } = {}) {
  if (!partsOf(reference).digest) throw new Error(`${reference} names no image by its digest`);
  const { index } = await manifestOf(reference, { fetch: get });
  const platforms = {};
  for (const { digest: one, platform } of index.manifests ?? []) {
    if (platform && platform.os !== 'unknown') platforms[`${platform.os}/${platform.architecture}`] = one;
  }
  return platforms;
}

// Checks the core images `references` against the public key in the file `key`, by the cosign
// image `cosign`, run by `docker`, which takes docker's arguments and what it does, and gives what
// docker printed: each index's signature and each platform's image's, and that each platform's
// image has a list of its contents, SPDX, attested by the key. `key` is a path where docker runs,
// and `network` where given the network cosign reaches the registry by.
export async function verifyImages({ references, key, cosign, network, docker = dockerHere, fetch: get }) {
  if (references.length === 0) throw new Error('no image to check');
  const named = [];
  const lists = [];
  for (const reference of references) {
    const platforms = await platformsOf(reference, { fetch: get });
    const missing = PLATFORMS.filter((platform) => !platforms[platform]);
    if (missing.length > 0) throw new Error(`${reference} holds no image for ${missing.join(', ')}`);
    const { registry, repository } = partsOf(reference);
    const under = PLATFORMS.map((platform) => ({ of: `${reference}, ${platform}`, reference: `${registry}/${repository}@${platforms[platform]}`, digest: platforms[platform] }));
    named.push(reference, ...under.map((one) => one.reference));
    lists.push(...under);
  }
  const run = toolRun(cosign, { network, mounts: [`${key}:/cosign.pub:ro`] });
  const http = references.every(onLoopback) ? ['--allow-http-registry'] : [];
  const images = `${references.length} image${references.length === 1 ? '' : 's'}`;
  await docker([...run, 'verify', '--key', '/cosign.pub', '--insecure-ignore-tlog=true', '--output', 'text', ...http, ...named], `cosign, checking the signatures of ${images}`);
  const said = await docker([...run, 'verify-attestation', '--key', '/cosign.pub', '--insecure-ignore-tlog=true', '--type', 'spdxjson', ...http, ...lists.map((one) => one.reference)], `cosign, checking the lists of contents of ${images}`);
  // Each envelope cosign verified, a line, whose statement names the image it lists.
  const attested = new Set();
  for (const line of said.split('\n')) {
    if (!line.trim().startsWith('{')) continue;
    const statement = JSON.parse(Buffer.from(JSON.parse(line).payload, 'base64').toString('utf8'));
    if (statement.predicateType !== 'https://spdx.dev/Document') continue;
    for (const { digest } of statement.subject ?? []) if (digest?.sha256) attested.add(`sha256:${digest.sha256}`);
  }
  for (const { of, digest } of lists) if (!attested.has(digest)) throw new Error(`${of}: no list of its contents attested by the key`);
}

// Checks each of `files`, paths where docker runs, against the bundle of its signature beside it,
// `<file>.sigstore.json`, and the public key in the file `key`, by the cosign image `cosign`, with
// no network, run by `docker` as verifyImages runs it.
export async function verifyFiles({ files, key, cosign, docker = dockerHere }) {
  if (files.length === 0) throw new Error('no file to check');
  for (const file of files) {
    const name = basename(file);
    const args = [...toolRun(cosign, { network: 'none', mounts: [`${key}:/cosign.pub:ro`, `${file}:/check/${name}:ro`, `${file}.sigstore.json:/check/${name}.sigstore.json:ro`] }),
      'verify-blob', '--key', '/cosign.pub', '--insecure-ignore-tlog=true', '--bundle', `/check/${name}.sigstore.json`, `/check/${name}`];
    try {
      await docker(args, `cosign, checking ${name}`);
    } catch (error) {
      throw new Error(`${name} is not signed by the key ${key}: ${error.message}`);
    }
  }
}

const readAll = async (stream) => {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [what, ...rest] = process.argv.slice(2);
    const given = { names: [] };
    for (let at = 0; at < rest.length; at += 1) {
      if (!rest[at].startsWith('--')) given.names.push(rest[at]);
      else if (['--key', '--network'].includes(rest[at]) && at + 1 < rest.length) given[rest[at].slice(2)] = rest[(at += 1)];
      else throw new Error(`unknown option or no value: ${rest[at]}`);
    }
    if (!['files', 'images'].includes(what) || !given.key) throw new Error('usage: core-signatures.js files | images --key <public key> [--network <network>] <file or reference>...');
    const cosign = cosignImage(pinsFrom(await readAll(process.stdin)));
    const key = resolve(given.key);
    if (what === 'files') await verifyFiles({ files: given.names.map((file) => resolve(file)), key, cosign });
    else await verifyImages({ references: given.names, key, cosign, network: given.network });
  } catch (error) {
    console.error(`core-signatures: ${error.message}`);
    process.exitCode = 1;
  }
}
