#!/usr/bin/env node
// `konzilo`, run in a site's folder on the machine whose Docker runs its Compose project (ADR
// 0006): `konzilo export` writes one archive of the site, the release in use or both, and `konzilo
// import` makes the folder's project the site an archive holds, `konzilo restore` makes it the
// site a backup holds, making again every purge made since (ADR 0099), `konzilo start` starts the
// site once its images' signatures check, `konzilo update` takes a server's site to the commit its
// repository has moved to and the newest release of the major its files name, bringing the
// previous files and release back where the new ones do not come up (ADR 0013), `konzilo
// auto-update` says or sets what the update timer does on a server, and runs one tick of it, and
// `konzilo first-password` gives a person a first password, after a scrubbed import where no mail brings
// one, and `konzilo design` takes a design into the site, gives it back and brings back the one before
// (ADR 0100). What it is asked is in src/archive/command.js, and what it does in src/archive/export.js,
// src/archive/import.js and src/update/update.js. A passphrase is asked for before anything else
// is done, so that no one waits on a long export to be asked.
//
// As a command line's conventions have it: -h or --help, anywhere before `--`, which ends the
// options, prints the usage, the command's own after one, and exits 0, as --version prints the
// core's version; a request it cannot take is named, with a hint that names the command's own
// help, and exits 2, a bare `konzilo` among them; what it will not do is said in plain words and
// exits 1; an update that did not come up exits 3 where the previous version runs again, and 4
// where bringing it back failed too, or waits for a person's word, and one whose trial failed, with
// the live site untouched, 5; and any other failure, a fault of its own, keeps its stack.
// Every line it writes on standard error is a diagnostic as GNU writes one, its progress among
// them: the command's name, then the message from a lowercase start, its sentences as they are,
// with no full stop at the end.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { autoUpdateRequest, designRequest, exportRequest, firstPasswordRequest, importRequest, lockFor, lockWarning, optionsOf, restoreArguments, restoreRequest, serverRequest, unlockFor, usageOf, UsageError } from '../src/archive/command.js';
import { exportSite } from '../src/archive/export.js';
import { dockerOf, ProjectRefusal, startOf } from '../src/archive/compose-project.js';
import { firstPassword } from '../src/archive/first-password.js';
import { ImportBroke, importSite, LaterRelease, OtherMajor } from '../src/archive/import.js';
import { PassphraseRefusal } from '../src/archive/passphrase.js';
import { Refusal } from '../src/archive/refusal.js';
import { restoreSaid, restoreSite, shortOf, snapshotsOf } from '../src/archive/restore.js';
import { coreVersion } from '../src/archive/version.js';
import { designOf } from '../src/design/command.js';
import { momentOf } from '../src/format/moment.js';
import { doesToSite } from '../src/launcher/owner.js';
import { shellWord } from '../src/launcher/shell-word.js';
import { nameByBoth } from '../src/launcher/store.js';
import { whyNotHere } from '../src/local-copy-files.js';
import { commandHandOver, handedArgs } from '../src/update/hand-over.js';
import { markedWhile } from '../src/update/restore-mark.js';
import { mustOwn, mustRead, mustRunSites } from '../src/update/site-account.js';
import { holdSite } from '../src/update/site-hold.js';
import { TrialFailure, UpdateFailure } from '../src/update/refusals.js';
import { checkImages } from '../src/update/release-images.js';
import { autoUpdate, noTimerSaid } from '../src/update/timer-mode.js';
import { serverOf, startSite, updateSite } from '../src/update/update.js';
import { DEVELOPER_COMMANDS, developerCommand, developerUsageOf } from '../src/developer/commands.js';
import { KONZILO_COMMANDS } from '../src/konzilo-commands.js';

const log = (line) => process.stderr.write(`konzilo: ${line}\n`);
const args = process.argv.slice(2);
const [command, ...rest] = args;
const folder = process.cwd();

