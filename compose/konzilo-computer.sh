#!/bin/sh
# Konzilo's script for a developer's computer (ADR 0011), run as the person, never as root, on macOS
# or Linux. Each release carries it signed by the core's maintainers' key, and the guide at the
# release's tag gives it with its SHA-256, compose/README.md, Konzilo's command on a computer, which
# docs/agents/release.md writes at the release's commit.
#
#   sh konzilo-computer.sh
#
# It checks what the computer needs: Docker, that it runs, with Compose v2, `docker compose`, 2.24.4
# or later on Linux for a person of another user ID than 1000 or whose Docker runs rootless; Node at
# the major the release pins or later; npm; and Git. Where one is missing or too old, it names it,
# says how to install it, by its makers' page or the system's package manager, installs nothing, and
# exits 1, so that the person installs it and runs the script again. Where all are there, it
# installs Konzilo's command, `konzilo`, the launcher (src/launcher/), for the person alone, without
# sudo, in a folder of theirs on their PATH; where no folder on the PATH is theirs to write, it says
# which line to add, and exits 1, to be run again. The launcher goes into the release store, beside
# the releases it takes, whole, and never in place of a later release's, and the command into that
# folder, as a line that runs it on the computer's own Node. It then runs the command once outside a
# site's folder, which takes the newest release, so that a run again brings the command up to the
# newest release.
#
# KONZILO_STORE names another store, and KONZILO_RELEASE_ADDRESS another release address, as the
# command reads them. It uses nothing beyond POSIX's shell and tools, and the four it checks.

set -eu

# >>> Written by scripts/computer-script.js from versions.env, package.json, src/launcher/ and
# compose/image-signing-key.pub, which a test holds this part to: change those, and run it.

# The major of Node the release pins, versions.env's NODE_RELEASE, which the computer's is checked
# against.
NODE_MAJOR=26

# The release this script is of, package.json's version, which it records beside the launcher.
RELEASE=0.46.0

