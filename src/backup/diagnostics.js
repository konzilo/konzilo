// What the backup's program, bin/konzilo-backup.js, writes before each line of its standard error,
// a diagnostic as GNU writes one, and before the reason of a refusal, by which the commands that run
// it, such as `konzilo update`, read what it said.
export const BACKUP_SAYS = 'konzilo-backup: ';
export const BACKUP_REFUSED = `${BACKUP_SAYS}refused: `;
// What a collection for an export says, before why, where it leaves out the release in use.
export const WITHOUT_RELEASE = 'without the release in use: ';
// What a backup says, before why, where the archive it sends leaves out the release in use: in its
// log, and to whoever asked for it by `now`, such as `konzilo update`, which says so in turn.
export const ARCHIVE_WITHOUT_RELEASE = 'the archive leaves out the release in use, and its manifest says it holds the site alone: ';

// `text` as the backup's program writes it on its standard error: each of its lines a diagnostic
// as GNU writes one, after the program's name, those of a message or a stack that runs over
// several lines too.
export const diagnostic = (text) => String(text).split('\n').map((line) => `${BACKUP_SAYS}${line}\n`).join('');
