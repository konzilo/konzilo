import { getSystemErrorMessage } from 'node:util';

// What the backup's program, bin/konzilo-backup.js, writes before each line of its standard error,
// a diagnostic as GNU writes one, and before the reason of a refusal, by which the commands that run
// it, such as `konzilo update`, read what it said.
export const BACKUP_SAYS = 'konzilo-backup: ';
export const BACKUP_REFUSED = `${BACKUP_SAYS}refused: `;
// What it writes as it begins to wait for something else, before what that is (waiting.js).
export const BACKUP_WAITS = `${BACKUP_SAYS}waiting for `;
// What hears the program's lines one by one and tells `log` those of them that say what it waits for.
export const waitsToldTo = (log) => (line) => line.startsWith(BACKUP_WAITS) && log(line.slice(BACKUP_SAYS.length));
// What a collection for an export says, before why, where it leaves out the release in use.
export const WITHOUT_RELEASE = 'without the release in use: ';
// What a backup says, before why, where the archive it sends leaves out the release in use: in its
// log, and to whoever asked for it by `now`, such as `konzilo update`, which says so in turn.
export const ARCHIVE_WITHOUT_RELEASE = 'the archive leaves out the release in use, and its manifest says it holds the site alone: ';

// `text` as the backup's program writes it on its standard error: each of its lines a diagnostic
// as GNU writes one, after the program's name, those of a message or a stack that runs over
// several lines too.
export const diagnostic = (text) => String(text).split('\n').map((line) => `${BACKUP_SAYS}${line}\n`).join('');

// A file the settings name that the program cannot read, which is no fault of its own code: said
// as a Unix program says one, its path and the system's words for why, as in `konzilo-backup:
// /run/secrets/backup-ssh-key: No such file or directory`, from `error`, the system's error.
export class Unreadable extends Error {
  constructor(error) {
    const why = typeof error.errno === 'number' ? getSystemErrorMessage(error.errno) : error.message;
    super(`${error.path}: ${why.charAt(0).toUpperCase()}${why.slice(1)}`);
    this.path = error.path;
    this.code = error.code;
  }
}
// What a collection says, before it collects anything, where it takes nothing from within the archive
// before it (beyond.js), which whoever holds that archive then lets go of at once.
export const NONE_KEPT = 'a purge was done since the archive before this one, so all of the site is collected anew';
