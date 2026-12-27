// What `konzilo export` and `konzilo import` are asked, read from their arguments, refused in plain
// words where a choice is missing or two choices clash. An archive that holds the site is locked or
// left unlocked by an explicit choice each time, with no default: to a key pair's public half, by a
// passphrase typed when asked, never on the command line, or unlocked; and its kind is named each
// time. The release alone asks for neither, since it holds only what visitors see. The flags are
// `age`'s own words for the same choices. Visitors' data, each form's submissions and the consent
// records, comes along with the site unless `--no-visitor-data` leaves it on the server.

import { statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

import { MOST_DESTINATIONS, NUMBERS } from '../backup/destinations.js';
import { MAJOR_FORM } from '../launcher/pick.js';
import { MAJOR } from '../launcher/site.js';
import { ARCHIVE_EXTENSION } from './index.js';
import { identitiesIn, LOCKED_EXTENSION, LOCKED_TO_KEY, lockOn, recipientFault, recipientsIn } from './lock.js';
import { isPersonName } from '../people.js';
import { MODES } from '../update/timer-choice.js';
import { askPassphrase } from './passphrase.js';
import { ArchiveRefusal } from './refusal.js';

// What each command is asked, and what it does, as its usage says.
const USAGES = {
  export: {
    lines: [
      'konzilo export --whole|--scrubbed <lock> [--site-only] [--no-visitor-data] [<file or folder>]',
      'konzilo export --release-only [<file or folder>]',
    ],
    text: `export   writes an archive of the site and the release in use, the site alone with --site-only, or
         the release alone with --release-only, named <site>-<UTC moment>.konzilo where no file is
         given, a file given ending in .konzilo, and .age after that where it is locked, a name
         given too. --whole keeps every secret, so that
         people sign in afterwards as before; --scrubbed keeps none, so that people set new
         passwords where it is imported. The lock is one of:
           --recipient <public key>   locks it to a key pair's public half, age1…, as age-keygen
                                      makes it; --recipients-file <file> reads them from a file
           --passphrase               locks it by a passphrase, typed twice when asked
           --unlocked                 leaves it open to whoever has the file
         and, beside either kind:
           --no-visitor-data          leaves visitors' data, each form's submissions and the consent
                                      records, on the server, out of the archive, as for a copy of
                                      a live site on a developer's own machine`,
  },
  import: {
    lines: ['konzilo import [--replace] [--identity <file>] <file>'],
    text: `import   makes this folder's Compose project the site the archive holds, refusing a project that
         holds data unless given --replace, which stops it and removes its data first. A locked
         archive opens with the secret key in the file --identity names, or with its passphrase,
         typed when asked. On a server, a folder that holds nothing but what konzilo new-site
         made takes the archive's files, and the site's name with them, so that it fills the
         project of that name. --replace never replaces another folder's site, one that is down
         being known by the folders this account has run Konzilo in, nor data under that name
         that nothing tells whose it is. On a computer, clones of one repository and their
         worktrees share the site's local copy. On a server it runs at the release in use, and hands itself to another,
         saying which and why, only where the archive or the site's files need one, or the one in
         use did not come up on the site. It marks the import beside the site's folder while it
         has begun to replace what the site holds and not finished, while which neither start nor
         update starts the site.`,
  },
  restore: {
    lines: [
      'konzilo restore [--destination <n>] [--replace] [--key <file>] [<snapshot>]',
      'konzilo restore --list [--destination <n>] [--key <file>]',
    ],
    text: `restore  makes this folder's Compose project the site a backup holds, the newest snapshot of
         backup destination 1 unless a snapshot's ID, or the start of it, or another destination is
         given, and then makes again every purge made since the snapshot, before the site opens,
         refusing a project that holds data unless given --replace, which stops it and removes its
         data first. On a server, a folder that holds nothing but what konzilo new-site made
         takes the backup's files, and the site's name with them, as import does. Where the
         project holds data and the destination has no backup of its site, or the newest is of a
         site that answered on none of its hosts, it takes one by its ID alone. --list lists the
         snapshots a destination holds, oldest first, each with its site where that is not this
         folder's. On a server, it first checks the signatures of the images of the release in use
         against the core's maintainers' public key, /etc/konzilo/image-signing-key.pub, unless
         --key names another file, as start does, before it runs any of them, and marks the restore
         beside the site's folder until it has finished, while which neither start nor update
         starts the site; and it runs at the release in use, or another where it needs one, as
         import does.`,
  },
  start: {
    lines: ['konzilo start [--key <file>] [--replace]'],
    text: `start    checks the signatures of the images of the release the site runs against the core's
         maintainers' public key, /etc/konzilo/image-signing-key.pub, where the install line puts
         it, unless --key names another file, and starts the site, waiting until every container
         is up. It starts nothing while a restore or an import on the server has not finished.
         Where an update was stopped before it had passed, it finishes it where the new version
         came up, and else, or where bringing the version before it back failed, brings that
         version back first, and exits 4 where that fails. Where that would lose files changed by
         hand since, it always refuses, naming them. Where it would lose what was saved on the site
         since, by the backup taken before the update, it refuses too, saying from when, and how to
         keep it, unless given --replace, which lets what was saved go.`,
  },
  update: {
    lines: ['konzilo update [--key <file>] [--replace] [--release-only | --major <major> | --repository <address>]'],
    text: `update   takes the site on a server to the commit its repository's branch has moved to, where
         it follows one, and to the newest release of the major its files name, never a
         pre-release and never an older release: a newer major its files name is taken, and an
         older one refused. --release-only takes the release alone, the files as they are.
         --major takes a site that runs the built-in templates, and follows no repository, to the
         newest release of a newer major, naming it in the site's package.json in a commit of its
         own. --repository takes the site's files from the repository at <address> from then on,
         whatever the folder held. It checks each file of the release, and then its images'
         signatures, against the key start checks them against; tries the new version beside the
         live site, on a copy of it, and goes no further where the site would be the worse for it,
         such as by a post that is refused; takes a backup to each of the site's backup
         destinations, and changes nothing where none took it, or, where the site names none, a
         whole archive of the site, unlocked, into the folder updates beside the site's,
         /srv/konzilo/updates on a server the install line prepared, which only the account
         reads, and which goes once the update has passed; takes the files, starts the new
         version, and waits until each host that answered before answers again. Where the new
         version moves the site's data, what people save meanwhile waits, half a minute on a small
         site and some minutes on a large one.
         Where the new version does not come up, it brings the previous files and release back
         together, with the backup where Forgejo's or the service's data had moved forward, and
         says what failed; and where an update was stopped before it had passed, or bringing the
         previous version back failed, the next start or update finishes it or brings that version
         back, as start's help says, --replace included, and takes nothing newer then. An update
         tries a release that did not come up on the site again, saying so, and an import or a
         restore passes over it. It exits 0 where it updated the site or found it up to date,
         which its standard output tells apart, updated or up to date, 1 where it refused, having
         changed nothing, 2 where it was asked wrongly, 3 where the new version did not come up
         and the previous one runs again, 4 where bringing the previous one back failed too, or
         waits for a person's word, since something saved could be lost by it, or a fault of the
         server's own, such as a full disk, ended it as the site was switched, and 5 where the new
         version failed its trial, the site as it was.`,
  },
  'auto-update': {
    lines: ['konzilo auto-update [take|tell|off]', 'konzilo auto-update run'],
    text: `auto-update
         sets what the update timer does on a server the install line prepared, by
         KONZILO_AUTO_UPDATE in the site's server.env, or says what it does now where no mode is
         given. take, which the install line sets: it takes each release of the major the site's
         files name, by itself, as konzilo update --release-only does, a patch at once and a minor
         between the hours KONZILO_AUTO_UPDATE_WINDOW names, 03:00-05:00 where it names none, in the
         server's time, and tells the site's Admins by mail. tell: it takes nothing, and tells them
         of each release that waits. off: it does not run, so that nothing asks for a new release.
         A newer major is never taken by itself, and its Admins are told of it once. A release that
         failed is not tried again until a newer one comes or the site's files change. run does once,
         now, what the timer does every five minutes, which is how it runs it: it goes away where
         another command runs on the site, and exits 0 whatever came of what it took, 1 where one of
         its settings or a fault stops it, and 4 where the site may be down. Its journal, on the
         server: journalctl -u konzilo-auto-update.`,
  },
  'first-password': {
    lines: ['konzilo first-password <name>'],
    text: `first-password
         gives the person <name> a new password, printed once, which they change at their first
         sign-in, and removes their second factor, which they set up again then: how people get in
         after a scrubbed import where Forgejo sends no mail, and a reset. The site must be running.`,
  },
  design: {
    lines: ['konzilo design import <file>', 'konzilo design export [<file or folder>]', 'konzilo design previous'],
    text: `design   import gives the site the design in <file>, a zip of a design.json and the files it names,
         or a design.json alone, in the place of the one it has, with its logo, its logo for dark
         backgrounds and its site icon where the design has them. A design with a fault is refused
         whole, each fault said, and one made for an older Konzilo is brought forward. export
         writes the site's design, its logos and its icon as such a zip, named
         <site>-design-<UTC moment>.zip where no file is given. previous brings back the design
         before the one the site has, and given again, the one it replaced. Each save is one
         commit in the site's source repository, by Konzilo's own account, with the name Git has
         for you in its message, and the site is built from it as from any save: where it cannot
         be built, it stays as it was, and the Publishing page says why. The site must be running.`,
  },
};

// The usage of `command`, one of the table's, or of all where it is none.
export function usageOf(command) {
  const shown = Object.hasOwn(USAGES, command) ? [USAGES[command]] : Object.values(USAGES);
  return [
    'Usage, in a site\'s folder:',
    ...shown.flatMap(({ lines }) => lines.map((line) => `  ${line}`)),
    '',
    ...shown.map(({ text }) => text),
    ...(shown.length > 1 ? ['', 'konzilo <command> --help prints that command\'s usage alone, and konzilo --version the version of', 'Konzilo it comes with.'] : []),
  ].join('\n');
}

export const USAGE = usageOf();

// The commands a site's folder is asked here, by the names its usage gives them.
export const SITE_COMMANDS = Object.freeze(Object.keys(USAGES));

// A request the command cannot take, said with what to give instead.
export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

const NOT_ON_THE_COMMAND_LINE = 'a passphrase is never given on the command line, where a shell\'s history keeps it: give --passphrase alone, and type the passphrase when konzilo asks for it';

// The arguments `args` before `--`, which ends the options (POSIX, Utility Syntax Guidelines, 10),
// and every one after it, as given.
export const optionsOf = (args) => (args.includes('--') ? args.slice(0, args.indexOf('--')) : args);

// `args` as { given, rest }: `given` each flag given, among `flags`, with its values where it is
// among `valued`, which take one each, after it or after `=`; `rest` what is no flag, everything
// after `--` among it.
function split(args, flags, valued = {}) {
  const given = new Map();
  const rest = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--') {
      rest.push(...args.slice(index + 1));
      break;
    }
    if (!arg.startsWith('-') || arg === '-') {
      rest.push(arg);
      continue;
    }
    const equals = arg.indexOf('=');
    const flag = equals === -1 ? arg : arg.slice(0, equals);
    if (flag === '--passphrase' && equals !== -1) throw new UsageError(NOT_ON_THE_COMMAND_LINE);
    if (Object.hasOwn(valued, flag)) {
      const value = equals === -1 ? args[(index += 1)] : arg.slice(equals + 1);
      if (value === undefined || value === '' || value.startsWith('--')) throw new UsageError(`${flag} takes ${valued[flag]}`);
      given.set(flag, [...(given.get(flag) ?? []), value]);
    } else if (flags.includes(flag) && equals === -1) {
      given.set(flag, []);
    } else {
      throw new UsageError(`unknown option '${flag}'`);
    }
  }
  return { given, rest };
}

