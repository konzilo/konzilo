#!/usr/bin/env bash
# The line that installs a Konzilo site on a fresh Ubuntu 26.04 LTS server (ADR 0002, ADR 0005), run
# as root. Each release carries it signed by the core's maintainers' key, and the guide at the
# release's tag gives it with its SHA-256, compose/README.md, Installing a site by one line, which
# docs/agents/release.md writes at the release's commit.
#
# It prepares the server: Docker from Docker's own packages, at the version its release names in
# versions.env, with user namespaces, so that no container's user is one of the server's; a firewall
# that lets in SSH, at the ports sshd listens on, and 80 and 443 alone, for the server itself and
# for every port a container publishes; the system's unattended security updates; the account
# `konzilo`, which owns the site and runs it; and Konzilo's command, `konzilo`, the launcher it
# carries (src/launcher/), on Node from the image its release pins. Then it asks for the site's
# repository, which may be none, its names, the SMTP server, the first Admin and the backup's
# destination and level; clones the repository into /srv/konzilo/site, or, with none, makes the site
# there by `konzilo new-site`, a Git repository of the server's own on Konzilo's built-in
# templates; writes server.env; takes the release the site runs, the newest of the major its files
# name, which refuses files that name none, or a major with no release, before anything starts;
# makes the secrets in /srv/konzilo/secrets; checks the signatures of the release's images against
# the core's maintainers' key before any of them runs; brings the site back from its backup where
# it is asked to; starts the site; says which DNS records to set; and shows the backup's key once,
# or, where a run stops before its end, at the end of the next; and sets up the update timer, by which
# the site takes later releases by itself. compose/README.md says the rest.
#
# Each answer may be given as an option instead. ANSWERS and MORE below list the options once, for
# the parser, the help and the check of what is missing alike, and server.env is read as Compose
# reads it, by Compose itself (read_settings).

set -euo pipefail

# Where the server keeps the site, by the account that owns it, below KONZILO_INSTALL_ROOT where a
# test sources the line.
root=''
if [ "${KONZILO_INSTALL_SOURCED:-}" = 1 ]; then root=${KONZILO_INSTALL_ROOT:-}; fi
readonly OWNER=konzilo
readonly HOME_FOLDER=$root/srv/konzilo
readonly SITE_FOLDER=$HOME_FOLDER/site
readonly SECRETS=$HOME_FOLDER/secrets
readonly SETTINGS=$SITE_FOLDER/server.env
readonly SIGNING_KEY=$root/etc/konzilo/image-signing-key.pub
readonly COMMAND=$root/usr/local/bin/konzilo
# Where Konzilo's command keeps the launcher and the Node it runs on.
readonly LIBRARY=$root/usr/local/lib/konzilo
readonly LAUNCHER=$LIBRARY/launcher
readonly FIREWALL=$root/usr/local/sbin/konzilo-firewall
# What starts and stops the update timer after the mode in server.env (update_timer).
readonly TIMER_MODE=$root/usr/local/sbin/konzilo-auto-update-mode
readonly UNITS=$root/etc/systemd/system
# What the line made and has not yet shown, a file each, which the run that reaches its end shows.
readonly UNSHOWN=$root/var/lib/konzilo-install/unshown
# The mark `konzilo restore` leaves beside the site's folder while a restore has not finished
# (restore_site), and the one `konzilo update` leaves while an update has not (start_site).
readonly RESTORE_MARK=$HOME_FOLDER/restore-unfinished
readonly UPDATE_MARK=$HOME_FOLDER/update-unfinished
# The file one command at a time holds as it changes the site, the line among them (hold_site), as
# src/update/site-hold.js holds it.
readonly SITE_HOLD=$HOME_FOLDER/site-hold

# The public half of the key the core's maintainers sign each release's images by, the same as
# compose/image-signing-key.pub, which a test holds it to.
readonly IMAGE_SIGNING_KEY='-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE00zqnvoDI7SiRF/x7KPhSbDn449k
q6RROmT1AtFczo10gy2F7e1l6GVKfg+FgUnBFLGgfNxTY0iftz/EUTWqiA==
-----END PUBLIC KEY-----'

# The fingerprint of the key Docker signs its Ubuntu packages by, as Docker's install guide gives it.
readonly DOCKER_REPOSITORY_KEY=9DC858229FC7DD38854AE2D88D81803C0EBFCD88

# >>> Written by scripts/install-script.js from versions.env and src/launcher/, which a test holds
# this part to: change those, and run it.

# The pins of the release the line is of, from its versions.env: Docker Engine and Compose, which
# it installs, and Node's image, which it takes the Node that runs Konzilo's command from.
readonly DOCKER=29.10.2
readonly DOCKER_COMPOSE=5.8.1
readonly NODE_RELEASE=26.15.1
readonly NODE_DIGEST=91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214

# Writes the launcher into the folder `$1`: src/launcher/, and a package.json that makes its files
# modules.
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
}
# <<< Written by scripts/install-script.js.

say() { printf 'konzilo-install: %s\n' "$*" >&2; }
fail() {
	say "$1"
	exit "${2:-1}"
}

# A request the line cannot take, said as GNU says one, with where its help is.
usage_error() { fail "$1"$'\n'"Try 'bash konzilo-install.sh --help' for more information." 2; }

# Whether anything on the server was changed by this run.
changed=0

# The release the site runs, once site_release() has asked.
in_use=''

# The temporary files and folders of this run, a line each, which go when it ends, however it ends.
temporary=''
remove_temporary() {
	local path
	while IFS= read -r path; do
		[ -z "$path" ] || rm -rf -- "$path"
	done <<<"$temporary"
}
trap remove_temporary EXIT

# Makes a temporary file, or a folder with -d, which goes when the run ends, into `variable`.
temporary() {
	local made
	made=$(mktemp ${2:+"$2"}) || fail "cannot make a temporary file"
	temporary="$temporary$made"$'\n'
	printf -v "$1" '%s' "$made"
}

# --- The answers. ---

repository='' public_host='' admin_host='' certificate_email='' smtp='' mail_from=''
first_admin_username='' first_admin_name='' first_admin_email=''
backup='' backup_level='' backup_access='' backup_ssh_key='' backup_known_hosts='' backup_key=''
smtp_user='' smtp_password_file='' smtp_protocol='' certificate_ca='' certificate_roots=''
backup_times='' backup_keep='' settings_given='' restore=''

# The options, each `option|value|variable|what it gives`, the value empty where it takes none,
# and `\n` in what it gives where the help goes on below: the answers, each asked at a terminal
# where it is not given, then those given where they are needed.
readonly ANSWERS=(
	"--repository|<address>|repository|the site repository, as git clones it, with\nno password in it; by SSH, the key the line\nmakes for the account konzilo, which it\nshows, is to be added to the repository as a\nread-only deploy key; with none, or none\ngiven, the site is the server's own, on\nKonzilo's built-in templates"
	"--public-host|<name>|public_host|the public site's name, such as example.org"
	"--admin-host|<name>|admin_host|the editor's, such as cms.example.org, with\nForgejo at git. and the live preview at\npreview. before it"
	"--certificate-email|<address>|certificate_email|the address the certificates' CA may write to"
	"--smtp|<host>[:<port>]|smtp|the SMTP server Forgejo sends its mail through,\nat its protocol's own port where none is given"
	"--mail-from|<address>|mail_from|the address Forgejo's mail comes from"
	"--first-admin-username|<name>|first_admin_username|the first Admin's username, whom the first\nstart invites by mail"
	"--first-admin-name|<name>|first_admin_name|the first Admin's full name"
	"--first-admin-email|<address>|first_admin_email|the first Admin's e-mail address, where the\nlink to choose a password goes"
	"--backup|<destination>|backup|the backup's destination, a restic repository\nas restic names one, such as\nsftp:<user>@<host>:<path> or\ns3:<host>/<bucket>, or none, which warns at\nevery start"
	"--backup-level|<level>|backup_level|basic, standard or extended, basic where none\nis given; one's own times and counts are set\nin server.env afterwards"
)
readonly MORE=(
	"--smtp-user|<name>|smtp_user|the username Forgejo signs in to the SMTP\nserver with"
	"--smtp-password-file|<file>|smtp_password_file|the file of its password"
	"--smtp-protocol|<protocol>|smtp_protocol|smtps, smtp+starttls or smtp; by the port where\nnone is given"
	"--backup-access|<file>|backup_access|the file of what reaches the destination,\nKEY=value lines, such as an S3 access key"
	"--backup-ssh-key|<file>|backup_ssh_key|the SSH key the backup signs in to an SFTP\ndestination by; where none is given, one is\nmade, whose public half is shown"
	"--backup-known-hosts|<file>|backup_known_hosts|the SFTP server's host key, as known_hosts\nholds it; where none is given, it is read from\nthe server, and its fingerprint shown"
	"--backup-key|<file>|backup_key|the backup's key, of a server whose backup it\nis; where none is given, one is made and shown"
	"--certificate-ca|<address>|certificate_ca|the ACME directory of a CA other than\nLet's Encrypt's"
	"--certificate-roots|<file>|certificate_roots|its root certificates, PEM, where the system\ndoes not trust it"
	"--setting|<KEY>=<value>|settings_given|any other setting of server.env, in place of\na line the answers give, as often as needed"
	"--restore||restore|bring the site back from the newest backup at\nits destination before its first start, on a\nnew server, given its --backup-key"
)
# Its own help, which read_options() takes before the rest, listed last.
readonly HELP="-h, --help|||print this help and exit"

