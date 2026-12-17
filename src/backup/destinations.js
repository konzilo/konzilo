// A site's backup destinations (ADR 0099), as its settings name them: up to three, each a restic
// repository, as restic names one, with its backup level, and the file of what reaches it. One key,
// the backup's, opens every destination, restic's password for each repository, which a restore
// needs too. A destination over SFTP is reached by the backup's SSH key, and known by the server's
// list of known hosts, never taken on trust. Both the settings' checker and the backup's own
// program read them here, so that a server and a local copy refuse the same.
//
//   KONZILO_BACKUP_<n>               the destination: a restic repository of restic's own, SFTP,
//                                    S3, Azure Blob Storage, Google Cloud Storage, OpenStack Swift
//                                    or restic's REST server, one rclone reaches, `rclone:<remote>:
//                                    <path>`, or a folder the backup's container mounts
//   KONZILO_BACKUP_<n>_LEVEL         its level (levels.js), `basic` where empty
//   KONZILO_BACKUP_<n>_ACCESS_FILE   the file of what reaches it, KEY=value lines restic or
//                                    rclone reads, such as AWS_ACCESS_KEY_ID; empty, nothing
//   KONZILO_BACKUP_KEY_FILE          the file of the backup's key
//   KONZILO_BACKUP_SSH_KEY_FILE      the file of the SSH key an SFTP destination is reached by
//   KONZILO_BACKUP_KNOWN_HOSTS_FILE  the file of the SFTP servers' host keys, as ssh lists them
//   KONZILO_BACKUP_TIMES             the custom level's times
//   KONZILO_BACKUP_KEEP              the custom level's counts
//
// Each file setting holds, where a file is given, its path where the program reads it, and is
// empty where none is.

import { CUSTOM, LEVELS, levelOf, timesOf, keepOf } from './levels.js';

// How many destinations a server may name: enough for two companies and a disk of its own.
export const MOST_DESTINATIONS = 3;
export const NUMBERS = Object.freeze(Array.from({ length: MOST_DESTINATIONS }, (unused, at) => at + 1));

// The settings, in the order the checker says its refusals.
export const BACKUP_SETTINGS = Object.freeze([
  ...NUMBERS.flatMap((number) => [`KONZILO_BACKUP_${number}`, `KONZILO_BACKUP_${number}_LEVEL`, `KONZILO_BACKUP_${number}_ACCESS_FILE`]),
  'KONZILO_BACKUP_KEY_FILE',
  'KONZILO_BACKUP_SSH_KEY_FILE',
  'KONZILO_BACKUP_KNOWN_HOSTS_FILE',
  'KONZILO_BACKUP_TIMES',
  'KONZILO_BACKUP_KEEP',
]);

// restic's own backends that reach another machine, by the prefix of a repository, and rclone's.
const KINDS = ['sftp', 's3', 'azure', 'gs', 'swift', 'rest', 'rclone'];
const SUCH_AS = 's3:s3.example.com/bucket/site, sftp:backup@example.org:/srv/backups/site or rclone:remote:site';

const text = (value) => (typeof value === 'string' ? value.trim() : '');

// The kind of the repository `repository`: one of KINDS, `local` for a folder, or null for what
// restic writes no repository to.
export function kindOf(repository) {
  if (repository.startsWith('/') && !repository.includes('\0')) return 'local';
  const kind = /^([a-z0-9]+):./.exec(repository)?.[1];
  return KINDS.includes(kind) ? kind : null;
}

// The address within a repository that restic reaches over HTTP, for `rest:` and `s3:`, or null.
const httpOf = (repository) => /^(?:rest|s3):(https?:\/\/.*)$/.exec(repository)?.[1] ?? null;

// What refuses the destination `repository`, set in `setting`, or null.
function destinationFault(setting, repository) {
  const kind = kindOf(repository);
  if (kind === null) return `${JSON.stringify(repository)} is no destination restic writes: give a restic repository, such as ${SUCH_AS}`;
  const address = httpOf(repository);
  if (address !== null) {
    if (!URL.canParse(address)) return `${JSON.stringify(repository)} names no address restic reaches: give it as ${kind === 'rest' ? 'rest:https://backup.example.org/site' : 's3:https://s3.example.com/bucket/site'}`;
    const url = new URL(address);
    if (url.password !== '') return `${setting} holds a password, which no setting holds, since the environment is no place for a secret: give it in the destination's access file, ${kind === 'rest' ? 'RESTIC_REST_PASSWORD' : 'AWS_SECRET_ACCESS_KEY'}, and leave it out here`;
    if (url.protocol !== 'https:') return `${JSON.stringify(repository)} is reached over plain HTTP, which a backup never is: give its https:// address`;
  }
  return null;
}

