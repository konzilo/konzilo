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
//   3. it fetches that release into the release store, each file checked against its signature,
//      checks the signatures of its images, takes a backup to each of the site's backup
//      destinations (ADR 0099), or, where it names none, a whole archive of the site into the folder
//      `updates` beside the site's, takes the files, pulls the images, starts the site with the
//      programs that read the site's files started again where they moved, and waits until each
//      host that answered before answers again;
//   4. where the new version does not come up, it stops it, brings the previous commit, the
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
// tries again. A person runs it; its exit status says how it ended, as its help says.

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { constants, homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { dockerOf } from '../archive/compose-project.js';
import { exportSite } from '../archive/export.js';
import { importSite } from '../archive/import.js';
import { Refusal } from '../archive/refusal.js';
import { restoreSite } from '../archive/restore.js';
import { UPDATE_REMOTE } from '../archive/site-repository.js';
import { ARCHIVE_WITHOUT_RELEASE, BACKUP_REFUSED, BACKUP_SAYS } from '../backup/diagnostics.js';
import { NUMBERS } from '../backup/destinations.js';
import { holdsOwnTemplates } from '../built-in-templates.js';
import { momentOf } from '../format/moment.js';
import { AddressSilence, listedReleases, RELEASE_ADDRESS } from '../launcher/address.js';
import { SERVER_KEY } from '../launcher/main.js';
import { compareMajors, compareVersions, MAJOR_FORM, majorOf, releaseToTake } from '../launcher/pick.js';
import { LauncherRefusal, MAJOR } from '../launcher/site.js';
import { SignatureRefusal } from '../launcher/signatures.js';
import { coreOf as storedCore, failedReleases, FetchFailure, fetchRelease, holdRelease, recordFailed, recordUp, recordUse, siteRecord, stored, storeOf, updateMarkOf } from '../launcher/store.js';
import { restoreChoice } from './choice.js';
import { markedRestore, restoreUnfinished, unfinishedSaid } from './restore-mark.js';
import { answering, hostChecks, rootsWith, untilAnswering } from './hosts.js';
import { shellWord } from './shell-word.js';
import { ownerOf, shownAccount } from './site-account.js';
import { containersIn, untilUp } from './up.js';
import { forgetUnfinishedUpdate, markUpdate, unfinishedUpdate } from './update-mark.js';
import { coreImagesIn, cosignImage, onLoopback, pinsFrom, verifyImages } from '../core-signatures.js';

// The release's Compose files, in the folder of the release's own, which name the core's images.
export const RELEASE_COMPOSE_FILES = Object.freeze(['compose/compose.yaml', 'compose/server.yaml']);

// The release the Compose file `text` is of, as its first line names it, or null.
export const releaseOf = (text) => /^# The Compose file of Konzilo (\S+)'s release/.exec(text)?.[1] ?? null;

// The core's images the release's Compose files `texts` name, each once.
export const imagesIn = (texts) => [...new Set(texts.filter((text) => text.trim()).flatMap((text) => coreImagesIn(text)))].sort();

// What `start` or `update` will not do, said in plain words; nothing is changed where it is thrown.
export class UpdateRefusal extends Refusal {}

// An update whose new version did not come up, or that was stopped before it had passed, after the
// previous one was brought back, `broughtBack`, or not.
export class UpdateFailure extends Refusal {
  constructor(message, { broughtBack }) {
    super(message);
    this.broughtBack = broughtBack;
  }
}

// How long `up --wait` waits for every container, in seconds: a new release's first start installs
// the site's dependencies again.
const WAIT = 900;

// Whether the update `state`, as markUpdate() marked it, had passed before it stopped, on a site
// that runs the release `inUse`: the release it took is the one in use.
const hadPassed = (state, inUse) => inUse === state.version && state.version !== state.inUse;

// Ends the update begun on the server in the site's folder `folder` that has not finished, where
// there is one, as an import or a restore by the release `running` has made the site anew after it:
// puts the previous files back, where the folder is still at the update's and it had not passed,
// since they were made for the version it was to start, or, where they were changed by hand, says
// so and how a person does; lets the repository it named go; has
// `failed(version)` record the release it took as one that did not come up on the site; and takes its
// mark away.
export function endUnfinishedUpdate(folder, { running, log = () => {}, failed = () => {}, git = gitOf(folder) }) {
  const state = unfinishedUpdate(folder);
  if (!state) return;
  if (hadPassed(state, running)) {
    if (state.repository) git.follow();
  } else {
    if (state.moved && state.to !== state.from && git.head() === state.to) {
      const changes = git.changes().map((line) => line.slice(3));
      if (changes.length === 0) {
        git.reset(state.from);
        log(`brought the site's files back to ${state.from.slice(0, 8)}, as they were before the update to Konzilo ${state.version}, which did not finish`);
      } else {
        log([
          `the site's files stay as the update to Konzilo ${state.version}, which did not finish, left them, at ${state.to.slice(0, 8)}, since these were changed by hand: ${changes.join(', ')}. The site runs Konzilo ${running}. To go back to the files it ran before the update, with those changes kept aside, run:`,
          '  git stash',
          `  git reset --hard ${state.from}`,
          '  konzilo start',
          'The changes come back by git stash pop',
        ].join('\n'));
      }
    }
    if (state.repository) git.unname();
    if (![state.inUse, running].includes(state.version)) failed(state.version);
  }
  forgetUnfinishedUpdate(folder);
}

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

// Whether the repository `address` is reached by SSH, as Git reads one: neither a URL of another
// scheme nor a folder, as the install line reads it too (compose/konzilo-install.sh).
export const bySsh = (address) => !/^(?:https?|file|git):\/\//.test(address) && !address.startsWith('/');

// Whether the repository `address` holds a password, or over HTTP or HTTPS a name, which Git would
// keep in the folder's settings, which other accounts on a server read, and an update would show;
// a name alone over SSH, such as git@, is how a repository is reached by SSH.
export const holdsCredentials = (address) => {
  const userinfo = /^[a-z][a-z0-9+.-]*:\/\/([^/@]*)@/i.exec(address)?.[1];
  return userinfo !== undefined && (userinfo.includes(':') || /^https?:/i.test(address));
};

// The address `address` as an update shows it: a password in it, set by hand, left out, and over
// HTTP or HTTPS the name too, which may be a token.
const shownAddress = (address) => address.replace(/^(https?:\/\/)[^/]*@/i, '$1').replace(/^([a-z][a-z0-9+.-]*:\/\/[^/:@]*):[^/]*@/i, '$1@');

// The remote a repository named by --repository is fetched as, beside the folder's own, until the
// update has passed.
const NAMED = UPDATE_REMOTE;

// Git in the site's folder `folder`, as the account `home` is the home of, whose SSH key reaches a
// repository named by SSH.
export function gitOf(folder, { home = homedir() } = {}) {
  const runWith = (options, ...args) => {
    const done = spawnSync('git', args, { cwd: folder, encoding: 'utf8', ...options });
    if (done.error) throw done.error;
    if (done.status !== 0) throw new Error(`git ${args[0]} failed (${done.status}): ${done.stderr.trim()}`);
    return done.stdout;
  };
  const run = (...args) => runWith({}, ...args);
  const quiet = (...args) => spawnSync('git', args, { cwd: folder, encoding: 'utf8' });
  const branch = () => run('symbolic-ref', '--short', 'HEAD').trim();
  return {
    changes: () => run('status', '--porcelain', '--untracked-files=no').split('\n').filter(Boolean),
    // The address of the repository the site's files come from, `origin`, or null.
    remote: () => {
      const done = quiet('remote', 'get-url', 'origin');
      return done.status === 0 ? done.stdout.trim() : null;
    },
    // Names `address` as the repository an update takes the site's files from, beside the folder's
    // own, which stays as it was until follow() or unname(); one an update that was stopped left is
    // named again.
    name: (address) => {
      quiet('remote', 'remove', NAMED);
      run('remote', 'add', NAMED, address);
      // By SSH, the host's key taken at the first connection, as the install line takes it.
      if (bySsh(address) && quiet('config', 'core.sshCommand').status !== 0) run('config', 'core.sshCommand', 'ssh -o StrictHostKeyChecking=accept-new');
    },
    // Makes the repository named the one the site's files come from, in place of the folder's own,
    // its branch the one the folder's follows; nothing where none is named.
    follow: () => {
      if (quiet('remote', 'get-url', NAMED).status !== 0) return;
      quiet('remote', 'remove', 'origin');
      run('remote', 'rename', NAMED, 'origin');
      run('branch', `--set-upstream-to=${run('symbolic-ref', '--short', 'refs/remotes/origin/HEAD').trim()}`);
    },
    // Lets the repository named go, and what was fetched of it, the folder's own as it was.
    unname: () => {
      quiet('remote', 'remove', NAMED);
    },
    // The fingerprints of the host keys the account trusts, each as `<fingerprint> (<type>)`.
    hostKeys: () => {
      const known = join(home, '.ssh', 'known_hosts');
      if (!existsSync(known)) return [];
      const done = spawnSync('ssh-keygen', ['-l', '-f', known], { encoding: 'utf8' });
      return done.status === 0 ? done.stdout.split('\n').filter(Boolean).map((line) => line.split(/\s+/)).map((words) => `${words[1]} ${words.at(-1)}`) : [];
    },
    fetch: (remote = 'origin') => run('fetch', '--quiet', '--prune', remote),
    head: () => run('rev-parse', 'HEAD').trim(),
    upstream: () => {
      const done = quiet('rev-parse', '--verify', '--quiet', '@{upstream}');
      return done.status === 0 ? done.stdout.trim() : null;
    },
    // The commit of the branch the own HEAD of the repository `remote` names.
    remoteHead: (remote = 'origin') => {
      run('remote', 'set-head', remote, '--auto');
      return run('rev-parse', run('symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`).trim()).trim();
    },
    contains: (ancestor, commit) => quiet('merge-base', '--is-ancestor', ancestor, commit).status === 0,
    show: (commit, path) => run('show', `${commit}:${path}`),
    forward: (commit) => run('merge', '--ff-only', '--quiet', commit),
    // Brings the folder, its branch and its files, to `commit`, whatever history it is of.
    reset: (commit) => run('reset', '--hard', '--quiet', commit),
    // Makes a commit on the folder's own that names `major` as engines.konzilo in the site's
    // package.json, and gives it, the folder's branch and files as they were until it is taken, so
    // that an update marks it as its own before it is there.
    writeMajor: (major) => {
      const manifest = JSON.parse(run('show', 'HEAD:package.json'));
      manifest.engines = { ...manifest.engines, konzilo: major };
      const written = runWith({ input: `${JSON.stringify(manifest, null, 2)}\n` }, 'hash-object', '-w', '--stdin').trim();
      // The files' tree with that one in it, by an index of its own.
      const work = mkdtempSync(join(tmpdir(), 'konzilo-update-index-'));
      let tree;
      try {
        const env = { ...process.env, GIT_INDEX_FILE: join(work, 'index') };
        runWith({ env }, 'read-tree', 'HEAD');
        runWith({ env }, 'update-index', '--cacheinfo', `100644,${written},package.json`);
        tree = runWith({ env }, 'write-tree').trim();
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
      // By the account's own name in Git, where it has one.
      const own = (key) => quiet('config', key).stdout?.trim();
      const who = [['user.name', 'konzilo update'], ['user.email', 'update@konzilo.invalid']].flatMap(([key, value]) => (own(key) ? [] : ['-c', `${key}=${value}`]));
      return run(...who, 'commit-tree', '-p', 'HEAD', '-m', `Name Konzilo ${major}, the major the site runs, by konzilo update --major`, tree).trim();
    },
    // The public half of the account's SSH key, made where there is none, for a repository named by SSH.
    publicKey: () => {
      const key = join(home, '.ssh', 'id_ed25519');
      if (!existsSync(key)) {
        mkdirSync(dirname(key), { recursive: true, mode: 0o700 });
        const made = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key], { encoding: 'utf8' });
        if (made.status !== 0) return null;
      }
      return readFileSync(`${key}.pub`, 'utf8').trim();
    },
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
    listed = containersIn(docker.compose('ps', '--all', '--format', 'json'));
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
  const checks = () => hostChecks(JSON.parse(current.compose('config', '--format', 'json')));
  const keyText = () => {
    if (!existsSync(key)) throw new UpdateRefusal(`there is no public key at ${key} to check the release's signatures against: give --key <file>, the core's maintainers' public key, as compose/image-signing-key.pub holds it`);
    return readFileSync(key, 'utf8');
  };
  return {
    folder,
    git,
    docker: current,
    server: settings !== null,
    address,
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
        if (error instanceof AddressSilence) throw new UpdateRefusal(`${error.message}, so nothing is updated`);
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
        if (error instanceof FetchFailure || error instanceof SignatureRefusal || error instanceof LauncherRefusal) throw new UpdateRefusal(`${error.message}, so nothing is updated`);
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
        throw new UpdateRefusal(`the images' signatures or the lists of their contents do not check against the key ${key}, so nothing is started: ${error.message}`);
      }
    },
    // Records `version` as the release the site runs, the one before it kept beside it.
    record: (version) => recordUse(store, folder, version),
    // Records that `version` did not come up on the site, and the releases that did not.
    recordFailed: (version) => recordFailed(store, folder, version),
    failedReleases: () => failedReleases(store, folder),
    // What brought the site back since it last came up, an import or a restore: { by, core, untried,
    // before }, as the store's siteRecord() has each, `untried` whether the release in use has yet
    // to come up on it; or null.
    brought: () => {
      const { brought, untried = false, before = null } = siteRecord(store, folder) ?? {};
      return brought ? { ...brought, untried, before } : null;
    },
    // Records that the release in use has come up on the site.
    recordUp: () => recordUp(store, folder),
    // Starts the release in `at`, and starts again, where `recreate` asks, each program that reads
    // the site's files, which it reads as it starts.
    up(at, { recreate = false } = {}) {
      const project = projectAt(at);
      project.compose('up', '--wait', '--wait-timeout', String(WAIT), '--remove-orphans', '--quiet-pull');
      const reading = recreate ? readingSite(JSON.parse(project.compose('config', '--format', 'json'))) : [];
      if (reading.length > 0) project.compose('up', '--wait', '--wait-timeout', String(WAIT), '--force-recreate', '--no-deps', '--quiet-pull', ...reading);
    },
    pull: (at) => projectAt(at).compose('pull', '--quiet'),
    stop: (at) => projectAt(at).compose('stop'),
    failing: (at = core) => failingOf(projectAt(at)),
    // What of the release in `at` is not up, as up.js gives it, nothing where the site runs on it:
    // where `since` is given, the moment the site's files moved, with the programs that read them.
    async notUp(at, { since = null } = {}) {
      const project = projectAt(at);
      const config = JSON.parse(project.compose('config', '--format', 'json'));
      return untilUp(() => containersIn(project.compose('ps', '--all', '--format', 'json')), { config, reading: readingSite(config), since });
    },
    // Whether any container of the project runs, whatever release it is of.
    runs: () => containersIn(current.compose('ps', '--all', '--format', 'json')).some(({ State }) => State === 'running' || State === 'restarting'),
    dataVersions: (at = core) => JSON.parse(projectAt(at).runService('backup', ['node', '/konzilo/bin/konzilo-data-versions.js']).trim().split('\n').at(-1)),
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
        const { file, withoutRelease = null } = await exportArchive({ folder, file: `${updates}/`, holds: ['site', 'release'], kind: 'whole', lock: null, docker: current, log });
        chmodSync(file, 0o600);
        return { file, withoutRelease };
      }
      return backupTaken(current.composeDone('exec', '-T', 'backup', 'node', '/konzilo/bin/konzilo-backup.js', 'now'));
    },
    // Takes `backup` in again, over the data the project holds, by the release in use, a
    // snapshot's restore marked until it has finished (restore-mark.js).
    restore: (backup, log) => (backup.file
      ? importSite({ folder, file: backup.file, replace: true, docker: current, log })
      : markedRestore(folder, (changing) => restoreSite({ folder, destination: backup.destination, snapshot: backup.snapshot, replace: true, docker: current, log, changing, server: true }))),
    // The mark of a restore on the server that has not finished, or null.
    restoreUnfinished: () => restoreUnfinished(folder),
    // The update begun on the server that has not finished, as markUpdate() marked it, or null.
    unfinishedUpdate: () => unfinishedUpdate(folder),
    // The file of its mark.
    updateMark: updateMarkOf(folder),
    // Marks an update begun, `state` what bringing the previous version back needs, beside the
    // site's folder, in a file only the account reads, written whole.
    markUpdate: (state) => markUpdate(folder, state),
    unmarkUpdate: () => forgetUnfinishedUpdate(folder),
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

// The major the site's files at `commit` name, as engines.konzilo in their package.json, by
// `server`'s Git, or a refusal that says why none is.
function majorAt(server, commit) {
  const at = `the site's files at ${commit.slice(0, 8)}`;
  let manifest;
  try {
    manifest = JSON.parse(server.git.show(commit, 'package.json'));
  } catch {
    throw new UpdateRefusal(`${at} hold no package.json that names the major of Konzilo they are made for, as engines.konzilo, ${MAJOR_FORM}, so nothing is updated`);
  }
  const named = manifest?.engines?.konzilo;
  if (named === undefined) throw new UpdateRefusal(`${at} name no major of Konzilo, as engines.konzilo in package.json, ${MAJOR_FORM}, so nothing is updated`);
  if (typeof named !== 'string' || !MAJOR.test(named)) throw new UpdateRefusal(`${at} name engines.konzilo ${JSON.stringify(named)}, which is no major, ${MAJOR_FORM}, so nothing is updated`);
  return named;
}

// Checks the signatures of the images of the release whose Compose files are in `at`, and the
// lists of their contents, before any of them runs, `server` as serverOf() gives it, and says so
// with `what` said of it: its Compose files.
async function checkedImages(server, at, { log, what }) {
  if (!at) throw new UpdateRefusal('no release of Konzilo is in use here: run it by Konzilo\'s command, konzilo, which takes the newest release of the major the site\'s files name');
  const files = server.composeFiles(at);
  const references = imagesIn(files);
  if (references.length === 0) throw new UpdateRefusal(`the release at ${at} names no image of the core's that a server pulls: a server runs a release of Konzilo, as Konzilo's command takes it`);
  log(`checking the signatures of the ${references.length} images of ${what}`);
  await server.verify(references, at);
  return files;
}

// Checks the signatures of the core's images of the release the site of `server`, as serverOf()
// gives it, runs, and the lists of their contents, before any of them runs: its Compose files.
export async function checkImages(server, { log = () => {} } = {}) {
  const files = server.composeFiles(server.core);
  return checkedImages(server, server.core, { log, what: releaseOf(files[0]) ? `Konzilo ${releaseOf(files[0])}` : 'the core' });
}

// The mark of a restore on the server of `server` that has not finished, or null: but for one the
// bringing back of the previous version left, taking the update's backup in, which the update's
// mark, `begun`, says, and which bringing it back takes in again.
const restoreLeft = (server, begun) => (begun?.backIn && !begun.backIn.done ? null : server.restoreUnfinished());

// What the words of a start that failed end with, on the server of `server`, where an import or a
// restore brought the site back and it has not come up since: a way back that works. Where the
// release in use is what is new, since it had not run the site and a release before it made what was
// brought back, it is recorded as one that did not come up, so that the same command run again
// brings the site back at another (hand-over.js); else the release is known to run that site.
function wayBack(server) {
  const brought = server.brought();
  if (!brought) return '';
  const inUse = server.inUse();
  const { by, core, untried, before } = brought;
  const [which, other] = by === 'restore' ? ['backup', 'konzilo restore --replace <snapshot>, of those konzilo restore --list lists'] : ['archive', 'konzilo import --replace <archive>'];
  if (!untried || compareVersions(core, inUse) >= 0) return `. Once that is put right, run konzilo start again; or bring another ${which} back, by ${other}`;
  const at = before && majorOf(before) === majorOf(inUse) && !server.failedReleases().includes(before) ? `Konzilo ${before}, the release before it` : `the newest other release of ${majorOf(inUse)}`;
  server.recordFailed(inUse);
  return `. Where that is no fault of Konzilo ${inUse}'s, put it right, and run konzilo start again. Konzilo ${inUse} had not run this site before, so it is recorded as one that did not come up on it: konzilo ${by} --replace, run again, brings the site back at ${at}, given ${by === 'restore' ? 'the ID of an earlier snapshot, of those konzilo restore --list lists,' : 'an archive an earlier release made,'} where that release cannot read this one`;
}

// Starts the site of `server`, as serverOf() gives it, once the signatures of the images of the
// release in use check: { release }. Where an update begun on the server did not finish, it
// finishes one that came up, and else brings the previous version back, which starts it, refusing
// where that would lose what was saved since, unless `replace` says that it may be lost.
export async function startSite(server, { log = () => {}, replace = false } = {}) {
  const unfinished = restoreLeft(server, server.unfinishedUpdate());
  if (unfinished) throw new UpdateRefusal(unfinishedSaid('the site is not started', unfinished));
  const resumed = await resumeUpdate(server, { log, command: 'konzilo start', replace });
  if (resumed?.finished) return { release: resumed.state.version };
  if (resumed?.broughtBack) {
    await bringBack(server, resumed.state, { log, resumed: true, files: resumed.files, opening: resumed.opening, closing: (text) => log(text) });
    return { release: resumed.state.inUse };
  }
  const files = await checkImages(server, { log });
  log('starting the site, which waits until every container is up');
  try {
    server.up(server.core);
  } catch (error) {
    const failed = server.failing().map(({ said }) => said);
    throw new UpdateRefusal(`the site did not start: ${(failed.length > 0 ? failed : [lastWords(error)]).join('; ')}${wayBack(server)}`);
  }
  server.recordUp();
  return { release: releaseOf(files[0]) };
}

// Forgejo's and the service's data, those of `moved` that moved forward, said.
const partsSaid = (moved) => moved.map((part) => (part === 'forgejo' ? 'Forgejo\'s' : 'the service\'s')).join(' and ');

// What of the new version of the update `state`, as markUpdate() marked it, is down on the server of
// `server`, asked as an update asks it, a phrase each, nothing where all of it is up; or null where
// it failed there, or bringing the previous version back has begun, which nothing finishes. Where
// all that is down is what Docker does not start again by itself, the builder, as a restart of the
// server leaves it, the new version is started again first, since only its own build tells whether
// it builds, which `log` says. Its files are taken again first where the store no longer holds them,
// and where they cannot be, `opening` what is said of the update, `command` refuses, but where
// `replace` says that what was saved since may be lost.
async function whatIsDown(server, state, { log, opening, command, replace }) {
  if (state.failed || state.backIn) return null;
  let held;
  try {
    held = await server.holds(state.version);
  } catch (error) {
    if (!(error instanceof UpdateRefusal)) throw error;
    if (replace) return [error.message];
    throw new UpdateRefusal(`${opening}. Whether that version is up cannot be told without its files, which the release store no longer holds, and they could not be taken again: ${error.message.replace(/\.$/, '')}. Nothing is changed. Once that is put right, run ${command} again`);
  }
  if (!held) return ['neither the release store nor the release address holds its files any longer'];
  const at = server.coreOf(state.version);
  const look = () => server.notUp(at, { since: state.moved ? state.at : null });
  let down = await look();
  if (down.length > 0 && down.every(({ again }) => again)) {
    log(`${down.map(({ said }) => said).join('; ')}, which Docker starts no more by itself once the server has restarted: starting Konzilo ${state.version}, at ${state.to.slice(0, 8)}, again, which waits until every container is up`);
    try {
      server.up(at);
      down = await look();
    } catch (error) {
      const failing = server.failing(at);
      down = failing.length > 0 ? failing : [{ said: lastWords(error) }];
    }
  }
  return down.length > 0 ? down.map(({ said }) => said) : server.untilAnswering(state.hosts ?? server.hosts());
}

// Refuses, for `command`, to bring the site's files back to those before the update `state`, which
// `opening` says of, where that would lose what a person has made of them since: changes no commit
// holds, or commits on the update's own files. Commits on the previous version's files, such as a
// repair of it, stay: whether the files are to be brought back at all.
function filesToBringBack(server, state, { opening, command }) {
  if (!state.moved) return false;
  const { git } = server;
  const { from, to, inUse } = state;
  const lost = `${opening}. Bringing Konzilo ${inUse}, at ${from.slice(0, 8)}, back would lose`;
  const changes = git.changes();
  if (changes.length > 0) throw new UpdateRefusal(`${lost} what was changed by hand in the site's files since: ${changes.map((line) => line.slice(3)).join(', ')}. Nothing is changed. Set those changes aside, such as by git stash, and run ${command} again`);
  const head = git.head();
  if (head === from || head === to) return true;
  if (git.contains(from, head) && !git.contains(to, head)) return false;
  throw new UpdateRefusal(`${lost} the commits made in the site's folder since, up to ${head.slice(0, 8)}. Nothing is changed. Keep them on a branch of their own, by git branch <name>, bring the folder back to the update's files, by git reset --hard ${to}, and run ${command} again`);
}

// Refuses, for `command`, to bring the previous version back over the update `state` on the server of
// `server` where that would take the backup in over what people may have saved since: where the data
// had moved forward, or where taking the backup in had begun, and not finished, on a site that has
// run since. Not where the backup is taken in already, whole, nor where nothing has run since the
// new version was stopped, since nothing is saved then. `opening` is what is said of the update,
// `down` what of its new version is not up, or null where it failed, which nothing finishes. It
// says each way on, with the commands of each as they are typed.
function lossRefused(server, state, { opening, command, down }) {
  const { backIn = null, stopped = false, at, inUse, version } = state;
  if (backIn?.done || ((stopped || backIn) && !server.runs())) return;
  const refused = (why, ...first) => new UpdateRefusal([
    `${opening}. Nothing is changed. ${why}`,
    ...first,
    ...(down ? [['To finish the update, and keep everything, put right what is not up, such as by konzilo compose start where a container has only stopped, and run:', command]] : []),
    [`To bring Konzilo ${inUse} back, and let go of what was saved, run:`, `${command} --replace`],
    keptWay(server, state),
  ].map((part) => (Array.isArray(part) ? waySaid(part) : part)).join('\n\n'));
  // A site a restore left half replaced says nothing by its data.
  if (backIn) throw refused(`The backup taken before the update, at ${at}, was being taken in again when that stopped, and the site runs now, so people may have saved on it since: what they saved cannot be told. Bringing Konzilo ${inUse}, the version before, back puts that backup in place of everything on the site.`);
  let after;
  try {
    after = server.dataVersions();
  } catch (error) {
    throw refused(`How far forward Forgejo's and the service's data has moved could not be read: ${lastWords(error).replace(/\.$/, '')}. Where it has moved, Konzilo ${inUse}, the version before, cannot read it, and bringing that back puts the backup taken before the update, at ${at}, in place of everything saved on the site after it.`, ['To have it read again, put that right, and run:', command]);
  }
  const { restore, moved } = restoreChoice({ before: state.data, after });
  if (!restore) return;
  const parts = partsSaid(moved);
  throw refused(`${parts[0].toUpperCase()}${parts.slice(1)} data has moved forward, which Konzilo ${inUse}, the version before, cannot read, so bringing that back puts the backup taken before the update, at ${at}, in place of everything saved on the site after it.`);
}

// A way on, as a refusal gives it: what it does, and the commands below it, each on a line of its
// own, as it is typed.
const waySaid = ([what, ...commands]) => [what, ...commands.map((line) => `  ${line}`)].join('\n');

// The way to keep what was saved on the site of `server` since the update `state` moved its data,
// where that update cannot be finished: an archive of the site as it stands, whose data only a
// release from the update's on reads (export.js), the version before brought back, a later release
// taken once it is out, as the update was asked, and that archive.
function keptWay(server, { at, inUse, version, asked = [] }) {
  const file = shellWord(join(dirname(server.folder), `kept-${at.replaceAll(/[-:]/g, '')}.konzilo`));
  return [
    `${waySaid([
      `To bring Konzilo ${inUse} back, and keep what was saved for a later release, run in turn:`,
      `konzilo export --whole --unlocked ${file}`,
      'konzilo start --replace',
      `${['konzilo update', ...asked.map(shellWord)].join(' ')}  # once a release after Konzilo ${version} is out`,
      `konzilo import --replace ${file}`,
      'konzilo start',
    ])}`,
    'The import then takes the place of what is saved on the site meanwhile.',
  ].join('\n');
}

// The update begun on the server of `server` that did not finish, where there is one, as `command`,
// `konzilo start` or `konzilo update`, meets it. One that had passed, the release it took recorded,
// is finished, its backup let go and its mark taken away, null given. So is one that was stopped
// before it had passed, but came up, its release recorded: { finished: true, state }, the mark's
// state, the site running it as it is. Else { broughtBack: true, state, opening, files }, the state
// bringBack() brings back from, what its words open with, and whether it brings the files back; or
// a refusal, nothing changed, where that would lose what was saved or changed since, what was saved
// lost only where `replace` says that it may be. The release of one to be brought back is recorded
// as one that did not come up on the site, whatever stopped it.
async function resumeUpdate(server, { log, command, replace }) {
  const state = server.unfinishedUpdate();
  if (!state) return null;
  const tried = `Konzilo ${state.version}, at ${state.to.slice(0, 8)}`;
  const passed = hadPassed(state, server.inUse());
  const opening = state.failed ? `${tried}, did not come up on this server, and bringing the previous version back did not finish` : `an update to ${tried}, begun on this server, did not finish`;
  const down = passed ? [] : await whatIsDown(server, state, { log, opening, command, replace });
  if (down?.length === 0) {
    if (!passed && state.version !== state.inUse) server.record(state.version);
    if (state.repository) server.git.follow();
    server.unmarkUpdate();
    server.forget(state.backup);
    if (passed) {
      log(`an update to ${tried}, begun on this server, had passed before it stopped: the site runs it`);
      return null;
    }
    log(`an update to ${tried}, begun on this server, was stopped before it had passed, but came up: every container of it is up${state.hosts?.length === 0 ? '' : ', and each host that answered before the update answers again'}. The update is finished, and the site stays on it, with everything saved since`);
    return { finished: true, state };
  }
  const files = filesToBringBack(server, state, { opening, command });
  await checkImages(server, { log });
  if (!replace) lossRefused(server, state, { opening: down ? `${opening}, and its new version is not up: ${down.join('; ').replace(/\.$/, '')}` : opening, command, down });
  log(`${opening}: bringing Konzilo ${state.inUse}, at ${state.from.slice(0, 8)}, back`);
  if (state.version !== state.inUse) noteFailed(server, state.version, log);
  return { broughtBack: true, state, opening, files };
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
  git.fetch();
  const to = git.upstream();
  if (!to) throw new UpdateRefusal('the site\'s branch follows no branch of its repository, which an update takes its files from');
  if (to !== from && !git.contains(from, to)) throw new UpdateRefusal(`the site's folder is at ${from.slice(0, 8)}, which its repository's branch does not hold: the branch was rewritten, or the folder has commits of its own. Bring the folder to the branch by hand`);
  return { to, switching: false };
}

// Writes down, by `write`, what bringing the previous version back goes on without, and says where it
// cannot, as on a disk an update's images have filled, `unwritten` what is not written down.
function noteDown(write, unwritten, log) {
  try {
    write();
  } catch (error) {
    log(`${unwritten}: ${lastWords(error)}`);
  }
}

// Records that `version` did not come up on the site of `server`, where it can.
const noteFailed = (server, version, log) => noteDown(() => server.recordFailed(version), `that Konzilo ${version} did not come up on this site could not be recorded, so a later import or restore may take it again`, log);

// Brings the previous version back, as the update `state`, as markUpdate() marked it, left the
// site, `opening` what a failure's words open with: stops the new version, by the Compose files of
// the release in `next`, the previous one's where it is not given, and marks that it has, since
// nothing is saved from then on; puts the previous commit back where `files` asks, as where the
// update had moved the site's files, and the folder's repository; reads how far forward Forgejo's and the service's data moved since
// `state.data`; takes the backup in again where they had, marked in `state.backIn`, { moved, done },
// the parts that moved and whether it is all in, since a project it is half taken into says nothing
// of its data; starts the previous version, and takes the mark away; then gives `closing` what is
// said of the version that runs again. A step that fails leaves the mark, so that the next start or
// update tries again, `resumed` where this one does, and throws an UpdateFailure that says which,
// and the commands that finish it by hand.
async function bringBack(server, state, { log, opening, closing, next = server.core, files = state.moved, resumed = false }) {
  const { git } = server;
  const { from, inUse, backup, moved, data } = state;
  const previous = server.core;
  const was = `Konzilo ${inUse}, at ${from.slice(0, 8)}`;
  // Each step of bringing it back, which where it fails says so, and the commands, from its own on,
  // that finish it by hand, by Konzilo's command, which runs the release in use, the previous one;
  // the backup taken in again where it is not known whether the data moved, which takes the mark
  // away too.
  const byHand = {
    stop: 'konzilo compose stop',
    back: `git reset --hard ${from}`,
    restore: backup.file ? `konzilo import --replace ${backup.file}` : `konzilo restore --replace --destination ${backup.destination} ${backup.snapshot}`,
    up: 'konzilo start',
  };
  const account = shownAccount(server.owner());
  const again = `tries again from the mark the update left, ${server.updateMark}`;
  const stepBack = async (doing, run, left) => {
    try {
      return await run();
    } catch (error) {
      throw new UpdateFailure(`${opening}; and bringing ${was}, back failed as it ${doing}: ${lastWords(error).replace(/\.$/, '')}. Once that is put right, konzilo start ${again}. Or finish it by hand, as ${account} in the site's folder: ${left.map((step) => byHand[step]).join(', then ')}`, { broughtBack: false });
    }
  };
  await stepBack('stopped the new version', () => {
    server.stop(next);
    if (!state.stopped) noteDown(() => server.markUpdate({ ...state, stopped: true }), `that Konzilo ${state.version} is stopped could not be marked, so where this is stopped too, a later start may ask about what was saved since the update`, log);
  }, ['stop', 'back', 'restore', 'up']);
  await stepBack('brought the previous commit back', () => {
    if (files) git.reset(from);
    if (state.repository) git.unname();
  }, ['back', 'restore', 'up']);
  let { backIn = null } = state;
  if (!backIn) {
    const after = await stepBack('read how far forward Forgejo\'s and the service\'s data had moved', () => server.dataVersions(previous), ['restore', 'up']);
    const choice = restoreChoice({ before: data, after });
    if (choice.restore) backIn = { moved: choice.moved, done: false };
  }
  const parts = backIn && partsSaid(backIn.moved);
  // What a site that ran on meanwhile loses, where this is a later start or update.
  const lost = resumed && state.at ? `what was saved after it was taken, at ${state.at},` : null;
  if (backIn && !backIn.done) {
    log(`taking the backup in again, ${shownBackup(backup)}, since ${parts} data had moved forward, which Konzilo ${inUse} cannot read${lost ? `: ${lost} is lost` : ''}`);
    await stepBack('took the backup in again', async () => {
      server.markUpdate({ ...state, stopped: true, backIn });
      await server.restore(backup, log);
      server.markUpdate({ ...state, stopped: true, backIn: { ...backIn, done: true } });
    }, ['restore', 'up']);
  }
  try {
    server.up(previous, { recreate: moved });
  } catch (error) {
    const still = server.failing(previous).map(({ said }) => said);
    throw new UpdateFailure(`${opening}, and Konzilo ${inUse} did not come up again either: ${(still.length > 0 ? still : [lastWords(error)]).join('; ').replace(/\.$/, '')}. The backup taken before the update is ${shownBackup(backup)}. Once that is put right, run ${byHand.up}, as ${account} in the site's folder, which ${again}`, { broughtBack: false });
  }
  server.unmarkUpdate();
  return closing(`${was}, runs again${backIn ? `, with the site as the backup taken before the update held it, since ${parts} data had moved forward${lost ? `, so that ${lost} is gone` : ''}${backup.withoutRelease ? ', but with no release in use, which the backup left out, so that the site answers only once a build has made one' : ''}` : ', with its data as it was, which had not moved forward'}; the backup taken before the update is ${shownBackup(backup)}`);
}

