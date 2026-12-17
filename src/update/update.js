// `konzilo start` and `konzilo update`, run on a server in the site's folder by the account that
// owns it (ADR 0002, ADR 0013). `start` checks the signatures of the core's images the site's pin
// names, and starts the site. `update` takes the site from the commit its folder is at to the one
// its repository's branch has moved to, which raised its pin: it checks the signatures of what the
// new pin names, takes a backup to each of the site's backup destinations (ADR 0099), or, where it
// names none, a whole archive of the site into the folder `updates` beside the site's, pulls the
// site repository and the images, starts the site, and waits until each host that answered before
// answers again. Where the new version does not come up, it stops it, brings the previous commit
// back, takes the backup in again where Forgejo or the service had already moved their data
// forward (choice.js), starts the previous images again, and says what failed, and where a step of
// that fails in turn, which, and the commands that finish it by hand. No timer runs it; the update
// flow does, or a person.

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { constants } from 'node:os';
import { dirname, join } from 'node:path';

import { dockerOf } from '../archive/compose-project.js';
import { exportSite } from '../archive/export.js';
import { importSite } from '../archive/import.js';
import { Refusal } from '../archive/refusal.js';
import { restoreSite } from '../archive/restore.js';
import { ARCHIVE_WITHOUT_RELEASE, BACKUP_REFUSED, BACKUP_SAYS } from '../backup/diagnostics.js';
import { NUMBERS } from '../backup/destinations.js';
import { restoreChoice } from './choice.js';
import { markedRestore, restoreUnfinished, unfinishedSaid } from './restore-mark.js';
import { answering, hostChecks, rootsWith, untilAnswering } from './hosts.js';
import { coreImagesIn, cosignImage, onLoopback, pinsFrom, verifyImages } from '../core-signatures.js';

// Where the install line puts the core's maintainers' public key (compose/konzilo-install.sh).
export const SIGNING_KEY = '/etc/konzilo/image-signing-key.pub';

// The Compose files of a release, in a site's folder, which name the core's images.
export const RELEASE_COMPOSE_FILES = Object.freeze(['vendor/konzilo/compose/compose.yaml', 'vendor/konzilo/compose/server.yaml']);

// The release the Compose file `text` is of, as its first line names it, or null.
export const releaseOf = (text) => /^# The Compose file of Konzilo (\S+)'s release/.exec(text)?.[1] ?? null;

// The core's images the release's Compose files `texts` name, each once.
export const imagesIn = (texts) => [...new Set(texts.filter((text) => text.trim()).flatMap((text) => coreImagesIn(text)))].sort();

// What `start` or `update` will not do, said in plain words; nothing is changed where it is thrown.
export class UpdateRefusal extends Refusal {}

// An update whose new version did not come up, after the previous one was brought back, or not.
export class UpdateFailure extends Refusal {}

// How long `up --wait` waits for every container, in seconds: a new release's first start installs
// the site's dependencies again.
const WAIT = 900;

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

// The account `uid` is: { uid, name }, `name` null where it has none.
function accountOf(uid) {
  const done = spawnSync('id', ['-nu', String(uid)], { encoding: 'utf8' });
  return { uid, name: done.status === 0 && done.stdout.trim() ? done.stdout.trim() : null };
}

// An account, as accountOf() gives it, said: by its name, or `the user <uid>`.
const shownAccount = ({ uid, name }) => name ?? `the user ${uid}`;

// An account as `sudo -u` takes it in a command to copy: by its name, or by sudo's own
// `#<uid>`, quoted, since a shell reads a word that starts with `#` as a comment.
const sudoAccount = ({ uid, name }) => name ?? `'#${uid}'`;

// Git in the site's folder `folder`.
export function gitOf(folder) {
  const run = (...args) => {
    const done = spawnSync('git', args, { cwd: folder, encoding: 'utf8' });
    if (done.error) throw done.error;
    if (done.status !== 0) throw new Error(`git ${args[0]} failed (${done.status}): ${done.stderr.trim()}`);
    return done.stdout;
  };
  return {
    changes: () => run('status', '--porcelain', '--untracked-files=no').split('\n').filter(Boolean),
    fetch: () => run('fetch', '--quiet'),
    head: () => run('rev-parse', 'HEAD').trim(),
    upstream: () => {
      const done = spawnSync('git', ['rev-parse', '--verify', '--quiet', '@{upstream}'], { cwd: folder, encoding: 'utf8' });
      return done.status === 0 ? done.stdout.trim() : null;
    },
    contains: (ancestor, commit) => spawnSync('git', ['merge-base', '--is-ancestor', ancestor, commit], { cwd: folder }).status === 0,
    show: (commit, path) => run('show', `${commit}:${path}`),
    forward: (commit) => run('merge', '--ff-only', '--quiet', commit),
    back: (commit) => run('reset', '--hard', '--quiet', commit),
  };
}

