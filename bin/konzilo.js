#!/usr/bin/env node
// `konzilo`, run in a site's folder on the machine whose Docker runs its Compose project (ADR
// 0006): `konzilo export` writes one archive of the site, the release in use or both, and `konzilo
// import` makes the folder's project the site an archive holds, `konzilo restore` makes it the
// site a backup holds, making again every purge made since (ADR 0099), `konzilo start` starts the
// site once its images' signatures check, `konzilo update` takes a server's site to the commit its
// repository has moved to, bringing the previous version back where the new one does not come up
// (ADR 0013), and `konzilo first-password` gives a person a first password, after a scrubbed
// import where no mail brings one. What it is asked is in src/archive/command.js, and what it does
// in src/archive/export.js, src/archive/import.js and src/update/update.js. A passphrase is asked
// for before anything else is done, so that no one waits on a long export to be asked.
//
// As a command line's conventions have it: -h or --help, anywhere before `--`, which ends the
// options, prints the usage, the command's own after one, and exits 0, as --version prints the
// core's version; a request it cannot take is named, with a hint that names the command's own
// help, and exits 2, a bare `konzilo` among them; what it will not do is said in plain words and
// exits 1; and any other failure, a fault of its own, keeps its stack. Every line it writes on
// standard error is a diagnostic as GNU writes one, its progress among them: the command's name,
// then the message from a lowercase start, its sentences as they are, with no full stop at the end.

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { exportRequest, firstPasswordRequest, importRequest, lockFor, lockWarning, optionsOf, restoreRequest, serverRequest, unlockFor, usageOf, UsageError } from '../src/archive/command.js';
import { exportSite } from '../src/archive/export.js';
import { firstPassword } from '../src/archive/first-password.js';
import { importSite } from '../src/archive/import.js';
import { PassphraseRefusal } from '../src/archive/passphrase.js';
import { Refusal } from '../src/archive/refusal.js';
import { restoreSite, shownMoment, snapshotsOf } from '../src/archive/restore.js';
import { CORE_VERSION } from '../src/archive/version.js';
import { checkImages, serverOf, startSite, updateSite } from '../src/update/update.js';

const log = (line) => process.stderr.write(`konzilo: ${line}\n`);
const args = process.argv.slice(2);
const [command, ...rest] = args;
const folder = process.cwd();

const options = optionsOf(args);
if (options.includes('-h') || options.includes('--help')) {
  process.stdout.write(`${usageOf(command)}\n`);
  process.exit(0);
}
if (options.includes('--version')) {
  process.stdout.write(`${CORE_VERSION}\n`);
  process.exit(0);
}
if (command === undefined) {
  process.stderr.write(`${usageOf()}\n`);
  process.exit(2);
}

try {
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
    const unlock = await unlockFor(file, identities);
    const manifest = await importSite({ folder, file, unlock, replace, log });
    log(`imported the site ${manifest.site}, as made ${manifest.made}. Start it with: docker compose up --wait`);
    if (manifest.visitorsLeftOnServer) log('the archive held no visitors\' data, no form\'s submission and no consent record: the export left it on the server. Changes made here go back to the live site as code, through the site repository, never as an archive');
    if (manifest.kind === 'scrubbed') log('the archive held no password: at that start, on a local copy, people get its known password; elsewhere, where Forgejo sends mail, each gets a link to choose one; otherwise give each a first password with: konzilo first-password <name>');
  } else if (command === 'restore') {
    const request = restoreRequest(rest);
    // On a server, the core's images the site pins are checked before the backup's runs.
    if (existsSync(join(folder, 'server.env'))) {
      log('checking the signatures of the core\'s images the site pins, before any of them runs');
      await checkImages(serverOf({ folder, key: request.key }), { log });
    }
    if (request.list) {
      const { destination, snapshots } = await snapshotsOf({ folder, destination: request.destination });
      log(`destination ${request.destination}, ${destination}, holds ${snapshots.length === 1 ? 'one snapshot' : `${snapshots.length} snapshots`}${snapshots.length > 0 ? ', oldest first, each by its ID and when it was taken' : ''}`);
      for (const { short, id, time } of snapshots) process.stdout.write(`${short ?? id.slice(0, 8)}  ${shownMoment(time)}\n`);
    } else {
      const restored = await restoreSite({ folder, destination: request.destination, snapshot: request.snapshot, replace: request.replace, log });
      const who = ({ by }) => (by.name && by.name !== by.login ? `${by.name} (${by.login})` : by.login);
      const what = (purge) => (purge.path ? `the purge of ${purge.path}` : 'the purge of a passage');
      log(`restored the site ${restored.manifest.site} from the snapshot ${restored.snapshot.short ?? restored.snapshot.id.slice(0, 8)} of destination ${request.destination}, taken ${shownMoment(restored.snapshot.time)}`);
      for (const purge of restored.made) log(`made again ${what(purge)}, asked for by ${who(purge)} at ${purge.at}`);
      for (const purge of restored.found) log(`found nothing of ${what(purge)}, asked for by ${who(purge)} at ${purge.at}, in the snapshot`);
      if (restored.made.length === 0 && restored.found.length === 0) log('no purge was made since the snapshot');
      log('start it with: docker compose up --wait');
      process.stdout.write(`${restored.snapshot.id}\n`);
    }
  } else if (command === 'start') {
    const { key } = serverRequest(command, rest);
    await startSite(serverOf({ folder, key }), { log });
    log('the site is started');
  } else if (command === 'update') {
    const { key } = serverRequest(command, rest);
    await updateSite(serverOf({ folder, key }), { log });
  } else if (command === 'first-password') {
    const { name } = firstPasswordRequest(rest);
    const given = await firstPassword({ folder, name });
    log(`${given.login} signs in with this password once, then chooses their own and sets up a second factor:`);
    process.stdout.write(`${given.password}\n`);
  } else {
    throw new UsageError(command.startsWith('-') ? `unknown option '${command}'` : `unknown command '${command}'`);
  }
} catch (error) {
  if (error instanceof UsageError) {
    const own = ['export', 'import', 'restore', 'start', 'update', 'first-password'].includes(command) ? ` ${command}` : '';
    process.stderr.write(`konzilo: ${error.message}\nTry 'konzilo${own} --help' for more information.\n`);
    process.exit(2);
  }
  if (error instanceof PassphraseRefusal && error.interrupted) process.exit(130);
  if (error instanceof Refusal) {
    log(error.message);
    process.exit(1);
  }
  throw error;
}
