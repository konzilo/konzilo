// `konzilo restore` (ADR 0099): makes a site's Compose project the site a backup holds, on the server
// that made it or on a new one with the same settings and the backup's key, and makes again every
// purge made since, before the site opens, so that nothing purged comes back. The project is the one
// of the folder it is run in, or, where a server's folder that holds nothing but what `konzilo
// new-site` made takes the snapshot's files, the one those name (project-filled.js), since the
// backups go by the site's name, and the folder may go by another. Its steps:
//
//   1. It asks the folder's project's backup, in a container of its own, for the snapshots of a
//      destination, whichever site each is of, and takes the newest unless one is named; but where
//      the folder's project holds data, the newest of its own site alone. While the project holds
//      nothing, the containers that read the destination are of a project of the command's own, so
//      that a restore that ends before it has begun to change the site leaves nothing of it there.
//   2. Where the project to fill holds data, it stops the purge's program there, so that no purge is
//      made that it would not read, and reads the purges this server made and had not yet noted at
//      the destination.
//   3. It reads the record of purges the destination holds, which it joins them to; and then the
//      snapshot's archive, last, so that whatever the backup does meanwhile, no purge made since
//      that snapshot is missed.
//   4. It takes that in by `konzilo import`, and keeps the volume those purges are in, so that they
//      stay on disk until the backup has sent them, and a purge that an Admin has asked for and that
//      was not made, so that the purge's program makes it once the site has been built.
//   5. It takes the release in use away where a purge was made since the snapshot, which it may hold;
//      then starts Forgejo alone, and has the purge's program, in a container of its own, make again
//      each purge the snapshot does not note, by the instance's token the snapshot holds, so that
//      the site's first build makes the release anew.
//
// A project that holds data is refused unless told to replace it, before anything is read, as the
// import refuses it. Where anything fails once the import has begun to replace data, the site is left
// stopped and the restore fails, naming the step; where the import refuses before, or a signal stops
// the restore before, the purge's program runs again as it did. The start is left to `konzilo up`, or
// a server's `konzilo start`.

import { createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';

import { BACKUP_REFUSED, waitsToldTo } from '../backup/diagnostics.js';
import { purgesRecord, recordWith } from '../backup/purges.js';
import { momentOf } from '../format/moment.js';
import { restoreArguments } from './command.js';
import { dockerOf, startOf } from './compose-project.js';
import { ImportBroke, importSite, PURGE_ASKED } from './import.js';
import { onStop, ownFolder } from './own-folder.js';
import { heldIn, mayTakeFiles, projectFilled } from './project-filled.js';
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
  // Why what it wrote could not be kept, as on a full disk, heard at once, since an unheard failure
  // would end this process with the restore's cleanups undone.
  let unwritten = null;
  const written = (output ? pipeline(child.stdout, output) : (async () => {
    for await (const chunk of child.stdout) out.push(chunk);
  })()).catch((error) => (unwritten = error));
  const status = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  await written;
  const lines = Buffer.concat(said).toString().split('\n');
  const refused = lines.findLast((line) => line.startsWith(BACKUP_REFUSED));
  if (status === 3 && refused) throw new RestoreRefusal(refused.slice(BACKUP_REFUSED.length));
  if (unwritten?.syscall) throw unwritten;
  if (status !== 0) throw new Error(`The backup's program failed (${status}): ${lines.join('\n').trim()}`);
  if (unwritten) throw unwritten;
  return Buffer.concat(out).toString('utf8');
}

// The snapshots of destination `destination`, as `reader`, readerOf()'s, reads it,
// `log` told what that waits for.
const readSnapshots = async (reader, destination, log) => JSON.parse(await backupSays(reader.backup(['snapshots', String(destination), '--every-site']), { log }));

// What reads a backup destination by the backup's program, { backup, done }, `backup` as `docker`'s:
// in the site's project `own` where Docker has any of its volumes, `held`, else in one of this
// process's own, which `done()`, or a signal, takes away again, and whatever that made.
function readerOf(docker, own, held, { log, signals, exit }) {
  if (held.length > 0) return { backup: docker.backup, done: () => {} };
  const aside = docker.aside(own.name);
  const remove = () => {
    try {
      aside.remove();
    } catch (error) {
      log(`what the backup was read by could not be taken away: ${String(error.message ?? error).trim()}; it holds nothing of the site, and goes by: docker compose --project-name ${aside.project} down --volumes`);
    }
  };
  let letGo = onStop(remove, { signals, exit });
  return {
    backup: aside.backup,
    done() {
      if (!letGo) return;
      remove();
      letGo();
      letGo = null;
    },
  };
}