const LOCKS = ['--recipient', '--recipients-file', '--passphrase', '--unlocked'];
const LOCKS_SAID = '--recipient <public key> locks it to a key pair, so that only its secret key opens it; --passphrase locks it by a passphrase, typed when asked; --unlocked leaves it open to whoever has the file';

// The choices of an archive that holds the site, each with why the release alone takes none.
const FOR_THE_SITE = [
  [['--whole', '--scrubbed'], 'It is neither whole nor scrubbed'],
  [LOCKS, 'It is never locked'],
  [['--no-visitor-data'], 'It holds no visitors\' data'],
];

const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

// Whether `path` is a folder that is there.
const isExistingFolder = (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

// What is wrong with `file`, given as where an archive goes, locked where `locked` is true: none
// where it is a folder that is there, by `isFolder`, or a file named as an archive is, `.konzilo`,
// or `.konzilo.age` where it is locked. A passphrase given in its place is named in no refusal.
function fileFault(file, locked, isFolder) {
  if (file === undefined || isFolder(file)) return null;
  const endings = locked ? [ARCHIVE_EXTENSION, `${ARCHIVE_EXTENSION}${LOCKED_EXTENSION}`] : [ARCHIVE_EXTENSION];
  if (endings.some((ending) => file.endsWith(ending) && file.length > ending.length)) return null;
  const neither = `neither a file ending in ${endings.join(' or ')} nor a folder that is there`;
  return locked === 'passphrase'
    ? `the archive's file, as given, is ${neither}. If it is the passphrase: a passphrase is typed when konzilo asks for it, and never given on the command line, where a shell's history keeps it`
    : `${file} is ${neither}`;
}

// What `konzilo export <args>` asks: { holds, kind, visitorsLeftOnServer, lock, file },
// `visitorsLeftOnServer` where the site is held, whether visitors' data stays out of the archive,
// `lock` { by: 'key', recipients, files }, the public keys given and the
// files of them, { by: 'passphrase' } or { by: 'none' }, and null for the release alone.
// `isFolder(path)`: whether `path` is a folder that is there.
export function exportRequest(args, { isFolder = isExistingFolder } = {}) {
  const { given, rest } = split(args, ['--whole', '--scrubbed', '--site-only', '--release-only', '--no-visitor-data', '--passphrase', '--unlocked'], { '--recipient': 'a public key, age1…', '--recipients-file': 'the file of the public keys' });
  if (rest.length > 1) throw new UsageError(`export takes one file or folder, and was given ${rest.length}: ${rest.join(', ')}`);
  const [file] = rest;
  if (given.has('--site-only') && given.has('--release-only')) throw new UsageError('ask for the site alone or the release alone, not both: with neither, the archive holds both');
  const locks = LOCKS.filter((flag) => given.has(flag));
  const named = (request) => {
    const fault = fileFault(file, request.lock?.by === 'passphrase' ? 'passphrase' : request.lock !== null && request.lock.by !== 'none', isFolder);
    if (fault) throw new UsageError(fault);
    return request;
  };
  if (given.has('--release-only')) {
    const forTheSite = FOR_THE_SITE.map(([flags, why]) => [flags.filter((flag) => given.has(flag)), why]).filter(([flags]) => flags.length > 0);
    if (forTheSite.length > 0) throw new UsageError(['the release alone holds only what visitors see', ...forTheSite.map(([, why]) => why), `Leave out ${LIST.format(forTheSite.flatMap(([flags]) => flags))}`].join('. '));
    return named({ holds: ['release'], kind: 'release', lock: null, file });
  }
  if (given.has('--whole') && given.has('--scrubbed')) throw new UsageError('ask for --whole or --scrubbed, not both: a whole archive keeps every secret, and a scrubbed one keeps none');
  if (!given.has('--whole') && !given.has('--scrubbed')) throw new UsageError('say which kind of archive to make: --whole, which keeps every secret, or --scrubbed, which keeps none');
  const kind = given.has('--whole') ? 'whole' : 'scrubbed';
  if (locks.length === 0) throw new UsageError(`say how the archive is locked: ${LOCKS_SAID}`);
  const byKey = given.has('--recipient') || given.has('--recipients-file');
  if ((byKey ? 1 : 0) + (given.has('--passphrase') ? 1 : 0) + (given.has('--unlocked') ? 1 : 0) > 1) throw new UsageError(`choose one lock, not ${locks.join(' and ')}: ${LOCKS_SAID}`);
  const holds = given.has('--site-only') ? ['site'] : ['site', 'release'];
  const visitorsLeftOnServer = given.has('--no-visitor-data');
  if (byKey) {
    const recipients = given.get('--recipient') ?? [];
    for (const recipient of recipients) {
      const fault = recipientFault(recipient);
      if (fault) throw new UsageError(`--recipient cannot lock an archive to ${recipient.startsWith('AGE-SECRET-KEY-') ? 'what it was given' : recipient}: ${fault}`);
    }
    return named({ holds, kind, visitorsLeftOnServer, lock: { by: 'key', recipients, files: given.get('--recipients-file') ?? [] }, file });
  }
  return named({ holds, kind, visitorsLeftOnServer, lock: { by: given.has('--passphrase') ? 'passphrase' : 'none' }, file });
}

// What `konzilo import <args>` asks: { file, replace, identities }, `identities` the files of secret
// keys given.
export function importRequest(args) {
  if (optionsOf(args).some((arg) => arg === '--passphrase' || arg.startsWith('--passphrase='))) {
    throw new UsageError('import asks for the passphrase itself, where the archive is locked by one, and a passphrase is never given on the command line: leave out --passphrase');
  }
  const { given, rest } = split(args, ['--replace'], { '--identity': 'the file of the secret key, as age-keygen writes it' });
  if (rest.length !== 1) throw new UsageError(rest.length === 0 ? 'import takes the archive\'s file' : `import takes one archive's file, and was given ${rest.length}: ${rest.join(', ')}`);
  return { file: rest[0], replace: given.has('--replace'), identities: given.get('--identity') ?? [] };
}

// What `konzilo restore <args>` asks: { list, destination, replace, snapshot, key }, `destination`
// the number of the destination, 1 where none is given, `snapshot` the ID given, or none, and
// `key`, where it is given, the file of the public key a server checks the images' signatures
// against.
export function restoreRequest(args) {
  const { given, rest } = split(args, ['--list', '--replace'], { '--destination': `the number of a backup destination, 1 to ${MOST_DESTINATIONS}`, '--key': 'the file of a public key' });
  const [key, ...keys] = given.get('--key') ?? [];
  if (keys.length > 0) throw new UsageError('restore takes one key');
  const [destination = '1', ...more] = given.get('--destination') ?? [];
  if (more.length > 0) throw new UsageError('restore takes one destination');
  if (!NUMBERS.map(String).includes(destination)) throw new UsageError(`--destination takes the number of a backup destination, 1 to ${MOST_DESTINATIONS}, as KONZILO_BACKUP_1 to KONZILO_BACKUP_${MOST_DESTINATIONS} name them, and was given ${destination}`);
  if (rest.length > 1) throw new UsageError(`restore takes one snapshot, and was given ${rest.length}: ${rest.join(', ')}`);
  if (given.has('--list') && (rest.length > 0 || given.has('--replace'))) throw new UsageError('--list lists the snapshots and restores none: leave out the snapshot and --replace');
  if (rest.length === 1 && !/^[0-9a-f]{4,64}$/.test(rest[0])) throw new UsageError(`${JSON.stringify(rest[0])} is no snapshot's ID: give it, or the start of it, as --list lists it`);
  return { list: given.has('--list'), destination: Number(destination), replace: given.has('--replace'), snapshot: rest[0], ...(key ? { key } : {}) };
}

// The arguments of `konzilo restore` that bring back `snapshot` of the destination `destination`, by
// its ID or the start of it, the project's data replaced where `replace` says so, its images checked
// against the key in the file `key`, where another than the server's is named.
export const restoreArguments = ({ destination, key, replace, snapshot }) => ['restore', ...(replace ? ['--replace'] : []), ...(destination === 1 ? [] : ['--destination', String(destination)]), ...(key ? ['--key', key] : []), snapshot];

// What `konzilo first-password <args>` asks: { name }, the person's account. The password is never
// given, but made and printed, so that no shell's history keeps it.
export function firstPasswordRequest(args) {
  const { rest } = split(args, []);
  if (rest.length === 0) throw new UsageError('first-password takes the name of the person, their account in Forgejo');
  if (rest.length > 1) throw new UsageError('first-password gives one person at a time a first password');
  if (!isPersonName(rest[0])) throw new UsageError(`"${rest[0]}" is no account's name: letters, digits and single dots, dashes or underscores between them`);
  return { name: rest[0] };
}

const DESIGN_STEPS = ['import', 'export', 'previous'];

// What `konzilo design <args>` asks: { step, file }, `import`, `export` or `previous`, and the file
// to import, or, where one is given, the file or folder to export to.
export function designRequest(args) {
  const { rest: [step, ...files] } = split(args, []);
  if (!DESIGN_STEPS.includes(step)) throw new UsageError(`design takes import, export or previous${step === undefined ? '' : `, and was given ${step}`}`);
  if (step === 'previous') {
    if (files.length > 0) throw new UsageError(`design previous takes no argument, and was given ${files.join(', ')}`);
    return { step };
  }
  if (files.length > 1) throw new UsageError(`design ${step} takes one file${step === 'export' ? ' or folder' : ''}, and was given ${files.length}: ${files.join(', ')}`);
  if (step === 'import' && files.length === 0) throw new UsageError('design import takes the design\'s file, a zip or a design.json');
  return { step, file: files[0] };
}

// What `konzilo start <args>` and `konzilo update <args>` ask: { key, replace }, the file of the
// public key the release's files and images are checked against, where another is named, and
// whether what was saved since an update that did not finish may go, the backup taken before it in
// its place; and of `update`, beside them, { releaseOnly, major, repository }, at most one of them
// given.
export function serverRequest(command, args) {
  const update = command === 'update';
  const { given, rest } = split(args, ['--replace', ...(update ? ['--release-only'] : [])], { '--key': 'the file of a public key', ...(update ? { '--major': 'a major of Konzilo', '--repository': 'the address of a repository' } : {}) });
  if (rest.length > 0) throw new UsageError(`${command} takes no ${rest.length === 1 ? 'argument' : 'arguments'}, and was given ${rest.join(', ')}`);
  const [key, ...more] = given.get('--key') ?? [];
  if (more.length > 0) throw new UsageError(`${command} takes one key`);
  const replace = given.has('--replace');
  if (!update) return { key, replace };
  if (['--release-only', '--major', '--repository'].filter((flag) => given.has(flag)).length > 1) throw new UsageError('update takes at most one of --release-only, --major and --repository');
  const [major = null, ...majors] = given.get('--major') ?? [];
  if (majors.length > 0) throw new UsageError('update takes one major');
  if (major !== null && !MAJOR.test(major)) throw new UsageError(`--major takes a major of Konzilo, ${MAJOR_FORM}, and was given ${major}`);
  const [repository = null, ...repositories] = given.get('--repository') ?? [];
  if (repositories.length > 0) throw new UsageError('update takes one repository');
  return { key, replace, releaseOnly: given.has('--release-only'), major, repository };
}

// What `konzilo auto-update <args>` asks: { mode }, the mode to set, or { run: true }, a tick of the
// timer's, or {}, what it does now.
export function autoUpdateRequest(args) {
  const { rest } = split(args, []);
  if (rest.length > 1) throw new UsageError(`auto-update takes one mode, and was given ${rest.length}: ${rest.join(', ')}`);
  const [given] = rest;
  if (given === undefined) return {};
  if (given === 'run') return { run: true };
  if (!MODES.includes(given)) throw new UsageError(`auto-update takes take, tell or off, or run, and was given ${given}`);
  return { mode: given };
}

// A refusal that says `file` cannot be read, for `error`.
const unreadable = (file, error) => new ArchiveRefusal('unreadable', `${file} cannot be read: ${error.code === 'ENOENT' ? 'there is no such file' : error.message.replace(/\.$/, '')}`);

// The text of `file`, or a refusal that says it cannot be read.
const textOf = (file) => readFile(file, 'utf8').catch((error) => {
  throw unreadable(file, error);
});

// The lock an export's `lock` asks for, as writeArchive() takes it: { recipients }, { passphrase }
// or, unlocked, null. A passphrase is asked for at the terminal, twice; `ask` is what asks.
export async function lockFor(lock, { ask = askPassphrase } = {}) {
  if (lock.by === 'none') return null;
  if (lock.by === 'passphrase') {
    return { passphrase: await ask({ confirm: true, none: 'a passphrase is typed when konzilo asks for it, and there is no terminal here to ask at. Lock the archive to a key pair with --recipient, or run konzilo in a terminal' }) };
  }
  const recipients = [...lock.recipients];
  for (const file of lock.files) recipients.push(...recipientsIn(await textOf(file), file));
  return { recipients };
}

// What opens the archive in `file`, as readArchive() takes it, from the files of secret keys
// `identities`, or, where it is locked by a passphrase, that passphrase, asked for at the terminal
// by `ask`; nothing where it is not locked.
export async function unlockFor(file, identities, { ask = askPassphrase } = {}) {
  const lock = await lockOn(file).catch((error) => {
    throw unreadable(file, error);
  });
  if (lock === null) return undefined;
  if (lock.by === 'passphrase') {
    return { passphrase: await ask({ none: 'this archive is locked by a passphrase, typed when konzilo asks for it, and there is no terminal here to ask at. Run konzilo in a terminal' }) };
  }
  if (identities.length === 0) throw new ArchiveRefusal('locked', LOCKED_TO_KEY);
  const keys = [];
  for (const one of identities) keys.push(...identitiesIn(await textOf(one), one));
  return { identities: keys };
}

// The warning the archive an export's `request` asks for, as exportRequest() gives it, is written
// with where its lock asks for one, as a command line's warning is: what lies open, to whom, and
// what to do about it. Null for a key pair, and for the release alone, which has no lock.
export function lockWarning({ lock, kind, visitorsLeftOnServer = false }) {
  if (lock === null) return null;
  const people = 'the names and e-mail addresses of the site\'s people';
  const open = kind === 'whole'
    ? 'every login and key of the site in it: the accounts\' password hashes, their second factors\' keys, Forgejo\'s keys and the instance\'s token'
    : `the personal data in it: ${visitorsLeftOnServer ? people : `visitors' data, each form's submissions and the consent records, and ${people}`}`;
  if (lock.by === 'passphrase') return `warning: whoever has the passphrase can open this archive and read ${open}. Give the passphrase only to whoever is to open the archive, and never send it with the file`;
  if (lock.by !== 'none') return null;
  return `warning: this archive is not locked, so whoever has the file can read ${open}. Keep the file as safe as ${kind === 'whole' ? 'a password' : 'personal data'}, or lock it with --recipient or --passphrase`;
}
