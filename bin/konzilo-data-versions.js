#!/usr/bin/env node
// Says how far forward Forgejo's data and the service's are, as JSON on its standard output, for
// `konzilo update` (src/update/data-versions.js), run in a container of the backup's own, which
// mounts both: `docker compose run --rm --no-deps -T backup node
// /konzilo/bin/konzilo-data-versions.js`. It takes the two folders as arguments too, by default those
// the backup's container mounts. Where one cannot be read, it exits 1, and the last line of its
// standard error says why, which the update gives as the reason, with no stack after it.

import { dataVersions } from '../src/update/data-versions.js';

const [forgejo = '/forgejo-data', service = '/service-data'] = process.argv.slice(2);
try {
  process.stdout.write(`${JSON.stringify(dataVersions({ forgejo, service }))}\n`);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