# The help of the options `entries`, a line each, and lines below where it goes on.
options_help() {
	local entry option value variable what line first
	for entry in "$@"; do
		IFS='|' read -r option value variable what <<<"$entry"
		first="$option${value:+ $value}"
		while IFS= read -r line; do
			printf '  %-29s  %s\n' "$first" "$line"
			first=''
		done < <(printf '%b\n' "$what")
	done
}

usage() {
	cat <<'USAGE'
Usage: sudo bash konzilo-install.sh [OPTION]...
Prepare this fresh Ubuntu 26.04 LTS server and install a Konzilo site on it:
Docker with user namespaces, a firewall, unattended security updates, the
account konzilo, Konzilo's command, the site in /srv/konzilo/site, cloned from
its repository or made on Konzilo's built-in templates, its settings in
server.env there, its secrets in /srv/konzilo/secrets, and its start, once the
signatures of its release's images check. Then say which DNS records to set,
and show the backup's key once.

At a terminal, it asks for each answer not given as an option; with no
terminal, each is given, and it names each that is missing.

The answers:
USAGE
	options_help "${ANSWERS[@]}"
	printf '\nWhere they are needed:\n'
	options_help "${MORE[@]}"
	printf '\n'
	options_help "$HELP"
	cat <<'USAGE'

Once server.env is written, its settings stand, and no run asks for them
again: a second run changes nothing, and one that stopped goes on, run again,
where it stopped, asking for one thing alone, the SMTP server's password, where
it stopped before it kept it.

Exit status: 0 where the site is installed and runs, 1 where something failed,
as said, and 2 where the options cannot be taken.
USAGE
}

# The entry of the option `option` among ANSWERS and MORE, or none.
option_entry() {
	local entry
	for entry in "${ANSWERS[@]}" "${MORE[@]}"; do
		if [ "${entry%%|*}" = "$1" ]; then
			printf '%s\n' "$entry"
			return 0
		fi
	done
	return 1
}

# Reads the options in "$@" into the answers, refusing one it does not know.
read_options() {
	local given option value entry takes variable
	while [ $# -gt 0 ]; do
		given=$1
		shift
		case $given in
		-h | --help)
			usage
			exit 0
			;;
		--*=*) option=${given%%=*} ;;
		--*) option=$given ;;
		*) usage_error "unknown argument '$given'" ;;
		esac
		entry=$(option_entry "$option") || usage_error "unknown option '$option'"
		IFS='|' read -r _ takes variable _ <<<"$entry"
		if [ -z "$takes" ]; then
			[ "$given" = "$option" ] || usage_error "$option takes no value"
			printf -v "$variable" '%s' 1
			continue
		fi
		if [ "$given" = "$option" ]; then
			[ $# -ge 1 ] || usage_error "$option needs a value"
			value=$1
			shift
		else
			value=${given#*=}
		fi
		case $option in
		--backup-level)
			case $value in
			basic | standard | extended) ;;
			custom) fail "--backup-level takes basic, standard or extended; one's own times and counts are set in server.env afterwards, as KONZILO_BACKUP_TIMES and KONZILO_BACKUP_KEEP (compose/README.md, The backup's settings)" 2 ;;
			*) fail "--backup-level takes basic, standard or extended, not $value" 2 ;;
			esac
			;;
		--setting)
			grep -Eq '^[A-Z][A-Z0-9_]*=' <<<"$value" || fail "--setting takes KEY=value: $value" 2
			settings_given="$settings_given$value"$'\n'
			continue
			;;
		esac
		printf -v "$variable" '%s' "$value"
	done
}

# Refuses --restore without the backup's key, given or kept by a run before, since a key made anew
# reads no backup.
restore_key() {
	[ "$restore" = 1 ] && [ -z "$backup_key" ] && [ ! -f "$SECRETS/backup-key" ] || return 0
	usage_error "--restore reads the backup by the backup's key of the server whose backup it is: give it as --backup-key <file>"
}

# The files the options give that the line keeps among the secrets, each `option|variable|secret`.
readonly KEPT_FILES=(
	"--smtp-password-file|smtp_password_file|forgejo-smtp-password"
	"--backup-access|backup_access|backup-1-access"
	"--backup-key|backup_key|backup-key"
	"--backup-ssh-key|backup_ssh_key|backup-ssh-key"
	"--backup-known-hosts|backup_known_hosts|backup-known-hosts"
)

# Refuses, before it changes anything, a file an option gives that is not there, or, in a run with
# no --restore, that differs from the one this server keeps in its place: such a run keeps what the
# server has, and would leave what it is given unused. A restore puts it in place of the kept one
# (secret_from), since it reads the backup by what it is given.
kept_files() {
	local entry option variable name
	for entry in "${KEPT_FILES[@]}"; do
		IFS='|' read -r option variable name <<<"$entry"
		[ -n "${!variable}" ] || continue
		[ -r "${!variable}" ] || usage_error "$option names a file that is not there: ${!variable}"
		if [ "$restore" != 1 ] && [ -f "$SECRETS/$name" ] && ! cmp -s "${!variable}" "$SECRETS/$name"; then
			usage_error "$option names ${!variable}, which differs from $SECRETS/$name, the one this server keeps: a run without --restore keeps what the server has, so leave $option out, or put the new one in that file's place by hand"
		fi
	done
}

# Whether the line may ask: a terminal on its standard input.
interactive() { [ "${KONZILO_INSTALL_ASK:-}" = 1 ] || [ -t 0 ]; }

# Asks `question` where the line may ask and `variable` holds nothing, with `offered` as the answer
# an empty line gives.
ask() {
	local variable=$1 question=$2 offered=${3:-} answer
	[ -z "${!variable}" ] || return 0
	interactive || return 0
	if [ -n "$offered" ]; then
		read -r -p "$question [$offered]: " answer || true
		answer=${answer:-$offered}
	else
		read -r -p "$question: " answer || true
	fi
	printf -v "$variable" '%s' "$answer"
}

# Asks `question` once where the line may ask and `variable` holds nothing, an empty answer leaving
# it so.
ask_optional() {
	local variable=$1 question=$2 answer
	[ -z "${!variable}" ] || return 0
	interactive || return 0
	read -r -p "$question (empty for none): " answer || true
	printf -v "$variable" '%s' "$answer"
}

# Asks for a password, unseen, where the line may ask and none is given, into a file of the run's
# own, which goes when the run ends; an empty answer gives none, which the question offers, unless
# `needed` is 1.
ask_secret_file() {
	local variable=$1 question=$2 needed=${3:-0} answer file
	[ -z "${!variable}" ] || return 0
	interactive || return 0
	if [ "$needed" = 1 ]; then
		read -r -s -p "$question: " answer || true
	else
		read -r -s -p "$question (empty for none): " answer || true
	fi
	printf '\n' >&2
	[ -n "$answer" ] || return 0
	temporary file
	printf '%s\n' "$answer" >"$file"
	printf -v "$variable" '%s' "$file"
}

# The backup's level: `basic` where no option names one and nothing may be asked; asked otherwise,
# among the three and one's own times and counts.
choose_level() {
	[ -z "$backup_level" ] || return 0
	if ! interactive; then
		backup_level=basic
		return 0
	fi
	local answer
	cat >&2 <<'LEVELS'
How often the site is backed up, and how long each backup is kept:
  1  basic      each night at 03:00, keeping 7 daily
  2  standard   each night at 03:00, keeping 14 daily and 4 weekly
  3  extended   each hour on the hour, keeping 48 hourly, 30 daily, 8 weekly and 6 monthly
  4  custom     your own times and counts
LEVELS
	while :; do
		read -r -p 'Level [1]: ' answer || true
		case ${answer:-1} in
		1 | basic) backup_level=basic ;;
		2 | standard) backup_level=standard ;;
		3 | extended) backup_level=extended ;;
		4 | custom) backup_level=custom ;;
		*)
			say "choose 1, 2, 3 or 4"
			continue
			;;
		esac
		break
	done
	[ "$backup_level" = custom ] || return 0
	while [ -z "$backup_times" ]; do
		read -r -p 'Times, in the site'"'"'s time zone, apart by spaces: HH:MM each day, *:MM each hour [03:00]: ' backup_times || true
		backup_times=${backup_times:-03:00}
		grep -Eq '^(([01][0-9]|2[0-3]|\*):[0-5][0-9])( ([01][0-9]|2[0-3]|\*):[0-5][0-9])*$' <<<"$backup_times" || {
			say "each time is HH:MM or *:MM, such as 02:30 14:30"
			backup_times=''
		}
	done
	while [ -z "$backup_keep" ]; do
		read -r -p 'What to keep, apart by spaces: hourly=, daily=, weekly=, monthly=, yearly=, last= [daily=7]: ' backup_keep || true
		backup_keep=${backup_keep:-daily=7}
		grep -Eq '^(hourly|daily|weekly|monthly|yearly|last)=[1-9][0-9]*( (hourly|daily|weekly|monthly|yearly|last)=[1-9][0-9]*)*$' <<<"$backup_keep" || {
			say "each count is a name and a whole number, such as daily=7 weekly=4"
			backup_keep=''
		}
	done
}

