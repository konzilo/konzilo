// How far forward Forgejo's data and the service's are (ADR 0013), as their databases count it:
// Forgejo's the versions of its two schemas, `version` and `forgejo_version`, and the migrations it
// records by name, `forgejo_migration`; the service's its `user_version`, one for each of its steps
// (src/service/store.js). An update reads them before it starts the new version and after it has
// stopped one that did not come up, and restores its backup where either moved (choice.js).
// bin/konzilo-data-versions.js reads them in a container of the backup's, which mounts both.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { STORE_FILE } from '../service/store.js';

// Forgejo's database in its data folder, as its rootless image keeps it.
export const FORGEJO_DATABASE = 'data/gitea.db';

// What `read(database)` gives of the database `file`; or null where there is no database. Throws an
// error that names the file where it cannot be read.
const readFrom = (file, read) => {
  if (!existsSync(file)) return null;
  let database;
  try {
    database = new DatabaseSync(file, { readOnly: true });
    database.exec('PRAGMA busy_timeout = 5000');
    return read(database);
  } catch (error) {
    throw new Error(`${file} cannot be read: ${error.message}`, { cause: error });
  } finally {
    database?.close();
  }
};

// Forgejo's versions in the database `file`: { version, forgejo_version, migrations }, each a
// number, of those its schema has; or null where there is no database.
export const forgejoVersions = (file) => readFrom(file, (database) => {
  const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => name));
  const versions = {};
  for (const table of ['version', 'forgejo_version']) {
    if (tables.has(table)) versions[table] = Number(database.prepare(`SELECT MAX(version) AS version FROM ${table}`).get().version ?? 0);
  }
  if (tables.has('forgejo_migration')) versions.migrations = Number(database.prepare('SELECT COUNT(*) AS count FROM forgejo_migration').get().count);
  return versions;
});

// The service's version in the database `file`, its `user_version`; or null where there is none.
export const serviceVersion = (file) => readFrom(file, (database) => Number(database.prepare('PRAGMA user_version').get().user_version));

// The versions of the data in Forgejo's data folder `forgejo` and the service's, `service`.
export const dataVersions = ({ forgejo, service }) => ({ forgejo: forgejoVersions(join(forgejo, FORGEJO_DATABASE)), service: serviceVersion(join(service, STORE_FILE)) });
