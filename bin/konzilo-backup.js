#!/usr/bin/env node
// The backup's container's one program (ADR 0099). It alone holds the backup's key, the
// destinations' access and the SSH key that reaches an SFTP destination, each a Compose secret, and
// it mounts each volume an archive takes something of, on a network of its own with a way out that
// nothing else reaches. Run with no argument it sleeps, and wakes at each destination's times
// (src/backup/program.js). The `konzilo` command runs `now` in the backup's own container, by
// `docker compose exec`, as `konzilo update` takes a backup first, and each of the rest in a
// container of its own, by `docker compose run`, in the site's folder:
//
//   now [--keep] [--twice] [<n>…]
//                          backs up now to the destinations numbered, every one where none is,
//                          whatever their times, and says how each stands, as JSON on its
//                          standard output; with --keep it lets go of no snapshot, nor does any
//                          backup after it until `let-go`, so that the one `konzilo update` takes
//                          first never costs a snapshot somebody means to bring back, and stays
//                          itself until the update has ended; with --twice it keeps the archive once
//                          it has said how each stands, and, once it reads a line on its standard
//                          input, the number of a destination, backs up there again, by an archive
//                          made after that one of what has changed since (src/backup/beyond.js), and
//                          says so in turn; where its input ends instead, as it does with whoever
//                          asked, it lets the archive go and ends
//   let-go                 says that the update `now --keep` was taken for has ended, so that the next
//                          backup lets go of what its level no longer keeps; run by the release the
//                          update began at, in the container of the one in use
//   parts [--site] [--release] [--whole] [--of-update] [--go] [--beyond]
//                          collects the site's parts, the site, the release in use or both, with
//                          Forgejo's keys and `state` where whole, and writes them as a tar on its
//                          standard output, for `konzilo export`; with --of-update it is the archive
//                          an update takes of a site with no destination; with --go it says `held` once it
//                          holds the saves, and copies once it has read a line on its standard
//                          input, so that whoever asked may make a save meanwhile; with --beyond it
//                          first reads there, as a line of JSON, what an archive made before holds, or
//                          null, collects what has changed since alone, and adds a file to the tar that
//                          says which parts it left out (src/backup/beyond.js); where it
//                          leaves out the release in use, built before the last purge or none
//                          yet, it says `without the release in use:` and why. It runs in a
//                          container of the `collect` service's, which has neither the backup's
//                          secrets nor its way out
//   snapshots <n> [--every-site]
//                          the archives' snapshots destination <n> holds, oldest first, as JSON,
//                          { destination, snapshots: [{ id, short, time }] }; with --every-site
//                          whatever site each is of, its name with it, `site`, as a restore reads
//                          them, whose folder may go by another name than its site
//   dump <n> <ID>          the archive the snapshot <ID> of destination <n> holds, on its standard
//                          output, of the site KONZILO_SITE names, as each of these is
//   purges <n>             the record of purges destination <n> holds, as JSON, { purges }
//   unsent                 the purges handed over and not yet noted at every destination, as a
//                          record of purges in JSON, which it leaves where they are; run, as
//                          `parts` is, in a container of the `collect` service's
//
// Every line it writes on standard error is `konzilo-backup:` and a diagnostic, as GNU writes one,
// and standard output holds what a command gives alone; a collection or a request it refuses ends
// it with 3, its last line saying why after `refused:`; what broke in its own code ends it with 1,
// after `error:` and the stack, and a file its settings name that it cannot read with 1 too, said
// as a Unix program says one, `<file>: No such file or directory`; a signal that stops it ends it
// with 128 and the signal's number, as a shell has it.

import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { constants, tmpdir } from 'node:os';

