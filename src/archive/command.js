// What `konzilo export` and `konzilo import` are asked, read from their arguments, refused in plain
// words where a choice is missing or two choices clash. An archive that holds the site is locked or
// left unlocked by an explicit choice each time, and its kind is named each time; the release alone
// asks for neither, since it holds only what visitors see.

export const USAGE = `Usage, in a site's folder:
  konzilo export --whole --unlocked [--site-only] [<file or folder>]
  konzilo export --release-only [<file or folder>]
  konzilo import [--replace] <file>

export   writes an archive of the site and the release in use, the site alone with --site-only, or
         the release alone with --release-only, named <site>-<UTC moment>.konzilo where no file is
         given. --whole keeps every secret, so that people sign in afterwards as before, and
         --unlocked leaves the archive open to whoever has the file.
import   makes this folder's Compose project the site the archive holds, refusing a project that
         holds data unless given --replace, which stops it and removes its data first.`;

// A request the command cannot take, said with what to give instead.
export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function split(args, flags) {
  const given = new Set();
  const rest = [];
  for (const arg of args) {
    if (arg.startsWith('--')) {
      if (!flags.includes(arg)) throw new UsageError(`konzilo does not know ${arg}.`);
      given.add(arg);
    } else rest.push(arg);
  }
  return { given, rest };
}

// What `konzilo export <args>` asks: { holds, kind, lock, file }.
export function exportRequest(args) {
  const { given, rest } = split(args, ['--whole', '--unlocked', '--site-only', '--release-only']);
  if (rest.length > 1) throw new UsageError('konzilo export takes one file or folder.');
  const [file] = rest;
  if (given.has('--site-only') && given.has('--release-only')) throw new UsageError('Ask for the site alone or the release alone, not both: with neither, the archive holds both.');
  if (given.has('--release-only')) {
    if (given.has('--whole') || given.has('--unlocked')) throw new UsageError('The release alone holds only what visitors see, and is neither whole nor locked: leave out --whole and --unlocked.');
    return { holds: ['release'], kind: 'release', lock: null, file };
  }
  if (!given.has('--whole')) throw new UsageError('Say which kind of archive to make: --whole, which keeps every secret.');
  if (!given.has('--unlocked')) throw new UsageError('Say how the archive is locked: --unlocked leaves it open to whoever has the file.');
  return { holds: given.has('--site-only') ? ['site'] : ['site', 'release'], kind: 'whole', lock: 'unlocked', file };
}

// What `konzilo import <args>` asks: { file, replace }.
export function importRequest(args) {
  const { given, rest } = split(args, ['--replace']);
  if (rest.length !== 1) throw new UsageError('konzilo import takes the archive\'s file.');
  return { file: rest[0], replace: given.has('--replace') };
}

// The warning an unlocked archive of the site is written with, naming what lies open in it.
export const UNLOCKED_WARNING = 'Warning: this archive is not locked. Whoever has the file has every login and key of the site in it: the accounts\' password hashes, their second factors\' keys, Forgejo\'s keys and the instance\'s token. Keep it as you keep a password.';