# Asks for what is not given, where it may, and refuses, naming each option, what is still missing.
gather() {
	ask_optional repository 'The site repository, as git clones it, or none for a site of the server'"'"'s own on the built-in templates'
	ask public_host 'The public site'"'"'s name, such as example.org'
	ask admin_host 'The editor'"'"'s name, with Forgejo at git. and the live preview at preview. before it' "${public_host:+cms.$public_host}"
	ask certificate_email 'An address the certificates'"'"' CA may write to'
	ask smtp 'The SMTP server Forgejo sends its mail through, <host>[:<port>]'
	ask_optional smtp_user 'Its username'
	if [ -n "$smtp_user" ]; then ask_secret_file smtp_password_file 'Its password'; fi
	ask mail_from 'The address Forgejo'"'"'s mail comes from' "${public_host:+konzilo@$public_host}"
	ask first_admin_username 'The first Admin'"'"'s username'
	ask first_admin_name 'The first Admin'"'"'s full name'
	ask first_admin_email 'The first Admin'"'"'s e-mail address, where the link to choose a password goes'
	ask backup 'The backup'"'"'s destination, as restic names one, such as sftp:<user>@<host>:<path>, or none' none
	if [ -n "$backup" ] && [ "$backup" != none ]; then
		choose_level
		case $backup in
		sftp:*) ;;
		/*) ;;
		*) ask_optional backup_access 'The file of what reaches it, KEY=value lines' ;;
		esac
	fi

	# Each answer but the level, which has its own where none is given.
	local missing='' entry option variable
	for entry in "${ANSWERS[@]}"; do
		IFS='|' read -r option _ variable _ <<<"$entry"
		[ "$variable" = backup_level ] || [ "$variable" = repository ] || [ -n "${!variable}" ] || missing="$missing $option"
	done
	[ -z "$missing" ] || fail "with no terminal, every answer is an option, and these are missing:$missing" 2
	check_answers
}

# Whether the repository `address` holds a password, or over HTTP or HTTPS a name, which Git would
# keep in the folder's settings, which other accounts on the server read; a name alone over SSH,
# such as git@, is how a repository is reached by SSH (src/update/site-git.js, holdsCredentials).
holds_credentials() {
	[[ $1 =~ ^[A-Za-z][A-Za-z0-9+.-]*://([^/@]*)@ ]] || return 1
	[[ ${BASH_REMATCH[1]} == *:* || ${1,,} == http://* || ${1,,} == https://* ]]
}

# Whether the repository `address` is reached by SSH, as Git reads one: neither a URL of another
# scheme nor a folder, by the rule konzilo update reads it by (src/update/site-git.js, bySsh).
by_ssh() {
	case $1 in
	http://* | https://* | file://* | git://* | /*) return 1 ;;
	*) return 0 ;;
	esac
}

# Refuses an answer the site would refuse, naming its option, before anything is changed.
check_answers() {
	local name='^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
	grep -Eq "$name" <<<"$public_host" || fail "--public-host is a name, such as example.org, not $public_host" 2
	grep -Eq "$name" <<<"$admin_host" || fail "--admin-host is a name, such as cms.example.org, not $admin_host" 2
	[ "$admin_host" != "$public_host" ] || fail "--admin-host is another name than the public host's" 2
	grep -Eq '^[A-Za-z0-9.-]+(:[0-9]+)?$' <<<"$smtp" || fail "--smtp is a host and, where it is not its protocol's own, a port, such as smtp.example.net:587, not $smtp" 2
	local address
	for address in certificate_email mail_from first_admin_email; do
		grep -Eq '^[^@ ]+@[^@ ]+\.[^@ ]+$' <<<"${!address}" || fail "--${address//_/-} is an e-mail address, not ${!address}" 2
	done
	case $smtp_protocol in '' | smtps | smtp+starttls | smtp) ;; *) fail "--smtp-protocol takes smtps, smtp+starttls or smtp, not $smtp_protocol" 2 ;; esac
	case $backup in none | sftp:*@*:* | s3:* | azure:* | gs:* | swift:* | rest:https://* | rclone:*:* | /*) ;; *) fail "--backup is a restic repository, such as sftp:<user>@<host>:<path>, or none, not $backup" 2 ;; esac
	[ "$repository" != none ] || repository=''
	if holds_credentials "$repository"; then fail "--repository holds a password, or over HTTP or HTTPS a name, which Git would keep in the site's folder, where other accounts on the server read it: give the address without it, and let the server in by a deploy key over SSH, or by a credential helper" 2; fi
	[ "$backup" != none ] || backup_level=''
	local file
	for file in smtp_password_file backup_access backup_ssh_key backup_known_hosts backup_key certificate_roots; do
		[ -z "${!file}" ] || [ -r "${!file}" ] || fail "--${file//_/-} names a file that is not there: ${!file}" 2
	done
	return 0
}

# The lines of server.env the answers give, each --setting in place of a line of the same setting.
settings_text() {
	local keys line
	keys=$(sed -n 's/^\([A-Z][A-Z0-9_]*\)=.*/\1/p' <<<"$settings_given")
	while IFS= read -r line; do
		if [[ $line != \#* ]] && [ -n "$keys" ] && grep -qx "${line%%=*}" <<<"$keys"; then continue; fi
		printf '%s\n' "$line"
	done < <(answered_settings)
	printf '%s' "$settings_given"
}

# The lines of server.env the answers give.
answered_settings() {
	local host=${smtp%%:*} port='' roots=''
	[ "$host" = "$smtp" ] || port=${smtp#*:}
	[ -z "$certificate_roots" ] || roots=$HOME_FOLDER/certificate-roots.pem
	cat <<SETTINGS
# This server's settings, which Compose reads after the site's .env, as Konzilo's command has it
# (compose/README.md, What a server sets). Written by konzilo-install.sh; never in Git.
COMPOSE_PROFILES=
KONZILO_PORT_MAIL=
KONZILO_SECRETS=$SECRETS
KONZILO_PUBLIC_HOST=$public_host
KONZILO_ADMIN_HOST=$admin_host
KONZILO_CERTIFICATE_EMAIL=$certificate_email
KONZILO_AUTO_UPDATE=take
SETTINGS
	[ -z "$certificate_ca" ] || printf 'KONZILO_CERTIFICATE_CA=%s\n' "$certificate_ca"
	[ -z "$roots" ] || printf 'KONZILO_CERTIFICATE_ROOTS_FILE=%s\n' "$roots"
	printf 'KONZILO_FORGEJO_MAIL=true\n'
	[ -z "$smtp_protocol" ] || printf 'KONZILO_FORGEJO_MAIL_PROTOCOL=%s\n' "$smtp_protocol"
	printf 'KONZILO_FORGEJO_MAIL_FROM=%s\n' "$mail_from"
	printf 'KONZILO_FORGEJO_SMTP_ADDR=%s\n' "$host"
	[ -z "$port" ] || printf 'KONZILO_FORGEJO_SMTP_PORT=%s\n' "$port"
	[ -z "$smtp_user" ] || printf 'KONZILO_FORGEJO_SMTP_USER=%s\n' "$smtp_user"
	[ -z "$smtp_password_file" ] || printf 'KONZILO_FORGEJO_SMTP_PASSWORD_FILE=%s/forgejo-smtp-password\n' "$SECRETS"
	printf 'KONZILO_FIRST_ADMIN_USERNAME=%s\n' "$first_admin_username"
	printf 'KONZILO_FIRST_ADMIN_NAME=%s\n' "$first_admin_name"
	printf 'KONZILO_FIRST_ADMIN_EMAIL=%s\n' "$first_admin_email"
	if [ "$backup" != none ]; then
		printf 'KONZILO_BACKUP_1=%s\n' "$backup"
		printf 'KONZILO_BACKUP_1_LEVEL=%s\n' "$backup_level"
		[ -z "$backup_access" ] || printf 'KONZILO_BACKUP_1_ACCESS_FILE=%s/backup-1-access\n' "$SECRETS"
		printf 'KONZILO_BACKUP_KEY_FILE=%s/backup-key\n' "$SECRETS"
		case $backup in sftp:*)
			printf 'KONZILO_BACKUP_SSH_KEY_FILE=%s/backup-ssh-key\n' "$SECRETS"
			printf 'KONZILO_BACKUP_KNOWN_HOSTS_FILE=%s/backup-known-hosts\n' "$SECRETS"
			;;
		esac
		if [ "$backup_level" = custom ]; then
			printf 'KONZILO_BACKUP_TIMES=%s\n' "$backup_times"
			printf 'KONZILO_BACKUP_KEEP=%s\n' "$backup_keep"
		fi
	fi
}

# --- The server. ---

# `owner`, user:group, by their numbers, as stat gives them, a user with no name among them.
numbers() {
	local user=${1%%:*} group=${1#*:}
	[[ $user =~ ^[0-9]+$ ]] || user=$(id -u "$user")
	[[ $group =~ ^[0-9]+$ ]] || group=$(getent group "$group" | cut -d: -f3)
	printf '%s:%s\n' "$user" "$group"
}

# Whether `path` has `mode` and `owner`.
holds() { [ "$(stat -c '%a %u:%g' "$1")" = "${2#0} $(numbers "$3")" ]; }

# Writes standard input to `path`, with `mode` and `owner`, where it differs from what is there,
# whole or not at all, and returns 1 where it was so already. Its callers run it in an `if`, or
# after `||` or `&&`, where a failed step would not end the line by itself, so each step is
# checked here. It is never the end of a pipeline, which would run it in a shell of its own.
write_file() {
	local path=$1 mode=$2 owner=$3 new
	temporary new
	cat >"$new" || fail "cannot write $path"
	if [ -f "$path" ] && cmp -s "$new" "$path" && holds "$path" "$mode" "$owner"; then return 1; fi
	if ! install -D -m "$mode" -o "${owner%%:*}" -g "${owner#*:}" "$new" "$path.new" || ! mv -f "$path.new" "$path"; then
		rm -f "$path.new"
		fail "cannot write $path"
	fi
	changed=1
}

# Makes `path`, a folder, with `mode` and `owner`, where it is not so.
folder() {
	local path=$1 mode=$2 owner=$3
	if [ -d "$path" ] && holds "$path" "$mode" "$owner"; then return 0; fi
	install -d -m "$mode" -o "${owner%%:*}" -g "${owner#*:}" "$path"
	changed=1
}

apt_install() {
	DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1 apt-get -o DPkg::Lock::Timeout=600 install -qq -y --no-install-recommends "$@" >/dev/null
	changed=1
}

# Whether the package `package` is installed, held or not, at `version` where it is given.
installed() {
	local status
	status=$(dpkg-query -W -f '${Status} ${Version}' "$1" 2>/dev/null) || return 1
	case $status in "install ok installed "* | "hold ok installed "*) ;; *) return 1 ;; esac
	[ -z "${2:-}" ] || [ "${status##* }" = "$2" ]
}

