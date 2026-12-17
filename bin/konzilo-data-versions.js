#!/usr/bin/env node
// Says how far forward Forgejo's data and the service's are, as JSON on its standard output, for
// `konzilo update` (src/update/data-versions.js), run in a container of the backup's own, which
// mounts both: `docker compose run --rm --no-deps -T backup node
// /konzilo/bin/konzilo-data-versions.js`.

import { dataVersions } from '../src/update/data-versions.js';

process.stdout.write(`${JSON.stringify(dataVersions({ forgejo: '/forgejo-data', service: '/service-data' }))}\n`);
