// The server test's focused checks: a scenario a developer chooses, `npm run server -- --focus
// <scenario>`, run on fresh servers with the setup it needs and nothing after it, which certifies
// no release, and takes no production certificate. A release's run has no focus: every scenario of
// the site test and the budgets, every sample of every measure, on servers made for it, with the
// focused check `timer`, which it leaves out, run beside it (docs/agents/release.md).
//
// The site test's stages run in order, each needing those before it, since a later one stands on
// what they leave: the first Admin, the release in use, the backup, the site on the second server.
// A scenario of the site test runs the stages up to its own; the budgets' runs that file alone.
//
//   install    the installation checks through the launch: the line with no repository, on the
//              built-in templates, from the candidate, the server, HTTPS, the first Admin, sign-in,
//              save and publish in Chromium, the tag manager
//   update     and an update within the major, to the patch after the candidate, tried beside the
//              live site, one post of which is refused already, and after a backup, the site's files
//              byte for byte as they were; its first build taking the trial's pages over is a test
//              of its own, on which nothing stands
//   rollback   and a repository named later, whose developer's files take a newer major: refused
//              by its trial where the design does not build, and where the release refuses a post
//              the site shows, the live site untouched; and else a release that does not come up,
//              which brings the files, the folder's repository, none, and the release before it
//              back together, with the saves held meanwhile
//   restore    and the backup, and the restore onto a second server by the line with no
//              repository, whose files come from the backup, of an older major than the newest,
//              at the newest release of theirs, making again a purge made after the backup; and
//              there, what another account than the site's may run
//   majors     and, on the second server, a newer major: said, taken by --major, a save made while
//              its trial builds published by the version in use, and one made while the site's data
//              moves held and saved after it; an older one refused; a repository named later, whose
//              files are taken, and a commit of it that names an older major, refused
//   site       the site test whole: and the data source
//   budgets    the budgets of a site on the server type they were set on, and an update there to the
//              patch after the candidate, each step timed (server/budgets.test.js)
//   live       the live run, the acceptance suite's live part, against the site the budgets are
//              measured on, with the demo content alone (server/lib/live-part.js)
//   exit       the exit test: that site exported for leaving, scrubbed (server/lib/leaving.js), and,
//              once its server is gone, imported on this machine (server/exit.test.js)
//   live-exit  both, on one server, as a gate that owes both runs them (scripts/live-run.js)
//   timer      the update timer (server/timer.test.js), which no other scenario runs, a release's
//              run neither, since it waits for the timer's own ticks, so that a release runs it
//              beside that run (docs/agents/release.md): a patch taken at once and a
//              minor in its window, what stands in the way of one told of once, a patch that fails
//              its trial, a newer major told of, and the modes
//   raise      two sites raised from the release before (server/raise.test.js), which a run with no
//              focus has beside the site test: one on the built-in templates, brought back first
//              from a release that does not come up, and one on templates of its own
//   raise-within   the same from this checkout's release to the patch after it, the path within a
//              major, which the release before may not allow

const STAGES = ['install', 'update', 'rollback', 'restore', 'majors', 'rest'];

// Each test of the site test, in the order they run, by a short name that a skipped one's reason
// says: its stage, and what it stands on, the tests whose result it reads or whose state it goes on
// from. Where one of those failed or was skipped, it is skipped (server/lib/standing.js). In the
// install most tests are checks of their own, on which nothing stands: what later tests read of
// them is the first Admin, with their password and second factor, and the post published in
// Chromium. Two start the whole site again, the second start and the tag manager, and leave it down
// where it does not come up, so what follows each and needs the site stands on it. From the update
// on, each test stands on the one before it, and so on all of them, since each goes on from the
// release, the server and the files that one left; but on the checks that change nothing, of what
// became of the trial's pages and of another account, none stands.
export const SITE_TESTS = Object.freeze({
  'the images by digest': { stage: 'install', on: [] },
  'the server prepared': { stage: 'install', on: [] },
  'the firewall': { stage: 'install', on: [] },
  'the line run again': { stage: 'install', on: [] },
  'every host over HTTPS': { stage: 'install', on: [] },
  'the redirects': { stage: 'install', on: [] },
  'a foreign host refused': { stage: 'install', on: [] },
  'the admin path': { stage: 'install', on: [] },
  'no other person and no demo content': { stage: 'install', on: [] },
  'the first Admin': { stage: 'install', on: [] },
  'the remember cookie': { stage: 'install', on: [] },
  'a failed sign-in in the journal': { stage: 'install', on: [] },
  'the second start': { stage: 'install', on: [] },
  'the post published in chromium': { stage: 'install', on: ['the first Admin', 'the second start'] },
  'the image published': { stage: 'install', on: ['the first Admin', 'the post published in chromium'] },
  'the tag manager': { stage: 'install', on: ['the second start'] },
  'the update within the major': { stage: 'update', on: ['the first Admin', 'the post published in chromium', 'the tag manager'] },
  // Nothing stands on it either, since where the pages are made again only the time saved is lost.
  'the pages of the trial': { stage: 'update', on: ['the update within the major'] },
  'nothing newer to update to': { stage: 'update', on: ['the update within the major'] },
  'the rollback': { stage: 'rollback', on: ['nothing newer to update to'] },
  'the backup': { stage: 'restore', on: ['the rollback'] },
  'the restore': { stage: 'restore', on: ['the backup'] },
  'another account': { stage: 'restore', on: ['the restore'] },
  'the newer major': { stage: 'majors', on: ['the restore'] },
  'the repository named later': { stage: 'majors', on: ['the newer major'] },
  'the data source': { stage: 'rest', on: ['the repository named later'] },
});