// The snapshots of destination `destination`, of whichever site it holds any, oldest first, by the
// backup's program for the site's folder `folder`:
// { destination, snapshots: [{ id, short, time, site }] }, `destination` as the settings name it, and
// `site` the name the site of each goes by, since the folder may go by another (ADR 0006). A project
// that holds nothing yet is left so. `signals` and `exit`: as restoreSite() takes them.
export async function snapshotsOf({ folder, destination = 1, docker = dockerOf({ folder }), log = () => {}, signals = process, exit = (status) => process.exit(status) }) {
  const own = docker.project();
  const reader = readerOf(docker, own, docker.existing(Object.values(own.volumes)), { log, signals, exit });
  try {
    return await readSnapshots(reader, destination, log);
  } finally {
    reader.done();
  }
}

// The second of the moment `time`, as restic gives one to the nanosecond.
const secondOf = (time) => Math.floor(Date.parse(time) / 1000);

// The start of the ID of a snapshot, as a person is given it.
export const shortOf = ({ short, id }) => short ?? id.slice(0, 8);

const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

// The snapshot `chosen` names among `snapshots`, by its ID or the start of it, whichever site it is of;
// where it names none, the newest of the site `site`, the folder's, or, where there is none of it, of
// the one site there is any of; or a refusal's words, as where there are several sites to choose from.
// `fresh`: whether the folder holds no site yet, whose name then says nothing of which it is to be.
// `holds`: whether the folder's project holds data, which no other site's snapshot takes the place of
// unless it is named. `asked`: the command that restores the snapshot of an ID.
export function snapshotChosen(snapshots, chosen, { site, fresh = false, holds = false, asked = (id) => `konzilo restore ${id}` } = {}) {
  if (snapshots.length === 0) return { refused: 'holds no backup of this site yet' };
  if (chosen === undefined) {
    const siteOf = (one) => one.site ?? site;
    const sites = [...new Set(snapshots.map(siteOf))];
    const newest = (of) => snapshots.findLast((one) => siteOf(one) === of);
    if (!fresh && sites.includes(site)) return { snapshot: newest(site) };
    if (!holds && sites.length === 1) return { snapshot: snapshots.at(-1) };
    const why = sites.length === 1
      ? `the backups of one other site alone, and none of this folder's, ${site}, whose data is here`
      : `backups of several sites, and ${sites.includes(site) ? 'this folder holds none of them yet' : `this folder's, ${site}, is none of them`}`;
    return { refused: `holds ${why}: ${LIST.format(sites.map((of) => `${of} (newest ${shortOf(newest(of))}, taken ${momentOf(newest(of).time)})`))}. Give the one to bring back, such as ${asked(shortOf(snapshots.at(-1)))}${holds ? ', which removes this folder\'s site and its data' : ''}` };
  }
  const found = snapshots.filter(({ id }) => id.startsWith(chosen));
  if (found.length === 1) return { snapshot: found[0] };
  return { refused: found.length === 0 ? `holds no snapshot ${chosen}: its snapshots are ${snapshots.map(shortOf).join(', ')}` : `holds several snapshots whose ID begins ${chosen}: give more of it` };
}

