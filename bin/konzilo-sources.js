#!/usr/bin/env node
// The container `sources`' one program (ADR 0044): it runs the site's data sources, one run at a
// time, as the service for editors hands each in, in the folder the two of them alone share, and
// gives the answer back there. It prepares the site's code at its start, as the builder and the
// live preview do, in its work folder, where the arrangement says (src/arrangement.js), and finds
// each source's module from it. It holds no credential, none of the service's data and no secret
// but the settings of the source it runs, handed in with that run, and its fetches reach public
// addresses alone, unless KONZILO_SOURCE_PRIVATE_HOSTS names the host.
//
// A site whose description declares no source runs none: the program prepares nothing, reads no
// run and reaches nothing, and only waits, since Compose can neither leave a service out by what a
// file holds nor let `up --wait` pass one that stops.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { arrangement } from '../src/arrangement.js';
import { hostsNamed } from '../src/public-addresses.js';
import { prepareSiteCode } from '../src/site-code.js';
import { readSiteDescriptionWithoutTakenComponents, SITE_DESCRIPTION_FILE } from '../src/site-description.js';
import { sourcesControl } from '../src/sources/control.js';
import { sourceRunner } from '../src/sources/program.js';

const { work } = arrangement();
const SITE_FOLDER = join(work, 'site');
// What the health check looks for, in temporary space, which every start begins without.
const READY = '/tmp/ready';

let stopping = false;
process.on('SIGTERM', () => {
  stopping = true;
  process.exit(0);
});

const declared = Object.keys(readSiteDescriptionWithoutTakenComponents(join('/site', SITE_DESCRIPTION_FILE)).sources);
if (declared.length === 0) {
  console.error('The site declares no data source, so sources runs none and reaches nothing.');
  writeFileSync(READY, '');
  setInterval(() => {}, 2 ** 31 - 1);
} else {
  // The site's code as it now is, without what a site repository may hold of a local copy's
  // content, or its own demo content, with its dependencies installed only when what they are
  // installed from has changed; and the sources its description, as copied, declares.
  const prepared = prepareSiteCode(work).then(() => readSiteDescriptionWithoutTakenComponents(join(SITE_FOLDER, SITE_DESCRIPTION_FILE)));
  prepared.then(
    (site) => console.error(`sources runs ${Object.keys(site.sources).join(', ')} as the service for editors asks.`),
    (error) => console.error(`sources could not prepare the site's code, and answers every run so: ${error.message}`),
  ).finally(() => writeFileSync(READY, ''));
  const runOne = sourceRunner({ folder: SITE_FOLDER, prepared, privateHosts: hostsNamed(process.env.KONZILO_SOURCE_PRIVATE_HOSTS) });
  await sourcesControl('/sources-control').serve(runOne, { going: () => !stopping });
}
