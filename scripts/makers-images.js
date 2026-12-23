#!/usr/bin/env node
// The images the core takes as their makers build them, each pinned in versions.env by its version
// and the digest of its index (ADR 0012), and whether its makers have a newer patch of the line the
// pin is of: asked of each maker's registry, signed out, before a release, so that a release goes
// out on what is newest, or on what whoever makes it has chosen not to raise, saying why
// (docs/agents/release.md). It raises nothing by itself, and a newer patch stops nothing; what
// stops is where it cannot tell.
//
// A line is every version that differs from the pin in its last number alone: 26.15 of 26.15.1, 30
// of 30.2. A newer version of the same major and a later line is told beside, since a maker may mend
// its last line alone, as Node's do. The same version built anew by its makers, on a distribution's
// updates since, has another digest, and is told too.
//
//   node scripts/makers-images.js
//
// It exits 0 where every registry answered, and 1 where it cannot tell of an image.

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { INDEX_TYPES, onLoopback, signedOut } from '../src/core-signatures.js';
import { onPinnedNode } from './pinned-node.js';
import { pinsNow } from './pins.js';

// Each image: its name, its version's pin, whose digest's is `<pin>_DIGEST` but for Node's, its
// repository, and its tag, `{}` the version.
const IMAGES = [
  ['Node', 'NODE_RELEASE', 'docker.io/library/node', '{}-bookworm-slim'],
  ['Forgejo', 'FORGEJO', 'data.forgejo.org/forgejo/forgejo', '{}-rootless'],
  ['Caddy', 'CADDY', 'docker.io/library/caddy', '{}-alpine'],
  ['Typesense', 'TYPESENSE', 'docker.io/typesense/typesense', '{}'],
  ['Mailpit', 'MAILPIT', 'docker.io/axllent/mailpit', '{}'],
  ['Go', 'GO', 'docker.io/library/golang', '{}-alpine'],
  ['Playwright', 'PLAYWRIGHT', 'mcr.microsoft.com/playwright', 'v{}-noble'],
  ['cosign', 'COSIGN', 'ghcr.io/sigstore/cosign/cosign', 'v{}'],
  ['syft', 'SYFT', 'docker.io/anchore/syft', 'v{}'],
  ['grype', 'GRYPE', 'docker.io/anchore/grype', 'v{}'],
  ["Docker's registry", 'REGISTRY', 'docker.io/library/registry', '{}'],
];

// Those images by `pins`, KEY to value: { name, pins, repository, tag, version, digest }, `pins` the
// two keys and `tag` what stands before the version in its tag and after it.
export const makersImages = (pins) => IMAGES.map(([name, key, repository, tag]) => {
  const digestKey = `${key.replace(/_RELEASE$/, '')}_DIGEST`;
  return { name, pins: [key, digestKey], repository, tag: tag.split('{}'), version: pins[key], digest: `sha256:${pins[digestKey]}` };
});

// A version's numbers, where `text` is one, with or without a `v`, else null.
const numbersOf = (text) => (/^v?\d+(\.\d+)+$/.test(text) ? text.replace(/^v/, '').split('.').map(Number) : null);
const byNumbers = (a, b) => a.numbers.map((number, at) => number - b.numbers[at]).find((difference) => difference !== 0) ?? 0;

// Where a registry answers, Docker Hub's at a host of its own.
const hostOf = (registry) => (registry === 'docker.io' ? 'registry-1.docker.io' : registry);

// Every tag of `repository`, `<registry>/<name>`, a page at a time, a thousand asked for: GitHub's
// registry gives a hundred else, and lists each signature as a tag. A page with none is the last,
// since a registry may name a next one after it.
async function tagsOf(repository, get) {
  const at = repository.indexOf('/');
  const tags = [];
  let url = `${onLoopback(repository) ? 'http' : 'https'}://${hostOf(repository.slice(0, at))}/v2/${repository.slice(at + 1)}/tags/list?n=1000`;
  while (url) {
    const answer = await signedOut(url, {}, get);
    if (!answer.ok) throw new Error(`its registry answered ${answer.status} for its tags`);
    const page = (await answer.json()).tags ?? [];
    tags.push(...page);
    const next = page.length > 0 && /<([^>]+)>\s*;\s*rel="?next"?/.exec(answer.headers.get('link') ?? '')?.[1];
    url = next ? new URL(next, url).href : null;
  }
  return tags;
}