check_system() {
	[ "$(id -u)" = 0 ] || fail "run it as root, with sudo"
	# shellcheck disable=SC1091
	. /etc/os-release
	[ "${ID:-}" = ubuntu ] && [ "${VERSION_ID:-}" = 26.04 ] || fail "it prepares Ubuntu 26.04 LTS, and this is ${PRETTY_NAME:-another system}"
	[ "$(nproc)" -ge 2 ] || fail "a site needs two processors at least, and this server has $(nproc)"
}

# The system's own packages the line needs, and its unattended security updates, which Ubuntu
# turns on by itself and the line keeps on.
system_packages() {
	local missing='' package
	for package in ca-certificates curl git gnupg iptables openssh-client unattended-upgrades; do
		installed "$package" || missing="$missing $package"
	done
	if [ -n "$missing" ]; then
		say "installing$missing"
		apt-get -o DPkg::Lock::Timeout=600 update -qq
		# shellcheck disable=SC2086
		apt_install $missing
	fi
	write_file /etc/apt/apt.conf.d/20auto-upgrades 0644 root:root <<'UPDATES' || true
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
UPDATES
	local unit
	for unit in unattended-upgrades.service apt-daily.timer apt-daily-upgrade.timer; do
		if ! systemctl is-enabled --quiet "$unit" || ! systemctl is-active --quiet "$unit"; then
			systemctl enable --now --quiet "$unit"
			changed=1
		fi
	done
}

# The account that owns the site and runs it, with a name in Git, where it has none, which the
# commits it makes in the site's folder are by, such as `konzilo eject`'s.
owner_account() {
	if ! id "$OWNER" >/dev/null 2>&1; then
		say "making the account $OWNER, which owns the site"
		useradd --system --create-home --home-dir "$HOME_FOLDER" --shell /bin/bash --user-group "$OWNER"
		changed=1
	fi
	folder "$HOME_FOLDER" 0755 "$OWNER:$OWNER"
	if ! as_owner git config --global user.name >/dev/null; then
		as_owner git config --global user.name "$OWNER"
		as_owner git config --global user.email "$OWNER@$(hostname)"
		changed=1
	fi
}

as_owner() { runuser -u "$OWNER" -- env HOME="$HOME_FOLDER" "$@"; }

# Holds the site against any other command that changes it, until the line ends, by the hold the
# kernel keeps on SITE_HOLD, open as this shell's descriptor 9, and refuses while one runs, saying
# which, and since when, as src/update/site-hold.js does. The commands the line runs are told by
# KONZILO_HOLDS_SITE that the site is held for them, by that open file, which they have too. A run
# that was killed leaves none, once what it asked of Docker has ended.
hold_site() {
	[ -z "${site_held:-}" ] || return 0
	take_hold
	site_held=1
	export KONZILO_HOLDS_SITE=9
}
take_hold() {
	local held tries=20
	as_owner touch "$SITE_HOLD"
	exec 9<"$SITE_HOLD"
	if ! flock -n 9; then
		# The command that has just taken it writes its words once it has it, so those of a command
		# whose process has ended are waited over.
		until held=$(holder_said) || [ "$tries" = 0 ]; do
			tries=$((tries - 1))
			sleep 0.1
		done
		fail "$held still runs on this site, so the line changes nothing meanwhile: run it again once that has ended"
	fi
	printf 'the install line\n%s\n%s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$$" | as_owner tee "$SITE_HOLD" >/dev/null
}

# What holds the site, by the words in SITE_HOLD: the command, where its process runs; else, with a
# status of 1, what a command that was stopped started, or, where there are no words, another
# command.
holder_said() {
	local other='' since='' pid=''
	{ read -r other && read -r since && read -r pid; } <"$SITE_HOLD" || true
	if [ -z "$pid" ]; then
		printf 'another command'
		return 1
	fi
	printf '%s, begun at %s,' "$other" "$since"
	kill -0 "$pid" 2>/dev/null || {
		printf ' was stopped, but what it started'
		return 1
	}
}

# Compose in the site's folder, as the account that owns it, by Konzilo's command, which names the
# release's Compose files and the site's settings, the server's after the site's, since the site's
# files hold none.
site_compose() { (cd "$SITE_FOLDER" && as_owner "$COMMAND" compose "$@"); }

