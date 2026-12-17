// How the site's backup stands, as the *Publishing* page tells an Admin (ADR 0099): why a backup to
// a destination failed, in the interface language, by the reason the backup's program names, in
// the catalogue's words alone, whatever restic or the program said, which the backup's log keeps.

import { reasonWords } from '../../backup/reasons.js';
import { say } from '../interface-language.js';

export const backupReasonShown = (reason) => say(reasonWords(reason));