const onServer = existsSync(join(folder, 'server.env'));
// On a server, `import` and `restore` run at the release in use, or are handed to the one what they
// bring back needs, which records itself as the one in use (src/update/hand-over.js), and end as it
// ended.
let held = null;
const handing = commandHandOver({ folder, args, log, held: () => held });
// A site's folder as Konzilo's command names it (src/launcher), for a command that runs from below it.
const site = process.env.KONZILO_SITE_DIR || folder;
// On a server, a command that changes the site, one of the launcher's table (src/launcher/owner.js),
// runs as the account that owns the site's folder `at` (src/update/site-account.js), once what it was
// asked is one it can take, and holds the site against any other until it ends
// (src/update/site-hold.js); one handed on runs by another release than the site's.
const changing = async (at = folder) => {
  if (!existsSync(join(at, 'server.env')) || doesToSite(args) !== 'changes') return;
  mustOwn(at, args);
  held = await holdSite(at, `konzilo ${command}`, { log, release: process.env.KONZILO_HANDED_ON ? undefined : process.env.KONZILO_RELEASE });
};
// A command that reaches the site's Compose project from the folder it is run in, once what it was asked
// is one it can take: refused where that is no site's, or lacks the site's settings.
const inSite = () => {
  const refused = whyNotHere(folder, command, process.env);
  if (refused) throw new ProjectRefusal(refused);
};
const endAs = ({ status, signal }) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(status ?? 1);
};
const atFitting = async () => {
  const ended = await handing.toFitting();
  if (ended) endAs(ended);
};

