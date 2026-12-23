// The backup of a site a raise has to keep (ADR 0099): its destinations, each with its level and its
// times, and the snapshots the backup's key opens there, by the backup's own program in the site's
// project. `compose(command)` runs Compose's `command` in the site and gives what it said.

const PROGRAM = 'exec -T backup node /konzilo/bin/konzilo-backup.js';
const said = (text) => JSON.parse(text.trim().split('\n').at(-1));

// Backs the site up now to each of its destinations. An error says which failed, and why.
export async function backedUp(compose) {
  const { destinations } = said(await compose(`${PROGRAM} now`));
  const failed = destinations.filter(({ failing }) => failing);
  if (failed.length > 0) throw new Error(`the backup failed at ${failed.map(({ destination, failing }) => `${destination}: ${failing.message}`).join('; ')}`);
}

// How the backup of the site stands: each destination, { destination, level, times, snapshots }.
export async function backupOf(compose) {
  const { destinations } = said(await compose('exec -T backup cat /backup-control/state.json'));
  const read = [];
  for (const { number, destination, level, times } of destinations) {
    const { snapshots } = said(await compose(`${PROGRAM} snapshots ${number}`));
    read.push({ destination, level, times, snapshots: snapshots.map(({ id, time }) => ({ id, time })) });
  }
  return read;
}
