// `konzilo restore` (ADR 0099): makes a site's Compose project, the one of the folder it is run in,
// the site a backup holds, on the server that made it or on a new one with the same settings and
// the backup's key, and makes again every purge made since, before the site opens, so that nothing
// purged comes back. It asks the project's backup, in a container of its own, for the snapshots of
// a destination; where the project holds data, stops the purge's program, so that no purge is made
// that it would not read, and reads the purges this server made and had not yet noted there; then
// the record of purges that destination holds, which it joins them to; and then the snapshot's
// archive, the newest unless one is named, last, so that whatever the backup does meanwhile, no
// purge made since that snapshot is missed (ADR 0099); takes it in by `konzilo import`, which refuses
// a project that holds data unless told to replace it, and keeps the volume those purges are in,
// so that they stay on disk until the backup has sent them; takes the release in use away where a
// purge was made since the snapshot, which it may hold; then starts Forgejo alone, and has the
// purge's program, in a container of its own, make again each purge the snapshot does not note, by
// the instance's token the snapshot holds, so that the site's first build makes the release anew.
// Where anything fails once the import has begun to replace the project's data, the site is left
// stopped and the restore fails, naming the step; where the import refuses before, or a signal
// stops the restore before, the purge's program runs again as it did. The start is left to
// `konzilo up`, or a server's `konzilo start`. A project that holds data is refused unless told to replace it,
// before anything is read, as the import refuses it. On a server, a site's folder that holds
// nothing but what `konzilo new-site` made takes the snapshot's files, as the import says
// (import.js).

import { createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';

import { BACKUP_REFUSED, waitsToldTo } from '../backup/diagnostics.js';
import { purgesRecord, recordWith } from '../backup/purges.js';
import { momentOf } from '../format/moment.js';
import { dockerOf, startOf } from './compose-project.js';
import { ImportBroke, importSite } from './import.js';
import { onStop, ownFolder } from './own-folder.js';
import { Refusal } from './refusal.js';

// What a restore will not do, or could not finish, said in plain words.
export class RestoreRefusal extends Refusal {}


// Waits for `child`, the backup's program, as compose-project.js starts it, `input` its standard
// input, and its standard output into `output`, a stream, or gathered; gives what it wrote, or
// throws a RestoreRefusal with what it refused. `log`: told what the program waits for meanwhile.
async function backupSays(child, { output = null, input = '', log = () => {} } = {}) {
  // A program that ended before it read its input has closed it: what it said and its status
  // answer for it below, as for any other of its failures.
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  const said = [];
  const out = [];
  child.stderr.on('data', (chunk) => said.push(chunk));
  createInterface({ input: child.stderr }).on('line', waitsToldTo(log));
  const written = output ? pipeline(child.stdout, output) : (async () => {
    for await (const chunk of child.stdout) out.push(chunk);
  })();
  const status = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  await written.catch(() => {});
  const lines = Buffer.concat(said).toString().split('\n');
  const refused = lines.findLast((line) => line.startsWith(BACKUP_REFUSED));
  if (status === 3 && refused) throw new RestoreRefusal(refused.slice(BACKUP_REFUSED.length));
  if (status !== 0) throw new Error(`The backup's program failed (${status}): ${lines.join('\n').trim()}`);
  return Buffer.concat(out).toString('utf8');
}

// The snapshots of destination `destination` of the site in `folder`'s project, oldest first:
// { destination, snapshots: [{ id, short, time }] }, `destination` as the settings name it.
export async function snapshotsOf({ folder, destination = 1, docker = dockerOf({ folder }), log = () => {} }) {
  return JSON.parse(await backupSays(docker.backup(['snapshots', String(destination)]), { log }));
}

// The second of the moment `time`, as restic gives one to the nanosecond.
const secondOf = (time) => Math.floor(Date.parse(time) / 1000);

// The start of the ID of a snapshot, as a person is given it.
export const shortOf = ({ short, id }) => short ?? id.slice(0, 8);

// The snapshot `chosen` names among `snapshots`, by its ID or the start of it, the newest where it
// names none; or a refusal's words.
export function snapshotChosen(snapshots, chosen) {
  if (snapshots.length === 0) return { refused: 'holds no backup of this site yet' };
  if (chosen === undefined) return { snapshot: snapshots.at(-1) };
  const found = snapshots.filter(({ id }) => id.startsWith(chosen));
  if (found.length === 1) return { snapshot: found[0] };
  return { refused: found.length === 0 ? `holds no snapshot ${chosen}: its snapshots are ${snapshots.map(shortOf).join(', ')}` : `holds several snapshots whose ID begins ${chosen}: give more of it` };
}

// Restores the site in `folder` from destination `destination`, the snapshot `snapshot` names or
// the newest, and gives { destination, snapshot, manifest, made, found }, `made` each purge made
// again and `found` each the snapshot held nothing of, each { at, by, path } or { at, by, passage:
// true }. `replace`: whether a project that holds data is stopped and its data replaced. `log`: a
// line for whoever runs the command. `changing()`: what runs as the restore begins to change the
// project, as the import begins to replace its data, once all is read, or, where it holds none
// yet, at once (src/update/restore-mark.js). `unchanged()`: what runs where the import refused the
// backup before it changed anything, and a project that held nothing holds nothing again.
// `importArchive`: what takes the archive in, as importSite(), and `files`, { releaseOf, laterOf,
// takingFiles }, what it is handed for a server's site whose folder takes the snapshot's files, or
// that needs a later release to read it, as importSite() takes each, `laterOf` told the snapshot
// chosen too, `snapshot`, as a person names it. `server`: whether the site is a
// server's, which Konzilo's command starts. `signals` and `exit`: what tells of a signal that stops
// the command, and what ends it then, as own-folder.js takes them.
export async function restoreSite({ folder, destination = 1, snapshot, replace = false, docker = dockerOf({ folder }), log = () => {}, changing = () => {}, unchanged = () => {}, importArchive = importSite, files = {}, server = false, signals = process, exit = (status) => process.exit(status) }) {
  const project = docker.project();
  // What the project holds before the backup's program, in containers of its own, makes the
  // volumes it mounts, empty, which the import then replaces.
  const held = docker.existing(Object.values(project.volumes));
  if (held.length > 0 && !replace) throw new RestoreRefusal(`this site's Compose project, ${project.name}, holds data already, in ${held.join(', ')}. Give --replace to stop it and replace its data with the backup's, or restore into a project of its own`);
  // A project that holds nothing is changed by the backup's program's first run, which makes every
  // volume it mounts, empty, which a later start would take for a site.
  if (held.length === 0) changing();
  const listed = await snapshotsOf({ folder, destination, docker, log });
  const { snapshot: chosen, refused } = snapshotChosen(listed.snapshots, snapshot);
  if (refused) throw new RestoreRefusal(`destination ${destination}, ${listed.destination}, ${refused}`);
  const own = await ownFolder('konzilo-restore-', { signals, exit });
  // The purge's program, where the restore stopped it, is started again where the restore ends
  // before it begins to change the project, at its end or as a signal stops it: what lets go of
  // that, or null.
  let purgesHeld = null;
  const startPurgesAgain = () => {
    try {
      docker.compose('start', 'purge');
    } catch (error) {
      log(`the purge's program could not be started again: ${String(error.message ?? error).trim()}; start it with: ${startOf(server)}`);
    }
  };
  // Takes away what the backup's program made of a project that held nothing.
  const emptied = () => {
    try {
      for (const name of docker.existing(Object.values(project.volumes))) docker.removeVolume(name);
      unchanged();
    } catch (error) {
      log(`the empty volumes the backup's program made could not be removed: ${String(error.message ?? error).trim()}`);
    }
  };
  const purgesLetGo = () => {
    purgesHeld?.();
    purgesHeld = null;
  };
  try {
    // The backup runs on meanwhile, noting each purge handed over at every destination before it
    // takes it off the disk, and letting go of a snapshot and the purges no older one needs: so the
    // purges not yet noted are read first, once no purge can be made, then the destination's record,
    // and the snapshot last, which is then still there, and every purge made since it with it.
    let unsent = { purges: [] };
    if (held.length > 0) {
      const running = docker.compose('ps', '--services', '--status', 'running').split('\n').includes('purge');
      // Held before the stop, so that a signal that cuts the stop short starts it again too, which
      // changes nothing where it still runs.
      if (running) purgesHeld = onStop(startPurgesAgain, { signals, exit });
      log('stopping the purge\'s program, so that no purge is made the restore would not make again');
      docker.compose('stop', 'purge');
      // Kept through the import, in the volume they are in, for the backup to send.
      unsent = purgesRecord(await backupSays(docker.collect(['unsent']), { log }));
    }
    const record = unsent.purges.reduce((joined, purge) => recordWith(joined, purge), purgesRecord(await backupSays(docker.backup(['purges', String(destination)]), { log })));
    log(`reading the snapshot ${shortOf(chosen)} of destination ${destination}, ${listed.destination}, taken ${momentOf(chosen.time)}`);
    const file = join(own.folder, `${project.site}.konzilo`);
    await backupSays(docker.backup(['dump', String(destination), chosen.id]), { output: createWriteStream(file, { mode: 0o600 }), log });
    let manifest;
    let begun = false;
    try {
      manifest = await importArchive({ folder, file, source: 'backup', replace: true, keep: ['purges-made'], ...files, ...(files.laterOf ? { laterOf: (given) => files.laterOf({ ...given, snapshot: shortOf(chosen) }) } : {}), changing: () => {
        begun = true;
        purgesLetGo();
        changing();
      }, docker, log });
    } catch (error) {
      if (held.length === 0 && !begun && error instanceof Refusal) emptied();
      if (!(error instanceof ImportBroke)) throw error;
      purgesLetGo();
      leaveStopped(docker);
      throw new RestoreRefusal(`the import of the snapshot broke while ${error.step}: ${error.message.replace(/\.$/, '')}. The site is left stopped, half replaced: do not start it, and restore again once that is put right`);
    }
    purgesLetGo();
    await own.remove();
    let again = { made: [], found: [] };
    if (record.purges.length === 0) return { destination: listed.destination, snapshot: chosen, manifest, ...again };

    let releaseGone = false;
    let step;
    const takeReleaseAway = () => {
      step = 'taking the release in use away';
      docker.run({ image: project.images.core, volumes: { [project.volumes['site-public']]: '/public' }, command: ['sh', '-c', 'rm -rf /public/current /public/by-rules /public/releases'] });
      releaseGone = true;
    };
    try {
      // A purge made since the snapshot, by its moment to the second, may have taken what the
      // release in use holds, so it goes before anything starts.
      if (record.purges.some(({ done }) => secondOf(done) >= secondOf(chosen.time))) {
        log('taking the release in use away, which may hold what a purge made since the snapshot took, so that the first build makes it anew');
        takeReleaseAway();
      }
      log('starting Forgejo alone, to make again each purge made since the snapshot');
      step = 'starting Forgejo';
      docker.compose('up', '--detach', '--wait', 'forgejo');
      step = 'making again the purges made since the snapshot';
      again = JSON.parse(docker.runService('purge', ['node', '/konzilo/bin/konzilo-purge.js', 'again'], { input: JSON.stringify(record), volumes: [`${project.volumes.state}:/state:ro`] }).trim().split('\n').at(-1));
      if (again.made.length > 0 && !releaseGone) takeReleaseAway();
    } catch (error) {
      leaveStopped(docker);
      throw new RestoreRefusal(`the snapshot was taken in, but ${step} failed, so the site may still hold what a purge made since the snapshot took: ${String(error.message ?? error).trim().replace(/\.$/, '')}. The site is left stopped: do not start it, and restore again once that is put right`);
    }
    return { destination: listed.destination, snapshot: chosen, manifest, ...again };
  } finally {
    // The unlocked archive first; then the purge's program, held until it is started, so that a
    // signal meanwhile starts it again too.
    await own.remove();
    if (purgesHeld) {
      startPurgesAgain();
      purgesLetGo();
    }
  }
}

// Stops whatever of the project runs, as a restore that broke leaves it.
function leaveStopped(docker) {
  try {
    docker.compose('stop');
  } catch {
    // Nothing of it runs.
  }
}

// What a restore says it did, `restored` as restoreSite() gives it, from destination `destination`:
// a line each, the snapshot, each purge made again or found nothing of, never the passage, each
// moment as an archive's manifest gives one, that the snapshot holds no release in use where it
// was taken without one, and how to start the site, on a server where `server` says so, whose
// site's folder holds none of the release's Compose files, by Konzilo's command.
export function restoreSaid({ manifest, snapshot, made, found }, destination, { server = false } = {}) {
  const who = ({ by }) => (by.name && by.name !== by.login ? `${by.name} (${by.login})` : by.login);
  const what = (purge) => (purge.path ? `the purge of ${purge.path}` : 'the purge of a passage');
  return [
    `restored the site ${manifest.site} from the snapshot ${shortOf(snapshot)} of destination ${destination}, taken ${momentOf(snapshot.time)}`,
    ...made.map((purge) => `made again ${what(purge)}, asked for by ${who(purge)} at ${momentOf(purge.at)}`),
    ...found.map((purge) => `found nothing of ${what(purge)}, asked for by ${who(purge)} at ${momentOf(purge.at)}, in the snapshot`),
    ...(made.length === 0 && found.length === 0 ? ['no purge was made since the snapshot'] : []),
    ...(Array.isArray(manifest.holds) && !manifest.holds.includes('release') ? ['the snapshot holds no release in use, as the site\'s had been built before a purge or there was none: the site answers once its first build has made one'] : []),
    `start it with: ${startOf(server)}`,
  ];
}