// The releases the timer's file makes of this checkout, from 1.0.0 on whatever the candidate is,
// since below 1.0.0 the minor is the major, so that no minor would wait for the timer's window.
export const TIMER_VERSIONS = Object.freeze({ this: '1.0.0', patch: '1.0.1', minor: '1.1.0', worse: '1.1.1' });

// Each test of the timer's file, as SITE_TESTS has the site test's: each goes on from the release
// and the mode that the one before it left.
export const TIMER_TESTS = Object.freeze({
  'the timer set up': { on: [] },
  'a patch at once': { on: ['the timer set up'] },
  'a refusal told once': { on: ['a patch at once'] },
  'a minor in the window': { on: ['a patch at once'] },
  // Nothing stands on what goes of the images, so that a fault of it holds no other test back.
  'the images before it': { on: ['a minor in the window'] },
  'a failed trial': { on: ['a minor in the window'] },
  'the images of what failed': { on: ['a failed trial'] },
  'a newer major': { on: ['a minor in the window'] },
  'the mode tell': { on: ['a minor in the window'] },
  'the mode off': { on: ['a minor in the window'] },
});

// Each test of the raise's file, by whose templates the site it is of runs on, as SITE_TESTS has the site
// test's: each goes on from the release that the one before it left.
export const RAISE_TESTS = Object.freeze({
  'built-in': { 'brought back': { on: [] }, raised: { on: ['brought back'] }, kept: { on: ['raised'] }, saves: { on: ['raised'] } },
  own: { raised: { on: [] }, kept: { on: ['raised'] }, saves: { on: ['raised'] } },
});

// Each scenario names the files it runs, the stage of the site test it runs through, and
// `freshWebServers`: each web server its own stage starts with no data of Caddy's, which then
// obtains a certificate for every name of its site (server/lib/certificates.js), { site, server,
// what }, the site whose names, the server, and what makes the data anew. An update keeps the web
// server's data, whatever it takes, and so does a refused one, which changes nothing, and a start
// of the whole project again; a scenario that starts one anew says so here, or the certificates'
// count, and release.md's, would not follow it. The live run asks the budgets' site, so it has none
// of its own; and the raise's take theirs from the staging CA whatever the run's is, which counts
// against no limit a release has to keep to. Of the budgets' file, `parts` is what a scenario runs, of
// `measures`, `live` and `exit`; the last takes the site's archive there, which server/exit.test.js,
// none of `files` since it makes no server, then imports (server/lib/exit-run.js).
export const SCENARIOS = Object.freeze({
  install: { files: ['site'], through: 'install', freshWebServers: [{ site: 'site', server: 'first', what: 'the install of the site, by the line' }] },
  update: { files: ['site'], through: 'update', freshWebServers: [] },
  rollback: { files: ['site'], through: 'rollback', freshWebServers: [{ site: 'site', server: 'first', what: 'the rollback from the version that does not come up, whose backup, taken in again, removes the site\'s data, Caddy\'s with it' }] },
  restore: { files: ['site'], through: 'restore', freshWebServers: [{ site: 'site', server: 'second', what: 'the restore onto the second server, which takes the site\'s names' }] },
  majors: { files: ['site'], through: 'majors', freshWebServers: [] },
  site: { files: ['site'], through: 'rest', freshWebServers: [] },
  budgets: { files: ['budgets'], through: null, parts: ['measures'], freshWebServers: [{ site: 'budgets', server: 'budgets', what: 'the install of the budgets\' site, by the line' }] },
  live: { files: ['budgets'], through: null, parts: ['live'], freshWebServers: [] },
  exit: { files: ['budgets'], through: null, parts: ['exit'], freshWebServers: [] },
  'live-exit': { files: ['budgets'], through: null, parts: ['live', 'exit'], freshWebServers: [] },
  timer: { files: ['timer'], through: null, freshWebServers: [{ site: 'timer', server: 'timer', what: 'the install of the timer\'s site, by the line' }] },
  raise: { files: ['raise'], through: null, freshWebServers: [] },
  'raise-within': { files: ['raise'], through: null, freshWebServers: [] },
});