# The host of the site repository, where it is reached by SSH.
repository_host() {
	local address=${repository#ssh://}
	address=${address#*@}
	printf '%s\n' "${address%%[:/]*}"
}

# The fingerprints of the keys in the known_hosts file `file`, a line each, `SHA256:… (TYPE)`.
host_keys() {
	[ -s "$1" ] || return 0
	ssh-keygen -l -f "$1" 2>/dev/null | awk '{ print $2, $NF }'
}

# Says that `server` has the host keys whose fingerprints are `fingerprints`, a line each, as
# host_keys() gives them, the only ones `who` now trusts for it, to be checked.
trusted_keys() {
	say "$1 has the key below, the only key $2 now trusts for it; check it against what its provider says:"
	printf '  %s\n' "${3//$'\n'/$'\n'  }" >&2
}

# Shows the keys of the site repository's server that the account took for it by this run's clone,
# those of `known`, a known_hosts file, not among `before`, its fingerprints before the clone, so
# that each is checked as the SFTP server's is.
accepted_keys() {
	local known=$1 before=$2 added
	added=$(host_keys "$known" | grep -vxF -f <(printf '%s\n' "$before") || true)
	[ -n "$added" ] || return 0
	trusted_keys "the site repository's server $(repository_host)" "$OWNER" "$added"
}

# The setting `key` the answers give by --setting, empty where they give none.
given_setting() { setting_in "$1" "$settings_given"; }

# The last value of the setting `key` in `text`, KEY=value lines, empty where it names none.
setting_in() { awk -v key="$1=" 'index($0, key) == 1 { value = substr($0, length(key) + 1) } END { print value }' <<<"$2"; }

# The site's folder, a Git repository either way: the site repository, cloned, where one is named;
# else a site of the server's own, made by `konzilo new-site` on Konzilo's built-in templates, whose
# package.json names the major of the newest release, at the release address --setting names, where
# it names one. A folder made before stands.
site_folder() {
	if [ -d "$SITE_FOLDER/.git" ]; then return 0; fi
	if [ -n "$repository" ]; then
		site_repository
		return 0
	fi
	local address
	address=$(given_setting KONZILO_RELEASE_ADDRESS)
	say "making the site in $SITE_FOLDER, a Git repository of the server's own, on Konzilo's built-in templates"
	(cd "$HOME_FOLDER" && as_owner ${address:+env KONZILO_RELEASE_ADDRESS="$address"} "$COMMAND" new-site site) || fail "cannot make the site in $SITE_FOLDER, as said above"
	changed=1
}

# The site repository, cloned by the account that owns it; by SSH, with a key of the account's own,
# shown, which the repository is to let in as a read-only deploy key, the server's host key taken
# at the first connection, and its fingerprint shown.
site_repository() {
	if [ -d "$SITE_FOLDER/.git" ]; then return 0; fi
	local known=$HOME_FOLDER/.ssh/known_hosts before=''
	if by_ssh "$repository"; then
		if [ ! -f "$HOME_FOLDER/.ssh/id_ed25519" ]; then
			folder "$HOME_FOLDER/.ssh" 0700 "$OWNER:$OWNER"
			as_owner ssh-keygen -q -t ed25519 -N '' -C "$OWNER@$(hostname)" -f "$HOME_FOLDER/.ssh/id_ed25519"
			changed=1
		fi
		as_owner git config --global core.sshCommand 'ssh -o StrictHostKeyChecking=accept-new'
		before=$(host_keys "$known")
	fi
	say "cloning $repository into $SITE_FOLDER"
	if ! as_owner git clone --quiet "$repository" "$SITE_FOLDER"; then
		accepted_keys "$known" "$before"
		if [ -f "$HOME_FOLDER/.ssh/id_ed25519.pub" ]; then
			say "the repository did not let $OWNER in. Add this key to it as a read-only deploy key, and run the line again:"
			cat "$HOME_FOLDER/.ssh/id_ed25519.pub"
		fi
		fail "cannot clone $repository"
	fi
	accepted_keys "$known" "$before"
	changed=1
}

# The release the site runs, which Konzilo's command takes the first time it runs in the site's
# folder: the newest of the major the site's files name, refusing files that name none, or a major
# with no release, before anything starts. A site repository's files that it refuses are its
# developer's to put right there, so the repository's branch is taken again, while the site runs
# no release yet, and the release with it, where they name one now.
site_release() {
	local version
	if ! version=$(cd "$SITE_FOLDER" && as_owner "$COMMAND" --version); then
		[ -n "$(as_owner git -C "$SITE_FOLDER" remote)" ] || fail "the site in $SITE_FOLDER runs no release of Konzilo, as said above, so nothing is started; run the line again once the release address lists a release of the major its files name"
		say "taking the site repository's branch again, since the site runs no release yet"
		if ! as_owner git -C "$SITE_FOLDER" pull --ff-only --quiet || ! version=$(cd "$SITE_FOLDER" && as_owner "$COMMAND" --version); then
			fail "the site in $SITE_FOLDER runs no release of Konzilo, as said above, so nothing is started; once the site repository's files name a major of Konzilo that has a release, run the line again, which takes the repository's branch again"
		fi
	fi
	in_use=$version
	say "the site runs Konzilo $version"
}

# Whether the file `file` holds Docker's key alone: one key, whose fingerprint is Docker's.
only_docker_key() {
	local keys listed
	temporary keys -d
	listed=$(GNUPGHOME=$keys gpg --batch --show-keys --with-colons "$1" 2>/dev/null) || return 1
	[ "$(awk -F: '$1 == "pub" { keys++; next_fingerprint = 1; next } $1 == "fpr" && next_fingerprint { print $10; next_fingerprint = 0 } END { if (keys != 1) print "and others" }' <<<"$listed")" = "$DOCKER_REPOSITORY_KEY" ]
}

# The key apt checks Docker's packages by, which holds Docker's key alone, checked at every run, and
# fetched again where it holds another.
docker_key() {
	local file=$root/etc/apt/keyrings/docker.asc new
	if [ -f "$file" ] && only_docker_key "$file"; then return 0; fi
	[ ! -f "$file" ] || say "$file holds another key than Docker's, $DOCKER_REPOSITORY_KEY, or more; fetching Docker's again"
	temporary new
	curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o "$new" || fail "cannot fetch Docker's key from download.docker.com"
	only_docker_key "$new" || fail "the key at download.docker.com is not Docker's alone, $DOCKER_REPOSITORY_KEY"
	write_file "$file" 0644 root:root <"$new" || true
}

# The newest of Docker's packages of `package` whose version is `version`.
docker_version_of() {
	apt-cache madison "$1" | awk '{ print $3 }' | grep -E "^([0-9]+:)?${2//./\\.}-" | head -n 1
}

# Docker Engine and Compose from Docker's own packages, at the versions the line's release names,
# held there, with user namespaces, under which a container's users are none of the server's,
# and the containers' logs in the system's journal, which keeps them within its bounds, and where a
# jail against guessing passwords reads them (compose/README.md).
docker_engine() {
	# shellcheck disable=SC1091
	. /etc/os-release
	docker_key
	if write_file /etc/apt/sources.list.d/docker.list 0644 root:root <<SOURCES; then apt-get -o DPkg::Lock::Timeout=600 update -qq; fi
deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable
SOURCES
	write_file /etc/docker/daemon.json 0644 root:root <<'DAEMON' && daemon_changed=1 || daemon_changed=0
{
  "userns-remap": "default",
  "log-driver": "journald"
}
DAEMON
	local engine compose
	engine=$(installed docker-ce && dpkg-query -W -f '${Version}' docker-ce || true)
	compose=$(installed docker-compose-plugin && dpkg-query -W -f '${Version}' docker-compose-plugin || true)
	if ! grep -Eq "^([0-9]+:)?${DOCKER//./\\.}-" <<<"$engine" || ! grep -Eq "^${DOCKER_COMPOSE//./\\.}-" <<<"$compose"; then
		apt-get -o DPkg::Lock::Timeout=600 update -qq
		engine=$(docker_version_of docker-ce "$DOCKER")
		compose=$(docker_version_of docker-compose-plugin "$DOCKER_COMPOSE")
		[ -n "$engine" ] || fail "Docker's packages for Ubuntu $VERSION_ID hold no Docker Engine $DOCKER"
		[ -n "$compose" ] || fail "Docker's packages for Ubuntu $VERSION_ID hold no Docker Compose $DOCKER_COMPOSE"
		say "installing Docker Engine $DOCKER and Docker Compose $DOCKER_COMPOSE"
		apt-mark unhold docker-ce docker-ce-cli docker-compose-plugin containerd.io >/dev/null 2>&1 || true
		apt_install --allow-downgrades docker-ce="$engine" docker-ce-cli="$engine" docker-compose-plugin="$compose" containerd.io
		daemon_changed=1
	fi
	# Held where they are, so that no upgrade of the system's moves them.
	local package held
	held=$(apt-mark showhold)
	for package in docker-ce docker-ce-cli docker-compose-plugin containerd.io; do
		if ! grep -qx "$package" <<<"$held"; then
			apt-mark hold "$package" >/dev/null
			changed=1
		fi
	done
	if [ "$daemon_changed" = 1 ]; then
		systemctl restart docker
		changed=1
	fi
	[[ $(docker info --format '{{.SecurityOptions}}') == *name=userns* ]] || fail "Docker runs without user namespaces, though /etc/docker/daemon.json asks for them"
	if [[ " $(id -nG "$OWNER") " != *' docker '* ]]; then
		usermod -a -G docker "$OWNER"
		changed=1
	fi
}

# The user, and group, every container's user 1000 is on the server under user namespaces, by whom
# the secrets are read.
containers_user() {
	local start group
	start=$(awk -F: '$1 == "dockremap" { print $2; exit }' /etc/subuid)
	group=$(awk -F: '$1 == "dockremap" { print $2; exit }' /etc/subgid)
	[ -n "$start" ] || fail "no range of users for Docker's user namespaces in /etc/subuid"
	[ "$start" = "$group" ] || fail "Docker's range of users in /etc/subuid, from $start, is not its range of groups in /etc/subgid, from $group"
	printf '%s\n' $((start + 1000))
}

# The ports sshd listens on, apart by commas: those its configuration names, by `sshd -T`, each
# ListenAddress's among them; those systemd listens on for it, where ssh.socket starts it, which a
# drop-in of its own may name; and those it listens on now, which a configuration changed since it
# started may no longer name. Where it cannot tell, the line stops, and the firewall stays as it
# was, since a port guessed could shut SSH out.
ssh_ports() {
	local config listening socket='' ports
	local refused="The firewall is left as it was; once"
	config=$(sshd -T 2>&1) || fail "cannot tell which ports sshd listens on, since sshd -T, which reads its configuration, failed: ${config##*$'\n'}. $refused sshd -T reads it, run the line again"
	listening=$(ss -H -t -l -n -p 2>&1) || fail "cannot tell which ports sshd listens on, since ss, which lists what listens, failed: ${listening##*$'\n'}. $refused ss lists it, run the line again"
	if systemctl is-active --quiet ssh.socket; then
		socket=$(systemctl show --property=Listen --value ssh.socket 2>&1) || fail "cannot tell which ports systemd listens on for sshd, since systemctl failed: ${socket##*$'\n'}. $refused systemctl reads ssh.socket, run the line again"
	fi
	ports=$({
		awk '$1 == "port" { print $2 } $1 == "listenaddress" { sub(/.*:/, "", $2); print $2 }' <<<"$config"
		sed -n 's/.*:\([0-9][0-9]*\) (Stream)$/\1/p' <<<"$socket"
		awk '/users:\(\("sshd",/ { sub(/.*:/, "", $4); print $4 }' <<<"$listening"
	} | awk '/^[0-9]+$/' | sort -n -u | paste -s -d, -)
	[ -n "$ports" ] || fail "cannot tell which ports sshd listens on: neither its configuration, by sshd -T, nor ssh.socket, nor what listens names one. The firewall is left as it was"
	printf '%s\n' "$ports"
}

# The firewall's script, which lets in SSH at the ports `ports`, which sshd listens on.
firewall_script() {
	printf '#!/bin/sh\n'
	printf '# Konzilo'"'"'s firewall, which konzilo-install.sh wrote: SSH, at the ports sshd listened on as it\n'
	printf '# ran, 80 and 443 alone, and 443 over UDP, for this server and for each port a container\n'
	printf '# publishes, which Docker'"'"'s own rules would let in; and, to the server itself, ICMP and\n'
	printf '# DHCP'"'"'s answers, which keep its addresses.\n'
	printf 'ssh=%s\n' "$1"
	cat <<'RULES'
set -eu
for tables in iptables ip6tables; do
	icmp=icmp
	dhcp='--sport 67 --dport 68'
	if [ "$tables" = ip6tables ]; then
		icmp=ipv6-icmp
		dhcp='--sport 547 --dport 546'
	fi
	for chain in KONZILO-INPUT KONZILO-FORWARD DOCKER-USER; do
		$tables -w -n -L "$chain" >/dev/null 2>&1 || $tables -w -N "$chain"
	done
	$tables -w -F KONZILO-INPUT
	$tables -w -A KONZILO-INPUT -i lo -j RETURN
	$tables -w -A KONZILO-INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
	$tables -w -A KONZILO-INPUT -m conntrack --ctstate INVALID -j DROP
	$tables -w -A KONZILO-INPUT -p "$icmp" -j RETURN
	$tables -w -A KONZILO-INPUT -p tcp -m multiport --dports "$ssh,80,443" -j RETURN
	$tables -w -A KONZILO-INPUT -p udp --dport 443 -j RETURN
	# shellcheck disable=SC2086
	$tables -w -A KONZILO-INPUT -p udp $dhcp -j RETURN
	$tables -w -A KONZILO-INPUT -j DROP
	$tables -w -F KONZILO-FORWARD
	$tables -w -A KONZILO-FORWARD -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
	$tables -w -A KONZILO-FORWARD -i docker0 -j RETURN
	$tables -w -A KONZILO-FORWARD -i br-+ -j RETURN
	$tables -w -A KONZILO-FORWARD -p tcp -m conntrack --ctorigdstport 80 -j RETURN
	$tables -w -A KONZILO-FORWARD -p tcp -m conntrack --ctorigdstport 443 -j RETURN
	$tables -w -A KONZILO-FORWARD -p udp -m conntrack --ctorigdstport 443 -j RETURN
	$tables -w -A KONZILO-FORWARD -j DROP
	$tables -w -C INPUT -j KONZILO-INPUT 2>/dev/null || $tables -w -I INPUT 1 -j KONZILO-INPUT
	$tables -w -C DOCKER-USER -j KONZILO-FORWARD 2>/dev/null || $tables -w -I DOCKER-USER 1 -j KONZILO-FORWARD
done
RULES
}

# The firewall: SSH, at the ports sshd listens on, which a later run takes up where they changed,
# 80 and 443 alone, and 443 over UDP for HTTP/3, for the server itself and for every port a
# container publishes, by chains of its own that INPUT and DOCKER-USER jump to, set again at each
# boot before Docker starts, and kept when Docker starts again.
firewall() {
	local ports
	ports=$(ssh_ports)
	write_file "$FIREWALL" 0755 root:root < <(firewall_script "$ports") || true
	write_file /etc/systemd/system/konzilo-firewall.service 0644 root:root <<UNIT || true
[Unit]
Description=Konzilo's firewall: SSH, 80 and 443 alone, for the server and its containers
DefaultDependencies=no
After=local-fs.target
Before=network-pre.target docker.service
Wants=network-pre.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=$FIREWALL

[Install]
WantedBy=multi-user.target
UNIT
	if ! systemctl is-enabled --quiet konzilo-firewall; then
		systemctl daemon-reload
		systemctl enable --quiet konzilo-firewall
		changed=1
	fi
	# The rules as they are now, which it sets again at once.
	local before after
	before=$(firewall_rules)
	"$FIREWALL"
	after=$(firewall_rules)
	[ "$before" = "$after" ] || changed=1
	systemctl is-active --quiet konzilo-firewall || systemctl start --quiet konzilo-firewall
}

# The rules of the chains the firewall sets, with no counters.
firewall_rules() {
	local tables chain
	for tables in iptables ip6tables; do
		for chain in INPUT DOCKER-USER KONZILO-INPUT KONZILO-FORWARD; do $tables -w -S "$chain" 2>/dev/null || true; done
	done
}

# Konzilo's command, `konzilo`, the launcher the line carries, on Node from the image its release
# pins, taken out of it once by Docker, since a server has no Node of its own. It says that it runs
# on a server, KONZILO_ON_SERVER=1, so that the launcher runs each release on Node and npm from that
# release's image, outside a site's folder too, as for `konzilo new-site` (src/launcher/main.js).
# The core's maintainers' public key goes beside the launcher, which checks each release's files by
# it, and into /etc/konzilo, by which `konzilo update` checks a release's files and its images.
konzilo_command() {
	local node=$LIBRARY/node/$NODE_RELEASE-${NODE_DIGEST:0:12}/node image="node:$NODE_RELEASE-bookworm-slim@sha256:$NODE_DIGEST" work name files file
	if [ ! -x "$node" ]; then
		say "taking Node $NODE_RELEASE from its image, which Konzilo's command runs on"
		temporary work -d
		name=konzilo-install-node-$$
		docker create --quiet --name "$name" "$image" >/dev/null || fail "cannot fetch $image"
		if ! docker cp "$name:/usr/local/bin/node" "$work/node" >/dev/null; then
			docker rm "$name" >/dev/null 2>&1 || true
			fail "cannot take Node from $image"
		fi
		docker rm "$name" >/dev/null
		install -D -m 0755 -o root -g root "$work/node" "$node" || fail "cannot write $node"
		changed=1
	fi
	temporary files -d
	launcher_files "$files"
	for file in "$files"/*; do write_file "$LAUNCHER/${file##*/}" 0644 root:root <"$file" || true; done
	write_file "$LAUNCHER/image-signing-key.pub" 0644 root:root <<<"$IMAGE_SIGNING_KEY" || true
	write_file "$SIGNING_KEY" 0644 root:root <<<"$IMAGE_SIGNING_KEY" || true
	write_file "$COMMAND" 0755 root:root <<KONZILO || true
#!/bin/sh
# Konzilo's command, as konzilo-install.sh installs it on a server: the launcher, on Node from the
# image the line's release pins.
KONZILO_ON_SERVER=1 exec '$node' '$LAUNCHER/main.js' "\$@"
KONZILO
}

# server.env, of the answers, readable by the account alone, since Compose reads it and no
# container does, with the server's user the containers' is under user namespaces, written whole
# or not at all; a second run leaves it as it is.
server_settings() {
	[ ! -f "$SETTINGS" ] || return 0
	local text uid
	text=$(settings_text) || exit 1
	if ! grep -q '^KONZILO_CONTAINER_UID=' <<<"$settings_given"; then
		uid=$(containers_user) || exit 1
		text="$text"$'\n'"KONZILO_CONTAINER_UID=$uid"
	fi
	write_file "$SETTINGS" 0600 "$OWNER:$OWNER" <<<"$text" || true
}

# The settings as Compose reads them in the site's folder, server.env after .env, by Compose itself,
# KEY=value a line, read once, after server.env is written.
settings_read=''
read_settings() {
	settings_read=$(site_compose config --environment) ||
		fail "Compose cannot read the site's settings in $SITE_FOLDER, as it says above"
}

# The value of the setting `key`, as read_settings() read it, empty where it is not set.
setting() { setting_in "$1" "$settings_read"; }

# Whether the setting `key` is set, empty or not.
setting_set() { grep -q "^$1=" <<<"$settings_read"; }

# Writes standard input to the secret `name`, readable by the containers' user and the account that
# owns the site alone.
secret_made() {
	local file
	temporary file
	cat >"$file" || fail "cannot write the secret $1"
	install -m 0640 -o "$containers" -g "$OWNER" "$file" "$SECRETS/$1" || fail "cannot write the secret $1 into $SECRETS"
	changed=1
}

# Copies `from` to the secret `name`, readable by the containers' user alone, and the account that
# owns the site, where it is not there; and in a run with --restore where the one there differs from
# it, saying so, since a restore reads the backup by what it is given, and a run before may have
# been given the wrong one, the public half of a key the line made and its mark to be shown going
# with it. Any other run keeps the one there, and kept_files() refused one that differs.
secret_from() {
	local from=$1 name=$2 mode=${3:-0640}
	[ -n "$from" ] || return 0
	if [ -f "$SECRETS/$name" ]; then
		[ "$restore" = 1 ] && ! cmp -s "$from" "$SECRETS/$name" || return 0
		say "putting $from in place of $SECRETS/$name, which differs from it, since a restore reads the backup by what it is given"
		rm -f "$SECRETS/$name.pub" "$UNSHOWN/$name"
	fi
	install -m "$mode" -o "$containers" -g "$OWNER" "$from" "$SECRETS/$name" || fail "cannot copy $from into $SECRETS"
	changed=1
}

# Forgejo's SMTP password, copied from the file given, among the secrets, where server.env names it
# there: a password typed at a terminal lives in a file of the run's own alone until then, so where
# a run stopped between writing server.env and keeping it, the next asks for it again, or names the
# option that gives it.
smtp_password() {
	local file=$SECRETS/forgejo-smtp-password
	if [ -z "$smtp_password_file" ] && [ ! -f "$file" ] && [ "$(setting KONZILO_FORGEJO_SMTP_PASSWORD_FILE)" = "$file" ]; then
		if ! interactive; then
			fail "server.env names Forgejo's SMTP password in $file, which no run has kept: give it by --smtp-password-file <file>, or run the line at a terminal, which asks for it"
		fi
		ask_secret_file smtp_password_file "The SMTP server's password, which server.env names and no run has kept" 1
		[ -n "$smtp_password_file" ] || fail "no password was typed for the SMTP server, which server.env names in $file and no run has kept: run the line again, and type it"
	fi
	secret_from "$smtp_password_file" forgejo-smtp-password
}

# Marks `what` made and not yet shown, which tell() shows, at the end of this run or of the next to
# reach it.
unshown() {
	if ! mkdir -p "$UNSHOWN" || ! chmod 0700 "$UNSHOWN" || ! : >"$UNSHOWN/$1"; then fail "cannot mark the $1 to be shown in $UNSHOWN"; fi
}

# The secrets the settings name, each made where it is not there and copied where it is given:
# the instance's password, the backup's key, which is shown once, its SSH key and the SFTP server's
# key, the file of what reaches the destination, Forgejo's SMTP password, and the CA's roots.
secrets() {
	containers=$(containers_user) || exit 1
	folder "$SECRETS" 0750 "$containers:$OWNER"
	local made
	if [ ! -f "$SECRETS/instance-password" ]; then
		made=$(head -c 24 /dev/urandom | base64 | tr -d '/+=')
		secret_made instance-password <<<"$made"
	fi
	smtp_password
	if [ -n "$certificate_roots" ] && [ ! -f "$HOME_FOLDER/certificate-roots.pem" ]; then
		install -m 0644 -o root -g root "$certificate_roots" "$HOME_FOLDER/certificate-roots.pem"
		changed=1
	fi
	local destination
	destination=$(setting KONZILO_BACKUP_1)
	[ -n "$destination" ] || return 0
	secret_from "$backup_access" backup-1-access
	secret_from "$backup_key" backup-key
	if [ ! -f "$SECRETS/backup-key" ]; then
		unshown backup-key
		made=$(head -c 32 /dev/urandom | base64)
		secret_made backup-key <<<"$made"
	fi
	case $destination in sftp:*) ;; *) return 0 ;; esac
	local host=${destination#sftp:}
	host=${host#*@}
	host=${host%%:*}
	secret_from "$backup_ssh_key" backup-ssh-key
	if [ ! -f "$SECRETS/backup-ssh-key" ]; then
		unshown backup-ssh-key
		ssh-keygen -q -t ed25519 -N '' -C "backup@$(setting KONZILO_PUBLIC_HOST)" -f "$SECRETS/backup-ssh-key"
		chown "$containers:$OWNER" "$SECRETS/backup-ssh-key" "$SECRETS/backup-ssh-key.pub"
		chmod 0640 "$SECRETS/backup-ssh-key"
		changed=1
	fi
	secret_from "$backup_known_hosts" backup-known-hosts 0644
	if [ ! -f "$SECRETS/backup-known-hosts" ]; then
		made=$(ssh-keyscan -q -t ed25519 "$host" 2>/dev/null) || true
		[ -n "$made" ] || fail "$host answers with no SSH host key, which the backup checks it by"
		secret_made backup-known-hosts <<<"$made"
		trusted_keys "the SFTP server $host" 'the backup' "$(host_keys "$SECRETS/backup-known-hosts")"
	fi
}

# `konzilo $1`, after the commands `$2` where they are given, as root types it, since whoever runs
# the line is root, and every command that changes the site runs as the account that owns it
# (src/update/site-account.js).
as_typed() {
	local quote="'"
	printf "sudo -u %s -i sh -c 'cd site && %skonzilo %s'" "$OWNER" "${2:-}" "${1//$quote/$quote\\$quote$quote}"
}

# The site, brought back from the newest backup at its destination, where --restore asks for it and
# the project holds nothing yet, by `konzilo restore`, which checks the signatures of the core's
# images the site pins before it runs any of them, and marks a restore on a server until it has
# finished, RESTORE_MARK, since one that failed leaves the site stopped, and half made where the
# purges made since the backup could not all be made again, so that it may hold what they took
# (ADR 0099): while the mark is there, no run of the line starts the site, nor `konzilo start` or
# `konzilo update`, and a run with --restore restores the same backup again, over what the restore
# left, by the command the mark holds, which the site's account runs, since the mark is its own file.
# So it is with an import that has not finished, which leaves the same mark, but that --restore then
# brings the newest backup back. One an update left as it took its backup in again is left to
# start_site().
restore_site() {
	if [ -f "$RESTORE_MARK" ] && { [ "$restore" = 1 ] || ! update_takes_backup_in; }; then
		[ "$restore" = 1 ] || restore_left
		let_in_first
		local again
		again=$(left_by)
		case $again in
		restore\ *) say "bringing the site back from its backup again, over what the restore begun before left, once its images' signatures are checked" ;;
		*)
			again='restore --replace'
			say "bringing the site back from its newest backup, over what was left unfinished before, once its images' signatures are checked"
			;;
		esac
		# shellcheck disable=SC2016 # The command is the inner shell's own $0.
		(cd "$SITE_FOLDER" && as_owner sh -c '"$0" '"$again" "$COMMAND") || fail "the restore failed, as said above, so the site is not started; once that is put right, run the line again with --restore"
	else
		[ "$restore" = 1 ] || return 0
		local volume
		volume="$(setting KONZILO_SITE)_forgejo-data"
		if docker volume inspect "$volume" >/dev/null 2>&1; then
			say "the site's Forgejo volume, $volume, is there already, so --restore brings nothing back, and the site starts with what it holds. To bring it back from its newest backup over that, which removes what the site holds first, run: $(as_typed 'restore --replace')"
			return 0
		fi
		let_in_first
		say "bringing the site back from its newest backup, once its images' signatures are checked"
		(cd "$SITE_FOLDER" && as_owner "$COMMAND" restore) || fail "the restore failed, as said above, so the site is not started; once that is put right, run the line again with --restore"
	fi
	changed=1
}