import { folderTar } from '../src/archive/files.js';
import { instructionOf } from '../src/archive/instruction.js';
import { Refusal } from '../src/archive/refusal.js';
import { coreVersion } from '../src/archive/version.js';
import { noteCollection, writeArchiveBeyond } from '../src/backup/beyond.js';
import { archivesInHandSince, collectParts, FOLDERS, holdArchive, letArchiveGo, partsMissing, runFolder, sweepLeft } from '../src/backup/collect.js';
import { backupDestinations, shownOf } from '../src/backup/destinations.js';
import { ARCHIVE_WITHOUT_RELEASE, diagnostic, Unreadable, WITHOUT_RELEASE } from '../src/backup/diagnostics.js';
import { RENEW } from '../src/backup/limits.js';
import { backupMarks, collectionFor, markOfCollection } from '../src/backup/marks.js';
import { backupProgram } from '../src/backup/program.js';
import { purgesFile, recordWith } from '../src/backup/purges.js';
import { readySsh, resticCalls, resticOf } from '../src/backup/restic.js';
import { updateHeldIn } from '../src/backup/update-hold.js';
import { waitSaid } from '../src/backup/waiting.js';
import { buildControl } from '../src/build/record.js';
import { siteDescriptionFileOf } from '../src/built-in-templates.js';
import { readSiteDescription } from '../src/site-description.js';

const WORK = FOLDERS.work;
// Where the purge's program hands each purge made over, a file each.
const HANDED_OVER = '/purges-made';
const HOME = join(tmpdir(), 'home');
const STATE = join(FOLDERS.backupControl, 'state.json');
const say = (line) => process.stderr.write(diagnostic(line));
const refused = (message) => {
  say(`refused: ${message}`);
  rmSync(own, { recursive: true, force: true });
  process.exit(3);
};

const environment = process.env;
const site = environment.KONZILO_SITE;
const [command = 'run', ...rest] = process.argv.slice(2);
// This run's collection, by which its marks are its own, apart from any other run's, the backup at
// its time and one asked for by `now`, in the same container, among them.
const collection = collectionFor(command === 'parts' ? 'export' : 'backup');
// Whether an update takes this backup, which keeps each snapshot until the update has ended, or this
// archive, for itself.
const keeps = command === 'now' && rest.includes('--keep');
const ofUpdate = keeps || (command === 'parts' && rest.includes('--of-update'));
// This run's own folder in the backup's work, for the parts it collects and the archive it writes,
// renewed while it runs, so that the backup's sweep takes away one a killed run left.
const own = runFolder(WORK, collection);
let renewingOwn = null;
async function ownWork() {
  await mkdir(own, { recursive: true });
  renewingOwn ??= setInterval(() => utimes(own, new Date(), new Date()).catch(() => {}), RENEW);
  renewingOwn.unref();
  return own;
}

// The next line of this run's standard input, or null once that has ended.
let lines = null;
async function nextLine() {
  lines ??= createInterface({ input: process.stdin })[Symbol.asyncIterator]();
  const { value, done } = await lines.next();
  return done ? null : value;
}

// Lets go of what this run holds, as it is stopped: the saves at once, so that no save waits for
// its hold to end by itself, the builds where its collection holds them, and its own folder.
function leave() {
  backupMarks(FOLDERS.backupControl).release(collection);
  const control = buildControl(FOLDERS.control);
  const builds = control.buildsHeldBy();
  if (markOfCollection(builds, collection)) control.releaseBuildsIf(builds);
  rmSync(own, { recursive: true, force: true });
}
// The calls of restic's this run makes, and the program at its times, where this is it.
const calls = resticCalls();
let atTimes = null;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => {
    const ended = calls.end();
    leave();
    atTimes?.stopped();
    await ended;
    process.exit(128 + constants.signals[signal]);
  });
}

// Each destination, with what its access file sets, a remote of FTP without TLS refused as the
// server's checker refuses it, which a local copy has none of; read, and ssh readied for one over
// SFTP, as the program begins, where what breaks is said as all else it says.
let destinations = [];
let refusals = [];
async function ready() {
  ({ destinations, refusals } = backupDestinations(environment, { readAccess: (path) => readFileSync(path, 'utf8') }));
  for (const { setting, unknown } of destinations) {
    if (unknown.length > 0) say(`warning: ${setting}_ACCESS_FILE names ${unknown.join(', ')}, which neither restic nor rclone reads for a destination, and which is left out`);
  }
  if (destinations.some(({ kind }) => kind === 'sftp')) await readySsh({ home: HOME, sshKey: environment.KONZILO_BACKUP_SSH_KEY_FILE, knownHosts: environment.KONZILO_BACKUP_KNOWN_HOSTS_FILE });
  await mkdir(HOME, { recursive: true });
}

