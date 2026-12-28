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
import { plainFtp, unreadSettings, withoutSettings } from './rclone.js';

// How many destinations a server may name: each one's access file is a Compose secret of its own,
// which Compose names one by one, so that the number is fixed in its files; three is enough for two
// companies and a disk of the server's own.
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

// What a destination's access file may set: what restic reads for S3, Azure, Google Cloud Storage,
// OpenStack Swift and its REST server, and what rclone reads of a remote's settings.
const ACCESS = /^(?:AWS_[A-Z0-9_]+|AZURE_[A-Z0-9_]+|GOOGLE_[A-Z0-9_]+|OS_[A-Z0-9_]+|ST_[A-Z0-9_]+|SWIFT_[A-Z0-9_]+|RESTIC_REST_(?:USERNAME|PASSWORD)|RCLONE_[A-Z0-9_]+)$/;

// The variables the access file `text` sets, { variables, unknown }: each KEY=value line, a value
// in quotes taken without them, but `unknown`, the names neither restic nor rclone reads for a
// destination, which are left out.
export function accessOf(text) {
  const variables = {};
  const unknown = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const [, name, raw] = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed) ?? [];
    if (!name) {
      unknown.push(trimmed.split('=')[0].slice(0, 40));
      continue;
    }
    if (!ACCESS.test(name)) {
      unknown.push(name);
      continue;
    }
    variables[name] = /^(["']).*\1$/.test(raw) ? raw.slice(1, -1) : raw;
  }
  return { variables, unknown };
}

// The kind of the repository `repository`: one of KINDS, `local` for a folder, or null for what
// restic writes no repository to.
export function kindOf(repository) {
  if (repository.startsWith('/') && !repository.includes('\0')) return 'local';
  const kind = /^([a-z0-9]+):./.exec(repository)?.[1];
  return KINDS.includes(kind) ? kind : null;
}

// What of a destination is not shown.
const LEFT_OUT = '…';
// How a destination begins, its kind and the scheme of its address, and the rest, in which a user and a
// password may be written before the host.
const BEGINS = new RegExp(`^((?:(?:${KINDS.join('|')}):)?(?:(?:(?:https?|s?ftp):)?//)?)(.*)$`, 'is');