// The release to take of the major `named`, of `listed`, the address's releases, for a site that
// runs `inUse`, `older` and `none` what a refusal says where `named` is older than the major of
// `inUse`, and where it has no release: its version.
function releaseFor({ named, listed, inUse, older, none }) {
  const current = majorOf(inUse);
  if (compareMajors(named, current) < 0) throw new UpdateRefusal(`${older} older than ${current}, the major of Konzilo ${inUse}, which the site runs: a server never goes back to an older release, so nothing is updated, and the site runs as it was`);
  const version = releaseToTake({ releases: listed.map((one) => one.version), major: named, inUse });
  if (version) return version;
  // The address no longer lists the release in use, or anything newer of its major.
  if (named === current) return inUse;
  throw new UpdateRefusal(none);
}

// Updates the site of `server`, as serverOf() gives it, as the header says, with `releaseOnly`,
// `major` or `repository` where the command was given one: { from, to, release, updated } where it
// is updated or already up to date; throws an UpdateRefusal, having changed nothing, or an
// UpdateFailure, once the previous version is back, or not, as where an update begun before did
// not finish, nor came up, which it brings back from, refusing where that would lose what was
// saved since, unless `replace` says that it may be lost.
export async function updateSite(server, { log = () => {}, releaseOnly = false, major = null, repository = null, replace = false } = {}) {
  if (!server.server) throw new UpdateRefusal('this folder holds no server.env: konzilo update runs on a server, in the site\'s folder');
  const unfinished = restoreLeft(server, server.unfinishedUpdate());
  if (unfinished) throw new UpdateRefusal(unfinishedSaid('nothing is updated', unfinished));
  if (repository && holdsCredentials(repository)) throw new UpdateRefusal('the repository\'s address holds a password, or over HTTP or HTTPS a name, which Git would keep in the site\'s folder, where other accounts on the server read it, and which the update would show: give the address without it, and let the server in by a deploy key over SSH, or by a credential helper, so nothing is updated');
  const resumed = await resumeUpdate(server, { log, command: 'konzilo update', replace });
  if (resumed?.finished) {
    const { from, to, version } = resumed.state;
    log('konzilo update, run again, takes what has come out since');
    return { from, to, release: version, updated: true };
  }
  if (resumed?.broughtBack) {
    const { version, failed } = resumed.state;
    await bringBack(server, resumed.state, { log, resumed: true, files: resumed.files, opening: resumed.opening, closing: (text) => {
      throw new UpdateFailure(`${resumed.opening}. ${text}. ${failed ? `konzilo update tries Konzilo ${version} again, unless a newer release of its major is out by then` : `Run konzilo update again to take Konzilo ${version}`}`, { broughtBack: true });
    } });
  }
  const changes = server.git.changes();
  if (changes.length > 0) throw new UpdateRefusal(`the site's folder has changes Git tracks and no commit holds, which an update would leave out or lose: ${changes.map((line) => line.slice(3)).join(', ')}. Commit them, or set them aside, and update again`);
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
      version = releaseFor({ named, listed, inUse, older: `${major} is`, none: `the release address ${server.address} lists no release of ${major}, so nothing is updated` });
    } else {
      named = files;
      version = releaseFor({ named, listed, inUse, older: `the site's files at ${to.slice(0, 8)} name ${named},`, none: `the release address ${server.address} lists no release of ${named}, which the site's files at ${to.slice(0, 8)} name as engines.konzilo in package.json, so nothing is updated` });
    }
  } catch (error) {
    putBack();
    throw error;
  }

  // A newer major than the one the files name waits: for the site's developer, or, on a site that
  // runs the built-in templates and has no repository, for its owner's command.
  const newest = releaseToTake({ releases: listed.map((one) => one.version), major: null, inUse: null });
  if (newest && compareMajors(majorOf(newest), named) > 0) {
    const builtIn = !server.ownTemplates() && git.remote() === null && !repository;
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
    throw new UpdateRefusal('the site is not running, so nothing is updated, since an update takes a backup of it first: start it with konzilo start, and run konzilo update again');
  }

  // One known not to have come up here is the newest all the same, and an update a person's word.
  if (version !== inUse && server.failedReleases().includes(version)) log(`Konzilo ${version} did not come up on this site before: trying it again, as konzilo update asks`);

  // The release, taken into the store, and its images' signatures checked, before anything runs.
  const previous = server.core;
  let next = previous;
  try {
    if (version !== inUse) next = await server.take(listed.find((one) => one.version === version));
    await checkedImages(server, next, { log, what: `Konzilo ${version}, the newest release of ${named}, which ${writing ? `the site takes by --major ${major}` : `the site's files at ${to.slice(0, 8)} name`}` });
  } catch (error) {
    putBack();
    throw error;
  }

  const before = { data: server.dataVersions(), hosts: await server.answering() };
  // The hosts that did not answer before the update, such as where a name does not lead here yet,
  // which no check after it could tell from a failed start.
  const silent = server.hosts().filter((name) => !before.hosts.includes(name));
  if (before.hosts.length === 0) log('no host of the site answered over HTTPS before the update, such as where its names do not lead to this server yet, so none is checked after it: the update goes by the containers\' health checks alone');
  else if (silent.length > 0) log(`${LIST.format(silent)} did not answer over HTTPS before the update, so ${silent.length === 1 ? 'it is' : 'they are'} not checked after it`);
  log('taking a backup first');
  const at = momentOf(new Date());
  let backup;
  try {
    backup = await server.backup(log);
  } catch (error) {
    putBack();
    throw error;
  }
  for (const words of backup.said ?? []) log(`the backup was not taken at ${words}`);
  log(`took ${shownBackup(backup)}`);
  // An archive's export has said so as it collected.
  if (backup.snapshot && backup.withoutRelease) log(`the snapshot leaves out the release in use: ${backup.withoutRelease}`);

  // From here until it has passed, or the previous version is back, the update is marked, so that
  // one that is stopped is brought back at the next start or update.
  const asked = [...(releaseOnly ? ['--release-only'] : []), ...(major ? ['--major', major] : []), ...(repository ? ['--repository', repository] : [])];
  if (writing) {
    try {
      to = git.writeMajor(major);
    } catch (error) {
      putBack();
      server.forget(backup);
      throw new UpdateRefusal(`the site's package.json could not name ${major}, so the site runs as it was, Konzilo ${inUse} at ${from.slice(0, 8)}: ${lastWords(error)}`);
    }
  }
  const state = { at, from, to, inUse, version, data: before.data, hosts: before.hosts, backup, moved: to !== from, repository: Boolean(repository), asked };
  server.markUpdate(state);
  // Puts the folder back as it was before the update took anything, and lets the backup go.
  const undo = () => {
    if (state.moved) git.reset(from);
    putBack();
    server.unmarkUpdate();
    server.forget(backup);
  };
  try {
    if (to !== from) {
      log(writing ? `the site's package.json names ${major} in a commit of its own, ${to.slice(0, 8)}` : `taking the site's files at ${to.slice(0, 8)}`);
      if (switching) git.reset(to);
      else git.forward(to);
    }
  } catch (error) {
    undo();
    throw new UpdateRefusal(`the site's files at ${to.slice(0, 8)} could not be taken, so the site runs as it was, Konzilo ${inUse} at ${from.slice(0, 8)}: ${lastWords(error)}`);
  }
  const { moved } = state;
  log(`pulling the images of Konzilo ${version}`);
  try {
    server.pull(next);
  } catch (error) {
    undo();
    throw new UpdateRefusal(`the images of Konzilo ${version} could not be pulled, so the site runs as it was, Konzilo ${inUse} at ${from.slice(0, 8)}: ${lastWords(error)}`);
  }

  log(`starting Konzilo ${version}, at ${to.slice(0, 8)}, which waits until every container is up`);
  let failed = [];
  try {
    server.up(next, { recreate: moved });
  } catch (error) {
    failed = server.failing(next).map(({ said }) => said);
    if (failed.length === 0) failed = [lastWords(error)];
  }
  if (failed.length === 0) failed = await server.untilAnswering(before.hosts);
  if (failed.length === 0) {
    if (version !== inUse) server.record(version);
    if (repository) {
      git.follow();
      log(`the site's files come from ${shownAddress(repository)} from now on`);
    }
    server.unmarkUpdate();
    server.forget(backup);
    log(`updated the site from Konzilo ${inUse}, at ${from.slice(0, 8)}, to Konzilo ${version}, at ${to.slice(0, 8)}`);
    return { from, to, release: version, updated: true };
  }

  const tried = `Konzilo ${version}, at ${to.slice(0, 8)}`;
  log(`${tried}, did not come up: ${failed.join('; ')}`);
  log(`bringing Konzilo ${inUse}, at ${from.slice(0, 8)}, back`);
  if (version !== inUse) noteFailed(server, version, log);
  state.failed = true;
  noteDown(() => server.markUpdate(state), `that Konzilo ${version} did not come up could not be marked, so where this is stopped, a later start asks whether it is up`, log);
  const opening = `${tried}, did not come up: ${failed.join('; ')}`;
  return bringBack(server, state, { log, opening, next, closing: (text) => {
    throw new UpdateFailure(`${opening}. ${text}`, { broughtBack: true });
  } });
}
