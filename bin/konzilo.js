#!/usr/bin/env node
// `konzilo`, run in a site's folder on the machine whose Docker runs its Compose project (ADR
// 0006): `konzilo export` writes one archive of the site, the release in use or both, and `konzilo
// import` makes the folder's project the site an archive holds, `konzilo restore` makes it the
// site a backup holds, making again every purge made since (ADR 0099), `konzilo start` starts the
// site once its images' signatures check, `konzilo update` takes a server's site to the commit its
// repository has moved to and the newest release of the major its files name, bringing the
// previous files and release back where the new ones do not come up (ADR 0013), and `konzilo
// first-password` gives a person a first password, after a scrubbed import where no mail brings
// one. What it is asked is in src/archive/command.js, and what it does in src/archive/export.js,
// src/archive/import.js and src/update/update.js. A passphrase is asked for before anything else
// is done, so that no one waits on a long export to be asked.
//
// As a command line's conventions have it: -h or --help, anywhere before `--`, which ends the
// options, prints the usage, the command's own after one, and exits 0, as --version prints the
// core's version; a request it cannot take is named, with a hint that names the command's own
// help, and exits 2, a bare `konzilo` among them; what it will not do is said in plain words and
// exits 1; an update that did not come up exits 3 where the previous version runs again, and 4
// where bringing it back failed too; and any other failure, a fault of its own, keeps its stack.
// Every line it writes on standard error is a diagnostic as GNU writes one, its progress among
// them: the command's name, then the message from a lowercase start, its sentences as they are,
// with no full stop at the end.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { exportRequest, firstPasswordRequest, importRequest, lockFor, lockWarning, optionsOf, restoreRequest, serverRequest, unlockFor, usageOf, UsageError } from '../src/archive/command.js';
import { exportSite } from '../src/archive/export.js';
import { firstPassword } from '../src/archive/first-password.js';
import { importSite, OtherMajor } from '../src/archive/import.js';
import { PassphraseRefusal } from '../src/archive/passphrase.js';
import { Refusal } from '../src/archive/refusal.js';
import { restoreSaid, restoreSite, snapshotsOf } from '../src/archive/restore.js';
import { coreVersion } from '../src/archive/version.js';
import { momentOf } from '../src/format/moment.js';
import { keyFileOf } from '../src/launcher/main.js';
import { LauncherRefusal, siteOf } from '../src/launcher/site.js';
import { recordUse, storeOf } from '../src/launcher/store.js';
import { handedArgs, handOver, HandOverRefusal, newerOfMajor, releaseForFiles } from '../src/update/hand-over.js';
import { markedRestore } from '../src/update/restore-mark.js';
import { checkImages, forgetUnfinishedUpdate, serverOf, startSite, UpdateFailure, updateSite } from '../src/update/update.js';
import { DEVELOPER_COMMANDS, developerCommand, developerUsageOf } from '../src/developer/commands.js';
import { KONZILO_COMMANDS } from '../src/konzilo-commands.js';

const log = (line) => process.stderr.write(`konzilo: ${line}\n`);
const args = process.argv.slice(2);
const [command, ...rest] = args;
const folder = process.cwd();

