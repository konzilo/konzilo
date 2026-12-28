// `konzilo start` and `konzilo update`, run on a server in the site's folder by the account that
// owns it, through Konzilo's command, which runs the release in use from the release store outside
// the site's folder (ADR 0002, ADR 0011, ADR 0013). `start` checks the signatures of the images of
// the release in use, and starts the site. `update` takes the site's files and the release together:
//
//   1. the files: where the site's folder follows a branch of a repository, the commit it has moved
//      to; where it has none, as they are; with --release-only, as they are; with --major, a commit
//      of the site's package.json naming the newer major, on a site that runs the built-in
//      templates and has no developer to name it; with --repository, the branch of the repository
//      named, from then on;
//   2. the release: the newest of the major the files name, by the one function a computer takes
//      its release by (src/launcher/pick.js), never a pre-release and never one older than the
//      release in use; files that name a newer major take its newest release, since their
//      developer has checked the site against it, and files that name an older one are refused;
//   3. it looks whether the server has room for the release and its trial, fetches the release into
//      the release store, each file checked against its signature, checks the signatures of its
//      images, and pulls them;
//   4. the trial, beside the live site, which goes on as it is (trial.js): the steps by which the
//      release moves Forgejo's or the service's data are taken on a copy, and the release builds a
//      copy of the site with the files to be taken. One that leaves the site any worse than its
//      last build did ends the update, the live site untouched, and is recorded as failed;
//   5. a backup to each of the site's backup destinations (ADR 0099), or, where it names none, a
//      whole archive of the site into the folder `updates` beside the site's, while the trial builds;
//   6. it waits until no purge, backup or export holds the site's builds, half an hour at the most,
//      and none begins from then until the new version has built the site (src/trial/claim.js), since
//      the new version is up only then; where one holds them for longer, the update is refused and
//      nothing is recorded as failed;
//   7. where the release moves data, it holds what people save until the update is done, and takes
//      another backup, made after the first of what has changed since, at the destination that took
//      that one, since bringing the previous version back would then take it in;
//   8. it takes the files, starts the site with the programs that read the site's files started
//      again where they moved, and waits until each host that answered before answers again and the
//      first build has lost no post the trial proved, which takes the trial's pages over where
//      nothing was saved since;
//   9. where the new version does not come up, it stops it, brings the previous commit, the
//      folder's repository and the previous release back together, takes the backup in again
//      where Forgejo or the service had already moved their data forward (choice.js), starts the
//      previous version again, and says what failed, and where a step of that fails in turn,
//      which, and the commands that finish it by hand. The release is recorded as one that did not
//      come up on the site, which an import or a restore passes over (hand-over.js), and an update
//      tries again, saying so.
//
// Only once it has passed is the new release recorded as the one the site runs, which Konzilo's
// command runs from then on, and a repository named becomes the one the folder follows. From
// before the files are taken until then, or until the previous version is back, the update is
// marked beside the site's folder, with what bringing it back needs, so that the next start or
// update of an update that was stopped half way finishes it, where its new version came up all the
// same (up.js), and else brings the previous version back, but refuses where that would put
// the backup taken before it in place of what people have saved since, unless told that it may go,
// or lose files changed by hand; the mark stays where bringing it back fails, so that the next
// tries again. A person runs it, or the update timer (update-timer.js); its exit status says how it
// ended, as its help says.

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { constants } from 'node:os';
import { dirname, join } from 'node:path';

import { dockerOf } from '../archive/compose-project.js';
import { exportSite } from '../archive/export.js';
import { importSite, PURGE_ASKED } from '../archive/import.js';
import { restoreSite } from '../archive/restore.js';
import { ARCHIVE_WITHOUT_RELEASE, BACKUP_REFUSED, BACKUP_SAYS, waitsToldTo } from '../backup/diagnostics.js';
import { NUMBERS } from '../backup/destinations.js';
import { holdsOwnTemplates } from '../built-in-templates.js';
import { saidAtStart } from '../forgejo-secrets/said.js';
import { momentOf } from '../format/moment.js';
import { AddressSilence, listedReleases, RELEASE_ADDRESS } from '../launcher/address.js';
import { SERVER_KEY } from '../launcher/main.js';
import { compareMajors, MAJOR_FORM, majorOf, releaseToTake } from '../launcher/pick.js';
import { LauncherRefusal, MAJOR } from '../launcher/site.js';
import { ownerOf, shownAccount } from '../launcher/owner.js';
import { shownAddress } from '../launcher/shown-address.js';
import { SignatureRefusal } from '../launcher/signatures.js';
import { coreOf as storedCore, failedReleases, FetchFailure, fetchRelease, holdRelease, recordFailed, recordUp, recordUse, siteRecord, stored, storeOf, updateMarkOf } from '../launcher/store.js';
import { isNewHere, waysOn } from './failed-start.js';
import { markedWhile, restoreUnfinished, unfinishedSaid } from './restore-mark.js';
import { answering, hostChecks, rootsWith, untilAnswering } from './hosts.js';
import { byDigest, removeOldImages } from './old-images.js';
import { openedSince, purgesRun, siteRuns, webStopped } from './opened-since.js';
import { lastWords, TrialFailure, UpdateFailure, UpdateRefusal } from './refusals.js';
import { checkedImages, checkImages, imagesIn, RELEASE_COMPOSE_FILES, releaseOf } from './release-images.js';
import { bySsh, gitOf, holdsCredentials, NAMED } from './site-git.js';
import { askedFirst, bringBack, claimedToFinish, hasMoved, letGoOf, lostOf, noteDown, noteFailed, partsSaid, restoreLeft, resumeUpdate, shownBackup, untilAnswered } from './stopped-update.js';
import { isFull } from '../trial/room.js';
import { stepTimes, trialOn } from './trial.js';
import { containersIn, hasFailed, stateSaid, untilUp } from './up.js';
import { twoBackups } from './two-backups.js';
import { namesArchives, ownArchive, removeLeftArchives, strikeOwnArchive } from './update-archive.js';
import { forgetUnfinishedUpdate, markUpdate, unfinishedUpdate } from './update-mark.js';
import { endOf } from './whole-again.js';
import { cosignImage, onLoopback, pinsFrom, verifyImages } from '../core-signatures.js';

// How long `up --wait` waits for every container, in seconds: a new release's first start installs
// the site's dependencies again.
const WAIT = 900;

// The volume of the web server's own data, which it alone has, by its name in the project.
const WEB_DATA = 'caddy-data';