// The destination `repository` as it is shown, in a log, in the backup's state and to an Admin, with no
// password written into it, also in what restic writes no repository to: none of what one rclone reaches
// sets of its remote, nothing before the last `@`, since a password may hold any character, and no query
// of an address. A lone name before an SFTP server's host is shown, as ssh takes no password there;
// before any other it may be a token.
export function shownOf(repository) {
  const kind = kindOf(repository);
  if (kind === 'local') return repository;
  if (kind === 'rclone') return withoutSettings(repository);
  const [, begins, rest] = BEGINS.exec(repository);
  if (kind === 'sftp' && /^[^:@/]+@[^@]*$/.test(rest)) return repository;
  // What a query, or the settings of a remote without its `rclone:`, begins with.
  const more = /https?:/i.test(begins) ? /[?#].*$/s : kind === null ? /,.*$/s : null;
  // With an `@` in it, either may be of a password.
  if (more?.exec(rest)?.[0].includes('@')) return begins + LEFT_OUT;
  const place = rest.replace(/^.*@/s, `${LEFT_OUT}@`);
  return begins + (more ? place.replace(more, (found) => (found[0] === ',' ? ',' : '?') + LEFT_OUT) : place);
}

// What restic or rclone `said` of the destination `repository`, with nothing of it that is not shown:
// they name one whole where they cannot open it.
export function saidWithout(repository, said) {
  const pieces = shownOf(repository).split(LEFT_OUT);
  const hidden = new RegExp(`^${pieces.map((piece) => RegExp.escape(piece)).join('(.*)')}$`, 's').exec(repository)?.slice(1) ?? [];
  return hidden.reduce((kept, one, at) => {
    if (one === '') return kept;
    // A name before the host may be any word, so it is told by the `@` after it, with the `***` restic
    // puts for a password before that.
    if (pieces[at + 1].startsWith('@')) return kept.replaceAll(`${one}:***@`, `${LEFT_OUT}@`).replaceAll(`${one}@`, `${LEFT_OUT}@`);
    return kept.replaceAll(one, LEFT_OUT).replaceAll(JSON.stringify(one).slice(1, -1), LEFT_OUT);
  }, said);
}

// The address within a repository that restic reaches over HTTP, for `rest:` and `s3:`, or null.
const httpOf = (repository) => /^(?:rest|s3):(https?:\/\/.*)$/i.exec(repository)?.[1] ?? null;
// Whether restic makes out where the destination `repository` of the kind `kind` lies, `address` as
// httpOf() gives it: a REST server by its address, with no query, which restic would write its own paths
// after, or by a socket.
const isReached = (repository, kind, address) => {
  if (address === null) return kind !== 'rest' || /^rest:http\+unix:\/\//i.test(repository);
  return URL.canParse(address) && !(kind === 'rest' && /[?#]/.test(address));
};

// What refuses the destination `repository`, set in `setting`, or null.
function destinationFault(setting, repository) {
  const kind = kindOf(repository);
  if (kind === null) return `${JSON.stringify(shownOf(repository))} is no destination restic writes: give a restic repository, such as ${SUCH_AS}`;
  const address = httpOf(repository);
  if (!isReached(repository, kind, address)) return `${JSON.stringify(shownOf(repository))} names no address restic reaches: give it as ${kind === 'rest' ? 'rest:https://backup.example.org/site' : 's3:https://s3.example.com/bucket/site'}`;
  if (address !== null) {
    const url = new URL(address);
    if (url.password !== '') return `${setting} holds a password, which no setting holds, since the environment is no place for a secret: give it in the destination's access file, ${kind === 'rest' ? 'RESTIC_REST_PASSWORD' : 'AWS_SECRET_ACCESS_KEY'}, and leave it out here`;
    if (url.protocol !== 'https:') return `${JSON.stringify(shownOf(repository))} is reached over plain HTTP, which a backup never is: give its https:// address`;
  }
  // Not repeated, since it may hold a password.
  if (unreadSettings(repository)) return 'rclone cannot read what the destination sets of its remote, as where a quote is not closed, a value that holds a quote or a colon is not quoted, or no colon ends the settings: give the remote\'s settings in the access file, a line for each, RCLONE_CONFIG_<REMOTE>_<OPTION>, such as RCLONE_CONFIG_FILES_TYPE=sftp, and only its name here, rclone:files:<path>';
  return null;
}

// The destinations `environment` names, and what it refuses of them: { destinations, refusals },
// each destination { number, setting, repository, kind, levelName, level, access, variables,
// unknown }, `variables` what its access file sets and `unknown` the names there neither restic nor
// rclone reads, and each refusal { setting, says }, in the order of BACKUP_SETTINGS. A destination
// refused is none. `readAccess(path)`: the text of an access file, by which a destination rclone
// would reach by FTP without TLS is refused too, in whichever form it names it, and one whose
// access file points rclone at a file of its own settings, which no checker reads; where none is
// given, no access file is read.
export function backupDestinations(environment, { readAccess = null } = {}) {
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
    const access = text(environment[`${setting}_ACCESS_FILE`]) || null;
    let read = { variables: {}, unknown: [] };
    if (readAccess) {
      try {
        read = access ? accessOf(readAccess(access)) : read;
      } catch (error) {
        refuse(`${setting}_ACCESS_FILE`, `the access file cannot be read: ${error.code === 'ENOENT' ? 'there is no such file' : error.message}`);
        continue;
      }
      if (Object.hasOwn(read.variables, 'RCLONE_CONFIG')) {
        refuse(`${setting}_ACCESS_FILE`, 'the access file sets RCLONE_CONFIG, which would have rclone read its remotes from a file of its own that nothing here checks: give the remote\'s settings in the access file itself, a line for each, RCLONE_CONFIG_<REMOTE>_<OPTION>, such as RCLONE_CONFIG_DRIVE_TYPE=drive');
        continue;
      }
      const ftp = plainFtp(repository, read.variables);
      if (ftp) {
        refuse(ftp.from === 'access' ? `${setting}_ACCESS_FILE` : setting, ftp.says);
        continue;
      }
    }
    destinations.push({ number, setting, repository, kind: kindOf(repository), levelName, level, access, ...read });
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
// says it, with `readAccess` as backupDestinations() takes it.
export const backupRefusals = (environment, options) => backupDestinations(environment, options).refusals;

// The settings that name a file of the backup's that holds a secret, which no folder every program
// of the site reads may hold.
export const BACKUP_SECRET_FILES = Object.freeze(['KONZILO_BACKUP_KEY_FILE', ...NUMBERS.map((number) => `KONZILO_BACKUP_${number}_ACCESS_FILE`), 'KONZILO_BACKUP_SSH_KEY_FILE']);
