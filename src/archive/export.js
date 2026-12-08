// `konzilo export` (ADR 0006): one archive of a site's Compose project while it runs, its site, its
// release in use or both. Each part is taken by a step of its own, into a folder of parts, and the
// archive is written from that folder once every part is there:
//
//   the site repository   the site's folder, by `git bundle`, refused with changes Git tracks
//   Forgejo's data        copied while Forgejo is paused, so that a save waits rather than fails,
//                         then its database written by `VACUUM INTO` and each repository bundled
//                         (forgejo-data.js) once it runs again
//   the service's data    copied by SQLite's backup API while both its roles run
//   `state`               the seed's keys and the instance's token, in a whole archive
//   the release in use    what `current` points to
//
// A scrubbed archive's two databases are then scrubbed (scrub.js), by the data sources the site's
// folder declares, and refused where either holds a table the scrub does not know. Where asked,
// visitors' data, each form's submissions and the consent records, is left on the server, out of
// the copy of the service's data, whole or scrubbed, in the same pass as the scrub.
// While the site's parts are taken, the builds are held back by the mark a purge holds them by
// (ADR 0078), and an export is refused while a purge waits, runs or is unfinished, or where one
// began while it copied. It reaches each volume through a throwaway container of the core's own
// image with no network (compose-project.js, in-container.js).

import { spawnSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { readSiteDescriptionWithoutTakenComponents } from '../site-description.js';
import { dockerOf, ended } from './compose-project.js';
import { extractTar, walk } from './files.js';
import { forgejoParts } from './forgejo-data.js';
import { archiveName, LOCKED_EXTENSION, writeArchive } from './index.js';
import { instructionOf } from './instruction.js';
import { Refusal } from './refusal.js';
import { leaveVisitorsOut, scrubForgejoDatabase, scrubServiceData } from './scrub.js';
import { bundleSite, trackedChanges } from './site-repository.js';
import { CORE_VERSION } from './version.js';

// What an export will not do, said in plain words.
export class ExportRefusal extends Refusal {}

// The command of in-container.js in the core's image.
const inContainer = (...args) => ['node', '/konzilo/src/archive/in-container.js', ...args];

// What of Forgejo's volume is copied while it is paused: its database with its log, its
// repositories, its LFS objects, its pictures, its settings for its keys and its OAuth signing key.
// What it makes again, its indexes, queues and hooks, is left.
const FORGEJO_COPIED = ['data/gitea.db', 'data/gitea.db-wal', 'data/gitea.db-shm', 'data/gitea.db-journal', 'git/repositories', 'git/lfs', 'data/avatars', 'data/repo-avatars', 'custom/conf/app.ini', 'jwt'];
const FORGEJO_COPY = [
  'set -eu',
  'echo ready >&2',
  'read go',
  'mkdir /tmp/copy',
  'cd /var/lib/gitea',
  `for path in ${FORGEJO_COPIED.join(' ')}; do if [ -e "$path" ]; then cp -a --parents "$path" /tmp/copy/; fi; done`,
  'echo copied >&2',
  'tar --format=pax -c -C /tmp/copy .',
].join('\n');

// Resolves once `child` has written `line` on its standard error, and refuses where it ends first.
function waitForLine(child, line) {
  return new Promise((resolve_, reject) => {
    let text = '';
    const listen = (chunk) => {
      text += chunk.toString();
      if (text.split('\n').includes(line)) {
        child.stderr.off('data', listen);
        resolve_();
      }
    };
    child.stderr.on('data', listen);
    child.on('close', () => reject(new Error(`Copying Forgejo's data stopped: ${text.trim()}`)));
  });
}

const json = (text) => JSON.parse(text.trim().split('\n').at(-1));

// The order the parts go into the archive in, by where they lie: the site's code, Forgejo's data,
// the service's, `state`, then the release.
const ORDER = ['site.bundle', 'forgejo/forgejo.db', 'forgejo/', 'service/', 'state/', 'release/'];
const rank = (path) => ORDER.findIndex((start) => (start.endsWith('/') ? path.startsWith(start) : path === start));

// What a table of the service's the list does not name is given there: both its classes.
const SERVICE_CLASSES = 'each table with what a scrub does with it, kept, emptied or with what holds a secret blanked, and whether it holds visitors\' data';

// The refusal of an export whose copy of `database` holds `unknown`, tables or places in a table's
// rows that `list` does not name, which may hold `mayHold`, so that no `archive` is written; `add`
// what each is given in the list.
const unknownRefusal = ({ database, list, unknown, mayHold, archive, add }) => new ExportRefusal(`${database} holds ${unknown.join(', ')}, which ${list} does not name, and which may hold ${mayHold}, so no ${archive} is written. Add ${unknown.length === 1 ? 'it' : 'them'} to ${list} in Konzilo's src/archive/scrub.js, ${add}, and export again`);

// The steps that take the parts, each into `parts`, the folder of parts, from `context`:
// { folder, docker, project, parts, kind, visitorsLeftOnServer, onPaused, guard }, `guard(undo)` keeping what undoes
// what a step holds should the export be stopped, until the remover it gives is called.
export const steps = {
  async siteRepository({ folder, parts }) {
    await bundleSite(folder, join(parts, 'site.bundle'));
  },

  async forgejo({ docker, project, parts, kind, onPaused, guard }) {
    const raw = join(parts, '..', 'forgejo-copy');
    const child = docker.start({ image: project.images.core, volumes: { [project.volumes['forgejo-data']]: '/var/lib/gitea:ro' }, entrypoint: 'sh', command: ['-c', FORGEJO_COPY] });
    const done = ended(child, 'Copying Forgejo\'s data');
    const unpacked = extractTar(child.stdout, raw);
    // Each is waited for below, or its failure is the one thrown.
    done.catch(() => {});
    unpacked.catch(() => {});
    const running = docker.compose('ps', '--status', 'running', '--services').split('\n').includes('forgejo');
    try {
      await waitForLine(child, 'ready');
      if (running) docker.compose('pause', 'forgejo');
      const unpause = () => docker.compose('unpause', 'forgejo');
      const unguard = running ? guard(unpause) : () => {};
      try {
        if (running) await onPaused();
        child.stdin.end('go\n');
        await waitForLine(child, 'copied');
      } finally {
        unguard();
        if (running) unpause();
      }
    } catch (error) {
      child.kill();
      throw error;
    }
    await Promise.all([done, unpacked]);
    await forgejoParts(raw, parts, { keys: kind === 'whole' });
    await rm(raw, { recursive: true, force: true });
  },

  async service({ docker, project, parts }) {
    const child = docker.start({ image: project.images.core, volumes: { [project.volumes['service-data']]: '/service-data' }, command: inContainer('service-copy') });
    child.stdin.end();
    await mkdir(join(parts, 'service'), { recursive: true });
    await Promise.all([pipeline(child.stdout, createWriteStream(join(parts, 'service/service.sqlite'))), ended(child, 'Copying the service\'s data')]);
  },

  // What logs in, resets a login or opens something, taken out of the databases taken, and, where
  // `visitorsLeftOnServer`, visitors' data too, so that the service's copy is written anew once.
  async scrub({ folder, parts, visitorsLeftOnServer = false }) {
    const { sources } = readSiteDescriptionWithoutTakenComponents(join(folder, 'site-description.json'));
    const archive = visitorsLeftOnServer ? 'scrubbed archive that leaves visitors\' data on the server' : 'scrubbed archive';
    const forgejo = scrubForgejoDatabase(join(parts, 'forgejo/forgejo.db'));
    if (forgejo.unknown.length > 0) throw unknownRefusal({ database: 'Forgejo\'s database', list: 'the scrub\'s list', unknown: forgejo.unknown, mayHold: 'a secret', archive, add: 'kept, emptied or with what holds a secret blanked' });
    const service = scrubServiceData(join(parts, 'service/service.sqlite'), { sources, visitorsLeftOnServer });
    if (service.unknown.length > 0) throw unknownRefusal({ database: 'the service\'s data', list: 'the service\'s list', unknown: service.unknown, mayHold: visitorsLeftOnServer ? 'a secret or visitors\' data' : 'a secret', archive, add: SERVICE_CLASSES });
  },

  // Visitors' data taken out of the copy of the service's data of a whole archive, as the service
  // forgets what it erases, so that no free page holds it (ADR 0044).
  async visitors({ parts }) {
    const { unknown } = leaveVisitorsOut(join(parts, 'service/service.sqlite'));
    if (unknown.length > 0) throw unknownRefusal({ database: 'the service\'s data', list: 'the service\'s list', unknown, mayHold: 'visitors\' data', archive: 'archive that leaves visitors\' data on the server', add: SERVICE_CLASSES });
  },

  async state({ docker, project, parts }) {
    await tarOf(docker, project, { [project.volumes.state]: '/state' }, '/state', join(parts, 'state'), 'Copying the seed\'s state');
  },

  async release({ docker, project, parts }) {
    const { name } = json(docker.run({ image: project.images.core, volumes: { [project.volumes['site-public']]: '/public' }, command: inContainer('release-name') }));
    if (name === null) throw new ExportRefusal('the site has no release yet: start it, and export once its first build is done');
    await tarOf(docker, project, { [project.volumes['site-public']]: '/public' }, `/public/releases/${name}`, join(parts, 'release'), 'Copying the release in use');
  },
};

// Unpacks, into `into`, what the folder `from` holds in a throwaway container with `volumes`.
async function tarOf(docker, project, volumes, from, into, what) {
  const child = docker.start({ image: project.images.core, volumes, command: ['tar', '--format=pax', '-c', '-C', from, '.'] });
  child.stdin.end();
  await Promise.all([extractTar(child.stdout, into), ended(child, what)]);
}

// The mark an export holds the builds back by, saying whose it is: this process's ID, this
// machine's name and when this process started, so that a later export can tell the mark of one
// that was stopped before it took its mark away, as by SIGKILL, from one that still runs.
export const exportMark = ({ pid = process.pid, host = hostname(), started = new Date(Date.now() - process.uptime() * 1000) } = {}) => JSON.stringify({ export: { pid, host, started: started.toISOString() } });

// When the process `pid` of this machine started, as ms since 1970, null where no process has that
// ID, or undefined where it cannot be told; by `ps`'s elapsed time, `[[dd-]hh:]mm:ss`, as POSIX
// names it.
export function processStart(pid, { ps = (id) => spawnSync('ps', ['-o', 'etime=', '-p', String(id)], { encoding: 'utf8' }), now = Date.now } = {}) {
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (error.code === 'ESRCH') return null;
    if (error.code !== 'EPERM') return undefined;
  }
  const elapsed = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/.exec(String(ps(pid).stdout ?? '').trim());
  if (!elapsed) return undefined;
  const [days, hours, minutes, seconds] = elapsed.slice(1).map((part) => Number(part ?? 0));
  return now() - (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

// Whether the export that wrote the mark `mark`, as exportMark() writes it, was stopped before it
// took it away: an export of this machine whose process is gone, or whose ID a process that
// started after it has taken. An export of another machine is never taken for gone, since nothing
// here tells. Null where the mark is no export's.
export function stoppedExport(mark, { host = hostname(), startOf = processStart } = {}) {
  let by;
  try {
    by = JSON.parse(mark)?.export;
  } catch {
    return null;
  }
  if (!by || !Number.isInteger(by.pid) || typeof by.host !== 'string' || Number.isNaN(Date.parse(by.started))) return null;
  if (by.host !== host) return false;
  const start = startOf(by.pid);
  if (start === null) return by;
  // `ps` tells a process's start to the second.
  return start !== undefined && start > Date.parse(by.started) + 5000 ? by : false;
}

const BUILDING = 'a build has run for longer than an export waits for one. Export once it is done';

// Holds the builds back, refusing where a purge waits, runs or is unfinished, and gives what lets
// them go again and checks that no purge began meanwhile. The mark of an export that was stopped
// before it took it away is taken away first, which `log` says.
function holdBuilds(docker, project, log) {
  const volumes = { [project.volumes['build-control']]: '/control', [project.volumes['purge-control']]: '/purge-control' };
  const inside = (...args) => json(docker.run({ image: project.images.core, volumes, command: inContainer(...args) }));
  const { mark: left } = inside('held-by');
  const stopped = left === null ? null : stoppedExport(left);
  if (stopped && inside('release-builds', left).released) {
    log(`the builds were held back by an export that was stopped before it ended, process ${stopped.pid} on ${stopped.host}, started ${stopped.started}: its mark is taken away`);
  }
  const mark = exportMark();
  const answer = inside('hold', mark);
  if (answer.refused) throw new ExportRefusal(answer.refused.standing === 'building' ? BUILDING : purgeRefusal(answer.refused));
  return {
    unchanged() {
      const now = inside('standing');
      if (now.snapshot !== answer.snapshot) throw new ExportRefusal(now.standing ? purgeRefusal(now) : 'a purge ran while the archive was made, so the archive may hold what it took. Export again');
    },
    release() {
      if (answer.wroteMark) inside('release-builds', mark);
    },
  };
}

function purgeRefusal({ standing, what }) {
  const purge = what === 'a passage' ? 'the purge of a passage' : `the purge of ${what}`;
  if (standing === 'waits') return `${purge} waits to run, and an archive made now would hold what it is to take. Export once it is done, as the Purge page says`;
  if (standing === 'runs') return `${purge} runs, and an archive made now would hold half of it. Export once it is done, as the Purge page says`;
  return `${purge} is unfinished, and an archive made now would hold a purge no import can finish. Finish it on the Purge page, and export then`;
}

// Where the archive goes: `file`, or, where it names a folder or nothing, a file in that folder,
// or the current one, by the archive's own name; with `.age` after it where it is `locked`, a name
// given too, unless it ends so already.
export async function targetOf(file, site, made, locked) {
  const name = `${archiveName(site, made)}${locked ? LOCKED_EXTENSION : ''}`;
  if (file === undefined) return resolve(name);
  if ((await stat(file).catch(() => null))?.isDirectory()) return resolve(file, name);
  const target = resolve(locked && !file.endsWith(LOCKED_EXTENSION) ? `${file}${LOCKED_EXTENSION}` : file);
  if (await stat(target).catch(() => null)) throw new ExportRefusal(`${target} exists already, and an export never writes over a file`);
  return target;
}

// Writes an archive of the site in `folder`, its Compose project's, and gives { file, manifest }.
// `holds`: ['site'], ['release'] or both. `kind`: `whole` or `scrubbed`, where the site is held.
// `visitorsLeftOnServer`: where the site is held, whether visitors' data stays out of the archive.
// `file`: where it goes, as targetOf() takes it. `lock`: where the site is held, { recipients } or
// { passphrase }, as writeArchive() takes it, or null where it is left unlocked; the release alone
// is never locked. `onPaused`: what runs while Forgejo is paused, before its data is copied. `log`:
// a line for whoever runs the command.
export async function exportSite({ folder, file, holds, kind, visitorsLeftOnServer = false, lock = null, docker = dockerOf({ folder }), made = new Date(), onPaused = async () => {}, log = () => {} }) {
  const site = holds.includes('site');
  const project = docker.project();
  if (site) {
    const changes = await trackedChanges(folder);
    if (changes.length > 0) throw new ExportRefusal(`the site's folder has changes Git tracks and no commit holds, which an archive would leave out: ${changes.join(', ')}. Commit them, or set them aside, and export again`);
  }
  const target = await targetOf(file, project.site, made, Boolean(lock));
  const work = await mkdtemp(join(tmpdir(), 'konzilo-export-'));
  const parts = join(work, 'parts');
  // What undoes what the export holds, Forgejo paused and the builds held back, should it be
  // stopped by a signal, so that a stopped export leaves neither.
  const undoing = new Set();
  const guard = (undo) => {
    undoing.add(undo);
    return () => undoing.delete(undo);
  };
  const stopped = (signal) => {
    for (const undo of [...undoing].reverse()) {
      try {
        undo();
      } catch {
        // The next goes on.
      }
    }
    process.kill(process.pid, signal);
  };
  process.once('SIGINT', stopped);
  process.once('SIGTERM', stopped);
  const context = { folder, docker, project, parts, kind, visitorsLeftOnServer, onPaused, guard };
  try {
    await mkdir(parts);
    if (site) {
      log('holding the builds back');
      const held = holdBuilds(docker, project, log);
      const unguard = guard(() => held.release());
      try {
        log('bundling the site repository');
        await steps.siteRepository(context);
        log('copying Forgejo\'s data, with Forgejo paused');
        await steps.forgejo(context);
        held.unchanged();
        log('copying the service\'s data');
        await steps.service(context);
        if (kind === 'scrubbed') log('taking every secret out');
        if (visitorsLeftOnServer) log('leaving visitors\' data, each form\'s submissions and the consent records, on the server');
        if (kind === 'scrubbed') await steps.scrub(context);
        else if (visitorsLeftOnServer) await steps.visitors(context);
        if (kind === 'whole') await steps.state(context);
        if (holds.includes('release')) await steps.release(context);
      } finally {
        unguard();
        held.release();
      }
    } else {
      await steps.release(context);
    }
    const listed = [];
    for await (const entry of walk(parts)) if (!entry.folder) listed.push({ path: entry.path, file: join(parts, entry.path) });
    listed.sort((a, b) => rank(a.path) - rank(b.path) || (a.path < b.path ? -1 : 1));
    log(`writing ${target}`);
    const manifest = await writeArchive(target, {
      kind: site ? kind : 'release',
      holds,
      ...(site ? { visitorsLeftOnServer } : {}),
      site: project.site,
      made,
      core: CORE_VERSION,
      forgejo: project.forgejo,
      hosts: project.hosts,
      instruction: instructionOf,
      parts: listed,
      lock,
    });
    return { file: target, manifest };
  } finally {
    process.off('SIGINT', stopped);
    process.off('SIGTERM', stopped);
    await rm(work, { recursive: true, force: true });
  }
}
