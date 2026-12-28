#!/usr/bin/env node
// The builder container's one program (ADR 0031): it prepares the site's code once, writes the
// editor's configuration, again after each build in another design (ADR 0100), and then sleeps and
// builds when asked, and builds each open share link between public builds (ADR 0032), and after them
// checks the posts that wait for their moment (ADR 0031). It builds once at each start, which costs
// nothing when nothing has changed, since a new image is new code. A first build
// that makes no site stops it, so that `up --wait` says so at once. It finds Forgejo, Typesense,
// its credentials and the folder it works in where the arrangement says (src/arrangement.js), and
// there too how long it waits for a command of a build, a setting refused at once where it is
// not one. Every Node it starts loads the core's src/node-exit.js first (src/build/command.js).
// A build first brings the source through every migration step of the site's code it has not been
// brought through, as one save by the migrator (ADR 0091), and, once its release is current, brings
// each coming version that went out into its post's own source file, as one save by the version
// writer (ADR 0098). Between builds it asks Forgejo's feed again about each push a change only an
// Admin may make waits on, and builds once the feed names it, or once it has waited its time
// (ADR 0008).

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { coreVersion } from '../src/archive/version.js';
import { arrangement, commandTimeLimit } from '../src/arrangement.js';
import { settleAstroCache, shareBuild, shareWorkFolders, siteBuild } from '../src/build/build.js';
import { commandWithin, nodeOptions } from '../src/build/command.js';
import { editorFiles } from '../src/build/editor-files.js';
import { provenPages } from '../src/build/proven.js';
import { buildControl } from '../src/build/record.js';
import { releases } from '../src/build/release.js';
import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { buildOnRequest } from '../src/build/requests.js';
import { forgejoRoles } from '../src/build/roles.js';
import { rolesFolderOf } from '../src/build/roles-folder.js';
import { SHARE_REQUESTS, shareBuilds } from '../src/build/shares.js';
import { codeOf, homeIn, siteCommands, siteFolderIn } from '../src/build/site-commands.js';
import { searchDocumentsCommand, siteSearch } from '../src/build/search-index.js';
import { contentSteps, forgejoStepSave, intakeCheck } from '../src/build/steps.js';
import { endOnSignal } from '../src/build/stopped.js';
import { forgejoVersionSave, versionSave } from '../src/build/version-save.js';
import { waitingCheck } from '../src/build/waiting.js';
import { holdsOwnTemplates } from '../src/built-in-templates.js';
import { INSTANCE_ACCOUNT } from '../src/forgejo.js';
import { purgeMarks, purgeRecordReader } from '../src/purge/mark.js';
import { stepRunner } from '../src/migrations/steps.js';
import { isLaunched } from '../src/astro/tag-manager.js';
import { adminPaths } from '../src/format/admin-path.js';
import { prepareSiteCode } from '../src/site-code.js';
import { readSiteDescription } from '../src/site-description.js';

// Forgejo, and Typesense, which the web server's route to search reaches at the same address.
const { forgejo: FORGEJO, typesense: TYPESENSE, secrets, work } = arrangement();
const limit = commandTimeLimit();
// What it starts with its own environment, the site's install and the editor's configuration,
// as what a build runs with one of its own.
process.env.NODE_OPTIONS = nodeOptions(process.env.NODE_OPTIONS);
const SITE_FOLDER = siteFolderIn(work);
// Where the web server reads the route to search from, outside every release.
const SEARCH_ROUTE_FILE = '/search-route/search-route.caddy';
const ACCOUNT = 'builder';
const HOME = homeIn(work);

const {
  KONZILO_SITE: site,
  KONZILO_REPOSITORY: repository,
  KONZILO_ORIGIN: origin,
} = process.env;

const secret = (name) => readFileSync(join(secrets, name), 'utf8').trim();
const token = secret('token');
const access = { user: ACCOUNT, token, home: HOME };

// That it has started, and how long it waits for a command, before anything that takes time, for the
// site's status address to tell a build that takes too long by (src/service/status-address.js).
const control = buildControl('/control');
control.noteStart(limit, coreVersion());

// The site's code as it now is, with its dependencies installed only when what they are installed
// from has changed.
await prepareSiteCode(work);

// The editor's configuration and the look of its body field, in the design the content folder has: none
// yet on a new server, where the first build brings it (src/build/editor-files.js).
const within = commandWithin(limit);
const editor = editorFiles({
  content: join(SITE_FOLDER, 'content'),
  write: () => within(process.execPath, ['/konzilo/bin/konzilo-cms.js', SITE_FOLDER, '/admin-config/config.json'], {
    env: { ...process.env, KONZILO_OAUTH_CLIENT: secret('oauth-client') },
  }),
});
await editor.write();