// On a server, a release Konzilo's command runs, rather than a checkout, runs `import` and `restore`
// at the newest release of the major the site's files name, handing them to it where it is newer,
// and records the one that ran them as the release in use once they have passed
// (src/update/hand-over.js); where the site's folder takes the archive's files, of another major,
// they are handed to the newest release of theirs.
const onServer = existsSync(join(folder, 'server.env'));
const released = onServer && Boolean(process.env.KONZILO_RELEASE);
const releases = () => {
  try {
    return { store: storeOf(process.env), address: process.env.KONZILO_RELEASE_ADDRESS, key: readFileSync(keyFileOf(process.env), 'utf8') };
  } catch (error) {
    throw error instanceof LauncherRefusal ? new HandOverRefusal(error.message) : error;
  }
};
// Hands `handed`, the command's arguments, to the release `version`, and ends as it ended.
const handTo = async (version, handed) => {
  let ended;
  try {
    ended = await handOver({ store: storeOf(process.env), version, args: handed, cwd: folder, env: process.env });
  } catch (error) {
    if (!(error instanceof LauncherRefusal)) throw error;
    log(`${error.message}: run konzilo ${handed.join(' ')} again, which Konzilo's command runs by Konzilo ${version}`);
    process.exit(1);
  }
  const { status, signal } = ended;
  if (signal) process.kill(process.pid, signal);
  process.exit(status ?? 1);
};
// Hands the command to a newer release of the site's major, where there is one; where it cannot be
// asked, the release that runs it says why, and goes on.
const newestFirst = async () => {
  if (!released) return;
  let major;
  let given;
  try {
    ({ major } = siteOf(folder));
    given = releases();
  } catch (error) {
    if (!(error instanceof LauncherRefusal || error instanceof HandOverRefusal)) throw error;
    log(`${error.message}: running Konzilo ${coreVersion()}, the release in use`);
    return;
  }
  const newer = await newerOfMajor({ ...given, major, running: coreVersion(), say: log });
  if (newer === null) return;
  log(`Konzilo ${newer}, the newest release of ${major}, takes the ${command} from here`);
  await handTo(newer, args);
};
// What takes the newest release of the major the archive's files name, for the import.
const releaseOf = (major) => releaseForFiles({ ...releases(), folder, major });
// Records the release that ran the command as the one in use, and forgets an update begun on the
// server that did not finish, since the site is now what the archive or the backup held.
const recordRelease = () => {
  if (released) recordUse(storeOf(process.env), folder, coreVersion());
  if (onServer) forgetUnfinishedUpdate(folder);
};

const options = optionsOf(args);
// The usage of `command`, a developer's among them, or of every command.
const usage = (of) => (DEVELOPER_COMMANDS.includes(of) ? developerUsageOf(of) : usageOf(of) + (usageOf(of) === usageOf() ? `\n\n${developerUsageOf()}` : ''));
if (options.includes('-h') || options.includes('--help')) {
  process.stdout.write(`${usage(command)}\n`);
  process.exit(0);
}
if (options.includes('--version')) {
  process.stdout.write(`${coreVersion()}\n`);
  process.exit(0);
}
if (command === undefined) {
  process.stderr.write(`${usage()}\n`);
  process.exit(2);
}

