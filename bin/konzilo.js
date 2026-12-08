#!/usr/bin/env node
// `konzilo`, run in a site's folder on the machine whose Docker runs its Compose project (ADR
// 0006): `konzilo export` writes one archive of the site, the release in use or both, and `konzilo
// import` makes the folder's project the site an archive holds. What it is asked is in
// src/archive/command.js, and what it does in src/archive/export.js and src/archive/import.js.

import { ArchiveRefusal } from '../src/archive/index.js';
import { exportRequest, importRequest, UNLOCKED_WARNING, USAGE, UsageError } from '../src/archive/command.js';
import { ExportRefusal, exportSite } from '../src/archive/export.js';
import { ImportRefusal, importSite } from '../src/archive/import.js';

const log = (line) => process.stderr.write(`konzilo: ${line}\n`);
const [command, ...args] = process.argv.slice(2);
const folder = process.cwd();

try {
  if (command === 'export') {
    const { holds, kind, lock, file } = exportRequest(args);
    if (lock === 'unlocked') log(UNLOCKED_WARNING);
    const made = await exportSite({ folder, file, holds, kind, log });
    log(`Wrote ${made.file}`);
    process.stdout.write(`${made.file}\n`);
  } else if (command === 'import') {
    const { file, replace } = importRequest(args);
    const manifest = await importSite({ folder, file, replace, log });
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
  if (error instanceof ExportRefusal || error instanceof ImportRefusal || error instanceof ArchiveRefusal) {
    log(error.message);
    process.exit(1);
  }
  throw error;
}
