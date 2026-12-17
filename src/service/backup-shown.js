// How the site's backup stands, as the backup's program says it in the folder it shares with the
// service for editors (ADR 0099), for an Admin, as the *Publishing* page shows a failure: that the
// site has no destination, so that nothing of it is backed up; each destination whose last backup
// failed, by its setting, its repository and the reason, until a backup to it succeeds; and each
// setting the backup did not take, as on a local copy, which no checker refuses before it starts.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { SAVES_HELD } from '../backup/marks.js';

// What the backup's program last said of the destinations in `folder`, or null where it has said
// nothing, as before it first starts.
export function backupStateIn(folder) {
  try {
    return JSON.parse(readFileSync(join(folder, 'state.json'), 'utf8'));
  } catch {
    return null;
  }
}

// Whether the backup holds the saves now, while which the service writes nothing of its own.
export const savesHeldIn = (folder) => existsSync(join(folder, SAVES_HELD));

const text = (value) => (typeof value === 'string' ? value : '');

// What an Admin is shown of `state`, as backupStateIn() reads it: { none, failing, refused }, or
// null where the backup has said nothing.
export function backupShown(state) {
  if (state === null || typeof state !== 'object') return null;
  const destinations = Array.isArray(state.destinations) ? state.destinations : [];
  const refused = (Array.isArray(state.refused) ? state.refused : []).map(({ setting, says }) => ({ setting: text(setting), says: text(says) }));
  return {
    none: destinations.length === 0 && refused.length === 0,
    failing: destinations.filter((one) => one?.failing).map(({ number, destination, failing }) => ({ setting: `KONZILO_BACKUP_${Number(number)}`, destination: text(destination), at: text(failing.at), reason: text(failing.reason), message: text(failing.message) })),
    refused,
  };
}