// The backup `now` took, from what `docker compose exec backup … now` gave, `done` as spawnSync()
// gives it: { destination, snapshot, said, withoutRelease }, of the first destination that took it,
// `said` how each that did not stands, and `withoutRelease` why its archive left out the release in
// use, as `now` says it on its standard error, else null. `now` writes how each destination stands
// as JSON alone on its standard output, and ends with 0 where every destination took the backup, 1
// where one did not, 3 where it refused, saying why on its standard error after `konzilo-backup:
// refused: `, and 128 and the signal's number where a signal stopped it (bin/konzilo-backup.js).
// Throws an UpdateRefusal where no destination took it.
export function backupTaken(done) {
  const lines = String(done.stderr ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  const refused = lines.findLast((line) => line.startsWith(BACKUP_REFUSED));
  if (done.status === 3 && refused) throw new UpdateRefusal(`the backup was refused, so nothing is updated: ${refused.slice(BACKUP_REFUSED.length)}`);
  const signal = done.signal ?? (done.status > 128 ? Object.entries(constants.signals).find(([, number]) => number === done.status - 128)?.[0] ?? `the signal ${done.status - 128}` : null);
  if (signal) throw new UpdateRefusal(`the backup was stopped by ${signal}, so nothing is updated`);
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
    throw new UpdateRefusal(`the backup could not be taken, so nothing is updated: ${said}`);
  }
  const took = state.destinations.filter(({ failing, last }) => !failing && last?.snapshot);
  const said = state.destinations.filter((one) => !took.includes(one)).map(({ number, destination, failing }) => `destination ${number}, ${destination}, ${failing?.message ?? 'took no snapshot'}`);
  if (took.length === 0) throw new UpdateRefusal(`no backup destination took the backup, so nothing is updated: ${said.join('; ')}`);
  const withoutRelease = lines.findLast((line) => line.startsWith(`${BACKUP_SAYS}${ARCHIVE_WITHOUT_RELEASE}`))?.slice(`${BACKUP_SAYS}${ARCHIVE_WITHOUT_RELEASE}`.length) ?? null;
  return { destination: took[0].number, snapshot: took[0].last.snapshot, said, withoutRelease };
}

// The services of the project that did not come up, as `docker compose ps` lists them, each with
// the last line its log says: [{ service, said }].
function failingOf(docker) {
  let listed = [];
  try {
    listed = docker.compose('ps', '--all', '--format', 'json').split('\n').filter(Boolean).flatMap((line) => [JSON.parse(line)].flat());
  } catch {
    return [];
  }
  return listed.filter(({ State, ExitCode, Health }) => (State === 'exited' && ExitCode !== 0) || State === 'restarting' || Health === 'unhealthy' || State === 'dead').map(({ Service, State, ExitCode, Health }) => {
    let last = '';
    try {
      last = docker.compose('logs', '--no-color', '--no-log-prefix', '--tail', '20', Service).trim().split('\n').filter(Boolean).at(-1) ?? '';
    } catch {
      // No log to say.
    }
    const how = Health === 'unhealthy' ? 'is unhealthy' : State === 'exited' ? `stopped with status ${ExitCode}` : `is ${State}`;
    return { service: Service, said: `${Service} ${how}${last ? `: ${last}` : ''}` };
  });
}