// The focus `environment` names, KONZILO_SERVER_FOCUS, or null for every scenario.
export function focusFrom(environment) {
  const focus = environment.KONZILO_SERVER_FOCUS || null;
  if (focus === null) return null;
  if (!Object.hasOwn(SCENARIOS, focus)) throw new Error(`no scenario ${focus} for a focused check: one of ${Object.keys(SCENARIOS).join(', ')}`);
  if (environment.KONZILO_TEST_CA === 'production') throw new Error('a focused check certifies no release, so it takes no certificate from Let\'s Encrypt\'s production CA, which only a release does');
  return focus;
}

// Whether the focus `focus` leaves out the file `file`, `site`, `budgets`, `timer` or `raise`, or of it
// `part`, a stage of the site test, or the budgets' `measures` or their site's `live` run or `exit`:
// false where it runs, else why it is skipped.
export function outside(focus, file, part) {
  if (focus === null && file === 'timer') return 'run by its own focused check alone, --focus timer';
  if (focus === null) return false;
  const scenario = SCENARIOS[focus];
  const holds = file === 'site' ? STAGES.indexOf(part) <= STAGES.indexOf(scenario.through) : part === undefined || Boolean(scenario.parts?.includes(part));
  const runs = scenario.files.includes(file) && holds;
  return runs ? false : `outside the focused check of ${focus}, which certifies no release`;
}

// The releases of this checkout a run builds, in order, by its focus: the candidate, which both
// files install from, scanned in a run with no focus; and the stand-ins after it the site test's
// stages reach, never scanned, being no release: the patch, for the update; the newer major, out as
// the restore's line makes the site, for the restore and the majors, and for the update the budgets'
// file times, since it moves the site's data; and the release after that, which does not come up, for
// the rollback. The live run and the exit test update nothing, and the timer's file has its own. A raise goes to the
// candidate, or, where that is out already, to the newer major, and first to the release that does
// not come up, all of which a run with no focus makes; within the major, from the candidate to the
// patch. `versions` gives each role's version (server/lib/candidate.js),
// and `file`, where given, the one file, `site`, `budgets` or `timer`, that needs them.
export function wantedReleases({ focus, versions, file = null }) {
  const reaches = (stage) => focus === null || (SCENARIOS[focus].through !== null && STAGES.indexOf(SCENARIOS[focus].through) >= STAGES.indexOf(stage));
  const files = (focus === null ? ['site', 'budgets'] : SCENARIOS[focus].files).filter((one) => file === null || one === file);
  if (files.includes('timer')) return Object.entries(TIMER_VERSIONS).map(([role, version]) => ({ version, role: role === 'this' ? 'candidate' : role, scan: false }));
  if (files.includes('raise')) return ['candidate', focus === 'raise-within' ? 'patch' : 'major', 'after'].map((role) => ({ version: role === 'candidate' ? versions.this : versions[role], role, scan: false }));
  const site = files.includes('site');
  const measures = files.includes('budgets') && (focus === null || SCENARIOS[focus].parts.includes('measures'));
  return [
    ...(files.length > 0 ? [{ version: versions.this, role: 'candidate', scan: focus === null }] : []),
    ...(site && reaches('update') ? [{ version: versions.patch, role: 'patch', scan: false }] : []),
    ...((site && reaches('restore')) || measures ? [{ version: versions.major, role: 'major', scan: false }] : []),
    ...(site && reaches('rollback') ? [{ version: versions.after, role: 'after', scan: false }] : []),
  ];
}