// The destinations `environment` names, and what it refuses of them: { destinations, refusals },
// each destination { number, setting, repository, kind, levelName, level, access }, and each
// refusal { setting, says }, in the order of BACKUP_SETTINGS. A destination refused is none.
export function backupDestinations(environment) {
  const refusals = [];
  const refuse = (setting, says) => refusals.push({ setting, says });
  const destinations = [];
  const custom = { times: text(environment.KONZILO_BACKUP_TIMES), keep: text(environment.KONZILO_BACKUP_KEEP) };
  for (const number of NUMBERS) {
    const setting = `KONZILO_BACKUP_${number}`;
    const repository = text(environment[setting]);
    if (repository === '') continue;
    const fault = destinationFault(setting, repository);
    if (fault) {
      refuse(setting, fault);
      continue;
    }
    const levelName = text(environment[`${setting}_LEVEL`]) || 'basic';
    const level = levelName === CUSTOM ? null : levelOf(levelName);
    if (levelName !== CUSTOM && level === null) {
      refuse(`${setting}_LEVEL`, `${JSON.stringify(levelName)} is no backup level: give ${[...Object.keys(LEVELS), CUSTOM].join(', ').replace(/, (?=[^,]*$)/, ' or ')}`);
      continue;
    }
    destinations.push({ number, setting, repository, kind: kindOf(repository), levelName, level, access: text(environment[`${setting}_ACCESS_FILE`]) || null });
  }
  if (destinations.some(({ levelName }) => levelName === CUSTOM)) {
    const named = destinations.filter(({ levelName }) => levelName === CUSTOM).map(({ setting }) => setting).join(' and ');
    if (timesOf(custom.times) === null) refuse('KONZILO_BACKUP_TIMES', `${custom.times === '' ? 'the custom level\'s times are missing' : `${JSON.stringify(custom.times)} are no times`}, which ${named} takes: give each time of day apart by spaces, HH:MM for each day at that time or *:MM for each hour at that minute, such as 02:30 or *:15`);
    if (keepOf(custom.keep) === null) refuse('KONZILO_BACKUP_KEEP', `${custom.keep === '' ? 'the custom level\'s counts are missing' : `${JSON.stringify(custom.keep)} are no counts`}, which ${named} takes: give how many snapshots it keeps, apart by spaces, each once, of last, hourly, daily, weekly, monthly and yearly, such as daily=7 weekly=4`);
    for (const destination of destinations) if (destination.levelName === CUSTOM) destination.level = levelOf(CUSTOM, custom);
  }
  if (destinations.length > 0 && text(environment.KONZILO_BACKUP_KEY_FILE) === '') {
    refuse('KONZILO_BACKUP_KEY_FILE', `the backup's key is missing, which opens ${destinations.length === 1 ? 'its destination' : 'each of its destinations'}: give the file that holds it, restic's password for each repository, which a restore needs too, so keep a copy apart from the server`);
  }
  if (destinations.some(({ kind }) => kind === 'sftp')) {
    if (text(environment.KONZILO_BACKUP_SSH_KEY_FILE) === '') refuse('KONZILO_BACKUP_SSH_KEY_FILE', 'an SFTP destination is reached by the backup\'s SSH key, which is missing: give the file of its private key');
    if (text(environment.KONZILO_BACKUP_KNOWN_HOSTS_FILE) === '') refuse('KONZILO_BACKUP_KNOWN_HOSTS_FILE', 'an SFTP server is known by its host key, never taken on trust, and the list of known hosts is missing: give the file that lists each server\'s key, as ssh-keyscan writes it');
  }
  const order = (setting) => BACKUP_SETTINGS.indexOf(setting);
  refusals.sort((one, other) => order(one.setting) - order(other.setting));
  return { destinations: destinations.filter(({ level }) => level !== null), refusals };
}

// Each refusal of `environment`'s backup settings, { setting, says }, as the settings' checker
// says it.
export const backupRefusals = (environment) => backupDestinations(environment).refusals;