# Writes the launcher into the folder `$1`: src/launcher/, a package.json that makes its files
# modules, and the core's maintainers' public key, which it checks each release's files against.
launcher_files() {
	cat >"$1/package.json" <<'KONZILO_FILE'
{"type":"module"}
KONZILO_FILE
	cat >"$1/address.js" <<'KONZILO_FILE'
// The release address (ADR 0011): where the launcher, `konzilo update` and its timer ask which core
// releases there are, a setting, by default GitHub's list of Konzilo's releases, read with no token
// and no account. Any other address answers in the same form, as a mirror's static file may: a JSON
// array of releases, each `{ tag_name, draft, prerelease, assets: [{ name, browser_download_url }] }`,
// with the next page, where there is one, in a `Link` header's `rel="next"`, as GitHub pages it.
//
// GitHub answers 60 requests an hour from one IP address signed out, so the launcher on a computer
// keeps the last answer in the store and asks again only once it is older than a while, and a server's
// update timer, which asks every five minutes, reads no more pages than it needs, and stays away for
// as long as an answer asks it to. That nothing has changed since the last answer, which GitHub says
// for free to those who sign in, it counts for those who do not.

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { writeWhole } from './files.js';
import { versionOf } from './pick.js';
import { filesTaken } from './release-package.js';

export const RELEASE_ADDRESS = 'https://api.github.com/repos/konzilo/konzilo/releases?per_page=100';

// How many pages it reads at most, a hundred releases each at GitHub's.
const PAGES = 10;

// How long it waits for each answer.
const WAIT = 20_000;

// Why the fetch that failed with `error` failed, as Node's fetch says it: the code or the message of
// its cause, else its own message.
export const whyUnfetched = (error) => error.cause?.code ?? error.cause?.message ?? error.message;

// The address did not answer, or answered with nothing it could read: `why` says how, and `until`
// when it asked not to be asked before, in ms, or null.
export class AddressSilence extends Error {
  constructor(address, why, { until = null } = {}) {
    super(`the release address ${address} did not answer: ${why}`);
    this.address = address;
    this.why = why;
    this.until = until;
  }
}

// When the answer whose headers are `headers`, which turned a request away at the moment `now`, asks
// not to be asked before, in ms, or null: `Retry-After`, in seconds or as a date, else the moment
// GitHub counts anew from, where it has counted all it answers.
function leftAloneUntil(headers, now) {
  const after = headers.get('retry-after');
  const until = after === null ? (headers.get('x-ratelimit-remaining') === '0' ? Number(headers.get('x-ratelimit-reset') ?? NaN) * 1000 : NaN) : /^\d+$/.test(after) ? now + Number(after) * 1000 : Date.parse(after);
  return Number.isFinite(until) ? until : null;
}

// The releases `listed`, one page of the address's answer, that the launcher may take: each one
// published, its tag a version, with every file it takes and the bundle of each signature, as
// { version, files: { name: url } }, `files` those alone (release-package.js). A release GitHub marks a
// pre-release stays out, whatever its tag.
export function releasesIn(listed) {
  if (!Array.isArray(listed)) throw new Error('its answer is no list of releases');
  const releases = [];
  for (const release of listed) {
    if (release?.draft || release?.prerelease) continue;
    const version = versionOf(release?.tag_name);
    if (!version) continue;
    const plain = String(release.tag_name).replace(/^v/, '');
    const attached = Object.fromEntries((release.assets ?? []).map((asset) => [asset?.name, asset?.browser_download_url]));
    const taken = filesTaken(Object.keys(attached).filter((name) => typeof attached[name] === 'string'), plain);
    if (taken) releases.push({ version: plain, files: Object.fromEntries([taken.pack, taken.compose].flatMap((name) => [name, `${name}.sigstore.json`]).map((name) => [name, attached[name]])) });
  }
  return releases;
}

// The next page's address in the `Link` header `link`, or null.
const nextPage = (link) => /<([^>]+)>\s*;\s*rel="next"/.exec(link ?? '')?.[1] ?? null;

// Where the store keeps the last answer.
const keptFile = (store) => join(store, 'listed.json');

// The releases the address `address` lists, as releasesIn() gives them, read by `fetch`: the answer
// the store `store` kept where it was of this address and is younger than `maxAge` milliseconds,
// else the address's own, which the store then keeps. { releases, asked }, `asked` whether the
// address was asked. `enough(releases)` says of those read so far whether no further page is needed;
// with none given, every page is read. Without `store`, nothing is kept. An AddressSilence where the
// address does not answer, or answers with what is no list of releases.
export async function listedReleases({ address, store, maxAge = 0, enough = () => false, fetch: get = globalThis.fetch, now = Date.now() }) {
  if (store && maxAge > 0 && existsSync(keptFile(store))) {
    try {
      const kept = JSON.parse(readFileSync(keptFile(store), 'utf8'));
      if (kept.address === address && now - kept.read >= 0 && now - kept.read < maxAge) return { releases: kept.releases, asked: false };
    } catch {
      // A kept answer that cannot be read is asked again.
    }
  }
  const releases = [];
  let page = address;
  for (let pages = 0; page && pages < PAGES; pages += 1) {
    let answer;
    try {
      // Plain JSON, which GitHub answers in its own form, and a mirror as it is: GitHub's own media
      // type, application/vnd.github+json, has been answered 500 without a compressed answer asked.
      answer = await get(page, { headers: { accept: 'application/json', 'user-agent': 'konzilo' }, signal: AbortSignal.timeout(WAIT) });
    } catch (error) {
      throw new AddressSilence(address, whyUnfetched(error));
    }
    if (!answer.ok) throw new AddressSilence(address, `it answered ${answer.status}${answer.statusText ? ` ${answer.statusText}` : ''}`, { until: leftAloneUntil(answer.headers, now) });
    try {
      releases.push(...releasesIn(await answer.json()));
    } catch (error) {
      throw new AddressSilence(address, error instanceof SyntaxError ? 'its answer is not JSON' : error.message);
    }
    page = enough(releases) ? null : nextPage(answer.headers.get('link'));
  }
  if (store) {
    mkdirSync(store, { recursive: true });
    writeWhole(keptFile(store), `${JSON.stringify({ address, read: now, releases })}\n`);
  }
  return { releases, asked: true };
}
KONZILO_FILE
	cat >"$1/files.js" <<'KONZILO_FILE'
// How a file that must never be met half written is written on a server or a developer's computer: the
// launcher's own, in its store (store.js, address.js), and an update's mark, the timer's setting and
// its notes, and the note of an update's archive (src/update/). Whole or not at all, written beside it
// and renamed into place, so that a reader never meets half of one, however the run that writes it
// ends, and on the disk before it takes its place, so that a power cut leaves the one before or this
// one.

import { closeSync, fchmodSync, fchownSync, fsyncSync, openSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

// Whether a process of the number `pid` runs, another account's among them.
const runs = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
};

// Takes away what a write of `file` that was stopped half way left beside it, which may hold what only
// `file`'s readers may read.
function clearHalves(file) {
  const half = `${basename(file)}.new-`;
  for (const name of readdirSync(dirname(file))) {
    if (name.startsWith(half) && /^\d+$/.test(name.slice(half.length)) && !runs(Number(name.slice(half.length)))) rmSync(join(dirname(file), name), { force: true });
  }
}

// Has the folder `folder` on the disk as it stands. A file system that has no such call for a folder,
// as some shared over a network have not, says so, and has done what it can.
function settle(folder) {
  const fd = openSync(folder, 'r');
  try {
    fsyncSync(fd);
  } catch (error) {
    if (!['EINVAL', 'ENOTSUP'].includes(error.code)) throw error;
  } finally {
    closeSync(fd);
  }
}

// `text` written to `file` whole or not at all, which only those `mode` lets read it ever can, or of
// the owner and the rights `as` says, { uid, gid, mode }, as statSync() gives them; nothing is left
// beside it where the disk refuses it.
export function writeWhole(file, text, { mode = 0o666, as = null } = {}) {
  clearHalves(file);
  const beside = `${file}.new-${process.pid}`;
  try {
    const fd = openSync(beside, 'w', as ? 0o600 : mode);
    try {
      writeFileSync(fd, text);
      if (as) {
        fchownSync(fd, as.uid, as.gid);
        fchmodSync(fd, as.mode & 0o777);
      }
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(beside, file);
  } catch (error) {
    rmSync(beside, { force: true });
    throw error;
  }
  settle(dirname(file));
}
KONZILO_FILE
	cat >"$1/main.js" <<'KONZILO_FILE'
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
// the site runs none yet. There a command that changes the site runs only as the account that owns
// its folder, and another is refused before any release is taken (owner.js), while every other
// command runs as any that reads what it needs, by the release the site runs, out of its owner's
// store (owners-release.js). A server has no Node or npm of its own: the command the install
// line installs there runs this on Node from the image its release pins, and says so by
// KONZILO_ON_SERVER=1, so that a release taken outside a site's folder, as for `konzilo new-site`,
// installs and runs on Node and npm from the release's image too (compose/konzilo-install.sh).
//
// Settings, from the environment: KONZILO_RELEASE_ADDRESS, the release address, by default GitHub's
// list of Konzilo's releases, and in a server's site, where the environment names none, the one its
// server.env names, as the server's settings are; KONZILO_STORE, the store, by default konzilo in
// `${XDG_DATA_HOME:-$HOME/.local/share}`; KONZILO_CHECKOUT, a checkout of the core to run in place of
// any release, for the core's own development, from which Compose builds the images; and
// KONZILO_SIGNING_PUBLIC_KEY, another public key than the core's maintainers', such as a test's.
//
// It hands the release's command, beside what it was given, KONZILO_RELEASE, the release it runs;
// KONZILO_CORE, the folder of its Compose files, or the checkout; KONZILO_STORE;
// KONZILO_RELEASE_ADDRESS, the address it asked; in a site's folder, KONZILO_SITE_DIR, that folder;
// and, on a server, KONZILO_LAUNCHER_NODE, the Node this runs on, which the install line put there and
// no update renews, for the release to say where it is behind (src/update/timer-units.js). Every line
// it writes itself is on standard error, as `konzilo: ` and a diagnostic, and what it will not do
// exits 1; else it exits as the release's command did.

import { spawn } from 'node:child_process';
import { existsSync, fstatSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

import { AddressSilence, listedReleases, RELEASE_ADDRESS } from './address.js';
import { doesToSite, ownerOf, refusedToOther } from './owner.js';
import { ownersRelease } from './owners-release.js';
import { compareMajors, majorOf, releaseToTake } from './pick.js';
import { PACKAGE_NAMES } from './release-package.js';
import { SignatureRefusal } from './signatures.js';
import { LauncherRefusal, MAJOR, siteOf } from './site.js';
import { commandOf, coreOf, FetchFailure, fetchRelease, nameByBoth, nodeFromImage, pinOf, recordUse, removeUnused, siteRecord, stored, storedReleases, storeOf } from './store.js';

// How long a computer takes the address's last answer for its own before asking again.
export const KEPT_FOR = 10 * 60_000;

// Where a server keeps the core's maintainers' public key, which the install line writes and
// `konzilo start` and `konzilo update` check the release's images against.
export const SERVER_KEY = '/etc/konzilo/image-signing-key.pub';

// The file of the public key the release's files are checked against: KONZILO_SIGNING_PUBLIC_KEY's,
// else, on a server, the server's own, `serverKey`, where it is there, so that the release's files
// and its images are checked against one key, else the one the computer's script, or the install
// line, installs beside the launcher, else a checkout's.
export function keyFileOf(env, { serverKey = SERVER_KEY } = {}) {
  if (env.KONZILO_SIGNING_PUBLIC_KEY) return env.KONZILO_SIGNING_PUBLIC_KEY;
  if (env.KONZILO_ON_SERVER === '1' && existsSync(serverKey)) return serverKey;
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

// Why no release of `listed` is to be taken for the site `site`, which runs `inUse`, where the
// store holds `inUse` no more, or it is of another major; or outside a site's folder for the major
// `asked`.
function noneFor({ site, asked, listed, inUse, address }) {
  if (site && inUse && compareMajors(site.major, majorOf(inUse)) < 0) {
    return `the site's ${site.folder}/package.json names ${site.major}, older than Konzilo ${inUse}, which the site's folder runs: a site never goes back to an older release`;
  }
  if (site && inUse && listed.some((release) => majorOf(release.version) === site.major)) {
    return `the release address ${address} lists no release of ${site.major} as new as Konzilo ${inUse}, which the site's folder runs, and the store holds it no more`;
  }
  if (site) return `the release address ${address} lists no release of ${site.major}, which the site's ${site.folder}/package.json names as engines.konzilo`;
  return asked ? `the release address ${address} lists no release of ${asked}, which konzilo new-site --major names` : `the release address ${address} lists no release`;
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

// The release address a server's site `site` names in its server.env, or undefined.
export function serverAddressOf(site) {
  if (!site?.server) return undefined;
  try {
    return parseEnv(readFileSync(join(site.folder, 'server.env'), 'utf8')).KONZILO_RELEASE_ADDRESS || undefined;
  } catch {
    // A server.env the account cannot read names nothing here; Compose says why where it reads it.
    return undefined;
  }
}

// The release the site `site`, null outside a site's folder, runs from the store `store`, taken from
// the address `address` where it is to be, its files checked against the key `key`, on a server
// where `server` says so, as a server's site always is; outside a site's folder, of the major
// `asked` where one is.
export async function releaseToRun({ site, asked = null, store, address, key, say, server: onServer = false }) {
  const folder = site?.folder ?? null;
  const major = site?.major ?? asked;
  const server = Boolean(site?.server || onServer);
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
  // The release in use, withdrawn from the address, which lists only older ones of its major: run
  // as the store holds it, as where the address is silent.
  if (version === null && inUse && stored(store, inUse) && (major === null || majorOf(inUse) === major)) {
    say(`the release address ${address} lists no release of ${ofMajor(major)} as new as Konzilo ${inUse}, the release in use: running Konzilo ${inUse}, which the store holds`);
    return inUse;
  }
  if (version === null) throw new LauncherRefusal(noneFor({ site, asked, listed, inUse, address }));
  if (stored(store, version)) return version;
  const release = listed.find((one) => one.version === version);
  if (!release) throw new LauncherRefusal(`the release address ${address} no longer lists Konzilo ${version}, which the site's folder runs, and the store holds it no more`);
  try {
    await fetchRelease({ store, release, key, server });
  } catch (error) {
    if (!(error instanceof FetchFailure)) throw error;
    return keptInstead({ store, major, inUse, server, why: error.message, say });
  }
  say(`took Konzilo ${version}, the newest release of ${ofMajor(major)}, its files checked against their signatures`);
  return version;
}

// What names the open file by which a server's site is held for the command run here
// (src/update/site-hold.js), a descriptor of this program's, and the descriptor a release's command
// is handed it as.
export const HOLDS_SITE = 'KONZILO_HOLDS_SITE';
export const HANDED = 3;

// That open file's descriptor, by which the install line holds the site, where `env` names it and
// it reached this program; else null.
function heldBy(env) {
  const fd = Number(env[HOLDS_SITE]);
  if (!Number.isInteger(fd) || fd < HANDED) return null;
  try {
    return fstatSync(fd).isFile() ? fd : null;
  } catch {
    return null;
  }
}

// Runs `command` by `node` with `args` in `cwd` and `env`, its standard streams this one's, and
// `held`, an open file of this one's, where it is given, its descriptor 3: how it ended, { status,
// signal }. A signal to end, given to this one, is handed on; an interrupt from the
// terminal reaches it by itself.
export function runCommand({ node, command, args, cwd, env, held = null }) {
  return new Promise((done, fail) => {
    const child = spawn(node, [command, ...args], { cwd, env, stdio: ['inherit', 'inherit', 'inherit', ...(held === null ? [] : [held])] });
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
  const server = Boolean(site?.server || env.KONZILO_ON_SERVER === '1');
  // Asked before anything of a release's is taken into this account's own store, or run.
  const does = site?.server ? doesToSite(args) : null;
  const refused = ['changes', 'timer'].includes(does) ? refusedToOther(site.folder, args) : null;
  if (refused) throw new LauncherRefusal(refused);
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
    if (!PACKAGE_NAMES.includes(name) || !existsSync(command)) throw new LauncherRefusal(`KONZILO_CHECKOUT names ${checkout}, which is no checkout of Konzilo's core`);
    delete given.KONZILO_RELEASE;
    return { node: process.execPath, command, args, env: { ...given, KONZILO_CORE: checkout } };
  }
  const address = env.KONZILO_RELEASE_ADDRESS || serverAddressOf(site) || RELEASE_ADDRESS;
  given.KONZILO_RELEASE_ADDRESS = address;
  // One that changes the site is its owner's, which is asked above.
  const owner = ['lists', 'reads'].includes(does) ? ownerOf(site.folder) : null;
  if (owner && owner.uid !== process.getuid?.()) {
    const { store: owners, version, core, command, node, git } = ownersRelease({ folder: site.folder, args, owner, env });
    return { node, command, args, env: { ...given, ...git, KONZILO_STORE: owners, KONZILO_RELEASE: version, KONZILO_CORE: core } };
  }
  const key = readFileSync(keyFileOf(env), 'utf8');
  const version = await releaseToRun({ site, asked: site ? null : majorAsked(args), store, address, key, say, server });
  try {
    recordUse(store, site?.folder ?? null, version, { untried: Boolean(site?.server) });
    removeUnused(store);
  } catch (error) {
    // A full disk, which the update timer is there to tell of, so it runs by the release in use, whose
    // place in the store nothing takes.
    if (does !== 'timer' || !error.code || siteRecord(store, site.folder)?.release !== version) throw error;
    say(`the store ${store} takes no file, ${error.message}: running Konzilo ${version}, the release in use, all the same`);
  }
  for (const one of storedReleases(store)) nameByBoth(store, one);
  const core = coreOf(store, version);
  let node = process.execPath;
  if (server) {
    given.KONZILO_LAUNCHER_NODE = process.versions.node;
    node = nodeFromImage(store, core);
  } else {
    const needed = Number(pinOf(core, 'NODE_RELEASE').split('.')[0]);
    const own = Number(process.versions.node.split('.')[0]);
    if (own < needed) throw new LauncherRefusal(`Konzilo ${version} needs Node ${needed} or later, and this computer's is ${process.versions.node}: install Node ${needed} or later and run it again`);
  }
  return { node, command: commandOf(store, version), args, env: { ...given, KONZILO_RELEASE: version, KONZILO_CORE: core } };
}

// Run as a program, whatever link its path goes through, since Node names a module by its real path.
if (process.argv[1] && realpathSync(resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  const say = (line) => process.stderr.write(`konzilo: ${line}\n`);
  try {
    const cwd = process.cwd();
    const args = process.argv.slice(2);
    const run = await launch({ args, cwd, env: process.env, say });
    const held = heldBy(process.env);
    const { status, signal } = await runCommand({ ...run, cwd, held, env: held === null ? run.env : { ...run.env, [HOLDS_SITE]: String(HANDED) } });
    if (signal) process.kill(process.pid, signal);
    process.exitCode = status ?? 1;
  } catch (error) {
    if (!(error instanceof LauncherRefusal || error instanceof SignatureRefusal || error instanceof FetchFailure)) throw error;
    say(error instanceof SignatureRefusal ? `${error.message}; nothing of the release is read, and nothing runs` : error.message);
    process.exitCode = 1;
  }
}
KONZILO_FILE
	cat >"$1/owner.js" <<'KONZILO_FILE'
// The account that owns a server's site's folder, `konzilo` on a server the install line made, and
// what it alone runs: each command that changes the site. Another account, root among them, has a
// release store of its own (store.js), which knows neither the release the site runs nor the one
// before it, so that such a command would run by the newest release out, and take an update that did
// not finish for one that had passed; and what it writes in the site's folder, the site's own account
// could no longer change.

import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';

import { shellWord } from './shell-word.js';
import { shownArgument } from './shown-address.js';

// The commands that change a server's site, but for `restore --list`, which reads its backups alone:
// the one table of them, by which the launcher (main.js) and the release's own command
// (bin/konzilo.js) refuse another account, and the latter holds the site against any other of them.
// Every other command, such as `konzilo compose` or `konzilo export`, runs as any account that can
// read what it needs, by the release the site runs (owners-release.js).
export const CHANGING = Object.freeze(['start', 'update', 'import', 'restore', 'eject']);

// The command of the update timer, which the site's account alone runs too: its tick takes the hold
// itself, only once there is something to take, to tell or to remove, and setting its mode takes none,
// so that the timer can be stopped while an update runs.
const TIMER = 'auto-update';

// The account that owns the site's folder `folder`: { uid, name }, `name` null where it has none.
export function ownerOf(folder) {
  const { uid } = statSync(folder);
  const done = spawnSync('id', ['-nu', String(uid)], { encoding: 'utf8' });
  return { uid, name: done.status === 0 && done.stdout.trim() ? done.stdout.trim() : null };
}

// An account, as ownerOf() gives it, said: by its name, or `the user <uid>`.
export const shownAccount = ({ uid, name }) => name ?? `the user ${uid}`;

// `konzilo` with `args` in the site's folder `folder` as `owner`, its account, as another account
// types it: by sudo, which takes one with no name by `#<uid>`.
export const asOwner = (folder, owner, args) => `sudo -u ${shellWord(owner.name ?? `#${owner.uid}`)} -i sh -c ${shellWord(`cd ${shellWord(folder)} && ${['konzilo', ...args].map(shellWord).join(' ')}`)}`;

// What `konzilo` with `args` does to a server's site: `changes` it, is the update timer's, `timer`,
// lists the site's backups, `lists`, or neither changes it nor needs its account, `reads`, as every
// other command does, and any that says how it is run, by an option before `--`, as a list is asked
// for.
export function doesToSite(args) {
  const options = args.includes('--') ? args.slice(0, args.indexOf('--')) : args;
  if (![...CHANGING, TIMER].includes(args[0]) || ['-h', '--help', '--version'].some((option) => options.includes(option))) return 'reads';
  if (args[0] === TIMER) return 'timer';
  return args[0] === 'restore' && options.includes('--list') ? 'lists' : 'changes';
}

// What refuses `konzilo` with `args`, which changes the site, in its folder `folder` to a process of
// the user `uid`, where that is another account's than `owner`, the one that owns it: the words,
// with the whole command to run instead, an address in it without its password, as an update takes
// one; or null where it is the owner's.
export function refusedToOther(folder, args, { uid = process.getuid?.(), owner = ownerOf(folder) } = {}) {
  if (owner.uid === uid) return null;
  return `konzilo ${args[0]} runs as the account that owns the site's folder, ${shownAccount(owner)}, so nothing is changed: run it so:\n  ${asOwner(folder, owner, args.map(shownArgument))}`;
}
KONZILO_FILE
	cat >"$1/owners-release.js" <<'KONZILO_FILE'
// The release a server's site runs, for a command by which another account than the one that owns the
// site's folder does not change the site, such as `konzilo compose logs`, `konzilo export` or
// `konzilo restore --list`: read out of the owner's own release store, the only one that knows it
// (store.js), and run out of it, with nothing written there or in the store of the account that asks.
// By that account's own store it would run by the newest release out, whose Compose files and commands
// may not be those the site runs by, and leave a release there. Where that account cannot read it, or
// nobody but its owner is to run what it holds, the command is refused, saying which, with the whole
// command to run instead.
//
// What is run is thus of the owner's making, by an account that may be root. That gives the owner
// nothing it has not already only where it may use Docker, as the install line's account may, since
// whoever may use Docker may do all root does there. Else a folder made to look like a site's would
// have whoever runs a command there run what its owner put in a store.

import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { asOwner, doesToSite, shownAccount } from './owner.js';
import { LauncherRefusal } from './site.js';
import { commandOf, coreOf, keptNode, recordFile, releaseFolder } from './store.js';

// What refuses `konzilo` with `args`, which does not change the site, in its folder `folder`, which
// the account `owner` owns, to another that cannot read what it needs, `why` what that is: the words.
export function cannotRead(folder, args, owner, why) {
  const refused = doesToSite(args) === 'lists' ? 'konzilo restore --list cannot list the site\'s backups' : `${['konzilo', ...args.slice(0, 1)].join(' ')} cannot run`;
  return `${refused} as this account: ${why}. Nothing is changed. Run it as the account that owns the site's folder, ${shownAccount(owner)}:\n  ${asOwner(folder, owner, args)}`;
}

// Why the file `path` cannot be read, or `done` to it, for `error`, said.
const whyNot = (path, error, done = 'read') => (error.code === 'ENOENT' ? `${path} is not there` : `${path} cannot be ${done}, ${error.code === 'EACCES' ? 'permission denied' : error.message}`);

// The first of `paths` this process cannot read, or, where `run` is set, run, said; or null.
export function firstUnreadable(paths, { run = false } = {}) {
  for (const path of paths) {
    try {
      accessSync(path, run ? constants.X_OK : constants.R_OK);
    } catch (error) {
      return whyNot(path, error, run ? 'run' : 'read');
    }
  }
  return null;
}

// Whether the release store `store` is the account `owner`'s.
export function isOwners(store, owner) {
  try {
    return statSync(store).uid === owner.uid;
  } catch {
    return false;
  }
}

// The release store of the account `owner`, in its home, as the system's list of accounts has it, or
// the one `env` names; null where it has no home.
function storeOfOwner(owner, env) {
  if (env.KONZILO_STORE) return env.KONZILO_STORE;
  const found = spawnSync('getent', ['passwd', String(owner.uid)], { encoding: 'utf8' });
  const home = found.status === 0 ? found.stdout.trim().split(':')[5] : null;
  return home ? join(home, '.local', 'share', 'konzilo') : null;
}

// Why nothing out of the release store `store` of the account `owner` is run by another, by whether
// `owner` may use Docker, by the socket `env` names, or Docker's own; null where it may.
function dockerRefuses(store, owner, env) {
  const keptBack = `nothing out of its release store, ${store}, is run by another`;
  const untold = `whether ${shownAccount(owner)} may use Docker cannot be told, and ${keptBack}`;
  const socket = env.DOCKER_HOST ? /^unix:\/\/(\/.*)$/.exec(env.DOCKER_HOST)?.[1] : '/var/run/docker.sock';
  if (!socket) return `DOCKER_HOST names no socket of this server, so ${untold}`;
  let of;
  try {
    of = statSync(socket);
  } catch (error) {
    return error.code === 'ENOENT' ? `Docker is not running, since its socket, ${socket}, is not there: start Docker first` : `${whyNot(socket, error)}, so ${untold}`;
  }
  const inGroup = () => owner.name !== null && spawnSync('id', ['-G', owner.name], { encoding: 'utf8' }).stdout.trim().split(' ').includes(String(of.gid));
  return [0, of.uid].includes(owner.uid) || inGroup() ? null : `${shownAccount(owner)} may not use Docker, as an account that owns a site may, so ${keptBack}`;
}

// What has Git, asked by another account than its owner, in the environment `env`, read the site's
// repository in `folder`, as an export does for the site's changes: Git refuses one that another
// account owns, since what its settings name may be run, which the owner's release is here already;
// and it writes nothing there, where it would write its index anew as that account.
function readsRepository(folder, env) {
  const at = Number(env.GIT_CONFIG_COUNT) || 0;
  return { GIT_CONFIG_COUNT: String(at + 1), [`GIT_CONFIG_KEY_${at}`]: 'safe.directory', [`GIT_CONFIG_VALUE_${at}`]: folder, GIT_OPTIONAL_LOCKS: '0' };
}

// The release the site in `folder`, which the account `owner` owns, runs, for `konzilo` with `args`
// by another account: { store, version, core, command, node, git }, each out of the owner's store,
// but `git`, what Git's environment then holds besides; or a LauncherRefusal.
export function ownersRelease({ folder, args, owner, env }) {
  const refused = (why) => new LauncherRefusal(cannotRead(folder, args, owner, why));
  const store = storeOfOwner(owner, env);
  if (store === null) throw refused(`the release the site runs is in the release store of ${shownAccount(owner)}, which has no home on this server`);
  if (existsSync(store) && !isOwners(store, owner)) throw refused(`the release store ${store} is not ${shownAccount(owner)}'s, so nothing out of it is run by another`);
  let version;
  try {
    ({ release: version } = JSON.parse(readFileSync(recordFile(store, folder), 'utf8')));
  } catch (error) {
    throw refused(error.code === 'ENOENT' ? `the release store ${store} does not say which release the site runs` : whyNot(recordFile(store, folder), error));
  }
  const docker = dockerRefuses(store, owner, env);
  if (docker) throw refused(docker);
  const core = coreOf(store, version);
  const command = commandOf(store, version);
  const files = firstUnreadable([join(releaseFolder(store, version), 'ready'), command, join(core, 'versions.env'), join(core, 'scripts', 'versions'), join(core, 'compose', 'compose.yaml')]);
  if (files) throw refused(files);
  const node = keptNode(store, core);
  const program = firstUnreadable([node], { run: true });
  if (program) throw refused(program);
  return { store, version, core, command, node, git: readsRepository(folder, env) };
}
KONZILO_FILE
	cat >"$1/pick.js" <<'KONZILO_FILE'
// Which core release to take (ADR 0011, ADR 0013): the newest release of the major a site's files
// name, never a pre-release, never one older than the release in use. The launcher takes the
// release it runs by it, and `konzilo update` on a server and its timer the release they update to,
// so that a computer and a server never differ in what they take. Versions are Semantic
// Versioning 2.0.0's, and below 1.0.0 the minor stands for the major, as npm reads `^0.43`, since
// nothing is guaranteed there.
//
// This module and the rest of src/launcher/ import nothing but Node's own, since the computer's
// script carries them as they are (compose/konzilo-computer.sh).

const NUMBER = '(0|[1-9]\\d*)';
const IDENTIFIER = '(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)';
const VERSION = new RegExp(`^v?${NUMBER}\\.${NUMBER}\\.${NUMBER}(?:-(${IDENTIFIER}(?:\\.${IDENTIFIER})*))?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$`);

// The version `text` names, a release's tag `vX.Y.Z` or `X.Y.Z`, with a pre-release's identifiers
// where it has them, numbers as numbers: { major, minor, patch, pre }, or null for anything that is
// no version. Build metadata is read past, as precedence ignores it.
export function versionOf(text) {
  const found = VERSION.exec(String(text ?? ''));
  if (!found) return null;
  const [, major, minor, patch, pre] = found;
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    pre: pre ? pre.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part)) : [],
  };
}

// The version `text` names as `X.Y.Z`, with its pre-release where it has one.
export const plainVersion = (text) => String(text).replace(/^v/, '').replace(/\+.*$/, '');

// Semantic Versioning's precedence of `a` and `b`, each a version or a tag: negative where `a` comes
// first, positive where `b` does, 0 where neither, as a sort takes it.
export function compareVersions(a, b) {
  const [one, other] = [versionOf(a), versionOf(b)];
  if (!one || !other) throw new Error(`not a version: ${one ? b : a}`);
  for (const part of ['major', 'minor', 'patch']) if (one[part] !== other[part]) return one[part] < other[part] ? -1 : 1;
  if (one.pre.length === 0 || other.pre.length === 0) return other.pre.length - one.pre.length;
  for (let at = 0; at < Math.max(one.pre.length, other.pre.length); at += 1) {
    const [x, y] = [one.pre[at], other.pre[at]];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x < y ? -1 : 1;
    if (typeof x === 'number') return -1;
    if (typeof y === 'number') return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

// A major as a site's files name it, and as majorOf() gives it: a whole number from 1, or below
// 1.0.0 the minor after `0.`, with no leading zero.
export const MAJOR = new RegExp(`^(?:[1-9]\\d*|0\\.${NUMBER})$`);

// How a major is named, as a refusal or a usage says it.
export const MAJOR_FORM = 'such as "1", or below 1.0.0 the minor, such as "0.43"';

// Whether `text` is a major as a site's files name it, such as `1` or `0.43`.
export const isMajor = (text) => typeof text === 'string' && MAJOR.test(text);

// The major of the version `text` as a site's files name it: `1` for 1.4.2, and below 1.0.0 the
// minor, `0.43` for 0.43.2.
export function majorOf(text) {
  const version = versionOf(text);
  if (!version) throw new Error(`not a version: ${text}`);
  return version.major === 0 ? `0.${version.minor}` : String(version.major);
}

// The precedence of the majors `a` and `b`, each as a site's files name it, `1` or `0.43`, as
// compareVersions() gives it of their first releases: negative where `a` is the older.
export const compareMajors = (a, b) => compareVersions(...[a, b].map((major) => (major.includes('.') ? `${major}.0` : `${major}.0.0`)));

// The release to take of `releases`, the versions or tags a release address lists, for a site whose
// files name the major `major`, `1` or `0.43`, or any major where it is null, with `inUse` the
// release in use or null: the newest that is of that major, no pre-release, and not older than
// `inUse`, which may be `inUse` itself, as `X.Y.Z`; or null where none is, such as where the
// major has no release, or where a site's files name an older major than the release in use.
// `bound`: `minor` keeps the pick within the minor of `inUse`, as the update timer does while a
// newer minor waits for its hour, so that it holds no patch back; null keeps it to the major alone.
export function releaseToTake({ releases, major, inUse, bound = null }) {
  if (bound !== null && bound !== 'minor') throw new Error(`no bound of a release's pick: ${bound}`);
  const within = bound !== null && inUse != null ? versionOf(inUse) : null;
  let taken = null;
  for (const listed of releases) {
    const version = versionOf(listed);
    if (!version || version.pre.length > 0) continue;
    if (major != null && majorOf(listed) !== major) continue;
    if (inUse != null && compareVersions(listed, inUse) < 0) continue;
    if (within && (version.major !== within.major || version.minor !== within.minor)) continue;
    if (taken === null || compareVersions(listed, taken) > 0) taken = plainVersion(listed);
  }
  return taken;
}
KONZILO_FILE
	cat >"$1/readable.js" <<'KONZILO_FILE'
// The mode of a release's Compose files in the release store (ADR 0011): readable to every user of
// the computer, whatever the umask of the person who took them, since they are public, and since a
// local copy's containers read some of them where they lie, as a user who on Linux is another than
// the person.

import { chmodSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Gives `folder`, and each folder and file below it, that mode, an executable staying one.
export function readableByAll(folder) {
  chmodSync(folder, 0o755);
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) readableByAll(path);
    else if (entry.isFile()) chmodSync(path, statSync(path).mode & 0o100 ? 0o755 : 0o644);
  }
}
KONZILO_FILE
	cat >"$1/release-package.js" <<'KONZILO_FILE'
// The core's package as a release attaches it (ADR 0011): `@konzilo/core`, in a file of its name, and
// below 1.0.0 a twin of it under the package's former name, `@kntnt/konzilo`, which differs from it in
// the name in its manifest alone (scripts/package-twin.js). A launcher that knows only the former name
// takes a release by its twin, and a server's launcher is renewed only when the line that installs a
// site is run again; and a release that has the former name alone is taken by it.

export const PACKAGE = '@konzilo/core';
export const FORMER = '@kntnt/konzilo';

// The package's names, in the order the launcher takes a release's package by.
export const PACKAGE_NAMES = Object.freeze([PACKAGE, FORMER]);

// The file of the package named `name` in the release `version`, as `npm pack` names it.
export const packageFile = (name, version) => `${name.slice(1).replace('/', '-')}-${version}.tgz`;

// Of the files `names`, which a release `version` attaches or was taken by, those the launcher takes,
// each with the bundle of its signature, `<file>.sigstore.json`, beside it: { name, pack, compose },
// `pack` its package, by the first of the package's names it has it by, `name` that name, and
// `compose` its Compose files; or null where one is not among them.
export function filesTaken(names, version) {
  const signed = (file) => names.includes(file) && names.includes(`${file}.sigstore.json`);
  const name = PACKAGE_NAMES.find((one) => signed(packageFile(one, version)));
  const compose = `konzilo-compose-${version}.tgz`;
  return name && signed(compose) ? { name, pack: packageFile(name, version), compose } : null;
}
KONZILO_FILE
	cat >"$1/shell-word.js" <<'KONZILO_FILE'
// `word` as a shell takes it in a command a refusal gives to be typed: as it is where it holds no
// more than a name, a path or an address does, else quoted.
export const shellWord = (word) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll('\'', '\'\\\'\'')}'`);
KONZILO_FILE
	cat >"$1/shown-address.js" <<'KONZILO_FILE'
// A repository's address as Konzilo says it again, on a terminal or in a command it gives to be
// typed.

// The address `address` as an update shows it: a password in it, set by hand, left out, and over
// HTTP or HTTPS the name too, which may be a token.
export const shownAddress = (address) => address.replace(/^(https?:\/\/)[^/]*@/i, '$1').replace(/^([a-z][a-z0-9+.-]*:\/\/[^/:@]*):[^/]*@/i, '$1@');

// The argument `argument` of a command as it is said again: an address, on its own or after an
// option and `=`, as shownAddress() shows it.
export const shownArgument = (argument) => {
  const [option] = /^--[a-z-]+=/.exec(argument) ?? [''];
  return `${option}${shownAddress(argument.slice(option.length))}`;
};
KONZILO_FILE
	cat >"$1/signatures.js" <<'KONZILO_FILE'
// A core release's file checked before anything of it is read (ADR 0011): against the bundle of its
// signature beside it, `<file>.sigstore.json`, as cosign's sign-blob writes it with the core's
// maintainers' key and no transparency log (docs/agents/release.md), and the public key, by Node's
// own crypto, so that the launcher needs neither cosign nor Docker to check what it takes, and no
// pin of either. Such a bundle signs the file itself: its SHA-256, which it names, and an ECDSA
// signature of the file by the key.

import { createHash, createPublicKey, verify } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';

// The two ways the Sigstore bundle's specification writes its version 0.3, the one cosign writes.
const BUNDLE_TYPES = new Set(['application/vnd.dev.sigstore.bundle.v0.3+json', 'application/vnd.dev.sigstore.bundle+json;version=0.3']);

// A file that does not check: its message names the file and why.
export class SignatureRefusal extends Error {}

// Checks the file `file` against the bundle beside it and the public key `key`, in PEM, and throws a
// SignatureRefusal naming the file where it does not check.
export function checkFile({ file, key }) {
  const name = basename(file);
  const bundleFile = `${file}.sigstore.json`;
  if (!existsSync(bundleFile)) throw new SignatureRefusal(`${name} has no bundle of its signature beside it, ${name}.sigstore.json`);
  let bundle;
  try {
    bundle = JSON.parse(readFileSync(bundleFile, 'utf8'));
  } catch {
    throw new SignatureRefusal(`${name}.sigstore.json, the bundle of ${name}'s signature, is not JSON`);
  }
  const signed = bundle?.messageSignature;
  if (!BUNDLE_TYPES.has(bundle?.mediaType) || signed?.messageDigest?.algorithm !== 'SHA2_256' || typeof signed.messageDigest.digest !== 'string' || typeof signed.signature !== 'string') {
    throw new SignatureRefusal(`${name}.sigstore.json is no bundle of a signature of ${name}'s SHA-256 by a key, as cosign's sign-blob writes one`);
  }
  const bytes = readFileSync(file);
  if (createHash('sha256').update(bytes).digest('base64') !== signed.messageDigest.digest) {
    throw new SignatureRefusal(`${name} does not match the bundle of its signature, ${name}.sigstore.json: it is not the file that was signed`);
  }
  const publicKey = createPublicKey(key);
  if (publicKey.asymmetricKeyType !== 'ec' || !verify('sha256', bytes, publicKey, Buffer.from(signed.signature, 'base64'))) {
    throw new SignatureRefusal(`${name} is not signed by the key it is checked against: its bundle, ${name}.sigstore.json, holds another key's signature`);
  }
}
KONZILO_FILE
	cat >"$1/site.js" <<'KONZILO_FILE'
// The site's folder the launcher runs in, and the major of Konzilo its files name (ADR 0011): the
// first folder, from the working folder upward, that holds a site description,
// `site-description.json`, a `package.json` that names `engines.konzilo`, as an extension names the
// VS Code it is made for, or a server's settings, `server.env`, which only a site's folder on a
// server holds, so that a server's site whose files name no major is refused rather than run as
// no site. The major is `"1"`, and below 1.0.0 the minor, `"0.43"`. A site's folder that holds
// `server.env` is a server's (compose/README.md, A site on a server of its own).

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { isMajor, MAJOR_FORM } from './pick.js';

// What the launcher will not do, said in plain words; it exits 1.
export class LauncherRefusal extends Error {}

// A major as a site's files name it, as pick.js gives its form, for main.js and src/developer/.
export { MAJOR } from './pick.js';

const HOW = `engines.konzilo names the major of Konzilo a site is made for, ${MAJOR_FORM}`;

// The `package.json` in `folder`: { file, manifest }, `manifest` null where there is none, and
// `error` where it is no JSON, which refuses only a site's.
function manifestIn(folder) {
  const file = join(folder, 'package.json');
  if (!existsSync(file)) return { file, manifest: null };
  try {
    return { file, manifest: JSON.parse(readFileSync(file, 'utf8')) };
  } catch (error) {
    return { file, manifest: null, error };
  }
}

// The major the site in `folder` names, its `package.json` read as `read`: a refusal naming what was
// read where it names none, or one of another form.
function majorNamed(folder, { file, manifest, error }) {
  if (error) throw new LauncherRefusal(`the site's ${file} is not JSON: ${error.message}`);
  if (manifest === null) throw new LauncherRefusal(`the site's folder, ${folder}, holds no package.json, whose ${HOW}`);
  const named = manifest?.engines?.konzilo;
  if (named === undefined) throw new LauncherRefusal(`the site's ${file} names no major of Konzilo: ${HOW}`);
  if (!isMajor(named)) throw new LauncherRefusal(`the site's ${file} names engines.konzilo ${JSON.stringify(named)}, which is no major: ${HOW}`);
  return named;
}

// Whether `folder` is a site's folder, by what it holds, as above, its `package.json` read as `read`.
export const isSite = (folder, read = manifestIn(folder)) => ['server.env', 'site-description.json'].some((name) => existsSync(join(folder, name))) || read.manifest?.engines?.konzilo !== undefined;

// The site whose folder holds `start`, or is it: { folder, major, server }, `server` where its folder
// holds server.env; or null where no folder from `start` upward is a site's.
export function siteOf(start) {
  for (let folder = start; ; folder = dirname(folder)) {
    const read = manifestIn(folder);
    if (isSite(folder, read)) return { folder, major: majorNamed(folder, read), server: existsSync(join(folder, 'server.env')) };
    if (dirname(folder) === folder) return null;
  }
}
KONZILO_FILE
	cat >"$1/store.js" <<'KONZILO_FILE'
// The release store (ADR 0011): where the launcher keeps the core releases it has taken, outside
// every site's folder, under the person's home on a computer and the account's on a server, so that
// a site's own files hold none of Konzilo. `konzilo update` on a server takes its releases into the
// same store, by the same functions.
//
//   <store>/releases/X.Y.Z/          one release, whole once `ready` is there
//     konzilo-core-X.Y.Z.tgz         its package, or its twin, kntnt-konzilo-X.Y.Z.tgz
//                                    (release-package.js), and konzilo-compose-X.Y.Z.tgz, its
//                                    Compose files, each as fetched, beside the bundle of its
//                                    signature, checked
//     core/                          the Compose files unpacked, which KONZILO_CORE names
//     cli/node_modules/@konzilo/core/   the package, its dependencies beside it by the release's lock,
//                                    and @kntnt/konzilo a link to it, where an earlier launcher and
//                                    an earlier release look for it, and put it themselves: there
//                                    @konzilo/core becomes the link (nameByBoth())
//   <store>/sites/<id>.json          what a site's folder runs, { folder, release, before, failed,
//                                    untried, brought }, as siteRecord() gives it; the id the first
//                                    16 hex of its path's SHA-256, `outside` outside one
//   <store>/holds/<pid>              the release a launcher still running runs, by its pid
//   <store>/listed.json              the release address's last answer (address.js)
//   <store>/node/<NODE_RELEASE>-<digest>/node   on a server, Node from the release's image
//   <store>/command                  the launcher, as the computer's script installs it: a link
//                                    to command.a or command.b, the other the launcher before
//
// A release is fetched into releases/.new-*, and renamed into place once whole, so that a release
// that stopped half way is never taken for one.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { whyUnfetched } from './address.js';
import { writeWhole } from './files.js';
import { compareVersions, majorOf, versionOf } from './pick.js';
import { readableByAll } from './readable.js';
import { filesTaken, PACKAGE, PACKAGE_NAMES } from './release-package.js';
import { LauncherRefusal } from './site.js';
import { checkFile } from './signatures.js';

// Where the store is for the environment `env`: KONZILO_STORE where it names one, else konzilo in
// the person's data folder, `${XDG_DATA_HOME:-$HOME/.local/share}`.
export function storeOf(env = process.env) {
  if (env.KONZILO_STORE) return env.KONZILO_STORE;
  return join(env.XDG_DATA_HOME || join(env.HOME || homedir(), '.local', 'share'), 'konzilo');
}

export const releaseFolder = (store, version) => join(store, 'releases', version);

// The folder of the release's Compose files, which KONZILO_CORE names, and its command, by the first
// of the package's names it is there by.
export const coreOf = (store, version) => join(releaseFolder(store, version), 'core');
export function commandOf(store, version) {
  const commands = PACKAGE_NAMES.map((name) => join(releaseFolder(store, version), 'cli', 'node_modules', name, 'bin', 'konzilo.js'));
  return commands.find((command) => existsSync(command)) ?? commands[0];
}

// Has the package in `modules`, a node_modules, found by both its names: a link by the one it lacks
// to the other.
function linkNames(modules) {
  const paths = PACKAGE_NAMES.map((name) => join(modules, name));
  const [there, lacking] = existsSync(paths[0]) ? paths : paths.toReversed();
  if (!existsSync(there) || existsSync(lacking)) return;
  mkdirSync(dirname(lacking), { recursive: true });
  try {
    symlinkSync(relative(dirname(lacking), there), lacking);
  } catch (error) {
    // Another run linked it meanwhile.
    if (error.code !== 'EEXIST') throw error;
  }
}

// Has the package of the release `version`, which an earlier launcher may have laid down by its former
// name alone, found by both, as a site's own scripts count on (compose/README.md). Its launcher is
// renewed by a person alone, so that the release's own command does this too, as it starts. Nothing is
// written in another account's store, and where this one's takes no file, the command runs all the same.
export function nameByBoth(store, version) {
  const modules = join(releaseFolder(store, version), 'cli', 'node_modules');
  try {
    if (statSync(modules).uid === process.getuid?.()) linkNames(modules);
  } catch (error) {
    if (!error.code) throw error;
  }
}

// Whether the store holds the release `version` whole.
export const stored = (store, version) => existsSync(join(releaseFolder(store, version), 'ready'));

// The releases the store holds whole, by their versions.
export function storedReleases(store) {
  const folder = join(store, 'releases');
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => versionOf(name) && stored(store, name));
}

// The file of what the site's folder `folder` runs, or of what runs outside a site's folder, null.
export const recordFile = (store, folder) => join(store, 'sites', `${folder === null ? 'outside' : createHash('sha256').update(folder).digest('hex').slice(0, 16)}.json`);

// What the site's folder `folder` runs, null outside one: { folder, release, before, failed,
// untried, brought }, `release` the release in use, `before` the one it ran before, or null, and,
// each where there is something to say, `failed` the releases that failed on the site, as
// failuresOf() reads them, `untried` whether the release in use has not come up on it yet, on a server, and `brought` what
// brought the site back since it last came up, { by, core, again }, `import` or `restore`, the
// release that made what it was brought back from, and the command's arguments, by which it is
// brought back again; or null where it has run none.
export function siteRecord(store, folder) {
  try {
    return JSON.parse(readFileSync(recordFile(store, folder), 'utf8'));
  } catch {
    return null;
  }
}

// The file of the hold of the process `pid` on the release it runs.
const holdFile = (store, pid) => join(store, 'holds', String(pid));

// Whether the process `pid` runs, on this machine; one of another account's runs too.
function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

// Holds the release `version` for this process, so that removeUnused keeps it while the process
// runs, as an update holds the one it takes before the site runs it.
export function holdRelease(store, version) {
  mkdirSync(join(store, 'holds'), { recursive: true });
  writeWhole(holdFile(store, process.pid), `${version}\n`);
}

// Records that the site's folder `folder`, null outside one, runs the release `version`, the one in
// use before it becoming the one before, and that this process runs it, so that removeUnused keeps
// it while the process runs, however far the folder's record moves on meanwhile. The releases that
// failed on the site stay recorded, but `version`, which has come up now, or is to. `untried`:
// whether, where it is another than the one in use, it has yet to come up on the site, as an update
// that passed has seen it do; `brought`: what brought the site back by it, where something did, as
// siteRecord() gives it.
export function recordUse(store, folder, version, { untried = false, brought = null } = {}) {
  holdRelease(store, version);
  const record = siteRecord(store, folder);
  const same = record?.release === version;
  if (same && !brought) return;
  writeRecord(store, { folder, release: version, before: (same ? record.before : record?.release) ?? null, failed: failuresOf(store, folder).filter((one) => one.version !== version), untried: same ? record.untried : untried, brought });
}

// Whether the failure `one`, as failuresOf() gives it, is of the release in use itself, `inUse`, on a
// site that runs its files at the commit `files`, or null where that is not known: not where other
// files failed with it, in their trial or as they were switched to, which it runs none of.
const ofItself = (one, inUse, files) => one.version === inUse && one.by === 'start' && (files === null || one.files === null || one.files === files);

// Records that the release in use has come up on the site in the folder `folder`, whatever brought
// it there, with the site's files at the commit `files`, where that is known. Other files that failed
// with it stay recorded, since it says nothing of them.
export function recordUp(store, folder, { files = null } = {}) {
  const record = siteRecord(store, folder);
  const failures = failuresOf(store, folder);
  const failed = failures.filter((one) => !ofItself(one, record?.release, files));
  if (record?.untried || record?.brought || failed.length < failures.length) writeRecord(store, { folder, release: record.release, before: record.before, failed });
}

// Each release that failed on the site in the folder `folder`, in the order they did, as
// recordFailed() recorded it: { version, files, by, why, at }, `files` the commit of the site's
// files it was tried with, `by` what failed, `trial`, its trial beside the live site, which was
// never touched, or `start`, its start in place of the release before, `why` the reason, in the
// update's own words, and `at` when, each null where it is not known. A record an earlier release
// wrote names the releases that did not come up alone.
export const failuresOf = (store, folder) => (siteRecord(store, folder)?.failed ?? []).map((one) => (typeof one === 'string' ? { version: one, files: null, by: 'start', why: null, at: null } : one));

// The releases that failed on the site in the folder `folder`, each once, which no command takes the
// site to by itself (src/update/hand-over.js); but not the release in use where it was other files
// than those the site runs, at the commit `files`, that failed with it, since it runs the site.
export function failedReleases(store, folder, { files = null } = {}) {
  const inUse = siteRecord(store, folder)?.release;
  return [...new Set(failuresOf(store, folder).filter((one) => one.version !== inUse || ofItself(one, inUse, files)).map(({ version }) => version))];
}

// Records that the release `version` failed on the site in the folder `folder`, which runs the
// release it did, `files`, `by`, `why` and `at` as failuresOf() gives them: the last failure of each
// kind for a release.
export function recordFailed(store, folder, version, { files = null, by = 'start', why = null, at = new Date().toISOString() } = {}) {
  const record = siteRecord(store, folder);
  const others = failuresOf(store, folder).filter((one) => one.version !== version || one.by !== by);
  writeRecord(store, { folder, release: null, before: null, ...record, failed: [...others, { version, files, by, why, at }] });
}

// The file of the mark an update begun on a server leaves beside the site's folder `folder`, until
// it has passed or the version before it runs again (src/update/update.js).
export const updateMarkOf = (folder) => join(dirname(folder), 'update-unfinished');

// The release an update begun on the site in the folder `folder` that has not finished took, or null.
function unfinishedRelease(folder) {
  try {
    return JSON.parse(readFileSync(updateMarkOf(folder), 'utf8')).version ?? null;
  } catch {
    return null;
  }
}

function writeRecord(store, { folder, release, before, failed, untried, brought }) {
  mkdirSync(join(store, 'sites'), { recursive: true });
  writeWhole(recordFile(store, folder), `${JSON.stringify({ folder, release, before, ...(failed.length > 0 ? { failed } : {}), ...(untried ? { untried } : {}), ...(brought ? { brought } : {}) })}\n`);
}

// The pin `name` of the release's Compose files in `core`, by their own scripts/versions.
export function pinOf(core, name) {
  const read = spawnSync('sh', [join(core, 'scripts', 'versions'), name], { encoding: 'utf8' });
  if (read.status !== 0) throw new LauncherRefusal(`the release's Compose files in ${core} pin no ${name}: ${read.stderr.trim()}`);
  return read.stdout.trim();
}

// Node's image the release's Compose files in `core` pin, by its digest, and the folder below the
// store's node/ its Node is kept in.
function nodeImage(core) {
  const release = pinOf(core, 'NODE_RELEASE');
  const digest = pinOf(core, 'NODE_DIGEST');
  return { image: `node:${release}-bookworm-slim@sha256:${digest}`, kept: `${release}-${digest.slice(0, 12)}` };
}

// Where the store keeps Node from the image the release's Compose files in `core` pin, whether it is
// there or not.
export const keptNode = (store, core) => join(store, 'node', nodeImage(core).kept, 'node');

// The releases launchers still running run, by their holds, each hold of a process that has ended
// removed; without the process `but`'s, where it is given.
function heldReleases(store, { but = null } = {}) {
  const holds = join(store, 'holds');
  const held = new Set();
  for (const name of existsSync(holds) ? readdirSync(holds).filter((one) => /^\d+$/.test(one)) : []) {
    if (!running(Number(name))) {
      rmSync(join(holds, name), { force: true });
      continue;
    }
    if (Number(name) === but) continue;
    try {
      const version = readFileSync(join(holds, name), 'utf8').trim();
      if (versionOf(version)) held.add(version);
    } catch {
      // Removed meanwhile by another clean-up, its process having ended.
    }
  }
  return held;
}

// The folders of the sites that this store's account has run Konzilo in, each as its record names it,
// whether it is there still or not.
export function recordedFolders(store) {
  const sites = join(store, 'sites');
  return (existsSync(sites) ? readdirSync(sites).filter((one) => one.endsWith('.json')) : []).flatMap((name) => {
    try {
      const { folder } = JSON.parse(readFileSync(join(sites, name), 'utf8'));
      return typeof folder === 'string' ? [folder] : [];
    } catch {
      return [];
    }
  });
}

// Whether the folder `at` is there no longer: not one that this account cannot look into, as behind a
// folder closed to it, since an import asks its record whose a site that is down is
// (src/archive/project-filled.js).
function isGone(at) {
  try {
    statSync(at);
    return false;
  } catch (error) {
    return error.code === 'ENOENT';
  }
}

// The releases that stay, { staying, inUse }: `staying`, a set of each one a site's folder runs or ran
// before, or an update of it that has not finished took, and of those that launchers and updates
// still running hold, without the process `but`'s, where it is given; `inUse` those a folder runs. The
// one last run outside a site's folder counts among them unless `outside` is false. The record of a
// site's folder that is gone goes.
export function standingReleases(store, { but, outside = true } = {}) {
  const staying = heldReleases(store, { but });
  const sites = join(store, 'sites');
  const inUse = [];
  for (const name of existsSync(sites) ? readdirSync(sites).filter((one) => one.endsWith('.json')) : []) {
    let record;
    try {
      record = JSON.parse(readFileSync(join(sites, name), 'utf8'));
    } catch {
      continue;
    }
    if (!outside && record?.folder === null) continue;
    if (typeof record?.folder === 'string' && isGone(record.folder)) {
      rmSync(join(sites, name), { force: true });
      continue;
    }
    const begun = typeof record?.folder === 'string' ? unfinishedRelease(record.folder) : null;
    for (const version of [record?.release, record?.before, begun]) if (versionOf(version)) staying.add(version);
    if (versionOf(record?.release)) inUse.push(record.release);
  }
  return { staying, inUse };
}

// Removes each release that no site's folder runs or ran before, nor an update of it that has not
// finished took, and that no launcher or update still running holds, that is older than one of its
// major a folder runs, or, where no folder runs one of its major, that was taken an hour ago or
// more, so that one another run has just taken stays; a record of a site's folder that is gone; the
// hold of a process that has ended; and on a server, Node of a release removed.
export function removeUnused(store) {
  const { staying, inUse } = standingReleases(store);
  const folder = join(store, 'releases');
  for (const name of existsSync(folder) ? readdirSync(folder) : []) {
    const at = join(folder, name);
    if (name.startsWith('.new-')) {
      // One left half way by a run that stopped, a day ago or more.
      if (Date.now() - statSync(at).mtimeMs > 86_400_000) rmSync(at, { recursive: true, force: true });
      continue;
    }
    if (!versionOf(name) || staying.has(name)) continue;
    const ofMajor = inUse.filter((version) => majorOf(version) === majorOf(name));
    const taken = existsSync(join(at, 'ready')) ? statSync(join(at, 'ready')).mtimeMs : 0;
    if (ofMajor.length > 0 ? ofMajor.some((version) => compareVersions(name, version) < 0) : Date.now() - taken > 3_600_000) {
      rmSync(at, { recursive: true, force: true });
    }
  }
  const nodes = join(store, 'node');
  if (!existsSync(nodes)) return;
  const kept = new Set(storedReleases(store).map((version) => nodeImage(coreOf(store, version)).kept));
  for (const name of readdirSync(nodes)) if (!kept.has(name) && !name.startsWith('.new-')) rmSync(join(nodes, name), { recursive: true, force: true });
}

// A file of a release that could not be fetched.
export class FetchFailure extends Error {}

// Runs `program` with `args`, what it says kept: its standard output, or a refusal that says `what`
// it did and what it said.
function ran(program, args, what, options = {}) {
  const done = spawnSync(program, args, { encoding: 'utf8', ...options });
  if (done.error || done.status !== 0) throw new LauncherRefusal(`${what}: ${(done.stderr || done.stdout || done.error?.message || '').trim() || `exit status ${done.status}`}`);
  return done.stdout;
}

// Node from the image the release's Compose files in `core` pin, kept in the store: its path. Docker
// gives it, as a server has no Node of its own (compose/konzilo-install.sh).
export function nodeFromImage(store, core) {
  const node = keptNode(store, core);
  if (existsSync(node)) return node;
  const { image } = nodeImage(core);
  const folder = dirname(node);
  mkdirSync(join(store, 'node'), { recursive: true });
  const work = mkdtempSync(join(store, 'node', '.new-'));
  const name = `konzilo-node-${process.pid}`;
  try {
    ran('docker', ['create', '--quiet', '--name', name, image], `cannot take Node from ${image}`);
    try {
      ran('docker', ['cp', `${name}:/usr/local/bin/node`, join(work, 'node')], `cannot take Node from ${image}`);
    } finally {
      spawnSync('docker', ['rm', name], { stdio: 'ignore' });
    }
    rmSync(folder, { recursive: true, force: true });
    renameSync(work, folder);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return node;
}

const NPM_CI = ['ci', '--omit=dev', '--omit=peer', '--ignore-scripts', '--no-audit', '--no-fund', '--no-progress', '--loglevel=error'];

// Installs the dependencies the lock in `cli` names, each checked against the integrity it gives and
// none of their install scripts run: on a computer by its own npm, and on a server by npm in Node's
// image the release's Compose files in `core` pin, as the person who runs it.
function installDependencies({ cli, core, server }) {
  const what = `cannot install the release's dependencies by its lock, ${join(core, 'package-lock.json')}`;
  if (!server) {
    ran('npm', NPM_CI, what, { cwd: cli, env: { ...process.env, npm_config_update_notifier: 'false' } });
    return;
  }
  const { uid, gid } = userInfo();
  ran('docker', ['run', '--rm', '--userns', 'host', '--user', `${uid}:${gid}`, '--env', 'HOME=/tmp', '--env', 'npm_config_cache=/tmp/npm', '--env', 'npm_config_update_notifier=false',
    '--volume', `${cli}:/cli`, '--workdir', '/cli', nodeImage(core).image, 'npm', ...NPM_CI], what);
}

// Fetches the release `release`, { version, files }, as the address lists it, into the store by
// `fetch`, checks each file against the bundle of its signature and the public key `key`, in PEM,
// before it reads it, and makes it whole there: its Compose files unpacked, readable to any user's
// container (readable.js), and its package with its dependencies, installed for a server where
// `server` is set. A FetchFailure where a file cannot be fetched; a SignatureRefusal, naming the
// file, where one does not check; and nothing of it kept.
export async function fetchRelease({ store, release: { version, files }, key, server = false, fetch: get = globalThis.fetch }) {
  if (stored(store, version)) return releaseFolder(store, version);
  mkdirSync(join(store, 'releases'), { recursive: true });
  const work = mkdtempSync(join(store, 'releases', '.new-'));
  try {
    for (const [name, url] of Object.entries(files)) {
      let answer;
      try {
        answer = await get(url, { headers: { 'user-agent': 'konzilo' }, signal: AbortSignal.timeout(300_000) });
      } catch (error) {
        throw new FetchFailure(`cannot fetch ${name} of Konzilo ${version}, ${url}: ${whyUnfetched(error)}`);
      }
      if (!answer.ok) throw new FetchFailure(`cannot fetch ${name} of Konzilo ${version}, ${url}: it answered ${answer.status}`);
      writeFileSync(join(work, name), Buffer.from(await answer.arrayBuffer()));
    }
    const taken = filesTaken(Object.keys(files), version);
    const [pack, compose] = [taken.pack, taken.compose].map((name) => join(work, name));
    for (const file of [pack, compose]) checkFile({ file, key });
    const core = join(work, 'core');
    mkdirSync(core);
    ran('tar', ['-x', '-z', '-f', compose, '-C', core], `cannot unpack ${compose}`);
    readableByAll(core);
    const header = existsSync(join(core, 'compose', 'compose.yaml')) ? readFileSync(join(core, 'compose', 'compose.yaml'), 'utf8').split('\n', 1)[0] : '';
    if (!header.includes(`of Konzilo ${version}'s release`) || !['versions.env', 'scripts/versions', 'package-lock.json'].every((file) => existsSync(join(core, file)))) {
      throw new LauncherRefusal(`konzilo-compose-${version}.tgz, though signed, is not the Compose files of Konzilo ${version}`);
    }
    const cli = join(work, 'cli');
    mkdirSync(cli);
    ran('tar', ['-x', '-z', '-f', pack, '-C', cli, '--strip-components=1', 'package/package.json'], `cannot read ${pack}`);
    const manifest = JSON.parse(readFileSync(join(cli, 'package.json'), 'utf8'));
    if (manifest.name !== taken.name || manifest.version !== version) throw new LauncherRefusal(`${taken.pack}, though signed, is not the package of ${taken.name} ${version}`);
    copyFileSync(join(core, 'package-lock.json'), join(cli, 'package-lock.json'));
    installDependencies({ cli, core, server });
    const unpacked = join(cli, 'node_modules', PACKAGE);
    mkdirSync(unpacked, { recursive: true });
    ran('tar', ['-x', '-z', '-f', pack, '-C', unpacked, '--strip-components=1'], `cannot unpack ${pack}`);
    linkNames(join(cli, 'node_modules'));
    writeFileSync(join(work, 'ready'), `${version}\n`);
    const folder = releaseFolder(store, version);
    if (!stored(store, version)) {
      rmSync(folder, { recursive: true, force: true });
      try {
        renameSync(work, folder);
      } catch (error) {
        // Another run made it whole meanwhile.
        if (!stored(store, version)) throw error;
      }
    }
    return folder;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
KONZILO_FILE
	cat >"$1/image-signing-key.pub" <<'KONZILO_FILE'
-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE00zqnvoDI7SiRF/x7KPhSbDn449k
q6RROmT1AtFczo10gy2F7e1l6GVKfg+FgUnBFLGgfNxTY0iftz/EUTWqiA==
-----END PUBLIC KEY-----
KONZILO_FILE
}
# <<< Written by scripts/computer-script.js.

say() { printf 'konzilo-computer: %s\n' "$*" >&2; }
fail() {
	say "$1"
	exit 1
}

case $(uname -s) in
Darwin) macos=1 ;;
Linux) macos= ;;
*) fail "runs on macOS and Linux, and this is $(uname -s)" ;;
esac
[ "$(id -u)" != 0 ] || fail "run it as yourself, not as root or by sudo: it installs Konzilo's command for you alone, in a folder of yours"

# The lines that say what is missing, and how to install it, one a paragraph.
missing=''
lacks() { missing="$missing$1
"; }

# The way the system's package manager installs `package`, or nothing where none is known.
by_package_manager() {
	if command -v apt-get >/dev/null 2>&1; then echo "sudo apt-get install $1"
	elif command -v dnf >/dev/null 2>&1; then echo "sudo dnf install $1"
	elif command -v pacman >/dev/null 2>&1; then echo "sudo pacman -S $1"
	elif command -v zypper >/dev/null 2>&1; then echo "sudo zypper install $1"
	elif command -v apk >/dev/null 2>&1; then echo "sudo apk add $1"
	fi
}

# The major of the version `text`, such as 26 for v26.15.1 or 2 for 2.29.1.
major_of() { printf '%s\n' "${1#v}" | cut -d. -f1; }
# Whether `text` is a whole number.
whole() { case $1 in '' | *[!0-9]*) return 1 ;; esac; }

# Docker, that it answers, and Compose v2. Each line that gives a page ends with its URL, on no stop,
# so that a terminal takes nothing after it into the link.
if [ -n "$macos" ]; then
	docker_what='Docker Desktop for Mac'
	docker_how='as its makers'\'' page says: https://docs.docker.com/desktop/setup/install/mac-install/'
else
	docker_what='Docker Engine with its Compose plugin'
	docker_how='as its makers'\'' page for your distribution says: https://docs.docker.com/engine/install/'
fi
if ! command -v docker >/dev/null 2>&1; then
	lacks "Docker is not installed. Install $docker_what, and start it, $docker_how"
elif ! answer=$(docker info 2>&1 >/dev/null); then
	case $answer in
	*'ermission denied'*) lacks "Docker does not let you in. Add yourself to the group docker, by sudo usermod -aG docker \"\$USER\", and sign in again; whoever is in that group can do on this computer what root does, as Docker's page says: https://docs.docker.com/engine/install/linux-postinstall/" ;;
	*) if [ -n "$macos" ]; then
		lacks "Docker is installed but does not answer. Start Docker Desktop, and wait until it says it is running."
	else
		lacks "Docker is installed but does not answer. Start it, by sudo systemctl start docker, or as your system starts its services."
	fi ;;
	esac
