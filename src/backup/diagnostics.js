// What the backup's program, bin/konzilo-backup.js, writes before each line of its standard error,
// a diagnostic as GNU writes one, and before the reason of a refusal, by which the commands that run
// it, such as `konzilo update`, read what it said.
export const BACKUP_SAYS = 'konzilo-backup: ';
export const BACKUP_REFUSED = `${BACKUP_SAYS}refused: `;