// What this run knows of each destination's keys, by its number, so that it looks at a key once.
const known = new Map();
const resticFor = (destination, { onKeys, written } = {}) => {
  const named = `${destination.setting}, ${shownOf(destination.repository)}`;
  if (!known.has(destination.number)) known.set(destination.number, {});
  return resticOf({ repository: destination.repository, key: environment.KONZILO_BACKUP_KEY_FILE, variables: destination.variables, cache: join(WORK, 'cache'), home: HOME, site, running: calls, known: known.get(destination.number), onKeys, written, onWait: ({ making, ...wait }) => say(waitSaid({ ...wait, what: making ? `whoever makes ${named}, to be done` : `the lock another program holds on ${named}, to go` })) });
};
const numbered = (number) => {
  const destination = destinations.find((one) => String(one.number) === String(number));
  if (!destination) refused(`there is no destination ${number}: ${destinations.length === 0 ? 'the site names none' : `the site names ${destinations.map((one) => one.number).join(', ')}`}${refusals.length > 0 ? `, and refuses ${refusals.map(({ setting }) => setting).join(', ')}` : ''}`);
  return destination;
};

// The hosts the site answers on, as its builder is given them, in the order of its hosts.
const hosts = [...new Set(['KONZILO_SITE_ORIGIN', 'KONZILO_ADMIN_ORIGIN', 'KONZILO_FORGEJO_ORIGIN', 'KONZILO_PREVIEW_ORIGIN'].map((name) => environment[name]).filter(Boolean).map((origin) => new URL(origin).hostname))];

// Collects the parts and writes the whole archive, unlocked, for restic to take, made when its
// parts were; marked in this run's folder from before it begins to collect until it is let go,
// so that no run lets go of a purge it may need at a destination it has yet to reach. Of a run that
// is to make two, `twice`, the first is kept in that folder once it is sent, and the second is made
// after it.
const twice = command === 'now' && rest.includes('--twice');
let earlier = null;
async function archive() {
  const folder = await ownWork();
  const parts = join(folder, 'parts');
  const pass = join(folder, 'pass');
  const file = join(folder, `${site}.konzilo`);
  holdArchive(folder, new Date());
  try {
    const collected = await collectParts({ into: parts, work: pass, collection, ofUpdate, earlier, onNoneKept: () => rm(earlier.file, { force: true }), log: say });
    if (collected.withoutRelease) say(`${ARCHIVE_WITHOUT_RELEASE}${collected.withoutRelease}`);
    const missing = partsMissing([...collected.parts, ...collected.kept], { holds: collected.holds, whole: true });
    if (missing.length > 0) throw new Error(`the site's parts were collected without ${missing.join(', ')}`);
    await rm(file, { force: true });
    const { left } = await writeArchiveBeyond(file, { collected, earlier, kind: 'whole', holds: collected.holds, visitorsLeftOnServer: false, site, made: collected.at, core: coreVersion(), forgejo: environment.KONZILO_FORGEJO_VERSION, hosts, instruction: instructionOf, mtime: 0 });
    return {
      file,
      at: collected.at,
      async done() {
        if (twice && earlier === null) {
          earlier = { ...left, file: join(folder, 'earlier.konzilo') };
          await rename(file, earlier.file);
        } else await rm(file, { force: true });
        letArchiveGo(folder);
      },
    };
  } catch (error) {
    letArchiveGo(folder);
    throw error;
  } finally {
    await rm(parts, { recursive: true, force: true });
    await rm(pass, { recursive: true, force: true });
  }
}

// The site's time zone, which the levels' times are in.
function timeZone() {
  try {
    return readSiteDescription(siteDescriptionFileOf(FOLDERS.site)).timeZone;
  } catch {
    return 'UTC';
  }
}

// How each destination stands, as the editor reads it, kept in the backup's folder across starts.
const writeState = (state) => {
  writeFileSync(`${STATE}.new`, `${JSON.stringify(state)}\n`);
  renameSync(`${STATE}.new`, STATE);
};
const recall = () => {
  try {
    return JSON.parse(readFileSync(STATE, 'utf8'));
  } catch {
    return null;
  }
};

// The purges handed over and not yet noted at every destination, as a record of purges.
async function unsent() {
  const record = { purges: [] };
  for (const name of (await readdir(HANDED_OVER).catch(() => [])).filter((one) => one.endsWith('.json'))) {
    try {
      record.purges = recordWith(record, JSON.parse(await readFile(join(HANDED_OVER, name), 'utf8'))).purges;
    } catch {
      // A file half written, which is none yet.
    }
  }
  return record;
}

