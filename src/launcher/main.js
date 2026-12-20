#!/usr/bin/env node
// Konzilo's command, `konzilo`, the launcher, one on a computer and on a server (ADR 0011): in a
// site's folder it runs the newest core release of the major the site's package.json names,
// `engines.konzilo`, by that release's own command, bin/konzilo.js, handing it what it was given.
// It asks the release address which releases there are (address.js), takes the newest of the
// major, never a pre-release and never one older than the release the site's folder runs
// (pick.js), fetches its package and its Compose files into the release store outside the site's
// folder, checks each against the bundle of its signature and the core's maintainers' public key
// before it reads it (signatures.js), and keeps there the release in use and the one before it,
// removing older ones (store.js). Where the address does not answer, the release in use runs, and
// it says so. Outside a site's folder it runs the newest release, for `konzilo new-site`, or the
// newest of the major `konzilo new-site --major` asks for.
//
// On a computer, the release's command runs on the computer's own Node, the one that runs this; on a
// server, a site's folder that holds server.env, on Node from the release's image, and there the
// release in use runs until `konzilo update` takes another (ADR 0013), the address asked only where
// the site runs none yet.
//
// Settings, from the environment: KONZILO_RELEASE_ADDRESS, the release address, by default GitHub's
// list of Konzilo's releases; KONZILO_STORE, the store, by default konzilo in
// `${XDG_DATA_HOME:-$HOME/.local/share}`; KONZILO_CHECKOUT, a checkout of the core to run in place of
// any release, for the core's own development, from which Compose builds the images; and
// KONZILO_SIGNING_PUBLIC_KEY, another public key than the core's maintainers', such as a test's.
//
// It hands the release's command, beside what it was given, KONZILO_RELEASE, the release it runs;
// KONZILO_CORE, the folder of its Compose files, or the checkout; KONZILO_STORE; and, in a site's
// folder, KONZILO_SITE_DIR, that folder. Every line it writes itself is on standard error, as
// `konzilo: ` and a diagnostic, and what it will not do exits 1; else it exits as the release's
// command did.

import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { AddressSilence, listedReleases, RELEASE_ADDRESS } from './address.js';
import { majorOf, releaseToTake } from './pick.js';
import { SignatureRefusal } from './signatures.js';
import { LauncherRefusal, MAJOR, siteOf } from './site.js';
import { commandOf, coreOf, FetchFailure, fetchRelease, nodeFromImage, pinOf, recordUse, removeUnused, siteRecord, stored, storedReleases, storeOf } from './store.js';

// How long a computer takes the address's last answer for its own before asking again.
export const KEPT_FOR = 10 * 60_000;

// The file of the public key the release's files are checked against: KONZILO_SIGNING_PUBLIC_KEY's,
// else the one the computer's script installs beside the launcher, else a checkout's.
export function keyFileOf(env) {
  if (env.KONZILO_SIGNING_PUBLIC_KEY) return env.KONZILO_SIGNING_PUBLIC_KEY;
  for (const near of ['image-signing-key.pub', '../../compose/image-signing-key.pub']) {
    const file = fileURLToPath(new URL(near, import.meta.url));
    if (existsSync(file)) return file;
  }
  throw new LauncherRefusal('finds no public key to check a release\'s files against: KONZILO_SIGNING_PUBLIC_KEY names none, and none is beside the launcher');
}

// What a site's files name, said: the major, or any where outside a site's folder.
const ofMajor = (major) => (major === null ? 'Konzilo' : major);

// The release to run where the address did not answer, or a file did not come, `why` saying which:
// the release in use, where the store holds it and it is of the site's major, else the newest of the
// major the store holds and is no older, said; a refusal where there is none.
function keptInstead({ store, major, inUse, server, why, say }) {
  if (inUse && stored(store, inUse) && (major === null || majorOf(inUse) === major)) {
    say(`${why}: running Konzilo ${inUse}, the release in use`);
    return inUse;
  }
  const kept = server ? null : releaseToTake({ releases: storedReleases(store), major, inUse });
  if (kept) {
    say(`${why}: running Konzilo ${kept}, the newest release of ${ofMajor(major)} kept here`);
    return kept;
  }
  throw new LauncherRefusal(`${why}, and no release of ${ofMajor(major)} is kept here to run in its place`);
}

// Why no release of `listed` is to be taken for the site `site`, which runs `inUse`, or outside a
// site's folder for the major `asked`.
function noneFor({ site, asked, listed, inUse, address }) {
  if (site && inUse && listed.some((release) => majorOf(release.version) === site.major)) {
    return `the site's ${site.folder}/package.json names ${site.major}, older than Konzilo ${inUse}, which the site's folder runs: a site never goes back to an older release`;
  }
  if (site) return `the release address, ${address}, lists no release of ${site.major}, which the site's ${site.folder}/package.json names as engines.konzilo`;
  return asked ? `the release address, ${address}, lists no release of ${asked}, which konzilo new-site --major names` : `the release address, ${address}, lists no release`;
}

// The major `konzilo new-site` is asked for by `args`, `--major <major>` or `--major=<major>`, or
// null where it is asked for none, or for what is no major, which the release's command refuses.
export function majorAsked(args) {
  if (args[0] !== 'new-site') return null;
  for (const [at, arg] of args.entries()) {
    const given = arg === '--major' ? args[at + 1] : arg.startsWith('--major=') ? arg.slice('--major='.length) : undefined;
    if (given !== undefined) return MAJOR.test(given) ? given : null;
  }
  return null;
}