# The arguments of `konzilo` that bring the site back over what a restore or an import that has not
# finished left, as the shell reads them, the second line of its mark (src/update/restore-mark.js).
left_by() { sed -n '2s/^konzilo //p' "$RESTORE_MARK"; }

# Refuses over that mark.
restore_left() {
	local again
	again=$(left_by)
	case $again in
	import\ *) fail "an import begun on this server did not finish, so the site is not started, since it holds neither what it held nor the archive's site whole. To import it again, over what that one left, run this, and then the line again: $(as_typed "$again")" ;;
	*) fail "a restore begun on this server did not finish, so the site is not started, since it may hold what a purge made since the backup took. Run the line again with --restore, which restores it again over what that one left; or, where the site was brought back otherwise since, such as by hand, remove $RESTORE_MARK and run the line again" ;;
	esac
}

# The public half of the SSH key the line made for an SFTP destination, where it has not shown it,
# shown before a restore, which signs in by it: the SFTP server lets in no key before its owner adds
# it, so the run stops there, and the next, once it is let in, restores.
let_in_first() {
	[ -f "$UNSHOWN/backup-ssh-key" ] || return 0
	show_ssh_key
	fail "the restore signs in to the SFTP server by the key above, which it does not let in yet: let it in, and run the line again with --restore"
}

