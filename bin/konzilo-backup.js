#!/usr/bin/env node
// The backup's container's one program (ADR 0099). It alone holds the backup's key, the
// destinations' access and the SSH key that reaches an SFTP destination, each a Compose secret, and
// it mounts each volume an archive takes something of, on a network of its own with a way out that
// nothing else reaches. Run with no argument it sleeps, and wakes at each destination's times
// (src/backup/program.js); the `konzilo` command runs the rest in a container of its own, by
// `docker compose run`, in the site's folder:
//
//   now [<n>…]             backs up now to the destinations numbered, every one where none is,
//                          whatever their times, and says how each stands
//   parts [--site] [--release] [--whole] [--go]
//                          collects the site's parts, the site, the release in use or both, with
//                          Forgejo's keys and `state` where whole, and writes them as a tar on its
//                          standard output, for `konzilo export`; with --go it says `held` once it
//                          holds the saves, and copies once it has read a line on its standard
//                          input, so that whoever asked may make a save meanwhile
//   snapshots <n>          the archives' snapshots destination <n> holds, oldest first, as JSON,
//                          { destination, snapshots: [{ id, short, time }] }
//   dump <n> <ID>          the archive the snapshot <ID> of destination <n> holds, on its standard
//                          output
//   purges <n>             the newest record of purges destination <n> holds, as JSON
//
// Every line it writes on standard error is `konzilo-backup:` and a diagnostic; a collection or
// a request it refuses ends it with 3, its last line saying why after `refused:`.

import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

import { folderTar } from '../src/archive/files.js';
import { writeArchive } from '../src/archive/index.js';
import { instructionOf } from '../src/archive/instruction.js';
import { Refusal } from '../src/archive/refusal.js';
import { CORE_VERSION } from '../src/archive/version.js';
import { collectParts, FOLDERS } from '../src/backup/collect.js';
import { backupDestinations } from '../src/backup/destinations.js';
import { backupMarks, staleCollection } from '../src/backup/marks.js';
import { backupProgram } from '../src/backup/program.js';
import { purgesRecord, purgesFile } from '../src/backup/purges.js';
import { accessOf, plainFtp, readySsh, resticOf } from '../src/backup/restic.js';
import { buildControl } from '../src/build/record.js';
import { readSiteDescriptionWithoutTakenComponents } from '../src/site-description.js';

const WORK = '/backup-work';
const MADE = '/purges-made';
const HOME = '/tmp/home';
const say = (line) => process.stderr.write(`konzilo-backup: ${line}\n`);
const refused = (message) => {
  say(`refused: ${message}`);
  process.exit(3);
};

const environment = process.env;
const site = environment.KONZILO_SITE;
const { destinations, refusals } = backupDestinations(environment);

// Each destination's access, from its file, and what refuses it: a remote of plain FTP.
const accessOfDestination = new Map();
for (const destination of [...destinations]) {
  const { variables, unknown } = destination.access ? accessOf(readFileSync(destination.access, 'utf8')) : { variables: {}, unknown: [] };
  if (unknown.length > 0) say(`warning: ${destination.setting}_ACCESS_FILE names ${unknown.join(', ')}, which neither restic nor rclone reads for a destination, and which is left out`);
  const ftp = plainFtp(destination.repository, variables);
  if (ftp) {
    refusals.push({ setting: `${destination.setting}_ACCESS_FILE`, says: ftp });
    destinations.splice(destinations.indexOf(destination), 1);
    continue;
  }
  accessOfDestination.set(destination.number, variables);
}
if (destinations.some(({ kind }) => kind === 'sftp')) await readySsh({ home: HOME, sshKey: environment.KONZILO_BACKUP_SSH_KEY_FILE, knownHosts: environment.KONZILO_BACKUP_KNOWN_HOSTS_FILE });
await mkdir(HOME, { recursive: true });

const resticFor = (destination) => resticOf({ repository: destination.repository, key: environment.KONZILO_BACKUP_KEY_FILE, variables: accessOfDestination.get(destination.number), cache: join(WORK, 'cache'), home: HOME, site });
const numbered = (number) => {
  const destination = destinations.find((one) => String(one.number) === String(number));
  if (!destination) refused(`there is no destination ${number}: ${destinations.length === 0 ? 'the site names none' : `the site names ${destinations.map((one) => one.number).join(', ')}`}${refusals.length > 0 ? `, and refuses ${refusals.map(({ setting }) => setting).join(', ')}` : ''}`);
  return destination;
};

// The hosts the site answers on, as its builder is given them, in the order of its hosts.
const hosts = [...new Set(['KONZILO_SITE_ORIGIN', 'KONZILO_ADMIN_ORIGIN', 'KONZILO_FORGEJO_ORIGIN', 'KONZILO_PREVIEW_ORIGIN'].map((name) => environment[name]).filter(Boolean).map((origin) => new URL(origin).hostname))];

