// `konzilo restore` (ADR 0099): makes a site's Compose project, the one of the folder it is run in,
// the site a backup holds, on the server that made it or on a new one with the same settings and
// the backup's key, and makes again every purge made since, before the site opens, so that nothing
// purged comes back. It asks the project's backup, in a container of its own, for the snapshot of a
// destination, the newest unless one is named, and for the newest record of purges that
// destination holds; takes the snapshot's archive in by `konzilo import`, which refuses a project
// that holds data unless told to replace it; then starts Forgejo alone, and has the purge's
// program, in a container of its own, make again each purge the snapshot does not note, by the
// instance's token the snapshot holds. Where it made any, it takes the release in use away, which
// may hold what they took, so that the site's first build makes it anew. The start is left to
// `docker compose up --wait`. A project that holds data is refused unless told to replace it,
// before anything is read, as the import refuses it.

import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { purgesRecord } from '../backup/purges.js';
import { dockerOf } from './compose-project.js';
import { importSite } from './import.js';
import { Refusal } from './refusal.js';

// What a restore will not do, said in plain words.
export class RestoreRefusal extends Refusal {}

const REFUSED = 'konzilo-backup: refused: ';

// Runs the backup's program with `args` in a container of the backup's own, its standard output
// into `output`, a stream, or gathered; gives what it wrote, or throws a RestoreRefusal with what
// it refused.
async function backupSays(docker, args, output = null) {
  const child = docker.collect(args);
  child.stdin.end();
  const said = [];
  const out = [];
  child.stderr.on('data', (chunk) => said.push(chunk));
  const written = output ? pipeline(child.stdout, output) : (async () => {
    for await (const chunk of child.stdout) out.push(chunk);
  })();
  const status = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  await written.catch(() => {});
  const lines = Buffer.concat(said).toString().split('\n');
  const refused = lines.findLast((line) => line.startsWith(REFUSED));
  if (status === 3 && refused) throw new RestoreRefusal(refused.slice(REFUSED.length));
  if (status !== 0) throw new Error(`The backup's program failed (${status}): ${lines.join('\n').trim()}`);
  return Buffer.concat(out).toString('utf8');
}

// The snapshots of destination `destination` of the site in `folder`'s project, oldest first:
// { destination, snapshots: [{ id, short, time }] }, `destination` as the settings name it.
export async function snapshotsOf({ folder, destination = 1, docker = dockerOf({ folder }) }) {
  return JSON.parse(await backupSays(docker, ['snapshots', String(destination)]));
}

// A snapshot's moment as an archive's manifest gives one, in UTC to the second, `2026-12-17T03:00:01Z`,
// where restic gives it to the nanosecond.
export const shownMoment = (time) => `${new Date(time).toISOString().slice(0, 19)}Z`;

// The snapshot `chosen` names among `snapshots`, by its ID or the start of it, the newest where it
// names none; or a refusal's words.
export function snapshotChosen(snapshots, chosen) {
  if (snapshots.length === 0) return { refused: 'holds no backup of this site yet' };
  if (chosen === undefined) return { snapshot: snapshots.at(-1) };
  const found = snapshots.filter(({ id }) => id.startsWith(chosen));
  if (found.length === 1) return { snapshot: found[0] };
  return { refused: found.length === 0 ? `holds no snapshot ${chosen}: its snapshots are ${snapshots.map(({ short, id }) => short ?? id.slice(0, 8)).join(', ')}` : `holds several snapshots whose ID begins ${chosen}: give more of it` };
}

// Restores the site in `folder` from destination `destination`, the snapshot `snapshot` names or
// the newest, and gives { destination, snapshot, manifest, made, found }, `made` each purge made
// again and `found` each the snapshot held nothing of, each { at, by, path } or { at, by, passage:
// true }. `replace`: whether a project that holds data is stopped and its data replaced. `log`: a
// line for whoever runs the command.
export async function restoreSite({ folder, destination = 1, snapshot, replace = false, docker = dockerOf({ folder }), log = () => {} }) {
  const project = docker.project();
  // What the project holds before the backup's program, in containers of its own, makes the
  // volumes it mounts, empty, which the import then replaces.
  const held = docker.existing(Object.values(project.volumes));
  if (held.length > 0 && !replace) throw new RestoreRefusal(`this site's Compose project, ${project.name}, holds data already, in ${held.join(', ')}. Give --replace to stop it and replace its data with the backup's, or restore into a project of its own`);
  const listed = await snapshotsOf({ folder, destination, docker });
  const { snapshot: chosen, refused } = snapshotChosen(listed.snapshots, snapshot);
  if (refused) throw new RestoreRefusal(`destination ${destination}, ${listed.destination}, ${refused}`);
  const work = await mkdtemp(join(tmpdir(), 'konzilo-restore-'));
  try {
    log(`reading the snapshot ${chosen.short ?? chosen.id.slice(0, 8)} of destination ${destination}, ${listed.destination}, taken ${shownMoment(chosen.time)}`);
    const file = join(work, `${project.site}.konzilo`);
    await backupSays(docker, ['dump', String(destination), chosen.id], createWriteStream(file));
    const record = purgesRecord(await backupSays(docker, ['purges', String(destination)]));
    const manifest = await importSite({ folder, file, replace: true, docker, log });
    await rm(file, { force: true });
    let again = { made: [], found: [] };
    if (record.purges.length > 0) {
      log('starting Forgejo alone, to make again each purge made since the snapshot');
      docker.compose('up', '--detach', '--wait', 'forgejo');
      again = JSON.parse(docker.runService('purge', ['node', '/konzilo/bin/konzilo-purge.js', 'again'], { input: JSON.stringify(record), volumes: [`${project.volumes.state}:/state:ro`] }).trim().split('\n').at(-1));
      if (again.made.length > 0) {
        log('taking the release in use away, which may hold what the purges took, so that the first build makes it anew');
        docker.run({ image: project.images.core, volumes: { [project.volumes['site-public']]: '/public' }, command: ['sh', '-c', 'rm -rf /public/current /public/by-rules /public/releases'] });
      }
    }
    return { destination: listed.destination, snapshot: chosen, manifest, ...again };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