# Whether the site runs: a container of each of its services, each running, and healthy where it
# has a check, or, where it has none, done. The builder has one, and runs on, though Docker does not
# start it again by itself, so that a site whose builder a restart of the server left stopped, with
# 0, does not run (src/update/up.js).
site_runs() {
	local services checked containers state
	services=$(site_compose config --services 2>/dev/null | sort) || return 1
	checked=" $(site_compose config 2>/dev/null | awk '/^[^ ]/ { of = $1 } of == "services:" && /^  [^ ]/ { sub(/:$/, "", $1); name = $1 } of == "services:" && /^    healthcheck:/ { print name }' | tr '\n' ' ')" || return 1
	containers=$(site_compose ps --all --format '{{.Service}} {{.State}} {{.ExitCode}} {{.Health}}' 2>/dev/null) || return 1
	[ -n "$services" ] && [ "$services" = "$(printf '%s\n' "$containers" | awk '{ print $1 }' | sort)" ] || return 1
	while read -r state; do
		case $state in
		*' running 0 healthy' | *' running 0 ' | *' running 0') ;;
		*' exited 0'*) case $checked in *" ${state%% *} "*) return 1 ;; esac ;;
		*) return 1 ;;
		esac
	done <<<"$containers"
}

# Whether an update on the server was stopped, or failed, as it took its backup in again to bring
# the previous version back, as its mark says, which `konzilo start` then takes in again whole
# (src/update/update.js).
update_takes_backup_in() {
	[ -f "$UPDATE_MARK" ] && grep -q '"done":false' "$UPDATE_MARK"
}

# Whether `konzilo start`, by the release the site runs, may lose what was saved on the site since an
# update begun on the server that has not finished, and ask nothing: an earlier release's, which takes
# no --replace, finishes no update, and takes the backup in where the data has moved. One that had
# passed, whose release the site runs, it only lets go of.
loses_unasked() {
	local help
	if [ ! -f "$UPDATE_MARK" ] || grep -q "\"version\":\"$in_use\"" "$UPDATE_MARK"; then return 1; fi
	help=$(cd "$SITE_FOLDER" && as_owner "$COMMAND" start --help 2>/dev/null) || true
	[[ $help != *--replace* ]]
}