// What a server's site is, from its folder `folder`, to `start` and `update`, each step a seam a
// test may stand in for, `exportArchive` what writes an archive, as exportSite().
export function serverOf({ folder, key = SIGNING_KEY, docker = dockerOf({ folder }), git = gitOf(folder), exportArchive = exportSite }) {
  const settings = serverSettings(folder, docker);
  const roots = settings?.KONZILO_CERTIFICATE_ROOTS_FILE && existsSync(settings.KONZILO_CERTIFICATE_ROOTS_FILE) ? readFileSync(settings.KONZILO_CERTIFICATE_ROOTS_FILE, 'utf8') : null;
  const ca = rootsWith(roots);
  const checks = () => hostChecks(JSON.parse(docker.compose('config', '--format', 'json')));
  return {
    folder,
    git,
    docker,
    server: settings !== null,
    owned: () => statSync(folder).uid === process.getuid?.(),
    // The account that owns the site's folder: { uid, name }.
    owner: () => accountOf(statSync(folder).uid),
    // The release's Compose files at `commit`, or as the folder holds them where none is given.
    composeFiles: (commit) => RELEASE_COMPOSE_FILES.map((path) => {
      if (commit) return git.show(commit, path);
      return existsSync(join(folder, path)) ? readFileSync(join(folder, path), 'utf8') : '';
    }),
    // Checks the signatures of `references` and the lists of their contents against the key, by the
    // cosign the folder's pin names (src/core-signatures.js), in the server's own network where the
    // registry is on its loopback.
    async verify(references) {
      if (!existsSync(key)) throw new UpdateRefusal(`there is no public key at ${key} to check the images' signatures against: give --key <file>, the core's maintainers' public key, as compose/image-signing-key.pub holds it`);
      const pins = spawnSync('sh', [join(folder, 'vendor/konzilo/scripts/versions')], { cwd: folder, encoding: 'utf8' });
      if (pins.status !== 0) throw new UpdateRefusal(`the pins of the release the site pins cannot be read: ${(pins.stderr || pins.error?.message || '').trim()}`);
      const cosign = cosignImage(pinsFrom(pins.stdout));
      try {
        await verifyImages({ references, key, cosign, network: references.every(onLoopback) ? 'host' : undefined });
      } catch (error) {
        throw new UpdateRefusal(`the images' signatures or the lists of their contents do not check against the key ${key}, so nothing is started: ${error.message}`);
      }
    },
    up: () => docker.compose('up', '--wait', '--wait-timeout', String(WAIT), '--remove-orphans', '--quiet-pull'),
    pull: () => docker.compose('pull', '--quiet'),
    stop: () => docker.compose('stop'),
    failing: () => failingOf(docker),
    dataVersions: () => JSON.parse(docker.runService('backup', ['node', '/konzilo/bin/konzilo-data-versions.js']).trim().split('\n').at(-1)),
    answering: () => answering(checks(), { ca }),
    // The names of the site's hosts, each that an update may check.
    hosts: () => checks().map(({ name }) => name),
    untilAnswering: (names) => untilAnswering(checks(), names, { ca }),
    // A backup to each of the site's backup destinations, by the backup's own program in its
    // container, as `now` takes it: { destination, snapshot, said, withoutRelease }, as
    // backupTaken() gives it. Where the site names no destination, a whole archive of the site,
    // unlocked, in `updates` beside the site's folder, a folder only the account reads, mode 700
    // whatever it was, as a file only the account reads: { file, withoutRelease }, the last, where
    // the export left out the release in use, why, else null.
    async backup(log) {
      if (!NUMBERS.some((number) => settings?.[`KONZILO_BACKUP_${number}`])) {
        const updates = join(dirname(folder), 'updates');
        mkdirSync(updates, { recursive: true, mode: 0o700 });
        chmodSync(updates, 0o700);
        log(`the site names no backup destination, so the backup is a whole archive of it, unlocked, in ${updates}, which only the account reads, and which goes once the update has passed`);
        const { file, withoutRelease = null } = await exportArchive({ folder, file: `${updates}/`, holds: ['site', 'release'], kind: 'whole', lock: null, docker, log });
        chmodSync(file, 0o600);
        return { file, withoutRelease };
      }
      return backupTaken(docker.composeDone('exec', '-T', 'backup', 'node', '/konzilo/bin/konzilo-backup.js', 'now'));
    },
    // Takes `backup` in again, over the data the project holds, a snapshot's restore marked until it
    // has finished (restore-mark.js).
    restore: (backup, log) => (backup.file
      ? importSite({ folder, file: backup.file, replace: true, docker, log })
      : markedRestore(folder, (changing) => restoreSite({ folder, destination: backup.destination, snapshot: backup.snapshot, replace: true, docker, log, changing }))),
    // The mark of a restore on the server that has not finished, or null.
    restoreUnfinished: () => restoreUnfinished(folder),
    // Lets go of `backup` where the update kept it: an archive goes, and a snapshot stays at its
    // destination, which its level lets go of in time.
    forget: (backup) => {
      if (backup.file) rmSync(backup.file, { force: true });
    },
  };
}

const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

