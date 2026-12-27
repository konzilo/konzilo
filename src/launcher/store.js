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
