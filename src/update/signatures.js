// The check, on a server, that each of the core's images a site's pin names is one the core's
// maintainers signed (ADR 0005): the images the release's Compose files in the site's
// vendor/konzilo/ name by their digests, checked against the maintainers' public key, which the
// install line put on the server, by the cosign the site's core release pins, run from its image,
// before `konzilo start` and `konzilo update` start them. The signatures are in the registry beside
// the images, and in no transparency log.

import { parse } from 'yaml';

// Where the install line puts the maintainers' public key (compose/konzilo-install.sh).
export const SIGNING_KEY = '/etc/konzilo/image-signing-key.pub';

// The Compose files of a release, in a site's folder, which name the core's images.
export const RELEASE_COMPOSE_FILES = Object.freeze(['vendor/konzilo/compose/compose.yaml', 'vendor/konzilo/compose/server.yaml']);

const OVERRIDE = { tag: '!override', collection: 'seq', resolve: (seq) => seq };
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The core's images `texts`, a release's Compose files, name, each once, by its reference with its
// digest; a vendor's image, such as Forgejo's, is none of them.
export function coreImagesIn(texts) {
  const found = new Set();
  for (const text of texts) {
    for (const { image } of Object.values(parse(text, { merge: true, customTags: [OVERRIDE] })?.services ?? {})) {
      if (/\/konzilo-[a-z]+:[^/@]+@sha256:[0-9a-f]{64}$/.test(image ?? '')) found.add(image);
    }
  }
  return [...found].sort(byText);
}

// The release the Compose file `text` is of, as its first line names it, or null.
export const releaseOf = (text) => /^# The Compose file of Konzilo (\S+)'s release/.exec(text)?.[1] ?? null;

// Whether `reference` is in a registry on the loopback, which cosign reaches by plain HTTP.
const onLoopback = (reference) => /^(localhost|127\.[0-9.]+|\[::1\])(:\d+)?\//.test(reference);

// The arguments of `docker` that check the signatures of `references` against the public key in
// the file `key`, by cosign from its image `cosign`, in the server's own network, where a registry
// on its loopback is reached, and so with the server's own users rather than the containers'.
export function verifyArgs({ references, key, cosign }) {
  return [
    'run', '--rm', '--network', 'host', '--userns', 'host', '--volume', `${key}:/cosign.pub:ro`, cosign,
    'verify', '--key', '/cosign.pub', '--insecure-ignore-tlog=true', '--output', 'text',
    ...(references.length > 0 && references.every(onLoopback) ? ['--allow-http-registry'] : []),
    ...references,
  ];
}

// The pinned cosign's image, from the pins `pins` of a versions.env.
export const cosignImage = (pins) => `ghcr.io/sigstore/cosign/cosign:v${pins.COSIGN}@sha256:${pins.COSIGN_DIGEST}`;

// The pins of the versions.env `text`, KEY to value.
export function pinsOf(text) {
  const pins = {};
  for (const line of text.split('\n')) {
    const match = /^([A-Z][A-Z0-9_]*)=([0-9A-Za-z.+~-]+)$/.exec(line);
    if (match) pins[match[1]] = match[2];
  }
  return pins;
}
