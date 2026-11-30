#!/usr/bin/env node
// The builder container's one program (ADR 0031): it prepares the site's code once, writes the
// editor's configuration, and then sleeps and builds when asked. It builds once at each start,
// which costs nothing when nothing has changed, since a new image is new code. A first build
// that makes no site stops it, so that `up --wait` says so at once. It finds Forgejo, Typesense,
// its credentials and the folder it works in where the arrangement says (src/arrangement.js), and
// there too how long it waits for a command of a build, a setting refused at once where it is
// not one. Every Node it starts loads the core's src/node-exit.js first (src/build/command.js).

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';

import { arrangement, commandTimeLimit } from '../src/arrangement.js';
import { astroBuild, intakeCommand, siteBuild } from '../src/build/build.js';
import { nodeOptions } from '../src/build/command.js';
import { buildControl } from '../src/build/record.js';
import { releases } from '../src/build/release.js';
import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { buildOnRequest } from '../src/build/requests.js';
import { forgejoRoles } from '../src/build/roles.js';
import { searchDocumentsCommand, siteSearch } from '../src/build/search-index.js';
import { INSTANCE_ACCOUNT } from '../src/forgejo.js';
import { walk } from '../src/intake/content-folder.js';
import { purgeMarks, purgeRecordReader } from '../src/purge/mark.js';
import { prepareSiteCode } from '../src/site-code.js';
import { readSiteDescription } from '../src/site-description.js';

const run = promisify(execFile);

// Forgejo, and Typesense, which the web server's route to search reaches at the same address.
const { forgejo: FORGEJO, typesense: TYPESENSE, secrets, work } = arrangement();
const limit = commandTimeLimit();
// What it starts with its own environment, the site's install and the editor's configuration,
// as what a build runs with one of its own.
process.env.NODE_OPTIONS = nodeOptions(process.env.NODE_OPTIONS);
const SITE_FOLDER = join(work, 'site');
// Where the web server reads the route to search from, outside every release.
const SEARCH_ROUTE_FILE = '/search-route/search-route.caddy';
const ACCOUNT = 'builder';
const HOME = join(work, 'home');

const {
  KONZILO_SITE: site,
  KONZILO_REPOSITORY: repository,
  KONZILO_ORIGIN: origin,
  KONZILO_ADMIN_ORIGIN: adminOrigin,
} = process.env;

const secret = (name) => readFileSync(join(secrets, name), 'utf8').trim();
const token = secret('token');
const access = { user: ACCOUNT, token, home: HOME };

// What names the site's code as it stands: the files it was given, none of what a local copy
// keeps beside them, and the core it has installed. Not the folder it builds in, where a build
// leaves files of its own.
function codeOf(site, core) {
  const hash = createHash('sha256');
  const own = readdirSync(site).filter((name) => !['node_modules', 'dist', 'content', 'demo-content', 'local-secrets'].includes(name) && !name.startsWith('.'));
  const files = [
    ...own.flatMap((name) => (statSync(join(site, name)).isDirectory() ? walk(join(site, name)) : [join(site, name)])),
    ...walk(core).filter((path) => !relative(core, path).includes('node_modules')),
  ].sort();
  for (const path of files) hash.update(`${path}\0`).update(readFileSync(path)).update('\0');
  return hash.digest('hex');
}

// The site's code as it now is, with its dependencies installed only when what they are installed
// from has changed.
await prepareSiteCode(work);

await run(process.execPath, ['/konzilo/bin/konzilo-cms.js', SITE_FOLDER, '/admin-config/config.json'], {
  env: { ...process.env, KONZILO_OAUTH_CLIENT: secret('oauth-client') },
});

const environment = { PATH: process.env.PATH, HOME, ASTRO_TELEMETRY_DISABLED: '1', KONZILO_ORIGIN: origin };
const control = buildControl('/control');
const live = releases('/public');
const source = sourceRepository({ remote: `${FORGEJO}/${repository}.git`, folder: join(work, 'source'), access });
const content = contentRepository({ remote: `${FORGEJO}/${repository.split('/')[0]}/content.git`, folder: `${SITE_FOLDER}/content`, access });
// The record of purges (ADR 0078): whether one was made since the last build that took one in,
// which then makes both checkouts and the release anew, and who pushed each save it rewrote.
const purgeRecords = purgeRecordReader({ forgejo: FORGEJO, repository, token });
const purges = purgeMarks({ reader: purgeRecords, file: join(work, 'purge-mark') });

const build = siteBuild({
  site,
  origin,
  code: codeOf('/site', `${SITE_FOLDER}/node_modules/@kntnt/konzilo`),
  source,
  content,
  roles: forgejoRoles({ forgejo: FORGEJO, repository, token: secret('roles-token'), instance: INSTANCE_ACCOUNT, folder: join(work, 'roles'), carried: async () => (await purgeRecords.record()).pushes }),
  purges,
  control,
  live,
  intake: intakeCommand({
    program: '/konzilo/bin/konzilo-intake.js',
    siteFolder: SITE_FOLDER,
    contentFolder: content.folder,
    // A link to the admin host is refused, unless the site has the same name, as on a local copy;
    // and a service an Admin declares is refused the site's own host.
    environment: { PATH: process.env.PATH, HOME, KONZILO_ORIGIN: origin, ...(new URL(adminOrigin).hostname === new URL(origin).hostname ? {} : { KONZILO_ADMIN_ORIGIN: adminOrigin }) },
    limit,
  }),
  astro: astroBuild({ folder: SITE_FOLDER, environment, limit }),
  // Of the site's code as it stands, which is the same for this builder's life; its documents by
  // the core the site has installed, which has the site's Astro to read its content files with.
  index: siteSearch({
    typesense: TYPESENSE,
    key: secret('typesense-admin-key'),
    searchKey: secret('typesense-search-key'),
    collection: site,
    site: readSiteDescription(join(SITE_FOLDER, 'site-description.json')),
    documents: searchDocumentsCommand({
      program: join(SITE_FOLDER, 'node_modules/@kntnt/konzilo/bin/konzilo-search.js'),
      site: join(SITE_FOLDER, 'site-description.json'),
      content: content.folder,
      environment,
      limit,
    }),
    route: SEARCH_ROUTE_FILE,
  }),
});

let stopping = false;
process.on('SIGTERM', () => {
  stopping = true;
  process.exit(0);
});

control.request();
let first = true;
await buildOnRequest({
  control,
  build,
  going: () => !stopping,
  built: () => {
    if (!first) return;
    first = false;
    if (live.current() === null) {
      console.error('The first build made no site, so this copy has nothing to show.');
      process.exit(1);
    }
    writeFileSync('/tmp/built', '');
  },
});
