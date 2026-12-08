#!/usr/bin/env node
// `konzilo`, run in a site's folder on the machine whose Docker runs its Compose project (ADR
// 0006): `konzilo export` writes one archive of the site, the release in use or both, and `konzilo
// import` makes the folder's project the site an archive holds. What it is asked is in
// src/archive/command.js, and what it does in src/archive/export.js and src/archive/import.js. A
// passphrase is asked for before anything else is done, so that no one waits on a long export to
// be asked.

import { ArchiveRefusal } from '../src/archive/index.js';
import { exportRequest, importRequest, lockFor, lockWarning, unlockFor, USAGE, UsageError } from '../src/archive/command.js';
import { ExportRefusal, exportSite } from '../src/archive/export.js';
import { ImportRefusal, importSite } from '../src/archive/import.js';
import { PassphraseRefusal } from '../src/archive/passphrase.js';

const log = (line) => process.stderr.write(`konzilo: ${line}\n`);
const [command, ...args] = process.argv.slice(2);
const folder = process.cwd();

try {
  if (command === 'export') {
    const request = exportRequest(args);
    const warning = request.lock && lockWarning(request.lock, request.kind);
    if (warning) log(warning);
    const lock = request.lock && await lockFor(request.lock);
    const made = await exportSite({ folder, file: request.file, holds: request.holds, kind: request.kind, lock, log });
    log(`Wrote ${made.file}`);
    process.stdout.write(`${made.file}\n`);
  } else if (command === 'import') {
    const { file, replace, identities } = importRequest(args);
    const unlock = await unlockFor(file, identities);
    const manifest = await importSite({ folder, file, unlock, replace, log });
    log(`Imported the site ${manifest.site}, as made ${manifest.made}. Start it with: docker compose up --wait`);
  } else {
    process.stderr.write(`${USAGE}\n`);
    process.exit(command === undefined || command === '--help' ? 0 : 2);
  }
} catch (error) {
  if (error instanceof UsageError) {
    process.stderr.write(`konzilo: ${error.message}\n\n${USAGE}\n`);
    process.exit(2);
  }
  if (error instanceof PassphraseRefusal && error.interrupted) process.exit(130);
  if (error instanceof ExportRefusal || error instanceof ImportRefusal || error instanceof ArchiveRefusal || error instanceof PassphraseRefusal) {
    log(error.message);
    process.exit(1);
  }
  throw error;
}