// The backup `backup` is, said.
const shownBackup = (backup) => (backup.file ? `the archive ${backup.file}` : `the snapshot ${backup.snapshot.slice(0, 8)} of backup destination ${backup.destination}`);

// The last line of what a failed command said, without the words that name the command.
const lastWords = (error) => error.message.trim().split('\n').at(-1).replace(/^(docker|git) \S+ failed \(\d+\): /, '');

// The release the commit's Compose files are of, for what is said.
const named = (files) => (releaseOf(files[0]) ? `Konzilo ${releaseOf(files[0])}` : 'the core');

// Checks the signatures of the core's images the pin of the site of `server`, as serverOf() gives
// it, names, and the lists of their contents, before any of them runs: the Compose files of the
// release it pins.
export async function checkImages(server, { log = () => {} } = {}) {
  const files = server.composeFiles();
  const references = imagesIn(files);
  if (references.length === 0) throw new UpdateRefusal('the site pins no release of the core whose images a server pulls, in vendor/konzilo/ (site-template/README.md, A site that pins a release)');
  log(`checking the signatures of the ${references.length} images of ${named(files)}`);
  await server.verify(references);
  return files;
}

// Starts the site of `server`, as serverOf() gives it, once the signatures of the core's images its
// pin names check: { release }.
export async function startSite(server, { log = () => {} } = {}) {
  const unfinished = server.restoreUnfinished();
  if (unfinished) throw new UpdateRefusal(unfinishedSaid('the site is not started', unfinished));
  const files = await checkImages(server, { log });
  log('starting the site, which waits until every container is up');
  try {
    server.up();
  } catch (error) {
    const failed = server.failing().map(({ said }) => said);
    throw new UpdateRefusal(`the site did not start: ${(failed.length > 0 ? failed : [lastWords(error)]).join('; ')}`);
  }
  return { release: releaseOf(files[0]) };
}

