// The backup of a site a raise has to keep (ADR 0099): its destinations, each with its level and when
// in the day it is due, and the snapshots the backup's key opens there, by the backup's own program in the site's
// project. `compose(command)` runs Compose's `command` in the site and gives what it said.

import { settled } from './settled.js';

const PROGRAM = 'exec -T backup node /konzilo/bin/konzilo-backup.js';
const said = (text) => JSON.parse(text.trim().split('\n').at(-1));

// Backs the site up now to each of its destinations, once every purge made is noted there, `wait` as
// settled() takes it. An error says which failed, and why. The backup's program notes a purge within a
// minute, and up to 0.44.0 it could make a new destination in the same seconds as a backup asked for
// now did, after which that destination might never open.
export async function backedUp(compose, { wait } = {}) {
  const left = await settled('every purge', async () => (await compose('exec -T backup ls /purges-made')).split('\n').filter((name) => name.endsWith('.json')), { within: 180_000, wait });
  if (left.length > 0) throw new Error(`the backup's program has not noted ${left.join(', ')} at every destination`);
  const { destinations } = said(await compose(`${PROGRAM} now`));
  const failed = destinations.filter(({ failing }) => failing);
  if (failed.length > 0) throw new Error(`the backup failed at ${failed.map(({ destination, failing }) => `${destination}: ${failing.message}`).join('; ')}`);
}

// How the backup of the site stands: each destination, { destination, level, due, snapshots }, `due`
// the time of day it is due, in UTC, so that the raise gives a site one time a day. A release that does
// not say when says when its next one is, which is the same there; in one that does, the next may be
// one that makes up for a time that passed.
export async function backupOf(compose) {
  const { destinations } = said(await compose('exec -T backup cat /backup-control/state.json'));
  const read = [];
  for (const { number, destination, level, next, due = next } of destinations) {
    const { snapshots } = said(await compose(`${PROGRAM} snapshots ${number}`));
    read.push({ destination, level, due: due?.slice(11, 16) ?? null, snapshots: snapshots.map(({ id, time }) => ({ id, time })) });
  }
  return read;
}