const program = () => backupProgram({ destinations, refusals, timeZone: timeZone(), archive, resticFor, handedOver: HANDED_OVER, collectingSince: () => archivesInHandSince(WORK), writeState, recall, sweep: () => sweepLeft({ log: say }), updating: () => updateHeldIn(FOLDERS.backupControl), keepsEach: () => backupMarks(FOLDERS.backupControl).keepsEach(), log: say, warn: say });

try {
  try {
    // `let-go` reaches no destination, so one whose access cannot be read does not keep the mark.
    if (command !== 'let-go') await ready();
  } catch (error) {
    // The program at its times says at each destination that it cannot start, before it ends, so
    // that the editor and the site's status address tell it, whatever Docker does with it next.
    if (command === 'run') program().cannotStart(error);
    throw error;
  }
  if (command === 'run') {
    atTimes = program();
    await atTimes.run();
  } else if (command === 'now') {
    const numbers = rest.filter((one) => !['--keep', '--twice'].includes(one));
    let chosen = numbers.length > 0 ? numbers.map(numbered) : destinations;
    if (chosen.length === 0) refused('the site names no backup destination to back up to');
    if (keeps) backupMarks(FOLDERS.backupControl).keepEach();
    // Backs up to `chosen` and says how each stands, once what this run kept is gone where it makes no
    // other.
    const backUp = async ({ last }) => {
      const state = await program().now(chosen, { keep: keeps });
      if (last) await rm(own, { recursive: true, force: true });
      process.stdout.write(`${JSON.stringify(state)}\n`);
      return state;
    };
    let state = await backUp({ last: !twice });
    if (twice) {
      const again = await nextLine();
      if (again === null) await rm(own, { recursive: true, force: true });
      else {
        chosen = [numbered(again)];
        state = await backUp({ last: true });
      }
      process.stdin.destroy();
    }
    if (state.destinations.some(({ number, failing }) => failing && chosen.some((one) => one.number === number))) process.exit(1);
  } else if (command === 'let-go') {
    backupMarks(FOLDERS.backupControl).keepNoLonger();
  } else if (command === 'parts') {
    const holds = ['site', 'release'].filter((part) => rest.includes(`--${part}`));
    const beyond = rest.includes('--beyond');
    const into = join(await ownWork(), 'parts');
    const pass = join(own, 'pass');
    try {
      const before = beyond ? JSON.parse(await nextLine()) : null;
      const onHeld = async () => {
        if (!rest.includes('--go')) return;
        say('held');
        await nextLine();
      };
      const collected = await collectParts({ into, work: pass, collection, holds: holds.length > 0 ? holds : ['site', 'release'], whole: rest.includes('--whole'), ofUpdate, earlier: before, onHeld, log: say });
      if (beyond) await noteCollection(into, collected);
      if (collected.withoutRelease) say(`${WITHOUT_RELEASE}${collected.withoutRelease}`);
      await pipeline(Readable.from(folderTar(into)), process.stdout);
    } finally {
      await rm(own, { recursive: true, force: true });
      process.stdin.destroy();
    }
  } else if (command === 'snapshots') {
    const destination = numbered(rest[0]);
    const restic = resticFor(destination);
    process.stdout.write(`${JSON.stringify({ destination: shownOf(destination.repository), snapshots: await restic.snapshots({ everySite: rest.includes('--every-site') }) })}\n`);
  } else if (command === 'dump') {
    const restic = resticFor(numbered(rest[0]));
    if (!/^[0-9a-f]{8,64}$/.test(rest[1] ?? '')) refused(`${JSON.stringify(rest[1] ?? '')} names no snapshot: give its ID, as snapshots lists it`);
    await restic.dump(rest[1], process.stdout);
  } else if (command === 'purges') {
    const restic = resticFor(numbered(rest[0]));
    process.stdout.write(purgesFile(await restic.purges()));
  } else if (command === 'unsent') {
    process.stdout.write(purgesFile(await unsent()));
  } else {
    refused(`no command ${command}`);
  }
} catch (error) {
  if (error instanceof Refusal || typeof error?.reason === 'string') refused(error.message);
  say(error instanceof Unreadable ? error.message : `error: ${error?.stack ?? error}`);
  leave();
  process.exit(1);
}