// Collects the parts and writes the whole archive, unlocked, for restic to take.
async function archive() {
  const parts = join(WORK, 'parts');
  await rm(parts, { recursive: true, force: true });
  await rm(join(WORK, 'pass'), { recursive: true, force: true });
  const listed = await collectParts({ into: parts, work: join(WORK, 'pass'), by: 'backup', log: say });
  const file = join(WORK, 'archive', `${site}.konzilo`);
  await mkdir(join(WORK, 'archive'), { recursive: true });
  await rm(file, { force: true });
  try {
    await writeArchive(file, { kind: 'whole', holds: ['site', 'release'], visitorsLeftOnServer: false, site, made: new Date(), core: CORE_VERSION, forgejo: environment.KONZILO_FORGEJO_VERSION, hosts, instruction: instructionOf, parts: listed, lock: null, mtime: 0 });
  } finally {
    await rm(parts, { recursive: true, force: true });
    await rm(join(WORK, 'pass'), { recursive: true, force: true });
  }
  return { file, done: () => rm(file, { force: true }) };
}

// The site's time zone, which the levels' times are in.
function timeZone() {
  try {
    return readSiteDescriptionWithoutTakenComponents(join(FOLDERS.site, 'site-description.json')).timeZone;
  } catch {
    return 'UTC';
  }
}

const writeState = (state) => {
  const file = join(FOLDERS.backupControl, 'state.json');
  writeFileSync(`${file}.new`, `${JSON.stringify(state)}\n`);
  renameSync(`${file}.new`, file);
};

// What a collection that was stopped left: its marks, and its mark on the builds.
function sweep() {
  const left = backupMarks(FOLDERS.backupControl).sweep();
  if (left) say(`the collection of ${left.by === 'export' ? 'an export' : 'a backup'} that was stopped before it ended, last renewed ${left.at}, is taken away`);
  const control = buildControl(FOLDERS.control);
  if (staleCollection(control.buildsHeldBy()) === true) {
    control.releaseBuilds();
    say('the builds were held back by a collection that was stopped before it ended: its mark is taken away');
  }
}

// Lets go of what a collection by `by` holds, as it is stopped: the saves at once, so that no save
// waits for a mark to go stale.
function leave(by) {
  backupMarks(FOLDERS.backupControl).release(by);
  const control = buildControl(FOLDERS.control);
  try {
    if (JSON.parse(control.buildsHeldBy() ?? 'null')?.backup?.by === by) control.releaseBuilds();
  } catch {
    // Another's mark, which stays.
  }
}

const [command = 'run', ...rest] = process.argv.slice(2);
const by = command === 'parts' ? 'export' : 'backup';
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    leave(by);
    process.exit(signal === 'SIGTERM' ? 0 : 130);
  });
}
const program = () => backupProgram({ destinations, refusals, timeZone: timeZone(), archive, resticFor, made: MADE, writeState, sweep, log: (line) => process.stdout.write(`${line}\n`), warn: (line) => process.stderr.write(`${line}\n`) });

try {
  if (command === 'run') {
    // A backup this container was making when it last stopped is over.
    leave('backup');
    await program().run();
  } else if (command === 'now') {
    const chosen = rest.length > 0 ? rest.map(numbered) : destinations;
    if (chosen.length === 0) refused('the site names no backup destination to back up to');
    const state = await program().now(chosen);
    process.stdout.write(`${JSON.stringify(state)}\n`);
    if (state.destinations.some(({ number, failing }) => failing && chosen.some((one) => one.number === number))) process.exit(1);
  } else if (command === 'parts') {
    const holds = ['site', 'release'].filter((part) => rest.includes(`--${part}`));
    const into = join(WORK, 'export');
    await rm(into, { recursive: true, force: true });
    try {
      const onHeld = async () => {
        if (!rest.includes('--go')) return;
        say('held');
        await new Promise((go) => {
          process.stdin.once('data', go);
          process.stdin.once('end', go);
        });
      };
      await collectParts({ into, work: join(WORK, 'export-pass'), by: 'export', holds: holds.length > 0 ? holds : ['site', 'release'], whole: rest.includes('--whole'), onHeld, log: say });
      await pipeline(Readable.from(folderTar(into)), process.stdout);
    } finally {
      await rm(into, { recursive: true, force: true });
      await rm(join(WORK, 'export-pass'), { recursive: true, force: true });
    }
  } else if (command === 'snapshots') {
    const destination = numbered(rest[0]);
    const restic = resticFor(destination);
    process.stdout.write(`${JSON.stringify({ destination: destination.repository, snapshots: await restic.snapshots() })}\n`);
  } else if (command === 'dump') {
    const restic = resticFor(numbered(rest[0]));
    if (!/^[0-9a-f]{8,64}$/.test(rest[1] ?? '')) refused(`${JSON.stringify(rest[1] ?? '')} names no snapshot: give its ID, as snapshots lists it`);
    await restic.dump(rest[1], process.stdout);
  } else if (command === 'purges') {
    const restic = resticFor(numbered(rest[0]));
    process.stdout.write(purgesFile(purgesRecord(await restic.purges())));
  } else {
    refused(`no command ${command}`);
  }
} catch (error) {
  if (error instanceof Refusal) refused(error.message);
  if (error?.reason) refused(`${error.message}`);
  throw error;
}
