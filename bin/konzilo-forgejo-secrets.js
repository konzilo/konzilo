#!/usr/bin/env node
// What the container `forgejo-secrets` runs at each start, after Forgejo's own first step and before
// Forgejo starts, and then ends: it sees to it that Forgejo locks what it holds, people's second factors
// among it, with a key of the site's own (src/forgejo-secrets/key.js, ADR 0007), and gives the
// instance's account, where Forgejo has just made it, the site's password for it
// (src/forgejo-secrets/instance-password.js, ADR 0005). Neither is in an argument or the environment.
// It writes what it did, and nothing where there was nothing to do. Where it cannot do it and Forgejo
// must not start, it says why, and exits 1.
//
//   node konzilo-forgejo-secrets.js

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { settleInstancePassword } from '../src/forgejo-secrets/instance-password.js';
import { settleKey } from '../src/forgejo-secrets/key.js';

const FOLDER = '/forgejo-data';
// Where SQLite writes the database anew for a while: beside it, in a file that is gone from the folder
// as soon as it is open, so that no stop leaves it there. The container's own /tmp is in memory, and has
// no room for a large site's, which would never have a key of its own.
process.env.SQLITE_TMPDIR = join(FOLDER, 'data');
const password = () => {
  try {
    return readFileSync('/run/secrets/instance-password', 'utf8').trim();
  } catch {
    return null;
  }
};

try {
  await settleKey({ folder: FOLDER, log: (line) => console.log(line) });
  settleInstancePassword({ folder: FOLDER, read: password });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
