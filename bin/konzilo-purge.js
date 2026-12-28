#!/usr/bin/env node
// The purge's container's one program (ADR 0078): it holds the instance's account's credential,
// which alone may rewrite the source repository's history (ADR 0007), takes nothing from outside
// but the purge, or the search for a passage, the service asks for in the folder the two of them
// alone share, and sleeps until one is asked for. It holds the builds back by the folder it shares
// with the builder, and hands the backup each purge once it is done, in the folder the two of them
// alone share, for each destination's record of purges (ADR 0099). For its one push that rewrites the
// source it holds what people save, as a backup does (src/purge/lifted.js). It finds Forgejo, its credential
// and the folder it works in where the arrangement says (src/arrangement.js).
//
// `again`, run by `konzilo restore` in a container of its own once a site is restored from a
// backup, and before it opens, makes again each purge the destination's record, handed in on its
// standard input, holds that the snapshot's own record of purges does not note, by the instance's
// token in `state`, which the restore mounts, and says on its standard output what it made.

import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';

import { arrangement } from '../src/arrangement.js';
import { purgesRecord } from '../src/backup/purges.js';
import { buildControl } from '../src/build/record.js';
import { heldIn, makeAgain, sayMadeAgain } from '../src/purge/again.js';
import { isPurgeId, purgeControl } from '../src/purge/control.js';
import { clonesLeft, forgejoPurge, forgejoSearch, mainKept } from '../src/purge/forgejo.js';
import { patiently } from '../src/purge/lifted.js';
import { purgeOnRequest } from '../src/purge/program.js';

const { forgejo: FORGEJO, secrets, work } = arrangement();
const { KONZILO_REPOSITORY: repository } = process.env;

if (process.argv[2] === 'again') {
  const token = readFileSync('/state/instance-token', 'utf8').trim();
  const record = purgesRecord(await text(process.stdin));
  const held = heldIn({ forgejo: FORGEJO, repository, token });
  const made = await makeAgain({ record, held: () => patiently(held, (ms) => new Promise((go) => setTimeout(go, ms))), purge: forgejoPurge({ forgejo: FORGEJO, repository, token, work, again: true }) });
  sayMadeAgain('/purge-control', made);
  const shown = ({ at, by, request, elsewhere }) => ({ at, by, ...(elsewhere ? { elsewhere } : {}), ...(request.path ? { path: request.path } : { passage: true }) });
  process.stdout.write(`${JSON.stringify({ made: made.made.map(shown), found: made.found.map(shown) })}\n`);
  process.exit(0);
}

const control = buildControl('/control');
// Where the web server looks whether to hold what people save (src/purge/hold.js).
const HOLDS = '/backup-control';
const token = readFileSync(join(secrets, 'token'), 'utf8').trim();

// Each purge made, handed to the backup as a file of its own, written whole before it is named.
const handOver = (made) => {
  if (!isPurgeId(made.id)) return;
  const file = join('/purges-made', `${made.id}.json`);
  writeFileSync(`${file}.new`, `${JSON.stringify(made)}\n`, { mode: 0o600 });
  renameSync(`${file}.new`, file);
};

let stopping = false;
process.on('SIGTERM', () => {
  stopping = true;
  process.exit(0);
});

await purgeOnRequest({
  control,
  purgeControl: purgeControl('/purge-control'),
  purge: forgejoPurge({ forgejo: FORGEJO, repository, token, work, holds: HOLDS, control }),
  seeTo: mainKept({ forgejo: FORGEJO, repository, token, work, holds: HOLDS, control }),
  search: forgejoSearch({ forgejo: FORGEJO, repository, token, work }),
  made: handOver,
  clear: clonesLeft(work),
  going: () => !stopping,
});
