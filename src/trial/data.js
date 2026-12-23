// The steps of an update that move Forgejo's or the service's data forward (ADR 0013), proved on a
// copy of their databases before the live ones are touched: the copy is made as a backup makes its
// own, while both are in use, in a volume of its own, `trial-data`, laid out as Forgejo's data
// folder is, so that Forgejo's own migration runs on it, with the service's database in a folder
// beside. Neither the repositories nor the LFS objects are copied, which no step of either
// changes. Forgejo's settings are, since some of its steps read what they lock the database's
// secrets by; the copy is therefore taken away before any code of the site's runs.

import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { copyDatabase, copyServiceData } from '../archive/volumes.js';
import { openStore, STEPS, STORE_FILE } from '../service/store.js';
import { dataVersions, FORGEJO_DATABASE } from '../update/data-versions.js';

const FORGEJO_SETTINGS = 'custom/conf/app.ini';
export const SERVICE_COPY = 'konzilo-service';

// How far forward the live databases are, and the copies: `folders`, { forgejo, service, to }.
export const liveVersions = ({ forgejo, service }) => dataVersions({ forgejo, service });
export const copyVersions = ({ to }) => dataVersions({ forgejo: to, service: join(to, SERVICE_COPY) });

// Copies what the steps read into `to`: Forgejo's database where `withForgejo`, and the service's
// where this version's code has steps it has not taken; gives { service }, whether that has.
export async function copyData({ forgejo, service, to }, { withForgejo }) {
  const wanted = (liveVersions({ forgejo, service }).service ?? STEPS.length) < STEPS.length;
  const fresh = (path) => {
    rmSync(join(to, path), { force: true });
    mkdirSync(dirname(join(to, path)), { recursive: true });
    return join(to, path);
  };
  if (withForgejo && existsSync(join(forgejo, FORGEJO_DATABASE))) {
    await copyDatabase(join(forgejo, FORGEJO_DATABASE), fresh(FORGEJO_DATABASE), { readOnly: true });
    if (existsSync(join(forgejo, FORGEJO_SETTINGS))) copyFileSync(join(forgejo, FORGEJO_SETTINGS), fresh(FORGEJO_SETTINGS));
  }
  if (wanted) await copyServiceData(join(service, STORE_FILE), fresh(join(SERVICE_COPY, STORE_FILE)));
  return { service: wanted };
}

// Brings the copy of the service's data forward by this version's steps, as the service does as it
// starts. Throws what a step says where it fails.
export function stepService({ to }) {
  openStore(join(to, SERVICE_COPY, STORE_FILE)).close();
}