elif ! compose=$(docker compose version --short 2>/dev/null) || ! whole "$(major_of "$compose")"; then
	lacks "Docker's Compose v2, docker compose, is not installed. Install $docker_what, $docker_how"
elif [ "$(major_of "$compose")" -lt 2 ]; then
	lacks "Docker's Compose is $compose, older than v2. Install a newer one, $docker_what, $docker_how"
elif [ -z "$macos" ]; then
	# A local copy for a person of another user ID than 1000, or whose Docker runs rootless, takes
	# Compose 2.24.4 or later (src/developer/person-overlay.js), told as src/developer/person.js tells it.
	case "$(id -u) $(docker info --format '{{.SecurityOptions}}' 2>/dev/null)" in
	*name=rootless*) copied=1 ;;
	'1000 '* | *name=userns*) copied='' ;;
	*) copied=1 ;;
	esac
	# awk takes the number a field begins with, 3 for 3-desktop.1.
	if [ -n "$copied" ] && printf '%s\n' "${compose#v}" | awk -F. '{ exit !(/^[0-9]+\.[0-9]+\.[0-9]/ && $1 * 1000000 + $2 * 1000 + $3 < 2024004) }'; then
		lacks "Docker's Compose is $compose, and a local copy for your user on this computer takes 2.24.4 or later. Install a newer one, $docker_what, $docker_how"
	fi
