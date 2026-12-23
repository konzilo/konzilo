// The release before, as a raise takes it (raise/lib/plan.js): the published releases, asked for of
// the release address with no token, as the launcher asks; that release's files, the line that
// installs a site among them, each checked against the core's maintainers' public key before
// anything of it is read; and the images a release's Compose files give each service.

import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

import { parse } from 'yaml';

import { AddressSilence, listedReleases, RELEASE_ADDRESS, releaseFiles, whyUnfetched } from '../../src/launcher/address.js';
import { checkFile } from '../../src/launcher/signatures.js';

const pause = (ms) => new Promise((go) => setTimeout(go, ms));

// How long it waits before it asks again, each time it is not answered: ten minutes in all.
const WAITS = [10, 20, 30, 60, 60, 120, 120, 180].map((seconds) => seconds * 1000);

// `ask`, tried again as long as WAITS has it where it fails by `silent(error)`, which `say` tells
// each time. GitHub's list answers one not signed in 60 times an hour for an address, which others
// behind it share, and 403 after that; and this machine's name lookups fail now and then.
async function again(ask, { silent, say, wait = pause }) {
  for (let tries = 0; ; tries += 1) {
    try {
      return await ask();
    } catch (error) {
      if (!silent(error)) throw error;
      if (tries === WAITS.length) throw new Error(`${error.message}, asked ${tries + 1} times in ten minutes: a limit or a fault of the address or the network, and no fault of this checkout's. Run it again later`, { cause: error });
      say(`${error.message}, no fault of this checkout's: asking again in ${WAITS[tries] / 1000} s`);
      await wait(WAITS[tries]);
    }
  }
}

// The releases the address `address` lists, each { version, files }, as the launcher reads them.
export async function listedAgain({ address = RELEASE_ADDRESS, say, wait, fetch }) {
  const { releases } = await again(() => listedReleases({ address, ...(fetch ? { fetch } : {}) }), { silent: (error) => error instanceof AddressSilence, say, wait });
  return releases;
}

class Unfetched extends Error {}

async function fetched(url) {
  let answer;
  try {
    answer = await fetch(url, { headers: { 'user-agent': 'konzilo' }, signal: AbortSignal.timeout(300_000) });
    if (answer.ok) return Buffer.from(await answer.arrayBuffer());
  } catch (error) {
    throw new Unfetched(`${url} did not answer: ${whyUnfetched(error)}`);
  }
  throw new Unfetched(`${url} did not answer: it answered ${answer.status}`);
}

// The line that installs a site, which a release attaches beside the files the launcher takes.
export const LINE = 'konzilo-install.sh';
const signed = (name) => [name, `${name}.sigstore.json`];

// Takes `release`, as listedAgain() gives it, with its line, which is beside the files the address
// names, into v<version>/ in the folder `listed`, as a release address serves it
// (tests/lib/launcher-releases.js).
export async function takeRelease({ release: { version, files }, listed, say = () => {}, wait }) {
  const at = join(listed, `v${version}`);
  mkdirSync(at, { recursive: true });
  const beside = files[releaseFiles(version)[0]];
  const every = { ...files, ...Object.fromEntries(signed(LINE).map((name) => [name, new URL(name, beside).href])) };
  for (const [name, url] of Object.entries(every)) writeFileSync(join(at, name), await again(() => fetched(url), { silent: (error) => error instanceof Unfetched, say, wait }));
}

// Checks the release `version` in the folder `listed` against `key`, in PEM, and unpacks it into the
// folder `into`: { version, package, core, line }, `package` its package, whose src/launcher/ is the
// command a person's computer has from that release; `core` its Compose files; and `line` a folder
// with its line at compose/konzilo-install.sh, as a checkout has it. A SignatureRefusal where a file
// does not check, and nothing is unpacked.
export function unpackRelease({ version, listed, into, key }) {
  const at = join(listed, `v${version}`);
  const [pack, compose] = releaseFiles(version);
  for (const name of [pack, compose, LINE]) checkFile({ file: join(at, name), key });
  const unpacked = (name, folder, ...more) => {
    mkdirSync(folder, { recursive: true });
    const done = spawnSync('tar', ['-x', '-z', '-f', join(at, name), '-C', folder, ...more], { encoding: 'utf8' });
    if (done.status !== 0) throw new Error(`cannot unpack ${name}: ${done.stderr}`);
    return folder;
  };
  const line = join(into, 'line');
  mkdirSync(join(line, 'compose'), { recursive: true });
  copyFileSync(join(at, LINE), join(line, 'compose', LINE));
  return { version, line, package: unpacked(pack, join(into, 'package'), '--strip-components=1'), core: unpacked(compose, join(into, 'core')) };
}

// The image of each service the release's Compose files in `core` have, by its name, each by its
// digest, with the release's pins put in. Compose's own tags, as `!override`, are read past.
export function wantedImages(core) {
  const pins = parseEnv(readFileSync(join(core, 'versions.env'), 'utf8'));
  const images = {};
  for (const file of ['compose.yaml', 'server.yaml']) {
    const { services } = parse(readFileSync(join(core, 'compose', file), 'utf8'), { merge: true, logLevel: 'error' });
    for (const [service, { image } = {}] of Object.entries(services ?? {})) if (image) images[service] = image.replace(/\$\{([A-Z][A-Z0-9_]*)\}/g, (whole, name) => pins[name] ?? whole);
  }
  return images;
}
