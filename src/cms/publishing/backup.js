// How the site's backup stands, as the *Publishing* page tells an Admin (ADR 0099): why a backup to
// a destination failed, in the interface language, by the reason the backup's program names, and
// what it said where no reason of the catalogues' fits.

import { say } from '../interface-language.js';

const REASONS = {
  key: 'backup.reasonKey',
  unreachable: 'backup.reasonUnreachable',
  purge: 'backup.reasonPurge',
  busy: 'backup.reasonBusy',
  building: 'backup.reasonBuilding',
  'no-release': 'backup.reasonNoRelease',
};

export const backupReasonShown = (reason, message) => say(Object.hasOwn(REASONS, reason) ? REASONS[reason] : 'backup.reasonOther', { message: message ?? '' });