fi

# Node, at the major the release pins or later.
node_url='https://nodejs.org/en/download'
if [ -z "$macos" ]; then
	node_page="Node.js $NODE_MAJOR or later, since your distribution's own may be older, by its makers' page: $node_url"
elif command -v brew >/dev/null 2>&1; then
	node_page="Node.js $NODE_MAJOR or later, by Homebrew, brew install node, or by its makers' page: $node_url"
else
	node_page="Node.js $NODE_MAJOR or later, by its makers' page: $node_url"
fi
if ! command -v node >/dev/null 2>&1; then
	lacks "Node.js is not installed. Install $node_page"
elif ! node_version=$(node --version 2>/dev/null) || ! whole "$(major_of "$node_version")"; then
	lacks "Node.js does not say its version. Install $node_page"
elif [ "$(major_of "$node_version")" -lt "$NODE_MAJOR" ]; then
	lacks "Node.js is ${node_version#v}, older than Konzilo needs. Install $node_page"
fi

# npm, which comes with Node.
if ! command -v npm >/dev/null 2>&1 || ! npm --version >/dev/null 2>&1; then
	manager=$(by_package_manager npm)
	if [ -n "$macos" ] || [ -z "$manager" ]; then
		lacks "npm is not installed. Install Node.js again with npm, by its makers' page: $node_url"
	else
		lacks "npm is not installed. Install it beside your system's Node.js, by $manager, or Node.js again with npm, by its makers' page: $node_url"
	fi