// The settings of the site in `folder`, KEY to value, as Compose reads its `.env` and then its
// `server.env`, by Compose itself, `docker` as dockerOf() gives it, so that quotes, comments and
// `${}` read as they read for the site; null where the folder holds no server.env.
export function serverSettings(folder, docker = dockerOf({ folder })) {
  if (!existsSync(join(folder, 'server.env'))) return null;
  const settings = {};
  for (const line of docker.compose('config', '--environment').split('\n')) {
    const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (match) settings[match[1]] = match[2];
  }
  return settings;
}

// The backup `now` took, from what `docker compose exec backup … now` gave, `done` as spawnSync()
// gives it: { destination, snapshot, said, withoutRelease }, of the first destination that took it,
// `said` how each that did not stands, and `withoutRelease` why its archive left out the release in
// use, as `now` says it on its standard error, else null. `now` writes how each destination stands
// as JSON alone on its standard output, and ends with 0 where every destination took the backup, 1
// where one did not, 3 where it refused, saying why on its standard error after `konzilo-backup:
// refused: `, and 128 and the signal's number where a signal stopped it (bin/konzilo-backup.js).
// `to`: the number of the destination that alone was asked, which took the backup before this one, or
// null where every one was. The state tells of them all, each with its last snapshot, which at one
// not asked is an earlier backup's, so that one counts for nothing here.
// Throws an UpdateRefusal where no destination asked took it.
export function backupTaken(done, to = null) {
  const lines = String(done.stderr ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  const refused = lines.findLast((line) => line.startsWith(BACKUP_REFUSED));
  if (done.status === 3 && refused) throw new UpdateRefusal(`the backup was refused, so nothing is updated: ${refused.slice(BACKUP_REFUSED.length)}`, { what: 'backup' });
  const signal = done.signal ?? (done.status > 128 ? Object.entries(constants.signals).find(([, number]) => number === done.status - 128)?.[0] ?? `the signal ${done.status - 128}` : null);
  if (signal) throw new UpdateRefusal(`the backup was stopped by ${signal}, so nothing is updated`, { what: 'backup' });
  let state = null;
  if (done.status === 0 || done.status === 1) {
    try {
      state = JSON.parse(String(done.stdout ?? ''));
    } catch {
      // Not the program's state: Docker's own failure, or the program's.
    }
  }
  if (!Array.isArray(state?.destinations)) {
    // The program's error, a failure of its own, its stack after it, else its last diagnostic, each
    // of its lines beginning with its name, else Docker's last words, where the program did not run.
    const said = done.error?.message ?? (lines.find((line) => line.startsWith(`${BACKUP_SAYS}error: `)) ?? lines.findLast((line) => line.startsWith(BACKUP_SAYS)))?.slice(BACKUP_SAYS.length) ?? lines.at(-1) ?? `it ended with ${done.status} and said nothing`;
    throw new UpdateRefusal(`the backup could not be taken, so nothing is updated: ${said}`, { what: 'backup' });
  }
  const asked = state.destinations.filter(({ number }) => to === null || number === to);
  const took = asked.filter(({ failing, last }) => !failing && last?.snapshot);
  const said = asked.filter((one) => !took.includes(one)).map(({ number, destination, failing }) => `destination ${number}, ${destination}, ${failing?.message ?? 'took no snapshot'}`);
  // The server's own disk ends the archive before any destination is asked for it, by Node's words or
  // SQLite's alone, and a destination's or restic's own disk by restic's.
  const isOwn = asked.every(({ failing }) => /^(?:ENOSPC\b|database or disk is full)/.test(failing?.message ?? ''));
  if (took.length === 0 && to !== null) throw new UpdateRefusal(`the backup to destination ${to}${asked[0] ? `, ${asked[0].destination}` : ''}, which took the one before it, was not made, so nothing is updated: ${asked[0]?.failing?.message ?? 'it took no snapshot'}`, { what: isOwn && asked[0] ? 'room' : 'backup' });
  if (took.length === 0) throw new UpdateRefusal(`no backup destination took the backup, so nothing is updated: ${said.join('; ')}`, { what: isOwn ? 'room' : 'backup' });
  const withoutRelease = lines.findLast((line) => line.startsWith(`${BACKUP_SAYS}${ARCHIVE_WITHOUT_RELEASE}`))?.slice(`${BACKUP_SAYS}${ARCHIVE_WITHOUT_RELEASE}`.length) ?? null;
  return { destination: took[0].number, snapshot: took[0].last.snapshot, said, withoutRelease };
}

// The containers of the project that failed, as `docker compose ps` lists them, none where it says
// nothing.
function failedOf(docker) {
  try {
    return containersIn(docker.compose('ps', '--all', '--format', 'json')).filter(hasFailed);
  } catch {
    return [];
  }
}

// The services of the project that did not come up, each with the last line its log says:
// [{ service, said }].
function failingOf(docker) {
  return failedOf(docker).map((container) => {
    const { Service } = container;
    let last = '';
    try {
      last = docker.compose('logs', '--no-color', '--no-log-prefix', '--tail', '20', Service).trim().split('\n').filter(Boolean).at(-1) ?? '';
    } catch {
      // No log to say.
    }
    return { service: Service, said: `${container.Service} ${stateSaid(container)}${last ? `: ${last}` : ''}` };
  });
}

// The services of the project in `config`, as `docker compose config` resolves it, that run with
// the site's folder mounted, which read the site's files as they start.
export const readingSite = (config) => Object.entries(config.services ?? {}).filter(([, service]) => (service.volumes ?? []).some((volume) => volume?.type === 'bind' && volume.target === '/site')).map(([name]) => name).sort();

// What a server's site is, from its folder `folder`, to `start` and `update`, each step a seam a
// test may stand in for: the release in use, as the release store records it for the folder, else
// as Konzilo's command names it, KONZILO_RELEASE, with its Compose files, KONZILO_CORE; the store,
// KONZILO_STORE; the release address, KONZILO_RELEASE_ADDRESS; `key`, the file of the public key
// both a release's files and its images are checked against; `docker`, the project as dockerOf()
// gives it for the release in use, and `exportArchive` what writes an archive, as exportSite().
export function serverOf({ folder, key = SERVER_KEY, env = process.env, docker, git = gitOf(folder), exportArchive = exportSite, fetch = globalThis.fetch }) {
  const store = storeOf(env);
  const address = env.KONZILO_RELEASE_ADDRESS || RELEASE_ADDRESS;
  const inUse = siteRecord(store, folder)?.release ?? env.KONZILO_RELEASE ?? null;
  const core = env.KONZILO_CORE || (inUse ? storedCore(store, inUse) : null);
  const projects = new Map();
  // The project with the Compose files of the release in `at`.
  const projectAt = (at) => {
    if (at === core && docker) return docker;
    if (!projects.has(at)) projects.set(at, dockerOf({ folder, env: { ...env, KONZILO_CORE: at } }));
    return projects.get(at);
  };
  const current = projectAt(core);
  const settings = serverSettings(folder, current);
  const roots = settings?.KONZILO_CERTIFICATE_ROOTS_FILE && existsSync(settings.KONZILO_CERTIFICATE_ROOTS_FILE) ? readFileSync(settings.KONZILO_CERTIFICATE_ROOTS_FILE, 'utf8') : null;
  const ca = rootsWith(roots);
  // Whether an update's backup is an archive on the server's own disk, where the site names no backup
  // destination.
  const archives = !NUMBERS.some((number) => settings?.[`KONZILO_BACKUP_${number}`]);
  // The commit of the site's files, or null where Git gives none.
  const filesAt = () => {
    try {
      return git.head();
    } catch {
      return null;
    }
  };
  // What an update's first backup keeps for its second, which is made after it: what the archive on
  // the server's own disk left, `left`, or the backup's program, `asked`, which holds its own; null
  // where no second is to come, or it is taken.
  let kept = null;
  const letGoOfKept = () => {
    kept?.asked?.end();
    kept = null;
  };
  const checks = () => hostChecks(JSON.parse(current.compose('config', '--format', 'json')));
  const keyText = () => {
    if (!existsSync(key)) throw new UpdateRefusal(`there is no public key at ${key} to check the release's signatures against: give --key <file>, the core's maintainers' public key, as compose/image-signing-key.pub holds it`);
    return readFileSync(key, 'utf8');
  };
  // What the web server's containers are asked by.
  const asked = { look: () => containersIn(current.compose('ps', '--all', '--format', 'json')), startedAt: ({ ID }) => current.startedAt(ID) };
  return {
    folder,
    git,
    docker: current,
    // The trial of an update beside the live site (trial.js).
    trial: trialOn({ folder, current, projectAt, git }),
    server: settings !== null,
    address,
    // The file of the key the release's files and images are checked against, where it is another
    // than the server's own, or null.
    ownKey: key === SERVER_KEY ? null : key,
    // The account that owns the site's folder: { uid, name }.
    owner: () => ownerOf(folder),
    inUse: () => inUse,
    core,
    coreOf: (version) => storedCore(store, version),
    ownTemplates: () => holdsOwnTemplates(folder),
    // The releases the address lists, each { version, files }.
    async releases() {
      try {
        return (await listedReleases({ address, store, maxAge: 0, fetch })).releases;
      } catch (error) {
        if (error instanceof AddressSilence) throw new UpdateRefusal(`${error.message}, so nothing is updated`, { what: 'address' });
        throw error;
      }
    },
    // Takes `release` into the store, held there while the update runs, each of its files checked
    // against its signature: the folder of its Compose files.
    async take(release) {
      holdRelease(store, release.version);
      try {
        await fetchRelease({ store, release, key: keyText(), server: true, fetch });
      } catch (error) {
        if (error instanceof FetchFailure || error instanceof SignatureRefusal || error instanceof LauncherRefusal) throw new UpdateRefusal(`${error.message}, so nothing is updated`, { what: 'release' });
        throw error;
      }
      return storedCore(store, release.version);
    },
    // Whether the store holds the release `version`, taken into it again, as take() takes one, where
    // it does not, as where the launcher of an earlier release removed it; not where the address
    // lists it no more. An UpdateRefusal, which says only why, where it cannot be taken.
    async holds(version) {
      if (stored(store, version)) return true;
      try {
        const release = (await listedReleases({ address, store, maxAge: 0, fetch })).releases.find((one) => one.version === version);
        if (!release) return false;
        holdRelease(store, version);
        await fetchRelease({ store, release, key: keyText(), server: true, fetch });
        return true;
      } catch (error) {
        if ([AddressSilence, FetchFailure, SignatureRefusal, LauncherRefusal].some((kind) => error instanceof kind)) throw new UpdateRefusal(error.message);
        throw error;
      }
    },
    // The release's Compose files, in the folder `at` of its own.
    composeFiles: (at) => RELEASE_COMPOSE_FILES.map((path) => (at && existsSync(join(at, path)) ? readFileSync(join(at, path), 'utf8') : '')),
    // Checks the signatures of `references` and the lists of their contents against the key, by the
    // cosign the release in `at` pins (src/core-signatures.js), in the server's own network where
    // the registry is on its loopback.
    async verify(references, at) {
      keyText();
      const pins = spawnSync('sh', [join(at, 'scripts/versions')], { cwd: folder, encoding: 'utf8' });
      if (pins.status !== 0) throw new UpdateRefusal(`the pins of the release at ${at} cannot be read: ${(pins.stderr || pins.error?.message || '').trim()}`);
      const cosign = cosignImage(pinsFrom(pins.stdout));
      try {
        await verifyImages({ references, key, cosign, network: references.every(onLoopback) ? 'host' : undefined });
      } catch (error) {
        throw new UpdateRefusal(`the images' signatures or the lists of their contents do not check against the key ${key}, so nothing is started: ${error.message}`, { what: 'release' });
      }
    },
    // Records `version` as the release the site runs, the one before it kept beside it.
    record: (version) => recordUse(store, folder, version),
    // Records that `version` failed on the site, as the store's recordFailed() takes what is known of
    // it, and the releases that have.
    recordFailed: (version, known) => recordFailed(store, folder, version, known),
    failedReleases: () => failedReleases(store, folder, { files: filesAt() }),
    // What brought the site back since it last came up, an import or a restore: { by, core, again,
    // untried, before }, as the store's siteRecord() has each, `untried` whether the release in use
    // has yet to come up on it; or null.
    brought: () => {
      const { brought, untried = false, before = null } = siteRecord(store, folder) ?? {};
      return brought ? { ...brought, untried, before } : null;
    },
    // Records that the release in use has come up on the site.
    recordUp: () => recordUp(store, folder, { files: filesAt() }),
    // Starts the release in `at`, and starts again, where `recreate` asks, each program that reads
    // the site's files, which it reads as it starts.
    up(at, { recreate = false } = {}) {
      const project = projectAt(at);
      project.compose('up', '--wait', '--wait-timeout', String(WAIT), '--remove-orphans', '--quiet-pull');
      const reading = recreate ? readingSite(JSON.parse(project.compose('config', '--format', 'json'))) : [];
      if (reading.length > 0) project.compose('up', '--wait', '--wait-timeout', String(WAIT), '--force-recreate', '--no-deps', '--quiet-pull', ...reading);
    },
    async pull(at) {
      const { status, stderr, error } = await projectAt(at).done('compose', 'pull', '--quiet');
      if (status !== 0) throw error ?? new Error(`docker compose pull failed (${status}): ${stderr.trim()}`);
    },
    stop: (at) => projectAt(at).compose('stop'),
    // Starts the builder of the release in `at` alone, whose container is there, and waits for nothing:
    // no other container is touched, whatever has changed in the settings since.
    startBuilder: (at) => projectAt(at).compose('up', '--detach', '--no-deps', '--no-recreate', 'builder'),
    failing: (at = core) => failingOf(projectAt(at)),
    // What was said of the key Forgejo locks by as the release in `at` was last started, a line each.
    saidOfKey: (at) => saidAtStart(projectAt(at)),
    // The services of the site that are down as it runs, by their names.
    down: () => failedOf(current).map(({ Service }) => Service),
    // What of the release in `at` is not up, as up.js gives it, nothing where the site runs on it:
    // where `since` is given, the moment the site's files moved, with the programs that read them.
    async notUp(at, { since = null, within } = {}) {
      const project = projectAt(at);
      const config = JSON.parse(project.compose('config', '--format', 'json'));
      return untilUp(() => containersIn(project.compose('ps', '--all', '--format', 'json')), { config, reading: readingSite(config), since }, { within });
    },
    // Whether the site runs, whatever release it is of.
    runs: () => siteRuns(containersIn(current.compose('ps', '--all', '--format', 'json'))),
    // Whether the purge's program does.
    purges: () => purgesRun(containersIn(current.compose('ps', '--all', '--format', 'json'))),
    // How the web server stands once the site is stopped, for the update's mark, and why people may
    // have saved on the site since it stood as `web`, that, or null where nobody can have
    // (opened-since.js).
    webStopped: () => webStopped(asked),
    openedSince: (web) => openedSince({ ...asked, stopped: web, keptData: () => current.existing([current.project().volumes[WEB_DATA]].filter(Boolean)).length > 0 }),
    dataVersions: (at = core) => JSON.parse(projectAt(at).runService('backup', ['node', '/konzilo/bin/konzilo-data-versions.js']).trim().split('\n').at(-1)),
    answering: () => answering(checks(), { ca }),
    // The names of the site's hosts, each that an update may check.
    hosts: () => checks().map(({ name }) => name),
    untilAnswering: (names) => untilAnswering(checks(), names, { ca }),
    // A backup to each of the site's backup destinations, or to `to` alone, by the backup's own
    // program in its container, as `now` takes it, which lets go of no snapshot there, since one of
    // the same day may be what the site is to be brought back from: { destination, snapshot, said,
    // withoutRelease }, as backupTaken() gives it. Where the site names no destination, a whole
    // archive of the site, unlocked, in `updates` beside the site's folder, which only the account
    // reads, as a file only the account reads, noted as the update's own (update-archive.js):
    // { file, withoutRelease }, the last, where the export left out the release in use, why, else
    // null. `more`: whether another is to follow while this one is there, by a later call, which is
    // then made after this one, of what has changed since (ADR 0099).
    async backup(log, { to = null, more = false } = {}) {
      const before = kept;
      kept = null;
      if (archives) {
        const made = new Date();
        const own = ownArchive(folder, { site: current.project().site, made });
        log(`the site names no backup destination, so the backup is a whole archive of it, unlocked, in ${dirname(own)}, which only the account reads, and which goes once ${more ? 'the next one is made' : 'the update has passed'}`);
        const { file, withoutRelease = null, left = null } = await exportArchive({ folder, file: own, made, holds: ['site', 'release'], kind: 'whole', lock: null, ofUpdate: true, beyond: more || before ? { earlier: before?.left ?? null } : null, docker: current, log });
        chmodSync(file, 0o600);
        if (more) kept = { left };
        return { file, withoutRelease };
      }
      const waits = waitsToldTo(log);
      const now = ['node', '/konzilo/bin/konzilo-backup.js', 'now', '--keep'];
      if (more) {
        kept = { asked: twoBackups(current.startIn('backup', [...now, '--twice', ...(to === null ? [] : [String(to)])]), { heard: waits }) };
        try {
          return backupTaken(await kept.asked.answer(), to);
        } catch (error) {
          letGoOfKept();
          throw error;
        }
      }
      // One whose program has ended meanwhile, as where the backup's container was started anew, is
      // made whole, as any other.
      if (before && !before.asked.hasEnded()) {
        before.asked.ask(to);
        try {
          return backupTaken(await before.asked.answer(), to);
        } finally {
          before.asked.end();
        }
      }
      return backupTaken(await current.heard(waits, 'compose', 'exec', '-T', 'backup', ...now, ...(to === null ? [] : [String(to)])), to);
    },
    // Takes `backup` in again, over the data the project holds, by the release in use, marked until
    // it has finished (restore-mark.js), which takes the mark of any that broke before it away. A purge
    // that waits is kept, and made once the site is up.
    restore: (backup, log) => (backup.file
      ? markedWhile(folder, (changing) => importSite({ folder, file: backup.file, replace: true, keep: [PURGE_ASKED], docker: current, log, changing }), ['import', '--replace', backup.file])
      : markedWhile(folder, (changing) => restoreSite({ folder, destination: backup.destination, snapshot: backup.snapshot, replace: true, docker: current, log, changing, server: true }), ['restore', '--replace', '--destination', String(backup.destination), backup.snapshot])),
    // The mark of a restore on the server that has not finished, or null.
    restoreUnfinished: () => restoreUnfinished(folder),
    // The update begun on the server that has not finished, as markUpdate() marked it, or null.
    unfinishedUpdate: () => unfinishedUpdate(folder),
    // The file of its mark.
    updateMark: updateMarkOf(folder),
    // Marks an update begun, `state` what bringing the previous version back needs, beside the
    // site's folder, in a file only the account reads, written whole.
    markUpdate: (state) => {
      markUpdate(folder, state);
      // From here on the mark names the archive.
      if (state.backup?.file) strikeOwnArchive(folder, state.backup.file);
    },
    unmarkUpdate() {
      forgetUnfinishedUpdate(folder);
      this.keepNoLonger();
    },
    // Says to the backup's program that the update has ended, so that its next backup lets go of the
    // snapshots its level no longer keeps, as none does from the update's own backup on
    // (program.js). Where that program does not run, they stay until the next start or update says so.
    keepNoLonger() {
      if (archives) return;
      try {
        current.compose('exec', '-T', 'backup', 'node', '/konzilo/bin/konzilo-backup.js', 'let-go');
      } catch {
        // The backup's own log says at each backup that every snapshot stays.
      }
    },
    // Lets go of the images of releases that no site here needs any more (old-images.js).
    removeOldImages: (log) => removeOldImages({ store, docker: current, log }),
    // Lets go of the same images but those of the release in `at`, which an update is to pull, and
    // which one that was refused after it had pulled them left; and gives whether Docker holds all of
    // those already.
    makeRoomFor(at, log) {
      const own = new Set(imagesIn(this.composeFiles(at)).map(byDigest));
      removeOldImages({ store, docker: { ...current, images: () => current.images().filter((one) => !own.has(one)) }, log });
      try {
        const held = new Set(current.images());
        return [...own].every((one) => held.has(one));
      } catch {
        return false;
      }
    },
    // Lets go of `backup` where the update kept it, and of what it keeps for one after it: an archive
    // goes, and a snapshot stays at its destination, which its level lets go of in time.
    forget: (backup) => {
      letGoOfKept();
      if (!backup.file) return;
      rmSync(backup.file, { force: true });
      strikeOwnArchive(folder, backup.file);
    },
    // Whether an update has an archive there that no mark names, one that runs or one that was stopped.
    leavesArchive: () => namesArchives(folder),
    // Lets go of the archive an update left that was stopped before its mark named it, and says so.
    removeLeftArchive(log) {
      for (const file of removeLeftArchives(folder, { named: unfinishedUpdate(folder)?.backup?.file })) log(`removed ${file}, the archive of the site an update that was stopped had left, which held every secret of it`);
    },
  };
}

const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

// Lets go of the archive an update left that was stopped before its mark named it, on the server of
// `server`, which goes on where that fails.
export const letGoOfLeft = (server, log) => noteDown(() => server.removeLeftArchive(log), 'the archive of the site an update that was stopped left could not be removed, and holds every secret of the site', log);

// The major the site's files at `commit` name, as engines.konzilo in their package.json, by
// `server`'s Git, or a refusal that says why none is.
function majorAt(server, commit) {
  const at = `the site's files at ${commit.slice(0, 8)}`;
  let manifest;
  try {
    manifest = JSON.parse(server.git.show(commit, 'package.json'));
  } catch {
    throw new UpdateRefusal(`${at} hold no package.json that names the major of Konzilo they are made for, as engines.konzilo, ${MAJOR_FORM}, so nothing is updated`, { what: 'files' });
  }
  const named = manifest?.engines?.konzilo;
  if (named === undefined) throw new UpdateRefusal(`${at} name no major of Konzilo, as engines.konzilo in package.json, ${MAJOR_FORM}, so nothing is updated`, { what: 'files' });
  if (typeof named !== 'string' || !MAJOR.test(named)) throw new UpdateRefusal(`${at} name engines.konzilo ${JSON.stringify(named)}, which is no major, ${MAJOR_FORM}, so nothing is updated`, { what: 'files' });
  return named;
}

// Starts the site of `server`, as serverOf() gives it, once the signatures of the images of the
// release in use check: { release }. Where an update begun on the server did not finish, it
// finishes one that came up, and else brings the previous version back, which starts it, refusing
// where that would lose what was saved since, unless `replace` says that it may be lost.
export async function startSite(server, { log = () => {}, replace = false } = {}) {
  const unfinished = restoreLeft(server, server.unfinishedUpdate());
  if (unfinished) throw new UpdateRefusal(unfinishedSaid('the site is not started', unfinished));
  // Nothing of a trial's stands in the way of a start.
  noteDown(() => server.trial.clear(), 'what the trial of an update that was stopped left could not be removed, which the next konzilo update does', log);
  letGoOfLeft(server, log);
  const resumed = await claimedToFinish(server, log, async (freeing) => {
    const met = await resumeUpdate(server, { log, command: 'konzilo start', replace });
    if (met && !met.finished) await bringBack(server, met.state, { log, command: 'konzilo start', resetsFiles: met.resetsFiles, opening: met.opening, freeing, closing: (text) => log(text) });
    return met;
  });
  if (resumed) {
    const release = resumed.finished ? resumed.state.version : resumed.state.inUse;
    server.saidOfKey(server.coreOf(release)).forEach((line) => log(line));
    return { release };
  }
  const files = await checkImages(server, { log });
  log('starting the site, which waits until every container is up');
  try {
    server.up(server.core);
  } catch (error) {
    const failed = server.failing().map(({ said }) => said);
    const isNew = isNewHere(server.brought(), server.inUse());
    if (isNew) noteFailed(server, server.inUse(), log, { why: failed.join('; ') || lastWords(error) });
    throw new UpdateRefusal(`the site did not start: ${(failed.length > 0 ? failed : [lastWords(error)]).join('; ')}\n\n${await waysOn(server, { isNew })}`);
  }
  server.recordUp();
  // One killed before its mark, or refused as the site had been stopped, left its word to the backup,
  // and no update may come for months.
  server.keepNoLonger();
  server.saidOfKey(server.core).forEach((line) => log(line));
  return { release: releaseOf(files[0]) };
}

// The files the update takes, by `server` and what it was asked: { to, switching }, `to` their
// commit and `switching` whether they come from a repository named now, whatever the folder held,
// which is fetched beside the folder's own.
function filesToTake(server, { releaseOnly, major, repository, log }) {
  const { git } = server;
  const from = git.head();
  if (repository) {
    const known = git.hostKeys();
    // Each host key the fetch took at the first connection, to be checked, as the install line
    // shows the keys its clone took; where the fetch failed too, as the first does before the
    // repository lets the account's key in, since the next finds the host's known.
    const showTaken = () => {
      for (const taken of git.hostKeys().filter((one) => !known.includes(one))) log(`the site repository's server has the key ${taken}, the only key ${shownAccount(server.owner())} now trusts for it: check it against what its provider says`);
    };
    try {
      git.fetch(NAMED);
    } catch (error) {
      showTaken();
      const key = bySsh(repository) ? git.publicKey?.() : null;
      if (key) log(`the account reaches the repository by SSH with its own key, which the repository is to let in, as a read-only deploy key: ${key}`);
      throw new UpdateRefusal(`cannot fetch the site's files from the repository --repository names, so nothing is updated: ${lastWords(error)}`);
    }
    showTaken();
    const to = git.remoteHead(NAMED);
    log(`fetched the site's files, at ${to.slice(0, 8)}, from ${shownAddress(repository)}`);
    return { to, switching: true };
  }
  if (releaseOnly || major || git.remote() === null) return { to: from, switching: false };
  try {
    git.fetch();
  } catch (error) {
    throw new UpdateRefusal(`the site's files could not be fetched from their repository, so nothing is updated: ${lastWords(error)}`, { what: 'repository' });
  }
  const to = git.upstream();
  if (!to) throw new UpdateRefusal('the site\'s branch follows no branch of its repository, which an update takes its files from', { what: 'files' });
  if (to !== from && !git.contains(from, to)) throw new UpdateRefusal(`the site's folder is at ${from.slice(0, 8)}, which its repository's branch does not hold: the branch was rewritten, or the folder has commits of its own. Bring the folder to the branch by hand`, { what: 'files' });
  return { to, switching: false };
}

// The release to take of the major `named`, of `listed`, the address's releases, for a site that
// runs `inUse`, `older` and `none` what a refusal says where `named` is older than the major of
// `inUse`, and where it has no release: its version. `bound`: `minor` keeps it within the minor in
// use (pick.js), but where the files name a newer major, which has none.
function releaseFor({ named, listed, inUse, older, none, bound }) {
  const current = majorOf(inUse);
  if (compareMajors(named, current) < 0) throw new UpdateRefusal(`${older} older than ${current}, the major of Konzilo ${inUse}, which the site runs: a server never goes back to an older release, so nothing is updated, and the site runs as it was`, { what: 'files' });
  const version = releaseToTake({ releases: listed.map((one) => one.version), major: named, inUse, bound: named === current ? bound : null });
  if (version) return version;
  // The address no longer lists the release in use, or anything newer of its major.
  if (named === current) return inUse;
  throw new UpdateRefusal(none, { what: 'files' });
}

// Whether a newer major waits for the owner's command alone, on a site that runs the built-in
// templates and follows no repository, and so has no developer to name it in its files.
export const waitsForOwner = (server) => !server.ownTemplates() && server.git.remote() === null;

// Updates the site of `server`, as serverOf() gives it, as the header says, with `releaseOnly`,
// `major` or `repository` where the command was given one: { from, to, release, updated } where it
// is updated or already up to date; throws an UpdateRefusal, having changed nothing, or an
// UpdateFailure, once the previous version is back, or not, as where an update begun before did
// not finish, nor came up, which it brings back from, refusing where that would lose what was
// saved since, unless `replace` says that it may be lost. `bound`: `minor` keeps the release within
// the minor in use, as the update timer asks outside its night window (pick.js), or null.
//
// What one that ended by a fault of the server's own ends with says how the site stands (endOf()).
//
// Once a release has been taken, or has failed and the site runs as before, the images of the
// releases no longer needed go; not where it refused, since the release is then taken again, nor
// where `tidy` says that whoever asked lets go of them itself, as the update timer does once it has
// written its mail.
export async function updateSite(server, { tidy = true, ...options } = {}) {
  let ended = false;
  let passed = false;
  try {
    const done = await update(server, options);
    ended = done.updated;
    passed = done.updated;
    if (done.updated) server.saidOfKey(server.coreOf(done.release)).forEach((line) => options.log?.(line));
    return done;
  } catch (error) {
    ended = error instanceof TrialFailure || (error instanceof UpdateFailure && error.broughtBack);
    const end = await endOf(server, error);
    if (end.cause && end !== error) options.log?.(end.cause.stack);
    throw end;
  } finally {
    // What it said as its mark went is said here of one that was never marked, and of one that was
    // killed before then.
    if (server.server && !passed && server.unfinishedUpdate() === null) server.keepNoLonger();
    if (ended && tidy) server.removeOldImages(options.log ?? (() => {}));
  }
}

async function update(server, { log = () => {}, releaseOnly = false, major = null, repository = null, replace = false, bound = null } = {}) {
  if (!server.server) throw new UpdateRefusal('this folder holds no server.env: konzilo update runs on a server, in the site\'s folder');
  const unfinished = restoreLeft(server, server.unfinishedUpdate());
  if (unfinished) throw new UpdateRefusal(unfinishedSaid('nothing is updated', unfinished), { what: 'unfinished' });
  if (repository && holdsCredentials(repository)) throw new UpdateRefusal('the repository\'s address holds a password, or over HTTP or HTTPS a name, which Git would keep in the site\'s folder, where other accounts on the server read it, and which the update would show: give the address without it, and let the server in by a deploy key over SSH, or by a credential helper, so nothing is updated');
  try {
    server.trial.clear();
  } catch (error) {
    throw new UpdateRefusal(`what the trial of an update that was stopped left could not be removed, so nothing is updated: ${lastWords(error)}`, { what: 'trial' });
  }
  letGoOfLeft(server, log);
  const resumed = await claimedToFinish(server, log, async (freeing) => {
    const met = await resumeUpdate(server, { log, command: 'konzilo update', replace }).catch((error) => {
      if (error instanceof UpdateRefusal) error.what ??= 'unfinished';
      throw error;
    });
    if (!met || met.finished) return met;
    const { version, failed } = met.state;
    return bringBack(server, met.state, { log, command: 'konzilo update', resetsFiles: met.resetsFiles, opening: met.opening, freeing, closing: (text) => {
      throw new UpdateFailure(`${met.opening}. ${text}. ${failed ? `konzilo update tries Konzilo ${version} again, unless a newer release of its major is out by then` : `Run konzilo update again to take Konzilo ${version}`}`, { broughtBack: true });
    } });
  });
  if (resumed) {
    const { from, to, version } = resumed.state;
    log('konzilo update, run again, takes what has come out since');
    return { from, to, release: version, updated: true };
  }
  const changes = server.git.changes();
  if (changes.length > 0) throw new UpdateRefusal(`the site's folder has changes Git tracks and no commit holds, which an update would leave out or lose: ${changes.map((line) => line.slice(3)).join(', ')}. Commit them, or set them aside, and update again`, { what: 'files' });
  const { git } = server;
  const inUse = server.inUse();
  if (!inUse) throw new UpdateRefusal('the site runs no release yet: start it with konzilo start, which takes the newest release of the major its files name');
  if (major) {
    const remote = git.remote();
    if (remote !== null) throw new UpdateRefusal(`the site's files come from the repository ${shownAddress(remote)} and its developer, who names the major they are made for, as engines.konzilo in package.json: konzilo update takes it from there`);
    if (server.ownTemplates()) throw new UpdateRefusal(`the site has templates of its own, whose developer names the major they are made for: name ${major} as engines.konzilo in its package.json, commit it, and run konzilo update`);
  }

  const from = git.head();
  // A repository named now, beside the folder's own, which stays as it was until the update has
  // passed, and is let go where it does not go through.
  if (repository) git.name(repository);
  const putBack = () => {
    if (repository) git.unname();
  };
  let to;
  let switching;
  let version;
  let listed;
  let named;
  // Whether the update writes the major --major names into the site's files, which name another.
  let writing = false;
  try {
    ({ to, switching } = filesToTake(server, { releaseOnly, major, repository, log }));
    listed = await server.releases();
    const files = majorAt(server, to);
    if (major) {
      named = major;
      writing = files !== major;
      version = releaseFor({ named, listed, inUse, bound, older: `${major} is`, none: `the release address ${server.address} lists no release of ${major}, so nothing is updated` });
    } else {
      named = files;
      version = releaseFor({ named, listed, inUse, bound, older: `the site's files at ${to.slice(0, 8)} name ${named},`, none: `the release address ${server.address} lists no release of ${named}, which the site's files at ${to.slice(0, 8)} name as engines.konzilo in package.json, so nothing is updated` });
    }
  } catch (error) {
    putBack();
    throw error;
  }

  // A newer major than the one the files name waits: for the site's developer, or, on a site that
  // runs the built-in templates and has no repository, for its owner's command.
  const newest = releaseToTake({ releases: listed.map((one) => one.version), major: null, inUse: null });
  if (newest && compareMajors(majorOf(newest), named) > 0) {
    const builtIn = waitsForOwner(server) && !repository;
    log(`Konzilo ${newest}, of a newer major, ${majorOf(newest)}, is out: the site's files name ${named}, so it waits${builtIn ? `; take it, with its built-in templates, by: konzilo update --major ${majorOf(newest)}` : ' for the site\'s developer, who names it in them, as engines.konzilo in package.json'}`);
  }
  if (to === from && version === inUse && !writing) {
    if (repository) {
      git.follow();
      log(`the site's files come from ${shownAddress(repository)} from now on`);
    }
    log(`the site is up to date, at ${from.slice(0, 8)}, with Konzilo ${inUse}, the newest release of ${named}`);
    return { from, to, release: inUse, updated: false };
  }

  // An update takes a backup first, by the backup's program in its container, and brings back a site
  // that ran; nothing is fetched for one that does not.
  if (!server.runs()) {
    putBack();
    throw new UpdateRefusal('the site is not running, so nothing is updated, since an update takes a backup of it first: start it with konzilo start, and run konzilo update again', { what: 'down' });
  }

  // One known not to have come up here is the newest all the same, and an update a person's word.
  if (version !== inUse && server.failedReleases().includes(version)) log(`Konzilo ${version} failed on this site before: trying it again, as konzilo update asks`);

  const times = stepTimes();
  const { trial } = server;
  const previous = server.core;
  // The release, taken into the store, which its own files take little of; then the room for its
  // images and its trial, once the images no longer needed are gone, and before any is pulled; then
  // its images, their signatures checked first. None of it touches the site.
  let next = previous;
  try {
    if (version !== inUse) next = await times.of('release', () => server.take(listed.find((one) => one.version === version)));
    const cramped = await times.of('room', () => trial.room({ held: server.makeRoomFor(next, log), laid: writing || to !== from }));
    if (cramped) throw new UpdateRefusal(`${cramped.refused}, so nothing is updated`, { what: cramped.what });
    await times.of('release', async () => {
      await checkedImages(server, next, { log, what: `Konzilo ${version}, the newest release of ${named}, which ${writing ? `the site takes by --major ${major}` : `the site's files at ${to.slice(0, 8)} name`}` });
      log(`pulling the images of Konzilo ${version}`);
      try {
        await server.pull(next);
      } catch (error) {
        throw new UpdateRefusal(`the images of Konzilo ${version} could not be pulled, so nothing is updated: ${lastWords(error)}`, { what: isFull(error.message) ? 'room' : 'release' });
      }
    });
    if (writing) {
      try {
        to = git.writeMajor(major);
      } catch (error) {
        throw new UpdateRefusal(`the site's package.json could not name ${major}, so nothing is updated: ${lastWords(error)}`);
      }
    }
  } catch (error) {
    putBack();
    throw error;
  }

  // What is down already, such as the builder of a site no design of which has built yet, is not the
  // update's doing, wherever it ends.
  const before = { data: server.dataVersions(), hosts: await server.answering(), down: server.down() };
  // The hosts that did not answer before the update, such as where a name does not lead here yet,
  // which no check after it could tell from a failed start.
  const silent = server.hosts().filter((name) => !before.hosts.includes(name));
  if (before.hosts.length === 0) log('no host of the site answered over HTTPS before the update, such as where its names do not lead to this server yet, so none is checked after it: the update goes by the containers\' health checks alone');
  else if (silent.length > 0) log(`${LIST.format(silent)} did not answer over HTTPS before the update, so ${silent.length === 1 ? 'it is' : 'they are'} not checked after it`);

  const moved = to !== from;
  const tried = `Konzilo ${version}, at ${to.slice(0, 8)}`;
  // The last backup, and when it was begun, which nothing saved before then is lost by.
  let at = null;
  let backup = null;
  const takeBackup = (step, options) => times.of(step, async () => {
    log('taking a backup');
    const began = momentOf(new Date());
    backup = await server.backup(log, options);
    at = began;
    for (const words of backup.said ?? []) log(`the backup was not taken at ${words}`);
    log(`took ${shownBackup(backup)}`);
    // An archive's export has said so as it collected.
    if (backup.snapshot && backup.withoutRelease) log(`the snapshot leaves out the release in use: ${backup.withoutRelease}`);
  });
  const letGo = () => {
    putBack();
    if (backup) server.forget(backup);
  };

  // The trial beside the live site, which goes on as it is: which data the new version moves, by its
  // steps on a copy, then the new version's build of a copy of the site, and a backup taken while
  // that builds, which nothing is held for. Where the backup fails, the trial ends.
  let moves;
  let proven;
  try {
    ({ moves, proven } = await trial.whole(async () => {
      log(`trying ${tried}, beside the live site, which goes on as it is`);
      const moving = await times.of('data', () => trial.moves(next));
      let taking = null;
      let built;
      try {
        built = await times.of('trial', () => trial.build(next, {
          to: moved ? to : null,
          log,
          onCopied: () => {
            taking = takeBackup('backup', { more: moving.length > 0 });
            // Waited for below, wherever the trial ends.
            taking.catch(() => {});
            return taking;
          },
        }));
      } finally {
        await taking?.catch(() => {});
      }
      await taking;
      // No version starts without one, whatever the trial's program said.
      if (backup === null) await takeBackup('backup', { more: moving.length > 0 });
      for (const [name, ms] of Object.entries(built.times ?? {})) times.add(`trial: ${name}`, ms);
      log(built.skipped ? 'the live site holds no whole build, so there is none to hold the new version\'s against, and it goes on untried' : `${tried}, passed its trial: the site is none the worse for it`);
      if (built.made) {
        try {
          await times.of('hand-over', () => trial.handOver(next));
        } catch (error) {
          log(`the pages the trial built could not be handed to the live builder, whose first build makes them again: ${lastWords(error)}`);
        }
      }
      return { moves: moving, proven: built.proven };
    }, log));
  } catch (error) {
    letGo();
    if (!(error instanceof TrialFailure)) throw error;
    // The release in use is recorded with the files that failed with it alone, so that it is taken with
    // others.
    noteFailed(server, version, log, { files: to, by: 'trial', why: error.message });
    throw new TrialFailure(`${tried}, failed its trial beside the live site, which is as it was, Konzilo ${inUse} at ${from.slice(0, 8)}: ${error.message}`, { worse: error.worse });
  }

  // The new version is up once it has built the site, which a purge or a collection of the site's parts
  // that holds the builds keeps it from, so the update waits for them now, while the site is untouched,
  // and from here on none begins, until the new version's first build is made or the version before is
  // back.
  let claim;
  try {
    claim = await times.of('wait for the builds', () => trial.claim(log));
  } catch (error) {
    letGo();
    throw error;
  }

  // From here people's saves wait where the new version moves the site's data, until it has been
  // found to run or the previous version is back, since bringing that back then takes a backup in: one
  // more, taken now, made after the first of the little that has changed since, at the destination that
  // took that one, which is let go once this one is whole.
  let hold = null;
  let heldFrom = null;
  // Whether what people saved since the last backup is known to be nothing: held all the while.
  const heldAll = async () => hold !== null && !(await hold.broken());
  const letSave = async () => {
    const held = hold;
    hold = null;
    if (!held) return;
    await held.end();
    times.add('saves held', performance.now() - heldFrom);
  };
  try {
    try {
      if (moves.length > 0) {
        log(`the new version moves ${partsSaid(moves)} data forward, so what people save waits until the update is done`);
        heldFrom = performance.now();
        hold = await trial.holdSaves({ log });
        const first = backup;
        await takeBackup('second backup', { to: first.destination ?? null });
        server.forget(first);
        if (!(await heldAll())) throw new UpdateRefusal('what people save was not held all the while the site\'s data was to move, so nothing is updated', { what: 'trial' });
      }
    } catch (error) {
      letGo();
      throw error;
    }
    return await switchOver();
  } finally {
    await letSave();
    await claim.end();
    log(`the update's steps took, in seconds: ${times.said()}`);
  }

  // The switch from the previous version to the new one. From its beginning until it has passed, or
  // the previous version is back, the update is marked, so that one that is stopped is finished or
  // brought back at the next start or update.
  async function switchOver() {
    const asked = [...(releaseOnly ? ['--release-only'] : []), ...(major ? ['--major', major] : []), ...(repository ? ['--repository', repository] : [])];
    const state = { at, from, to, inUse, version, data: before.data, hosts: before.hosts, down: before.down, backup, moved, repository: Boolean(repository), asked, proven };
    try {
      // A person may stop the site by `konzilo compose stop`, which takes no hold of it, while the
      // trial runs, for minutes and by the update timer unseen.
      if (!server.runs()) throw new UpdateRefusal('the site was stopped while the new version was tried, so nothing is updated, and it stays stopped: start it with konzilo start, and run konzilo update again', { what: 'down' });
      server.markUpdate(state);
    } catch (error) {
      letGo();
      throw error;
    }
    try {
      if (moved) {
        log(writing ? `the site's package.json names ${major} in a commit of its own, ${to.slice(0, 8)}` : `taking the site's files at ${to.slice(0, 8)}`);
        if (switching) git.reset(to);
        else git.forward(to);
      }
    } catch (error) {
      git.reset(from);
      server.unmarkUpdate();
      letGo();
      throw new UpdateRefusal(`the site's files at ${to.slice(0, 8)} could not be taken, so the site runs as it was, Konzilo ${inUse} at ${from.slice(0, 8)}: ${lastWords(error)}`, { what: 'files' });
    }

    log(`starting ${tried}, which waits until every container is up`);
    let failed = [];
    await times.of('switch', async () => {
      try {
        server.up(next, { recreate: moved });
      } catch (error) {
        failed = server.failing(next).map(({ said }) => said);
        if (failed.length === 0) failed = [lastWords(error)];
      }
      if (failed.length === 0) failed = await untilAnswered(server, before.hosts, log);
      if (failed.length === 0) failed = await lostOf(server, next, proven, log);
    });
    if (failed.length === 0) {
      if (version !== inUse) server.record(version);
      if (repository) {
        git.follow();
        log(`the site's files come from ${shownAddress(repository)} from now on`);
      }
      server.unmarkUpdate();
      letGoOf(server, backup, log);
      log(`updated the site from Konzilo ${inUse}, at ${from.slice(0, 8)}, to ${tried}`);
      return { from, to, release: version, updated: true };
    }

    const opening = `${tried}, did not come up: ${failed.join('; ')}`;
    log(opening);
    // What people saved since the last backup is lost where the previous version cannot read the data
    // it lies in, so where they may have saved, that waits for a person's word, on what runs of the
    // new version, which the next command finishes the update on where it is up by then.
    const command = 'konzilo update';
    if (!replace && !(await heldAll()) && (hold !== null || hasMoved(server, state))) askedFirst(server, { ...state, unheld: true }, { opening, command, down: failed, left: 'The site is left as it stands' });
    log(`bringing Konzilo ${inUse}, at ${from.slice(0, 8)}, back`);
    noteFailed(server, version, log, { files: to, why: failed.join('; ') });
    state.failed = true;
    noteDown(() => server.markUpdate(state), `that Konzilo ${version} did not come up could not be marked, so where this is stopped, a later start asks whether it is up`, log);
    // Once the new version is stopped nobody can save, and the hold lies in a volume the backup's
    // taking in again makes anew.
    const held = async () => {
      const stood = await heldAll();
      await letSave();
      return stood;
    };
    return bringBack(server, { ...state, unheld: !replace }, { log, opening, command, next, held, freeing: claim.end, closing: (text) => {
      throw new UpdateFailure(`${opening}. ${text}`, { broughtBack: true });
    } });
  }
}