// Before anything else, `--version` too, by which a site's own script asks where this release lies.
if (process.env.KONZILO_STORE && process.env.KONZILO_RELEASE) nameByBoth(process.env.KONZILO_STORE, process.env.KONZILO_RELEASE);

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
// What the person's Git says of `key`, such as their name, or nothing.
const gitConfig = (key) => {
  try {
    return execFileSync('git', ['config', key], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

if (command === undefined) {
  process.stderr.write(`${usage()}\n`);
  process.exit(2);
}

try {
  // A command is taken by the table alone (src/konzilo-commands.js), so that none is taken unlisted.
  if (!KONZILO_COMMANDS.includes(command)) throw new UsageError(command.startsWith('-') ? `unknown option '${command}'` : `unknown command '${command}'`);
  // On a server, every command that does not change the site runs by the release the site runs,
  // whichever account types it (src/launcher/owners-release.js), but in a checkout, which is none.
  if (existsSync(join(site, 'server.env')) && process.env.KONZILO_RELEASE && doesToSite(args) === 'reads') mustRunSites(site, args);
  if (command === 'export') {
    const request = exportRequest(rest);
    inSite();
    const warning = lockWarning(request);
    if (warning) log(warning);
    const lock = request.lock && await lockFor(request.lock);
    const made = await exportSite({ folder, file: request.file, holds: request.holds, kind: request.kind, visitorsLeftOnServer: request.visitorsLeftOnServer, lock, log });
    log(`wrote ${made.file}`);
    process.stdout.write(`${made.file}\n`);
  } else if (command === 'import') {
    const { file, replace, identities } = importRequest(rest);
    inSite();
    await changing();
    await atFitting();
    const unlock = await unlockFor(file, identities);
    // On a server, marked while it has begun to replace the site's data and not finished, the release
    // that is to run it recorded, as a restore is.
    const bring = async (begins) => {
      const imported = await importSite({ folder, file, unlock, replace, log, changing: begins, ...handing.files });
      handing.done(imported, handedArgs(args));
      return imported;
    };
    const manifest = await (onServer ? markedWhile(folder, bring, handedArgs(args)) : bring());
    log(`imported the site ${manifest.site}, as made ${manifest.made}. Start it with: ${startOf(onServer)}`);
    if (manifest.visitorsLeftOnServer) log('the archive held no visitors\' data, no form\'s submission and no consent record: the export left it on the server. Changes made here go back to the live site as code, through the site repository, never as an archive');
    if (manifest.kind === 'scrubbed') log('the archive held no password: at that start, on a local copy, people get its known password; elsewhere, where Forgejo sends mail, each gets a link to choose one; otherwise give each a first password with: konzilo first-password <name>');
  } else if (command === 'restore') {
    const request = restoreRequest(rest);
    inSite();
    // What only lists the backups runs as any account that can read what it needs.
    if (request.list) {
      if (onServer) mustRead(folder, args, { key: request.key });
    } else {
      await changing();
      await atFitting();
    }
    // On a server, the core's images the site pins are checked before the backup's runs, and the
    // restore is marked until it has finished, so that nothing starts a site it left half made.
    if (onServer) await checkImages(serverOf({ folder, key: request.key }), { log });
    if (request.list) {
      const docker = dockerOf({ folder });
      const { destination, snapshots } = await snapshotsOf({ folder, destination: request.destination, docker, log });
      // A site whose folder goes by another name, or another's in the same destination, by its name.
      const own = docker.project().site;
      const isOther = ({ site: of }) => (of ?? own) !== own;
      log(`destination ${request.destination}, ${destination}, holds ${snapshots.length === 1 ? 'one snapshot' : `${snapshots.length} snapshots`}${snapshots.length > 0 ? `, oldest first, each by its ID and when it was taken${snapshots.some(isOther) ? `, and its site where that is another than ${own}` : ''}` : ''}`);
      for (const one of snapshots) process.stdout.write(`${shortOf(one)}  ${momentOf(one.time)}${isOther(one) ? `  ${one.site}` : ''}\n`);
    } else {
      // Marked by the snapshot chosen, without whose ID a restore over what it left may be refused.
      let again;
      const restore = async (begins) => {
        const brought = await restoreSite({ folder, destination: request.destination, snapshot: request.snapshot, replace: request.replace, log, chosen: (snapshot) => { again = restoreArguments({ ...request, replace: true, snapshot: shortOf(snapshot) }); }, changing: () => begins?.(again), files: handing.files, server: onServer });
        handing.done(brought.manifest, again);
        return brought;
      };
      const restored = await (onServer ? markedWhile(folder, restore) : restore());
      for (const line of restoreSaid(restored, request.destination, { server: onServer })) log(line);
      process.stdout.write(`${restored.snapshot.id}\n`);
    }
  } else if (command === 'start') {
    const { key, replace } = serverRequest(command, rest);
    inSite();
    await changing();
    await startSite(serverOf({ folder, key }), { log, replace });
    log('the site is started');
  } else if (command === 'update') {
    const { key, replace, releaseOnly, major, repository } = serverRequest(command, rest);
    await changing();
    const { updated } = await updateSite(serverOf({ folder, key }), { log, replace, releaseOnly, major, repository });
    process.stdout.write(`${updated ? 'updated' : 'up to date'}\n`);
  } else if (command === 'auto-update') {
    const request = autoUpdateRequest(rest);
    if (onServer) mustOwn(folder, args);
    process.exitCode = await autoUpdate(request, { folder, log, say: (text) => process.stdout.write(text) });
  } else if (command === 'first-password') {
    const { name } = firstPasswordRequest(rest);
    inSite();
    const given = await firstPassword({ folder, name, server: onServer });
    log(`${given.login} signs in with this password once, then chooses their own and sets up a second factor:`);
    process.stdout.write(`${given.password}\n`);
  } else if (command === 'design') {
    const { step, file } = designRequest(rest);
    inSite();
    const design = designOf({ folder, by: gitConfig('user.name'), server: onServer });
    if (step === 'export') {
      const made = await design.export(file);
      log(`wrote ${made}`);
      process.stdout.write(`${made}\n`);
    } else for (const line of await design[step](file)) log(line);
  } else if (DEVELOPER_COMMANDS.includes(command)) {
    await changing(site);
    // The release in use as Konzilo's command names it, else this one's.
    process.exitCode = await developerCommand(command, rest, { folder, site, release: process.env.KONZILO_RELEASE || coreVersion(), env: process.env, log, say: (text) => process.stdout.write(text), gitConfig });
  } else {
    throw new Error(`konzilo lists the command ${command}, and takes it nowhere`);
  }
  const noTimer = ['start', 'update'].includes(command) ? noTimerSaid(folder) : null;
  if (noTimer) log(noTimer);
} catch (error) {
  if (error instanceof UsageError) {
    const own = KONZILO_COMMANDS.includes(command) ? ` ${command}` : '';
    process.stderr.write(`konzilo: ${error.message}\nTry 'konzilo${own} --help' for more information.\n`);
    process.exit(2);
  }
  if (error instanceof OtherMajor || error instanceof LaterRelease) endAs(await handing.toRelease(error));
  if (error instanceof PassphraseRefusal && error.interrupted) process.exit(130);
  // An update that did not come up, or was stopped half way, after the previous version came back,
  // 3, or not, 4, as its help says, for a timer to tell from a refusal, which changed nothing.
  if (error instanceof UpdateFailure) {
    log(error.message);
    process.exit(error.broughtBack ? 3 : 4);
  }
  // One whose trial beside the live site failed, 5, the live site as it was.
  if (error instanceof TrialFailure) {
    log(error.message);
    process.exit(5);
  }
  if (error instanceof ImportBroke) {
    log(`the import broke while ${error.step}: ${error.message.replace(/\.$/, '')}. The site holds neither what it held nor the archive's site whole, so it is not to be started. Once that is put right, run:\n  ${error.first ? `${error.first}\n  ` : ''}${['konzilo', ...handedArgs(args)].map(shellWord).join(' ')}\n  ${startOf(onServer)}`);
    process.exit(1);
  }
  if (error instanceof Refusal) {
    log(error.message);
    process.exit(1);
  }
  throw error;
}