try {
  // A command is taken by the table alone (src/konzilo-commands.js), so that none is taken unlisted.
  if (!KONZILO_COMMANDS.includes(command)) throw new UsageError(command.startsWith('-') ? `unknown option '${command}'` : `unknown command '${command}'`);
  if (command === 'export') {
    const request = exportRequest(rest);
    const warning = lockWarning(request);
    if (warning) log(warning);
    const lock = request.lock && await lockFor(request.lock);
    const made = await exportSite({ folder, file: request.file, holds: request.holds, kind: request.kind, visitorsLeftOnServer: request.visitorsLeftOnServer, lock, log });
    log(`wrote ${made.file}`);
    process.stdout.write(`${made.file}\n`);
  } else if (command === 'import') {
    const { file, replace, identities } = importRequest(rest);
    await newestFirst();
    const unlock = await unlockFor(file, identities);
    const manifest = await importSite({ folder, file, unlock, replace, log, ...(released ? { releaseOf } : {}) });
    recordRelease();
    log(`imported the site ${manifest.site}, as made ${manifest.made}. Start it with: ${onServer ? 'konzilo start' : 'docker compose up --wait'}`);
    if (manifest.visitorsLeftOnServer) log('the archive held no visitors\' data, no form\'s submission and no consent record: the export left it on the server. Changes made here go back to the live site as code, through the site repository, never as an archive');
    if (manifest.kind === 'scrubbed') log('the archive held no password: at that start, on a local copy, people get its known password; elsewhere, where Forgejo sends mail, each gets a link to choose one; otherwise give each a first password with: konzilo first-password <name>');
  } else if (command === 'restore') {
    const request = restoreRequest(rest);
    if (!request.list) await newestFirst();
    // On a server, the core's images the site pins are checked before the backup's runs, and the
    // restore is marked until it has finished, so that nothing starts a site it left half made.
    if (onServer) await checkImages(serverOf({ folder, key: request.key }), { log });
    if (request.list) {
      const { destination, snapshots } = await snapshotsOf({ folder, destination: request.destination });
      log(`destination ${request.destination}, ${destination}, holds ${snapshots.length === 1 ? 'one snapshot' : `${snapshots.length} snapshots`}${snapshots.length > 0 ? ', oldest first, each by its ID and when it was taken' : ''}`);
      for (const { short, id, time } of snapshots) process.stdout.write(`${short ?? id.slice(0, 8)}  ${momentOf(time)}\n`);
    } else {
      const restore = (changing) => restoreSite({ folder, destination: request.destination, snapshot: request.snapshot, replace: request.replace, log, changing, ...(released ? { releaseOf } : {}) });
      const restored = await (onServer ? markedRestore(folder, restore) : restore());
      recordRelease();
      for (const line of restoreSaid(restored, request.destination, { server: onServer })) log(line);
      process.stdout.write(`${restored.snapshot.id}\n`);
    }
  } else if (command === 'start') {
    const { key } = serverRequest(command, rest);
    await startSite(serverOf({ folder, key }), { log });
    log('the site is started');
  } else if (command === 'update') {
    const { key, releaseOnly, major, repository } = serverRequest(command, rest);
    const { updated } = await updateSite(serverOf({ folder, key }), { log, releaseOnly, major, repository });
    process.stdout.write(`${updated ? 'updated' : 'up to date'}\n`);
  } else if (command === 'first-password') {
    const { name } = firstPasswordRequest(rest);
    const given = await firstPassword({ folder, name });
    log(`${given.login} signs in with this password once, then chooses their own and sets up a second factor:`);
    process.stdout.write(`${given.password}\n`);
  } else if (DEVELOPER_COMMANDS.includes(command)) {
    // A site's folder as Konzilo's command names it (src/launcher), else the working folder; the
    // release in use as it names it, else this one's.
    const gitConfig = (key) => {
      try {
        return execFileSync('git', ['config', key], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      } catch {
        return '';
      }
    };
    process.exitCode = await developerCommand(command, rest, { folder, site: process.env.KONZILO_SITE_DIR || folder, release: process.env.KONZILO_RELEASE || coreVersion(), env: process.env, log, say: (text) => process.stdout.write(text), gitConfig });
  } else {
    throw new Error(`konzilo lists the command ${command}, and takes it nowhere`);
  }
} catch (error) {
  if (error instanceof UsageError) {
    const own = KONZILO_COMMANDS.includes(command) ? ` ${command}` : '';
    process.stderr.write(`konzilo: ${error.message}\nTry 'konzilo${own} --help' for more information.\n`);
    process.exit(2);
  }
  if (error instanceof OtherMajor && released) {
    log(`${error.message}: Konzilo ${error.version} takes the ${command} from here`);
    await handTo(error.version, handedArgs(args));
  }
  if (error instanceof PassphraseRefusal && error.interrupted) process.exit(130);
  // An update that did not come up, or was stopped half way, after the previous version came back,
  // 3, or not, 4, as its help says, for a timer to tell from a refusal, which changed nothing.
  if (error instanceof UpdateFailure) {
    log(error.message);
    process.exit(error.broughtBack ? 3 : 4);
  }
  if (error instanceof Refusal) {
    log(error.message);
    process.exit(1);
  }
  throw error;
}