// The release the site `site`, null outside a site's folder, runs from the store `store`, taken from
// the address `address` where it is to be, its files checked against the key `key`; outside a
// site's folder, of the major `asked` where one is.
export async function releaseToRun({ site, asked = null, store, address, key, say }) {
  const folder = site?.folder ?? null;
  const major = site?.major ?? asked;
  const server = site?.server ?? false;
  // A new site of the major asked for is no folder that runs a release, which it could be older than.
  const inUse = asked === null ? siteRecord(store, folder)?.release ?? null : null;
  if (server && inUse && stored(store, inUse)) return inUse;
  let listed;
  try {
    ({ releases: listed } = await listedReleases({ address, store, maxAge: server ? 0 : KEPT_FOR }));
  } catch (error) {
    if (!(error instanceof AddressSilence)) throw error;
    return keptInstead({ store, major, inUse, server, why: error.message, say });
  }
  const version = server && inUse ? inUse : releaseToTake({ releases: listed.map((release) => release.version), major, inUse });
  if (version === null) throw new LauncherRefusal(noneFor({ site, asked, listed, inUse, address }));
  if (stored(store, version)) return version;
  const release = listed.find((one) => one.version === version);
  if (!release) throw new LauncherRefusal(`the release address, ${address}, no longer lists Konzilo ${version}, which the site's folder runs, and the store holds it no more`);
  try {
    await fetchRelease({ store, release, key, server });
  } catch (error) {
    if (!(error instanceof FetchFailure)) throw error;
    return keptInstead({ store, major, inUse, server, why: error.message, say });
  }
  say(`took Konzilo ${version}, the newest release of ${ofMajor(major)}, its files checked against their signatures`);
  return version;
}

// Runs `command` by `node` with `args` in `cwd` and `env`, its standard streams this one's: how it
// ended, { status, signal }. A signal to end, given to this one, is handed on; an interrupt from the
// terminal reaches it by itself.
export function runCommand({ node, command, args, cwd, env }) {
  return new Promise((done, fail) => {
    const child = spawn(node, [command, ...args], { cwd, env, stdio: 'inherit' });
    const handOn = (signal) => () => child.kill(signal);
    const handlers = { SIGINT: () => {}, SIGTERM: handOn('SIGTERM'), SIGHUP: handOn('SIGHUP') };
    for (const [signal, handler] of Object.entries(handlers)) process.on(signal, handler);
    const off = () => {
      for (const [signal, handler] of Object.entries(handlers)) process.off(signal, handler);
    };
    child.on('error', (error) => {
      off();
      fail(error);
    });
    child.on('close', (status, signal) => {
      off();
      done({ status, signal });
    });
  });
}

// What the launcher runs for `args` in `cwd` with `env`: { node, command, env }.
export async function launch({ args, cwd, env, say }) {
  const store = storeOf(env);
  const site = siteOf(cwd);
  const given = { ...env, KONZILO_STORE: store };
  if (site) given.KONZILO_SITE_DIR = site.folder;
  if (env.KONZILO_CHECKOUT) {
    const checkout = resolve(cwd, env.KONZILO_CHECKOUT);
    const command = resolve(checkout, 'bin', 'konzilo.js');
    let name;
    try {
      ({ name } = JSON.parse(readFileSync(resolve(checkout, 'package.json'), 'utf8')));
    } catch {
      // No package at all.
    }
    if (name !== '@kntnt/konzilo' || !existsSync(command)) throw new LauncherRefusal(`KONZILO_CHECKOUT names ${checkout}, which is no checkout of Konzilo's core`);
    delete given.KONZILO_RELEASE;
    return { node: process.execPath, command, args, env: { ...given, KONZILO_CORE: checkout } };
  }
  const address = env.KONZILO_RELEASE_ADDRESS || RELEASE_ADDRESS;
  const key = readFileSync(keyFileOf(env), 'utf8');
  const version = await releaseToRun({ site, asked: site ? null : majorAsked(args), store, address, key, say });
  recordUse(store, site?.folder ?? null, version);
  removeUnused(store);
  const core = coreOf(store, version);
  let node = process.execPath;
  if (site?.server) {
    node = nodeFromImage(store, core);
  } else {
    const needed = Number(pinOf(core, 'NODE_RELEASE').split('.')[0]);
    const own = Number(process.versions.node.split('.')[0]);
    if (own < needed) throw new LauncherRefusal(`Konzilo ${version} needs Node ${needed} or later, and this computer's is ${process.versions.node}: install Node ${needed} or later and run it again`);
  }
  return { node, command: commandOf(store, version), args, env: { ...given, KONZILO_RELEASE: version, KONZILO_CORE: core } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const say = (line) => process.stderr.write(`konzilo: ${line}\n`);
  try {
    const cwd = process.cwd();
    const args = process.argv.slice(2);
    const run = await launch({ args, cwd, env: process.env, say });
    const { status, signal } = await runCommand({ ...run, cwd });
    if (signal) process.kill(process.pid, signal);
    process.exitCode = status ?? 1;
  } catch (error) {
    if (!(error instanceof LauncherRefusal || error instanceof SignatureRefusal || error instanceof FetchFailure)) throw error;
    say(error instanceof SignatureRefusal ? `${error.message}; nothing of the release is read, and nothing runs` : error.message);
    process.exitCode = 1;
  }
}
