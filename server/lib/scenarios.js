// The server test's focused checks: a scenario a developer chooses, `npm run server -- --focus
// <scenario>`, run on fresh servers with the setup it needs and nothing after it, which certifies
// no release, and takes no production certificate. A release's run has no focus: every scenario of
// both files, every sample of every measure, on servers made for it (docs/agents/release.md).
//
// The site test's stages run in order, each needing those before it, since a later one stands on
// what they leave: the first Admin, the update, the release run again. A scenario of the site test
// runs the stages up to its own; the budgets' runs that file alone.
//
//   install    the installation checks through the launch: the line, the server, HTTPS, the
//              first Admin, sign-in, save and publish in three engines, the tag manager
//   update     and the update from the release before to this one, after a backup
//   rollback   and a version after this one that does not come up, which brings this one back
//   site       the site test whole: and the data source, the backup and the restore
//   budgets    the budgets of a site on the server type they were set on (server/budgets.test.js)

const STAGES = ['install', 'update', 'rollback', 'rest'];

// Each scenario names the files it runs, the stage of the site test it runs through, and
// `freshWebServers`: each web server its own stage starts with no data of Caddy's, which then
// obtains a certificate for every name of its site (server/lib/certificates.js), { site, server,
// what }, the site whose names, the server, and what makes the data anew. An update keeps the web
// server's data, and so does a start of the whole project again; a scenario that starts one anew
// says so here, or the certificates' count, and release.md's, would not follow it.
export const SCENARIOS = Object.freeze({
  install: { files: ['site'], through: 'install', freshWebServers: [{ site: 'site', server: 'first', what: 'the install of the site, by the line' }] },
  update: { files: ['site'], through: 'update', freshWebServers: [] },
  rollback: { files: ['site'], through: 'rollback', freshWebServers: [{ site: 'site', server: 'first', what: 'the rollback from the version that does not come up, whose backup, taken in again, removes the site\'s data, Caddy\'s with it' }] },
  site: { files: ['site'], through: 'rest', freshWebServers: [{ site: 'site', server: 'second', what: 'the restore onto the second server, which takes the site\'s names' }] },
  budgets: { files: ['budgets'], through: null, freshWebServers: [{ site: 'budgets', server: 'budgets', what: 'the install of the budgets\' site, by the line' }] },
});

// The focus `environment` names, KONZILO_SERVER_FOCUS, or null for every scenario.
export function focusFrom(environment) {
  const focus = environment.KONZILO_SERVER_FOCUS || null;
  if (focus === null) return null;
  if (!Object.hasOwn(SCENARIOS, focus)) throw new Error(`no scenario ${focus} for a focused check: one of ${Object.keys(SCENARIOS).join(', ')}`);
  if (environment.KONZILO_TEST_CA === 'production') throw new Error('a focused check certifies no release, so it takes no certificate from Let\'s Encrypt\'s production CA, which only a release does');
  return focus;
}

// Whether the focus `focus` leaves out the file `file`, `site` or `budgets`, or a site test of the
// stage `stage`: false where it runs, else why it is skipped.
export function outside(focus, file, stage) {
  if (focus === null) return false;
  const scenario = SCENARIOS[focus];
  const runs = scenario.files.includes(file) && (file !== 'site' || STAGES.indexOf(stage) <= STAGES.indexOf(scenario.through));
  return runs ? false : `outside the focused check of ${focus}, which certifies no release`;
}

// The releases of this checkout a run builds, in order, by its focus: the release before this one,
// where none is published (`releaseBefore` null), never scanned, being no release; this one, the
// candidate, scanned in a run with no focus; and the one after it, which does not come up, for the
// rollback, never scanned. `versions` gives each role's version, and `file`, where given, the one
// file, `site` or `budgets`, that needs them.
export function wantedReleases({ focus, versions, releaseBefore, file = null }) {
  const reaches = (stage) => focus === null || (SCENARIOS[focus].through !== null && STAGES.indexOf(SCENARIOS[focus].through) >= STAGES.indexOf(stage));
  const files = (focus === null ? ['site', 'budgets'] : SCENARIOS[focus].files).filter((one) => file === null || one === file);
  const site = files.includes('site');
  const budgets = files.includes('budgets');
  return [
    ...(site && !releaseBefore ? [{ version: versions.before, role: 'before', scan: false }] : []),
    ...((site && reaches('update')) || budgets ? [{ version: versions.this, role: 'candidate', scan: focus === null }] : []),
    ...(site && reaches('rollback') ? [{ version: versions.after, role: 'after', scan: false }] : []),
  ];
}