// The digest of the index that `repository`'s tag `tag` names, asked for by HEAD, which Docker Hub
// counts as no pull.
async function digestOf(repository, tag, get) {
  const at = repository.indexOf('/');
  const answer = await signedOut(`${onLoopback(repository) ? 'http' : 'https'}://${hostOf(repository.slice(0, at))}/v2/${repository.slice(at + 1)}/manifests/${tag}`, { method: 'HEAD', headers: { accept: INDEX_TYPES } }, get);
  const digest = answer.headers.get('docker-content-digest');
  if (!answer.ok || !/^sha256:[0-9a-f]{64}$/.test(digest ?? '')) throw new Error(`its registry answered ${answer.status} for the index of ${tag}, with ${digest ? `the digest ${digest}` : 'no digest'}`);
  return digest;
}

// The newest version of the pinned image's line, its digest, and the last version of its major where
// that is of a later line: { version, digest, later }.
async function newestOf({ repository, tag: [start, end], version }, get) {
  const own = numbersOf(version);
  const found = (await tagsOf(repository, get)).filter((tag) => tag.startsWith(start) && tag.endsWith(end) && tag.length > start.length + end.length)
    .map((tag) => tag.slice(start.length, tag.length - end.length)).map((one) => ({ version: one, numbers: numbersOf(one) }))
    .filter(({ version: one, numbers }) => numbers?.length === own.length && one.startsWith('v') === version.startsWith('v')).sort(byNumbers);
  if (!found.some(({ version: one }) => one === version)) throw new Error(`its registry lists no ${version}`);
  const newest = found.filter(({ numbers }) => numbers.slice(0, -1).join('.') === own.slice(0, -1).join('.')).at(-1);
  const last = found.filter(({ numbers }) => numbers[0] === own[0]).at(-1);
  return { version: newest.version, digest: await digestOf(repository, `${start}${newest.version}${end}`, get), later: byNumbers(last, newest) > 0 ? last.version : null };
}

// Asks each maker's registry about its image of `images`, makersImages()'s, three times before it
// gives up, `pause` milliseconds apart, a request given up after `patience`: { behind, unknown,
// text }, `behind` those with a newer patch, or the same built anew, each { name, from, version,
// digest }; `unknown` those it cannot tell of, each { name, why }; and `text` a line for each.
export async function askMakers(images, { pause = 5000, patience = 30_000 } = {}) {
  const get = (url, options = {}) => fetch(url, { ...options, signal: AbortSignal.timeout(patience) });
  const answers = await Promise.all(images.map(async (image) => {
    for (let tries = 1; ; tries += 1) {
      try {
        return await newestOf(image, get);
      } catch (error) {
        if (tries === 3) return { why: [error.message, error.cause?.code ?? error.cause?.message].filter(Boolean).join(', ') };
        await new Promise((go) => setTimeout(go, pause));
      }
    }
  }));
  const behind = [];
  const unknown = [];
  const lines = images.map(({ name, pins: [key, digestKey], version: from, digest: pinned }, at) => {
    const { why, version, digest, later } = answers[at];
    if (why) {
      unknown.push({ name, why });
      return `  ${name} ${from}: cannot tell: ${why}`;
    }
    if (version !== from || digest !== pinned) behind.push({ name, from, version, digest });
    const said = version !== from ? `${version} is out, ${digest}, for ${key} and ${digestKey} in versions.env`
      : digest !== pinned ? `built anew since by its makers, ${digest}, for ${digestKey} in versions.env` : 'the newest patch of its line';
    return `  ${name} ${from}: ${said}${later ? `; the last of its major is ${later}` : ''}`;
  });
  const head = behind.length > 0 ? `${behind.map(({ name }) => name).join(', ')} may be raised` : unknown.length > 0 ? 'none told of is behind' : 'each is the newest patch of its line';
  return { behind, unknown, text: [`the images taken as their makers build them: ${head}${unknown.length > 0 ? `; of ${unknown.map(({ name }) => name).join(', ')} it cannot tell` : ''}`, ...lines, ''].join('\n') };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await onPinnedNode();
  const { unknown, text } = await askMakers(makersImages(pinsNow()));
  process.stdout.write(text);
  process.exitCode = unknown.length > 0 ? 1 : 0;
}