// Updates the site of `server`, as serverOf() gives it: { from, to, updated } where it is updated or
// already up to date; throws an UpdateRefusal, having changed nothing, or an UpdateFailure, once the
// previous version is back, or not.
export async function updateSite(server, { log = () => {} } = {}) {
  if (!server.server) throw new UpdateRefusal('this folder holds no server.env: konzilo update runs on a server, in the site\'s folder');
  if (!server.owned()) throw new UpdateRefusal(`run it as the account that owns the site's folder, ${shownAccount(server.owner())}, such as: sudo -u ${sudoAccount(server.owner())} -i sh -c 'cd site && konzilo update'`);
  const unfinished = server.restoreUnfinished();
  if (unfinished) throw new UpdateRefusal(unfinishedSaid('nothing is updated', unfinished));
  const changes = server.git.changes();
  if (changes.length > 0) throw new UpdateRefusal(`the site's folder has changes Git tracks and no commit holds, which an update would leave out or lose: ${changes.map((line) => line.slice(3)).join(', ')}. Commit them to the site repository, or set them aside, and update again`);
  server.git.fetch();
  const from = server.git.head();
  const to = server.git.upstream();
  if (!to) throw new UpdateRefusal('the site\'s branch follows no branch of its repository, which an update pulls');
  const previous = server.composeFiles();
  if (from === to) {
    log(`the site is up to date, at ${from.slice(0, 8)}, ${named(previous)}`);
    return { from, to, updated: false };
  }
  if (!server.git.contains(from, to)) throw new UpdateRefusal(`the site's folder is at ${from.slice(0, 8)}, which its repository's branch does not hold: the branch was rewritten, or the folder has commits of its own. Bring the folder to the branch by hand`);
  const files = server.composeFiles(to);
  const references = imagesIn(files);
  if (references.length === 0) throw new UpdateRefusal(`the site at ${to.slice(0, 8)} pins no release of the core whose images a server pulls, in vendor/konzilo/`);
  log(`checking the signatures of the ${references.length} images of ${named(files)}, which ${to.slice(0, 8)} pins`);
  await server.verify(references);

  const before = { data: server.dataVersions(), hosts: await server.answering() };
  // The hosts that did not answer before the update, such as where a name does not lead here yet,
  // which no check after it could tell from a failed start.
  const silent = server.hosts().filter((name) => !before.hosts.includes(name));
  if (before.hosts.length === 0) log('no host of the site answered over HTTPS before the update, such as where its names do not lead to this server yet, so none is checked after it: the update goes by the containers\' health checks alone');
  else if (silent.length > 0) log(`${LIST.format(silent)} did not answer over HTTPS before the update, so ${silent.length === 1 ? 'it is' : 'they are'} not checked after it`);
  log('taking a backup first');
  const backup = await server.backup(log);
  for (const words of backup.said ?? []) log(`the backup was not taken at ${words}`);
  log(`took ${shownBackup(backup)}`);
  // An archive's export has said so as it collected.
  if (backup.snapshot && backup.withoutRelease) log(`the snapshot leaves out the release in use: ${backup.withoutRelease}`);
  log(`pulling ${to.slice(0, 8)} and the images it names`);
  server.git.forward(to);
  try {
    server.pull();
  } catch (error) {
    server.git.back(from);
    server.forget(backup);
    throw new UpdateRefusal(`the images of ${named(files)} could not be pulled, so the site runs as it was, at ${from.slice(0, 8)}: ${lastWords(error)}`);
  }

  log(`starting ${named(files)}, which waits until every container is up`);
  let failed = [];
  try {
    server.up();
  } catch (error) {
    failed = server.failing().map(({ said }) => said);
    if (failed.length === 0) failed = [lastWords(error)];
  }
  if (failed.length === 0) failed = await server.untilAnswering(before.hosts);
  if (failed.length === 0) {
    server.forget(backup);
    log(`updated the site from ${named(previous)}, at ${from.slice(0, 8)}, to ${named(files)}, at ${to.slice(0, 8)}`);
    return { from, to, updated: true };
  }

  log(`${named(files)} did not come up: ${failed.join('; ')}`);
  log(`bringing ${named(previous)}, at ${from.slice(0, 8)}, back`);
  // Each step of bringing it back, which where it fails says so, and the commands, from its own on,
  // that finish it by hand; the backup taken in again where it is not known whether the data moved.
  const byHand = {
    stop: 'docker compose stop',
    back: `git reset --hard ${from}`,
    restore: backup.file ? `konzilo import --replace ${backup.file}` : `konzilo restore --replace --destination ${backup.destination} ${backup.snapshot}`,
    up: 'konzilo start',
  };
  const finishBy = (steps) => `Finish it by hand, as ${shownAccount(server.owner())} in the site's folder: ${steps.map((step) => byHand[step]).join(', then ')}`;
  const stepBack = async (doing, run, left) => {
    try {
      return await run();
    } catch (error) {
      throw new UpdateFailure(`the update to ${named(files)}, at ${to.slice(0, 8)}, did not come up: ${failed.join('; ')}; and bringing ${named(previous)}, at ${from.slice(0, 8)}, back failed as it ${doing}: ${lastWords(error)}. ${finishBy(left)}`);
    }
  };
  await stepBack('stopped the new version', () => server.stop(), ['stop', 'back', 'restore', 'up']);
  await stepBack('brought the previous commit back', () => server.git.back(from), ['back', 'restore', 'up']);
  const after = await stepBack('read how far forward Forgejo\'s and the service\'s data had moved', () => server.dataVersions(), ['restore', 'up']);
  const choice = restoreChoice({ before: before.data, after });
  const parts = choice.moved.map((part) => (part === 'forgejo' ? 'Forgejo\'s' : 'the service\'s')).join(' and ');
  if (choice.restore) {
    log(`taking the backup in again, ${shownBackup(backup)}, since ${parts} data had moved forward, which ${named(previous)} cannot read`);
    await stepBack('took the backup in again', () => server.restore(backup, log), ['restore', 'up']);
  }
  try {
    server.up();
  } catch (error) {
    const still = server.failing().map(({ said }) => said);
    throw new UpdateFailure(`the update to ${named(files)} did not come up, ${failed.join('; ')}, and ${named(previous)} did not come up again either: ${(still.length > 0 ? still : [lastWords(error)]).join('; ')}. The backup taken before the update is ${shownBackup(backup)}. Once that is put right, start it by hand, as ${shownAccount(server.owner())} in the site's folder: ${byHand.up}`);
  }
  throw new UpdateFailure(`the update to ${named(files)}, at ${to.slice(0, 8)}, did not come up: ${failed.join('; ')}. ${named(previous)}, at ${from.slice(0, 8)}, runs again${choice.restore ? `, with the site as the backup taken before the update held it, since ${parts} data had moved forward${backup.withoutRelease ? ', but with no release in use, which the backup left out, so that the site answers only once a build has made one' : ''}` : ', with its data as it was, which had not moved forward'}; the backup taken before the update is ${shownBackup(backup)}`);
}
