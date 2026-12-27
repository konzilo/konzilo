// How the site's backup stands, as the backup's program says it in the folder it shares with the
// service for editors (ADR 0099), for an Admin, as the *Publishing* page shows a failure: that the
// site has no destination, so that nothing of it is backed up; each destination whose last backup
// failed, by its setting, its repository and the reason, until a backup to it succeeds, or else one
// whose backup only waits for something else to end, as the reason says; each destination that was
// mended within a week, with how many snapshots were lost; and each
// setting the backup did not take, as on a local copy, which no checker refuses before it starts.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// What the backup's program last said of the destinations in `folder`, or null where it has said
// nothing, as before it first starts.
export function backupStateIn(folder) {
  try {
    return JSON.parse(readFileSync(join(folder, 'state.json'), 'utf8'));
  } catch {
    return null;
  }
}

// How long it is said that a destination was mended, in ms: long enough for an Admin who looks in
// once a week.
const MENDED_SAID = 7 * 24 * 60 * 60_000;

const text = (value) => (typeof value === 'string' ? value : '');

// What an Admin is shown at `now` of `state`, as backupStateIn() reads it: { none, failing, mended,
// refused }, or null where the backup has said nothing.
export function backupShown(state, now = new Date()) {
  if (state === null || typeof state !== 'object') return null;
  const destinations = Array.isArray(state.destinations) ? state.destinations : [];
  const refused = (Array.isArray(state.refused) ? state.refused : []).map(({ setting, says }) => ({ setting: text(setting), says: text(says) }));
  const named = ({ number, destination }) => ({ setting: `KONZILO_BACKUP_${Number(number)}`, destination: text(destination) });
  return {
    none: destinations.length === 0 && refused.length === 0,
    failing: destinations.map((one) => ({ ...one, failing: one?.failing ?? one?.waiting })).filter(({ failing }) => failing).map(({ failing, ...one }) => ({ ...named(one), at: text(failing.at), reason: text(failing.reason), message: text(failing.message) })),
    mended: destinations.filter((one) => one?.mended?.done && now - Date.parse(one.mended.at) < MENDED_SAID).map((one) => ({ ...named(one), at: text(one.mended.at), lost: Number(one.mended.lost) || 0 })),
    refused,
  };
}