// Restores the site in `folder` from destination `destination`, the snapshot `snapshot` names or
// the newest, and gives { destination, snapshot, manifest, made, found }, `made` each purge made
// again and `found` each the snapshot held nothing of, each { at, by, path } or { at, by, passage:
// true }. `replace`: whether a project that holds data is stopped and its data replaced. `log`: a
// line for whoever runs the command. `chosen(snapshot)`: what is told the snapshot once it is
// chosen, before anything is changed, as the command that does the restore again names it.
// `changing()`: what runs as the restore begins to change the project, as the import begins to
// replace its data, once all is read (src/update/restore-mark.js).
// `importArchive`: what takes the archive in, as importSite(), and `files`, { releaseOf, laterOf,
// takingFiles }, what it is handed for a server's site whose folder takes the snapshot's files, or
// that needs a later release to read it, as importSite() takes each, `laterOf` told the snapshot
// chosen too, `snapshot`, as a person names it. `server`: whether the site is a
// server's, which Konzilo's command starts. `signals` and `exit`: what tells of a signal that stops
// the command, and what ends it then, as own-folder.js takes them.
export async function restoreSite({ folder, destination = 1, snapshot, replace = false, docker = dockerOf({ folder }), log = () => {}, chosen: tellChosen = () => {}, changing = () => {}, importArchive = importSite, files = {}, server = false, signals = process, exit = (status) => process.exit(status) }) {
  // The folder's project, as its own files name it.
  const own = docker.project();
  const held = docker.existing(Object.values(own.volumes));
  // The command that restores the snapshot of the ID `id` from there, over what is here where `over`.
  const asked = (id, over = replace) => ['konzilo', ...restoreArguments({ destination, replace: over, snapshot: id })].join(' ');
  const mustBeFree = async (project, given = null) => {
    const refused = await heldIn(project, { folder, docker, own, replace, source: 'backup', snapshot: given });
    if (refused) throw new RestoreRefusal(refused);
  };
  await mustBeFree(own);
  const temporary = await ownFolder('konzilo-restore-', { signals, exit });
  const reader = readerOf(docker, own, held, { log, signals, exit });
  // Docker, whose Compose has the project that is filled, whatever the folder's files say yet.
  let there = docker;
  // The purge's program, where the restore stopped it, is started again where the restore ends
  // before it begins to change the project, at its end or as a signal stops it: what lets go of
  // that, or null.
  let purgesHeld = null;
  const startPurgesAgain = () => {
    try {
      there.compose('start', 'purge');
    } catch (error) {
      log(`the purge's program could not be started again: ${String(error.message ?? error).trim()}; start it with: ${startOf(server)}`);
    }
  };
  const purgesLetGo = () => {
    purgesHeld?.();
    purgesHeld = null;
  };
  try {
    const listed = await readSnapshots(reader, destination, log);
    const takesFiles = await mayTakeFiles(folder);
    const { snapshot: chosen, refused } = snapshotChosen(listed.snapshots, snapshot, { site: own.site, fresh: held.length === 0 && takesFiles, holds: held.length > 0, asked: (id) => asked(id) });
    if (refused) throw new RestoreRefusal(`destination ${destination}, ${listed.destination}, ${refused}`);
    tellChosen(chosen);
    // The name the backup's site goes by, which the folder's takes with the backup's files, and the
    // project that is filled then.
    const site = chosen.site ?? own.site;
    const project = await projectFilled({ folder, docker, own, ...(takesFiles ? { site } : {}) });
    const apart = project.name !== own.name;
    if (apart) {
      there = docker.named(site);
      await mustBeFree(project, { given: snapshot !== undefined, command: asked(shortOf(chosen), true) });
    }
    // Whether what that project holds is this site's, whose purges are then to be made again, and not
    // another's, as where the server's settings name one project for whichever site the folder is.
    const isItsOwn = apart || project.site === own.site;
    const holds = isItsOwn && (apart ? docker.existing(Object.values(project.volumes)) : held).length > 0;
    // The backup runs on meanwhile, noting each purge handed over at every destination before it
    // takes it off the disk, and letting go of a snapshot and the purges no older one needs: so the
    // purges not yet noted are read first, once no purge can be made, then the destination's record,
    // and the snapshot last, which is then still there, and every purge made since it with it.
    let unsent = { purges: [] };
    if (holds) {
      const running = there.compose('ps', '--services', '--status', 'running').split('\n').includes('purge');
      // Held before the stop, so that a signal that cuts the stop short starts it again too, which
      // changes nothing where it still runs.
      if (running) purgesHeld = onStop(startPurgesAgain, { signals, exit });
      log('stopping the purge\'s program, so that no purge is made the restore would not make again');
      there.compose('stop', 'purge');
      // Kept through the import, in the volume they are in, for the backup to send.
      unsent = purgesRecord(await backupSays(there.collect(['unsent']), { log }));
    }
    // A site renamed since the backup has noted its purges under either name.
    let record = { purges: [] };
    for (const name of new Set([site, project.site])) {
      const noted = purgesRecord(await backupSays(reader.backup(['purges', String(destination)], { site: name }), { log }));
      record = noted.purges.reduce((joined, purge) => recordWith(joined, purge), record);
    }
    record = unsent.purges.reduce((joined, purge) => recordWith(joined, purge), record);
    log(`reading the snapshot ${shortOf(chosen)} of destination ${destination}, ${listed.destination}, taken ${momentOf(chosen.time)}${site === own.site ? '' : `, of the site ${site}`}`);
    // A name tells a site from no other of the same name in the destination, as two servers' made with
    // no repository are, both `site`. The hosts it answered on do, but for one that has moved since.
    const refusedBy = ({ hosts }) => {
      if (snapshot !== undefined || held.length === 0 || hosts.some((host) => own.hosts.includes(host))) return null;
      return `destination ${destination}, ${listed.destination}, holds ${shortOf(chosen)} as the newest backup of a site named ${site}, made ${hosts.length > 0 ? `as it answered on ${LIST.format(hosts)}` : 'of one that names no host it answered on'}, while the site here, whose data --replace removes, answers on ${LIST.format(own.hosts)}. It may be another server's of the same name, so nothing is changed. Where it is the one to bring back, give its ID: ${asked(shortOf(chosen))}`;
    };
    const file = join(temporary.folder, 'snapshot.konzilo');
    await backupSays(reader.backup(['dump', String(destination), chosen.id], { site }), { output: createWriteStream(file, { mode: 0o600 }), log });
    reader.done();
    let manifest;
    try {
      manifest = await importArchive({ folder, file, source: 'backup', replace, refusedBy, keep: isItsOwn ? ['purges-made', PURGE_ASKED] : [], ...files, ...(files.laterOf ? { laterOf: (given) => files.laterOf({ ...given, snapshot: shortOf(chosen) }) } : {}), changing: () => {
        purgesLetGo();
        changing();
      }, docker, log });
    } catch (error) {
      if (!(error instanceof ImportBroke)) throw error;
      purgesLetGo();
      leaveStopped(docker);
      throw new RestoreRefusal(`the import of the snapshot broke while ${error.step}: ${error.message.replace(/\.$/, '')}. The site is left stopped, half replaced: do not start it, and restore again once that is put right${error.first ? `, but first take what it left away by ${error.first}` : ''}`);
    }
    purgesLetGo();
    await temporary.remove();
    let again = { made: [], found: [] };
    if (record.purges.length === 0) return { destination: listed.destination, snapshot: chosen, manifest, ...again };

    // As the folder's files name it now.
    const filled = docker.project();
    let releaseGone = false;
    let step;
    const takeReleaseAway = () => {
      step = 'taking the release in use away';
      docker.run({ image: filled.images.core, volumes: { [filled.volumes['site-public']]: '/public' }, command: ['sh', '-c', 'rm -rf /public/current /public/by-rules /public/releases'] });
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
      again = JSON.parse(docker.runService('purge', ['node', '/konzilo/bin/konzilo-purge.js', 'again'], { input: JSON.stringify(record), volumes: [`${filled.volumes.state}:/state:ro`] }).trim().split('\n').at(-1));
      if (again.made.length > 0 && !releaseGone) takeReleaseAway();
    } catch (error) {
      leaveStopped(docker);
      throw new RestoreRefusal(`the snapshot was taken in, but ${step} failed, so the site may still hold what a purge made since the snapshot took: ${String(error.message ?? error).trim().replace(/\.$/, '')}. The site is left stopped: do not start it, and restore again once that is put right`);
    }
    return { destination: listed.destination, snapshot: chosen, manifest, ...again };
  } finally {
    // The unlocked archive first, and what the destination was read by; then the purge's program, held
    // until it is started, so that a signal meanwhile starts it again too.
    await temporary.remove();
    reader.done();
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
    ...made.filter(({ elsewhere }) => elsewhere?.length > 0).map((purge) => `${purge.elsewhere.join(', ')} in Forgejo still holds what ${what(purge)} took: take it away before you start the site, as compose/README.md says, "What keeps a purge from being made"`),
    ...found.map((purge) => `found nothing of ${what(purge)}, asked for by ${who(purge)} at ${momentOf(purge.at)}, in the snapshot`),
    ...(made.length === 0 && found.length === 0 ? ['no purge was made since the snapshot'] : []),
    ...(Array.isArray(manifest.holds) && !manifest.holds.includes('release') ? ['the snapshot holds no release in use, as the site\'s had been built before a purge or there was none: the site answers once its first build has made one'] : []),
    `start it with: ${startOf(server)}`,
  ];
}