const { environment, intake, astro } = siteCommands({ work, limit });
const live = releases('/public');
const source = sourceRepository({ remote: `${FORGEJO}/${repository}.git`, folder: join(work, 'source'), access });
const content = contentRepository({ remote: `${FORGEJO}/${repository.split('/')[0]}/content.git`, folder: `${SITE_FOLDER}/content`, access });
// The record of purges (ADR 0078): whether one was made since the last build that took one in,
// which then makes both checkouts and the release anew, and who pushed each save it rewrote.
const purgeRecords = purgeRecordReader({ forgejo: FORGEJO, repository, token });
const purges = purgeMarks({ reader: purgeRecords, file: join(work, 'purge-mark') });

const code = codeOf('/site', `${SITE_FOLDER}/node_modules/@konzilo/core`);
const roles = forgejoRoles({ forgejo: FORGEJO, repository, token: secret('roles-token'), instance: INSTANCE_ACCOUNT, folder: rolesFolderOf(work), carried: async () => (await purgeRecords.record()).pushes, purgedAt: () => control.purgedAt() });
const described = readSiteDescription(join(SITE_FOLDER, 'site-description.json'));

// The site's migration steps (ADR 0091), of its code as it stands, run in a process of their own
// that reads them alone, checked by the intake over a copy of the source, and saved by the
// migrator, whose credential the seed gives the builder alone.
const steps = contentSteps({
  runner: stepRunner({ siteFolder: SITE_FOLDER, limit }),
  site: () => described,
  check: intakeCheck({ source, content, roles, intake, folder: join(work, 'steps-check') }),
  save: (made) => forgejoStepSave({ forgejo: FORGEJO, repository, token: secret('migrator-token') })(made),
  builtIn: !holdsOwnTemplates('/site'),
});

// The save that brings a coming version that has gone out into its post's own source file
// (ADR 0098), by the version writer, whose credential the seed gives the builder alone.
const bringIn = versionSave({
  save: (made) => forgejoVersionSave({ forgejo: FORGEJO, repository, token: secret('version-writer-token') })(made),
});

// Share links' builds (ADR 0032), of each link the service names as open in the folder they share,
// into a volume of their own that the service serves from; those of other code removed at the
// start, and the public build's cache of Astro's back in place, should a share's build have been
// stopped while it held it; and every share's build removed by a build that takes a purge in.
settleAstroCache(SITE_FOLDER);
const shares = shareBuilds({
  requests: join('/control', SHARE_REQUESTS),
  folder: '/share-releases',
  code,
  record: () => control.record(),
  // When each data source last succeeded, as the public build that made the release in use knew it.
  make: shareBuild({ source, content, siteFolder: SITE_FOLDER, roles, intake, astro, successes: () => control.record()?.release?.fingerprint?.sources ?? {} }),
  work: shareWorkFolders(SITE_FOLDER),
});
shares.start();

// The pages the trial build of the update that started this version made (ADR 0013), which the first
// build takes over where it would make the same.
const handed = provenPages({ work, siteFolder: SITE_FOLDER, code });
await handed.warm();

// The check of the waiting posts (ADR 0031): the intake, writing nothing, from the source as the
// last build read it and the content folder it left, which gives way at once to a build asked for.
const check = waitingCheck({
  control,
  foresee: async ({ moment, signal }) => {
    const held = (await roles.held?.()) ?? await roles.read({ source, awaited: [] });
    const ran = await intake(source.folder, held, null, { foresee: moment, signal });
    if (ran.status !== 0) throw new Error(`the intake ended with ${ran.status}: ${String(ran.detail ?? '').split('\n')[0].slice(0, 300)}`);
    return ran.report.foreseen ?? {};
  },
});

const build = siteBuild({
  site,
  origin,
  launched: isLaunched(process.env),
  code,
  source,
  content,
  roles,
  purges,
  control,
  live,
  intake,
  astro,
  // The site's admin path, which the release's rules lead to the editor (ADR 0093).
  adminPaths: adminPaths(described),
  steps,
  bringIn,
  forgetShares: () => shares.forget(),
  handed,
  // Of the site's code as it stands, which is the same for this builder's life; its documents by
  // the core the site has installed, which has the site's Astro to read its content files with.
  index: siteSearch({
    typesense: TYPESENSE,
    key: secret('typesense-admin-key'),
    searchKey: secret('typesense-search-key'),
    collection: site,
    site: described,
    documents: searchDocumentsCommand({
      program: join(SITE_FOLDER, 'node_modules/@konzilo/core/bin/konzilo-search.js'),
      site: join(SITE_FOLDER, 'site-description.json'),
      content: content.folder,
      environment,
      limit,
    }),
    route: SEARCH_ROUTE_FILE,
  }),
});

endOnSignal(control);

control.request();
let first = true;
await buildOnRequest({
  control,
  // The editor has the design before anything else is built, and before the first build says that it
  // is done, which whoever starts the site waits for.
  build: async () => editor.follow(await build()),
  shares,
  check,
  recheck: roles.recheck({ source, request: () => control.request() }),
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
