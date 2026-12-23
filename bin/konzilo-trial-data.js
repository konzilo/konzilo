#!/usr/bin/env node
// Proves on a copy the steps an update moves Forgejo's or the service's data by (src/trial/data.js,
// ADR 0013), in a one-off container of the backup's image, `trial-data` in compose.yaml, with no
// network, of the release to be tried, which the release the site runs starts:
//
//   copy [forgejo]   copies the service's database, where this version's code has steps it has not
//                    taken, and with `forgejo` Forgejo's too, whose own migration then runs on it in
//                    a container of Forgejo's, `trial-forgejo`; and takes the service's steps on its
//                    copy: { service, failed } as JSON, whether there are steps to take, and what a
//                    step that failed says, else null
//   versions         how far forward the live databases and their copies are, as JSON,
//                    { live, copy }, as src/update/data-versions.js reads them

import { copyData, copyVersions, liveVersions, stepService } from '../src/trial/data.js';

const FOLDERS = { forgejo: '/forgejo-data', service: '/service-data', to: '/trial-data' };
const say = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const [command, ...parts] = process.argv.slice(2);
try {
  if (command === 'copy') {
    const { service } = await copyData(FOLDERS, { withForgejo: parts.includes('forgejo') });
    let failed = null;
    try {
      if (service) stepService(FOLDERS);
    } catch (error) {
      failed = error.message;
    }
    say({ service, failed });
  } else if (command === 'versions') {
    say({ live: liveVersions(FOLDERS), copy: copyVersions(FOLDERS) });
  } else {
    console.error('usage: konzilo-trial-data copy [forgejo] | versions');
    process.exitCode = 2;
  }
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