# What is said there: what that release's `konzilo start` does, and the way to keep what was saved,
# each command as root types it, and one that release takes. Its archive names that release as what
# made its data, which it did not where that has moved, and is one any account reads but for umask.
kept_first() {
	local at file
	at=$(sed -n '1s/^{"at":"\([0-9TZ:-]*\)".*/\1/p' "$UPDATE_MARK")
	file=$HOME_FOLDER/kept-${at//[-:]/}.konzilo
	printf '%s\n' \
		"Konzilo $in_use, which the site goes back to, finishes no update and asks nothing: its konzilo start brings the version before back, and where the new version has moved the site's data forward, puts the backup taken before the update, at $at, in place of everything saved on the site after it." \
		'To keep what was saved, run in turn:' \
		"  $(as_typed "export --whole --unlocked $file" 'umask 077 && ')" \
		"  $(as_typed start)" \
		"  $(as_typed update)  # with the options the update was given, such as --major <major>; where it does not come up, again once a later release is out" \
		"  $(as_typed "import --replace $file")  # once that update has come up, and not before: Konzilo $in_use takes the file, but cannot read data that has moved" \
		"  $(as_typed start)" \
		"The import takes the place of what is saved on the site meanwhile. Then remove $file, which holds every secret of the site." \
		'To let go of what was saved, run konzilo start alone, the second of these.'
}

# The site, where it does not run, its images' signatures checked against the core's maintainers'
# key first, by `konzilo start`, which where an update begun on the server has not finished, as its
# mark says, UPDATE_MARK, finishes it where its new version came up, and else brings the previous
# version back, refusing where that would lose what was saved since. Where the site runs with that
# mark there, it is left as it is, for a person to run that, and said; but one stopped as it took
# its backup in again may be half replaced, so whether it runs or not that is `konzilo start`'s to
# say, which refuses where it runs. Where the release the site runs would lose what was saved unasked,
# nothing is started, but on a site that does not run since that backup was being taken in, where
# there is nothing left to keep.
start_site() {
	if loses_unasked; then
		if site_runs; then
			say "an update begun on this server did not finish, and the site runs, so it is left as it is. $(kept_first)"
			return 0
		fi
		update_takes_backup_in || fail "an update begun on this server did not finish, and the site does not run, but is not started, since that may lose what was saved on it since. $(kept_first)"$'\n''Then run the line again'
	fi
	if ! update_takes_backup_in && site_runs; then
		[ ! -f "$UPDATE_MARK" ] || say "an update begun on this server did not finish, and the site runs, so it is left as it is. To finish the update where the new version came up, or else bring the previous version back, or be told why not where that would lose what was saved since, run: $(as_typed start)"
		return 0
	fi
	if [ -f "$UPDATE_MARK" ]; then
		say "an update begun on this server did not finish: finishing it where the new version came up, or else bringing the previous version back, by konzilo start, once its images' signatures are checked"
	else
		say "starting the site, once its images' signatures are checked"
	fi
	(cd "$SITE_FOLDER" && as_owner "$COMMAND" start) || fail "the site did not start, as said above; once it is fixed, run the line again. Each konzilo command given above runs as $OWNER, such as: $(as_typed start)"
	changed=1
}

# The update timer (docs/adr/0013), which runs `konzilo auto-update run` as the account that owns the
# site, every five minutes, at a second that this server has for its own, so that no two servers ask
# the release address at once, and no run begins while the one before it goes on; and what starts and
# stops it after the mode in server.env, KONZILO_AUTO_UPDATE, which a person writes there or
# `konzilo auto-update` does: a unit that runs as root as that file changes, since the account may
# start and stop none. It asks the release the site runs what the mode is, so that a site whose
# release has no such command gets no timer, and leaves the timer as it is where it gets no answer.
# No update renews these units, so that the service's says of which form they are, for the release the
# site runs to tell whether the line is to be run again (src/update/timer-units.js), and it has a
# folder in the server's memory for the notes of a disk that is full. The journal has what a run
# says, and not that one began and ended with nothing to say.
update_timer() {
	local help
	if ! help=$(cd "$SITE_FOLDER" && as_owner "$COMMAND" auto-update --help 2>&1); then
		say "the update timer is left as it is, since Konzilo $in_use does not say whether it has one: ${help##*$'\n'}; once that is put right, run the line again"
		return 0
	fi
	if [[ $help != *'konzilo auto-update run'* ]]; then
		say "Konzilo $in_use, which the site runs, has no update timer, so it takes no update by itself: update the site with $(as_typed update), and then run the line again, which sets the timer up"
		return 0
	fi
	local before=$changed
	changed=0
	write_file "$UNITS/konzilo-auto-update.timer" 0644 root:root <<UNIT || true
[Unit]
Description=Konzilo's update timer: every five minutes, at a second of this server's own

[Timer]
OnCalendar=*:0/5
RandomizedDelaySec=5min
FixedRandomDelay=yes
AccuracySec=1s

[Install]
WantedBy=timers.target
UNIT
	write_file "$UNITS/konzilo-auto-update.service" 0644 root:root <<UNIT || true
[Unit]
Description=Konzilo's update timer: ask what is out, and take or tell of it
Wants=network-online.target
After=network-online.target docker.service time-sync.target

[Service]
Type=oneshot
User=$OWNER
WorkingDirectory=$SITE_FOLDER
Environment=KONZILO_TIMER_UNITS=1
RuntimeDirectory=konzilo-auto-update
RuntimeDirectoryMode=0700
RuntimeDirectoryPreserve=yes
ExecStart=$COMMAND auto-update run
TimeoutStartSec=infinity
SyslogLevel=notice
LogLevelMax=notice
UNIT
	write_file "$TIMER_MODE" 0755 root:root <<PROGRAM || true
#!/bin/bash
# Starts or stops Konzilo's update timer after KONZILO_AUTO_UPDATE in the site's server.env, as
# konzilo-install.sh wrote it: run by konzilo-auto-update-mode.path as that file changes, and again
# where it changed meanwhile.
cd '$SITE_FOLDER' || exit 1
state() { stat -c '%i %y' server.env 2>/dev/null || ls -il server.env; }
while :; do
	before=\$(state)
	if ! mode=\$(runuser -u '$OWNER' -- env HOME='$HOME_FOLDER' '$COMMAND' auto-update); then
		[ "\$before" = "\$(state)" ] || continue
		exit 1
	fi
	if [ "\$mode" = off ]; then set -- disable; else set -- enable; fi
	systemctl "\$1" --quiet --now konzilo-auto-update.timer || exit 1
	[ "\$before" != "\$(state)" ] || exit 0
done
PROGRAM
	write_file "$UNITS/konzilo-auto-update-mode.service" 0644 root:root <<UNIT || true
[Unit]
Description=Start or stop Konzilo's update timer after the site's server.env
StartLimitIntervalSec=0

[Service]
Type=oneshot
ExecStart=$TIMER_MODE
UNIT
	write_file "$UNITS/konzilo-auto-update-mode.path" 0644 root:root <<UNIT || true
[Unit]
Description=Whether the site's server.env changes, which says what Konzilo's update timer does

[Path]
PathChanged=$SETTINGS

[Install]
WantedBy=multi-user.target
UNIT
	[ "$changed" = 0 ] || systemctl daemon-reload
	if ! systemctl is-enabled --quiet konzilo-auto-update-mode.path; then
		systemctl enable --quiet --now konzilo-auto-update-mode.path
		changed=1
	fi
	systemctl start konzilo-auto-update-mode.service || say "the update timer could not be started, as says: sudo systemctl status konzilo-auto-update-mode"
	[ "$before" = 0 ] || changed=1
}

# This server's public addresses, each `A <address>` or `AAAA <address>`.
addresses() {
	local four six
	four=$(ip -4 route get 192.0.2.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n 1) || true
	six=$(ip -6 route get 2001:db8::1 2>/dev/null | sed -n 's/.* src \([0-9a-f:]*\).*/\1/p' | head -n 1) || true
	[ -z "$four" ] || printf 'A %s\n' "$four"
	[ -z "$six" ] || printf 'AAAA %s\n' "$six"
}

# The public half of the backup's SSH key, with where to let it in, shown once.
show_ssh_key() {
	local account
	account=$(setting KONZILO_BACKUP_1)
	account=${account#sftp:}
	account=${account%%:*}
	printf '\nLet the backup in at the SFTP server %s, as %s, by adding this key to that account'"'"'s ~/.ssh/authorized_keys:\n\n  %s\n' "${account#*@}" "${account%%@*}" "$(cat "$SECRETS/backup-ssh-key.pub")"
	rm -f "$UNSHOWN/backup-ssh-key"
}

# What the update timer does here, `take`, `tell` or `off`, or nothing where the server has none.
timer_mode() {
	[ -f "$UNITS/konzilo-auto-update.timer" ] || return 0
	local mode
	mode=$(setting KONZILO_AUTO_UPDATE)
	printf '%s' "${mode:-take}"
}

# What the person does now: the DNS records; what the line made and has not shown yet, the backup's
# key and its SSH key's public half, each shown once, by this run or, where one stopped before its
# end, by the next; and where the first Admin's mail went.
tell() {
	local site admin redirects name record
	site=$(setting KONZILO_PUBLIC_HOST)
	admin=$(setting KONZILO_ADMIN_HOST)
	if setting_set KONZILO_REDIRECT_HOSTS; then redirects=$(setting KONZILO_REDIRECT_HOSTS); else redirects="www.$site"; fi
	printf '\nSet these records at the names'"'"' DNS provider, if they are not set: the certificates come once they lead here.\n'
	for name in $site $redirects $admin "git.$admin" "preview.$admin"; do
		addresses | while read -r record; do printf '  %-40s %-4s %s\n' "$name." "${record%% *}" "${record#* }"; done
	done
	if [ -f "$UNSHOWN/backup-key" ]; then
		printf '\nThe backup'"'"'s key, which a restore needs beside server.env, shown this once:\n\n  %s\n\n' "$(cat "$SECRETS/backup-key")"
		printf 'Keep it apart from this server, such as in a password manager: without it no backup can be read.\n'
		rm -f "$UNSHOWN/backup-key"
	fi
	if [ -f "$UNSHOWN/backup-ssh-key" ]; then show_ssh_key; fi
	printf '\nThe first Admin gets a link by mail to choose a password. If none comes, run:\n  %s\n' "$(as_typed "first-password $(setting KONZILO_FIRST_ADMIN_USERNAME)")"
	case $(timer_mode) in
	take) printf 'The server installs new versions of Konzilo by itself, and tells the Admins by mail. To be told only, or to switch that off, run:\n  %s\n  %s\n' "$(as_typed 'auto-update tell')" "$(as_typed 'auto-update off')" ;;
	*) printf 'Update the site with: %s\n' "$(as_typed update)" ;;
	esac
}

main() {
	read_options "$@"
	check_system
	# On a server that has the account already, before anything is asked or changed.
	if id "$OWNER" >/dev/null 2>&1 && [ -d "$HOME_FOLDER" ]; then hold_site; fi
	restore_key
	kept_files
	if [ -f "$SETTINGS" ]; then
		say "$SETTINGS is there already: its settings stand, and the answers are not asked or used"
	else
		gather
	fi
	system_packages
	owner_account
	hold_site
	docker_engine
	firewall
	konzilo_command
	site_folder
	server_settings
	site_release
	read_settings
	secrets
	restore_site
	start_site
	update_timer
	if [ "$changed" = 0 ]; then
		say "this server was prepared already, and nothing changed"
	else
		say "the site is installed in $SITE_FOLDER"
	fi
	tell
}

if [ "${KONZILO_INSTALL_SOURCED:-}" != 1 ]; then main "$@"; fi
