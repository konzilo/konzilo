#!/usr/bin/env node
// The container `sources`' one program (ADR 0044): it runs the site's data sources, one run at a
// time, as the service for editors hands each in, in the folder the two of them alone share, and
// gives the answer back there. It prepares the site's code as the builder and the live preview do,
// in its work folder, where the arrangement says (src/arrangement.js), and finds each source's
// module from it. It holds no credential, none of the service's data and no secret but the
// settings of the source it runs, handed in with that run, and the fetch it hands a module reaches
// public addresses alone, unless KONZILO_SOURCE_PRIVATE_HOSTS names the host. On a local copy, what
// a module reaches by node:net or node:http is not held to that; on a server, the container's
// network has no way out but the data sources' proxy, which HTTP_PROXY and HTTPS_PROXY name, and
// which holds every way out to it (ADR 0087): it installs the site's dependencies through that
// proxy, and hands each run the proxy, so that the module's fetch, node:http and what it starts go
// through it too.
//
// It prepares the site's code once the site description in the site's folder declares a source,
// at its start or later, and again whenever that description changes, which it looks for at each
// run and every few seconds besides, so that a source declared later runs without a restart; while
// none is declared, it prepares nothing and reaches nothing, and answers a run with `threw`. After
// each run it ends every process the run left over, told by the mark each carries, lest one read
// the next run, and nothing else, in a container of its own or one it shares with other programs.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { arrangement } from '../src/arrangement.js';
import { hostsNamed } from '../src/public-addresses.js';
import { siteDescriptionFileOf } from '../src/built-in-templates.js';
import { prepareSiteCode } from '../src/site-code.js';
import { readSiteDescriptionWithoutTakenComponents, SITE_DESCRIPTION_FILE } from '../src/site-description.js';
import { sourcesControl } from '../src/sources/control.js';
import { keptSiteCode, sourceRunner } from '../src/sources/program.js';
import { proxiesIn } from '../src/sources/proxy.js';
import { endLeftOver } from '../src/sources/run.js';

const { work } = arrangement();
const SITE_FOLDER = join(work, 'site');
// The site's own, or the built-in templates' while it has no templates of its own (ADR 0011).
const DESCRIPTION = () => siteDescriptionFileOf('/site');
// What the health check looks for, in temporary space, which every start begins without.
const READY = '/tmp/ready';
// How often the site's description is looked at between runs.
const LOOK_EVERY = 5_000;

let stopping = false;
process.on('SIGTERM', () => {
  stopping = true;
  process.exit(0);
});

// The site description in the site's folder as it now is, or null where it cannot be read, as
// while Git replaces it.
function described() {
  try {
    const file = DESCRIPTION();
    const text = readFileSync(file, 'utf8');
    return { text, declares: Object.keys(readSiteDescriptionWithoutTakenComponents(file).sources).length > 0 };
  } catch {
    return null;
  }
}

// The site's code as it now is, without what a site repository may hold of a local copy's content,
// or its own demo content, with its dependencies installed only when what they are installed from
// has changed; and the sources its description, as copied, declares.
const prepared = keptSiteCode({
  described,
  prepare: () => prepareSiteCode(work).then(() => readSiteDescriptionWithoutTakenComponents(join(SITE_FOLDER, SITE_DESCRIPTION_FILE))),
  preparing: (making) => making.then(
    (site) => console.error(`sources runs ${Object.keys(site.sources).join(', ')} as the service for editors asks.`),
    (error) => console.error(`sources could not prepare the site's code, and answers every run so until it can: ${error.message}`),
  ),
});

const first = prepared();
if (first === null) {
  console.error('The site declares no data source yet, so sources prepares nothing and reaches nothing until it declares one.');
  writeFileSync(READY, '');
} else {
  first.catch(() => {}).finally(() => writeFileSync(READY, ''));
}
setInterval(() => prepared({ again: false })?.catch(() => {}), LOOK_EVERY).unref();

const runOne = sourceRunner({ folder: SITE_FOLDER, prepared: () => prepared(), privateHosts: hostsNamed(process.env.KONZILO_SOURCE_PRIVATE_HOSTS), proxies: proxiesIn(process.env), afterRun: () => endLeftOver() });
await sourcesControl('/sources-control').serve(runOne, { going: () => !stopping });