fi

# Git. On macOS, /usr/bin/git without Apple's command line tools only offers to install them.
if [ -n "$macos" ]; then
	git_page='Apple'\''s command line tools, which hold it, by xcode-select --install, or Git by its makers'\'' page: https://git-scm.com/downloads/mac'
else
	manager=$(by_package_manager git)
	[ -n "$manager" ] || manager="your system's package manager"
	git_page="it by $manager, or by its makers' page: https://git-scm.com/downloads/linux"
fi
if ! command -v git >/dev/null 2>&1 ||
	{ [ -n "$macos" ] && [ "$(command -v git)" = /usr/bin/git ] && ! xcode-select -p >/dev/null 2>&1; } ||
	! git --version >/dev/null 2>&1; then
	lacks "Git is not installed. Install $git_page"
fi

if [ -n "$missing" ]; then
	printf '%s' "$missing" | while IFS= read -r line; do say "$line"; done
	fail "install what is missing, and run this script again; it installs none of them itself"
fi

# The folder of the person's own on their PATH the command goes in: ~/.local/bin or ~/bin first,
# else any other below their home, made where it is on the PATH and not yet there. The PATH is split
# at its colons with globbing off, so that a folder with `*` or `?` in its name is taken as it is.
bin=''
set -f
for wanted in "$HOME/.local/bin" "$HOME/bin" ''; do
	old_ifs=$IFS
	IFS=:
	for folder in $PATH; do
		IFS=$old_ifs
		case $folder in "$HOME"/*) ;; *) continue ;; esac
		[ -z "$wanted" ] || [ "$folder" = "$wanted" ] || continue
		if [ -d "$folder" ] && [ -w "$folder" ]; then bin=$folder; elif [ ! -e "$folder" ] && mkdir -p "$folder" 2>/dev/null; then bin=$folder; fi
		[ -z "$bin" ] || break 2
	done
	IFS=$old_ifs
done
set +f
if [ -z "$bin" ]; then
	# The file and the line, as the person writes them, not as this shell would read them.
	# shellcheck disable=SC2088,SC2016
	case $(basename "${SHELL:-sh}") in
	zsh) file='~/.zshrc' line='export PATH="$HOME/.local/bin:$PATH"' ;;
	bash) if [ -n "$macos" ]; then file='~/.bash_profile'; else file='~/.bashrc'; fi; line='export PATH="$HOME/.local/bin:$PATH"' ;;
	fish) file='~/.config/fish/config.fish' line='fish_add_path ~/.local/bin' ;;
	*) file='~/.profile' line='export PATH="$HOME/.local/bin:$PATH"' ;;
	esac
	say "Konzilo's command goes in a folder of yours on your PATH, and your PATH has none. Add this line to $file, open a new terminal, and run this script again:"
	printf '\n    %s\n\n' "$line" >&2
	exit 1
fi

command=$bin/konzilo
marker="# Konzilo's command, as konzilo-computer.sh installs it"
if [ -e "$command" ] && [ "$(head -n 2 "$command" | tail -n 1 | cut -d: -f1)" != "$marker" ]; then
	fail "$command is there already, and is not Konzilo's command as this script installs it: move it away, and run this script again"
fi

# The launcher, into the store, whole: written beside it, with `release`, the release this script
# is of; then renamed into the one of the store's two folders for it, command.a and command.b, that
# the link `command` does not name; and the link then turned to it by one rename, so that the
# command finds a whole launcher at every moment, and the one before stays beside it. A launcher a
# later release's script installed stays as it is, so that running an older script never takes the
# command back to an older launcher.
store=${KONZILO_STORE:-${XDG_DATA_HOME:-$HOME/.local/share}/konzilo}
mkdir -p "$store"
new=$store/command.new-$$
link=$store/command.link-$$
trap 'rm -rf "$new" "$link"' EXIT
mkdir "$new"
launcher_files "$new"
printf '%s\n' "$RELEASE" >"$new/release"
installed=''
[ ! -f "$store/command/release" ] || installed=$(cat "$store/command/release")
# Whether the release `installed` is newer than this script's, by the launcher's own precedence of
# releases, src/launcher/pick.js; one it cannot read is not.
newer_installed() {
	node --input-type=module -e 'import { pathToFileURL } from "node:url"; const [pick, installed, own] = process.argv.slice(1); const { compareVersions } = await import(pathToFileURL(pick)); if (compareVersions(own, installed) >= 0) process.exitCode = 1;' "$new/pick.js" "$installed" "$RELEASE" 2>/dev/null
}
if [ -n "$installed" ] && newer_installed; then
	fail "the launcher in $store/command is of Konzilo $installed, newer than this script, which is of Konzilo $RELEASE, and stays as it is: run the script of Konzilo $installed or a later release instead"
fi
in_use=''
[ ! -L "$store/command" ] || in_use=$(basename "$(cd "$store/command" 2>/dev/null && pwd -P)")
if [ "$in_use" = command.a ]; then slot=command.b; else slot=command.a; fi
rm -rf "${store:?}/$slot"
mv "$new" "$store/$slot"
ln -s "$slot" "$link"
# By Node's rename, the computer's own Node, since mv puts a file into the folder a link names
# rather than over the link.
node -e 'require("node:fs").renameSync(process.argv[1], process.argv[2])' "$link" "$store/command"
trap 'rm -f "$command.new-$$"' EXIT

# The command, a line that runs the launcher on the computer's own Node, whichever is on the PATH,
# from the folder the link names as it starts, so that each of its files comes from the one folder.
quoted=$(printf '%s\n' "$store/command" | sed "s/'/'\\\\''/g")
cat >"$command.new-$$" <<COMMAND
#!/bin/sh
$marker: the launcher it put in the
# release store, run on the computer's own Node (compose/README.md, Konzilo's command on a computer).
launcher=\$(cd '$quoted' && pwd -P) && exec node "\$launcher/main.js" "\$@"
COMMAND
chmod 755 "$command.new-$$"
mv "$command.new-$$" "$command"
trap - EXIT

found=$(command -v konzilo 2>/dev/null || true)
[ "$found" = "$command" ] || say "another konzilo comes first on your PATH, ${found:-none}; Konzilo's command is $command"

# The newest release, asked of the address afresh, run once outside a site's folder.
rm -f "$store/listed.json"
if ! version=$(cd / && "$command" --version); then
	fail "Konzilo's command is installed, $command, but could not take a release yet, as it says above: run this script again once it can"
fi
say "Konzilo's command is installed, $command. Outside a site's folder it runs Konzilo $version, the newest release; in a site's folder, the newest release of the major the site's package.json names."
