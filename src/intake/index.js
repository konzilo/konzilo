// The intake: the source files at one commit in, the content files or refusals out. One
// function with no input or output of its own, so that hundreds of cases run in a second
// and the command, the preview and a test all call the same thing. It sees every file,
// so it checks across them, and a post, its image and its terms move together.
//
// A refused post gets no new file and keeps the one it was last published with, by the
// ledger, even after its slug has changed; other posts are unaffected. So is a file whose
// reading breaks, with what broke it told in the log. When the check itself breaks, about
// no file of its own, it throws, and nothing is written.

import { isObject, MARKUP } from '../checks.js';
import { canonicalAddress } from '../format/addresses.js';
import { adminPaths } from '../format/admin-path.js';
import { FEED_ITEM, isFeedPost, ORIGINAL_ADDRESS } from '../format/feed-post.js';
import { sourceOfPost } from '../format/source-post.js';
import { DRAFT, POST_STATUSES, PUBLISHED, SCHEDULED } from '../format/post-status.js';
import { REDIRECTS_FILE } from '../format/redirects.js';
import { START_PAGE, startFileAt } from '../format/start-page.js';
import { TRIGGERS, triggersGiven } from '../format/triggers.js';
import { documentFile, documentOfName, entrySlug, factsFile } from '../format/documents.js';
import { POST_IDS_FILE } from '../format/write.js';
import { NOTHING_GRANTED } from '../granted.js';
import { valueShown } from '../refusals.js';
import { siteDescription, TRANSLATION_KEY_PATTERN } from '../site-description.js';
import { addressWanted, allOthers, copiedOthers, earlier, holdAddresses, oldAddressesOf } from './addresses.js';
import { alignReplaced, alignTranslations } from './alike.js';
import { failedVersions, readVersions, releaseVersionsByTriggers, takeVersionsOut, versionMoments, versionRefusals, versionReports } from './coming-versions.js';
import { readDatasets } from './datasets.js';
import { designFiles } from './design.js';
import { climb, contextFor, handsFor } from './hands.js';
import { emptyLedger, lapsedOf, ledgerFile, nextLedger, normalLedger, withReleased } from './ledger.js';
import { videoFactsOf } from './videos.js';
import { bodyProblems, fieldsOf, fileText, momentOf, otherAddressesIn, publishedHash, slugOf, writtenBody } from './post-file.js';
import { heldByOf, holdSets, readPublishingSets, reckonWholes, refusedInSets, translationSetOf, wentOut } from './publishing-sets.js';
import { reader as siteReader } from './reader.js';
import { readRules, undeclaredRules } from './rules-file.js';
import { about, aboutEach, aboutPost, FilesBroke, groupBy, inBody, ofPost, ownOf, readFrom, refuse, stateOf } from './run.js';
import { chosenIn } from './settings.js';
import { consentFile, menuFiles, notFoundFiles, redirectsFile, settingsFiles } from './site-files.js';
import { readSource, sha256 } from './source.js';
import { keptOfSources } from './kept-of-sources.js';
import { heldChange, heldReason, NO_PUSHES, ownersNamed, sourceEntryProblem, sourceHolding, sourceOriginalProblem, sourcePostProblem, sourcesBehind, withSourceAccounts } from './source-accounts.js';
import { nameIn, readTerms, termFiles, termSourceIn } from './terms.js';
import { facesOf, reckonTriggers, scheduleOf, shownTriggers, termIdsOf } from './triggers.js';
import { notAnAdmin, notTheirs, RELEASE_UNCONFIRMED, unconfirmedApart } from './unconfirmed.js';
import { fieldValued, named, say } from './words.js';

// What a source with nothing amiss in it has to be told.
const NOTHING_AMISS = { refusals: [], warnings: [] };

// A post's own statuses, of which it is a draft where it names none of them.
const STATUSES = new Set(POST_STATUSES);

// `files`: the source files, each { path, contents }. `site`: the site description, as
// declared or as checked. `now`: a Date or a function that gives one. `ledger`: the
// previous `.post-ids.json`, parsed, or null. `changes`: who last changed what, by a
// source file's path, { by, admin, reviewer, feedReader, released, letGo, versionFile }, `released`
// where the feed reader released a post made from a feed by a change since, which the last change
// came after, `letGo` where an Admin changed a feed's or a data source's post after a release or a
// deletion of it that no one was named for in time, and `versionFile` the coming version's file that
// the version writer's save brought into a post's file, while the file is as that save wrote it (ADR
// 0098); a path it does not name is not held to a role. A change by a data source's account, `source-<name>`,
// is held to what its source writes (source-accounts.js).
// `images(path)`: what an original below `media/` is, as images.js gives it. `documents(path)`: what
// an original below `documents/` is, as its LFS pointer says, { hash, size, head(), contents() },
// `head()` reading its first bytes and `contents()` the whole, or null where there is none
// (source-checkout.js). `design`: the site's design as the source holds it, checked, as designIn() of
// design.js gives it, or null where it holds none. `adminHost`: the host
// no link may lead to, or null. `publicHosts`: the hosts visitors reach the site on, which no
// service an Admin declares may name (declared-services.js). `reader`: the Markdown reader, the
// site's own but in a test of what happens when it breaks. `preview`: the paths of the source files
// a live preview shows: a draft among them is checked and written from its own moment on, or from
// now where it has none, while it waits for it as a scheduled post does, and every other draft
// stays nobody's business; one on its way for the preview alone gives way to a post on its own, as
// it would once published. A run at a moment of the timeline is a run with that `now`.
// `share`: in a share link's build, the path of the one source file it shares, which is shown as it
// is saved, now, whatever its own status and moment, as a draft a live preview shows is, and is so
// among `preview` whether or not that names it (ADR 0032). A coming version's file shared is asked
// for as its post, as `coming` asks for one, and is so as from the moment it waits for
// (coming-versions.js, ADR 0098).
// `coming`: in a live preview, the path of the one source file that is asked for as its post: a
// coming version, which is then its post from now, whatever its own status, moment, triggers and
// publishing set, a draft too, and whatever other coming version has gone out; or a post's own
// file, which is then the post, whatever coming version has gone out. A draft coming version is on
// nowhere else, and a post the preview alone shows is published for the coming versions `preview`
// names (ADR 0098).
// `amiss`: what of the source the checkout holds is nothing a site can be made of, as pushedAmiss() of
// source-checkout.js gives it, to be told by its files' names; nothing where left out.
// `datasetFiles`: the datasets' content files the content folder holds now, each { path, contents },
// so that a scheduled row published already is not taken as first read with its moment passed;
// none where left out, as in a live preview.
// `videos(key)`: what the builder's run asked of the services of the videos of the post `key` for
// its source file as it stands, { source, videos }, or null, where it asked nothing; the ledger's
// facts for the same source file stand otherwise (videos.js).
// `pushes`: what is known of the pushes themselves, { by(commit), waits(commit) }
// (source-accounts.js); nothing where left out.
// `granted`: what a person has said yes to removing in another way, { posts, dated, rows }
// (src/granted.js), of which its `posts` alone let a deletion stand, whoever pushed it.
// `assume`: in a live preview, the moment it stands at now: a trigger that waits for a post the
// timeline knows nothing of is taken to happen by the latest of its post's own moments, where that
// is after it (ADR 0076).
//
// A coming version of a post is a source file of its own, in the folder beside its type's
// collection, and one that is on replaces its post (coming-versions.js, ADR 0098). One refused as
// its post is refused alone: the run is made again without it, so that its post is written from the
// coming version before it, or from the post's own file.
//
// Returns { files, refusals, warnings, keep, ledger, posts, termPages, next, broken }: `keep`, the
// paths of the content files that stay though no file here writes them, a refused post's own
// and what it names, and what a refused settings file names; `posts`, what became of each
// source file of a post, `state` being `live`, `refused`, `waiting` for its moment `at`, or
// `off`, with its own `status`, `draft`, `scheduled` or `published`, a draft where it names
// none of them, its `address`, whether the site `shown` shows a version of it, and, while it
// is refused, the address its page would be at, `wanted`, where it can have one nothing else
// holds, or null; `termPages`, each term's page, by the term's source `file`, its name as
// `title` and its `address`; `next`, the next scheduled moment, or null. A scheduled post with
// triggers has them too, `triggers`, in their rows, each ticked where it has happened, its
// `terms`, `assumed` where its moment `at` takes what the timeline knows nothing of as
// happening on time, and `untimed` where nothing known tells when they will hold, which a live
// preview shows as it shows a draft. `posts` holds each coming version's file too, after the posts',
// as versionReports() gives it, told from a post's by its `versionOf`. `broken`, each source file whose
// reading broke, { file, error }, for the log: it is among the refusals, and nothing else is.
//
// A post a trigger counted as published that is refused, or held back by its publishing set, in the
// end published nothing: the run is made again without it, until every post that went out by its
// triggers went out by posts that did. A member of a publishing set refused once the sets were
// reckoned holds back the others: the run is made again with it holding them, and refused as it
// was, since what refused it, such as an address another member gives too, would no longer stand
// once the member it stood against is held, and the set goes out together or not at all (ADR 0084).
//
// What a post is for a trigger of another post, its title and its terms, is what it is written
// from, its coming version's once that is out (ADR 0098), which a run knows only at its end: the
// run is made again with what it found, until a run finds what it was made with, each coming
// version changing that once at most.
export function intake(options) {
  const site = siteDescription(options.site);
  const clock = typeof options.now === 'function' ? options.now() : options.now;
  const changes = withSourceAccounts(options.changes, site);
  const excluded = new Set();
  // Each member refused once the sets were reckoned, by its key, with its refusals.
  const refusedBefore = new Map();
  // Each coming version refused as its post, by its file's path, with its refusals.
  const failed = new Map();
  // What each post written from its coming version is, for a trigger, as the run before found it.
  let faces = new Map();
  let facesTried = 0;
  // The datasets stand apart from the posts, so they are read once, whatever the runs below make.
  const datasets = readDatasets(options.files, site, { now: clock, ledger: normalLedger(options.ledger ?? null), changes, preview: options.preview, datasetFiles: options.datasetFiles });
  // Each source file whose reading broke, by its path, with what was thrown: the run is made again
  // with it refused, and only a fault about no one file stops the run.
  const broken = new Map();
  // One run, and its result where nothing it found makes another.
  const attempt = () => {
    const run = intakeOnce({ ...options, changes, site, now: clock }, { excluded, refusedBefore, failed, faces, broken });
    const refusedAsPosts = failedVersions(run);
    if (refusedAsPosts.length > 0) {
      for (const [path, refusals] of refusedAsPosts) failed.set(path, refusals);
      return null;
    }
    const found = facesOf(run);
    if (!sameFaces(found, faces) && facesTried <= run.source.versions.length) {
      faces = found;
      facesTried += 1;
      return null;
    }
    const unpublished = [...run.counted].filter((key) => (run.refused.has(key) || run.posts.get(key)?.heldBack) && !excluded.has(key));
    const holding = refusedInSets(run).filter((key) => !refusedBefore.has(key));
    if (unpublished.length === 0 && holding.length === 0) return unconfirmedApart(assemble(run, datasets));
    for (const key of unpublished) excluded.add(key);
    for (const key of holding) refusedBefore.set(key, run.refused.get(key));
    return null;
  };
  for (;;) {
    try {
      const result = attempt();
      if (result !== null) return { ...result, broken: [...datasets.broken, ...[...broken].map(([file, error]) => ({ file, error }))] };
    } catch (error) {
      const faults = error instanceof FilesBroke ? error.faults.filter(({ file }) => !broken.has(file)) : [];
      if (faults.length === 0) throw error;
      for (const fault of faults) broken.set(fault.file, fault.error);
    }
  }
}

const sameFaces = (a, b) => JSON.stringify([...a].sort(([one], [other]) => (one < other ? -1 : 1))) === JSON.stringify([...b].sort(([one], [other]) => (one < other ? -1 : 1)));

function intakeOnce({ files, site, now: clock, ledger = null, changes = {}, images = () => null, documents = () => null, design = null, videos = () => null, adminHost = null, publicHosts = [], reader = siteReader, preview = [], share = null, coming = null, components = null, assume = null, pushes = NO_PUSHES, granted = NOTHING_GRANTED, amiss = NOTHING_AMISS }, { excluded, refusedBefore, failed, faces, broken }) {
  const run = {
    site,
    now: clock,
    nowText: clock.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    several: site.languages.length > 1,
    ledger: ledger === null ? emptyLedger() : ownersNamed(normalLedger(ledger), pushes.by),
    changes,
    pushes,
    granted: new Set(granted.posts),
    images: heldOriginals(images, changes),
    documents: heldOriginals(documents, changes),
    design,
    videos,
    adminHost,
    publicHosts,
    reader,
    components,
    preview: new Set(share === null ? preview : [...preview, share]),
    share,
    coming,
    assume,
    excluded,
    refusedBefore,
    failedVersions: failed,
    faces,
    refused: new Map(),
    warnings: [],
    refusals: [],
    source: readSource(files, site, broken),
  };
  // An original a source's account changed where it may not is none the site takes either.
  const originals = run.documents;
  run.documents = (path) => {
    const held = sourceOriginalProblem(path, { ...run, entries: run.source.documents });
    return held ? { reason: held } : originals(path);
  };
  for (const refusal of run.source.refusals) run.refusals.push(refusal);
  for (const { path, reason } of amiss.refusals) run.refusals.push(named({ file: path, reason }));
  for (const { path, reason } of amiss.warnings) run.warnings.push(named({ file: path, reason }));
  readDocumentLibrary(run);
  readTerms(run);
  readAdminFiles(run);
  holdPostsTaken(run);
  readPublishingSets(run);
  alignTranslations(run);
  run.posts = new Map(run.source.posts.map((post) => [post.key, post]));
  run.postsById = groupBy(run.source.posts, (post) => post.id);
  aboutEach(run.source.posts, readFrom, (post) => ownStateOf(post, run));
  for (const post of run.source.posts) keepRefusedBefore(post, run);
  readVersions(run);
  reckonWholes(run);
  releaseByTriggers(run);
  releaseVersionsByTriggers(run);
  holdSets(run);
  for (const post of run.source.posts) previewStateOf(post, run);
  takeVersionsOut(run);
  alignReplaced(run);
  chooseStartPage(run);
  aboutEach(run.source.posts.filter((post) => post.on), readFrom, (post) => checkPost(post, run));
  copiedOthers(run);
  settle(run);
  // The posts whose publishing released another, which must be published themselves.
  // A post read from its coming version went out at the moment its own file's triggers gave it,
  // and a coming version at the moment its own did.
  const wentOutAt = (post) => ownOf(post).dated ?? post.outAt;
  run.counted = new Set([...run.source.posts, ...run.source.versions].filter((post) => post.triggers && post.on && !post.out).flatMap((post) => post.happened.flat().filter(({ by, at }) => by && at <= wentOutAt(post)).map(({ by }) => by.key)));
  return run;
}

// The document library's entries: one a Reviewer changed, or a source's account where it may not
// (source-accounts.js), is none the site takes, and the posts that name it are refused, naming it;
// and the entries by the slug each gives, of which two with one are refused (documents.js).
function readDocumentLibrary(run) {
  run.documentSlugs = new Map();
  for (const entry of run.source.documents.values()) {
    const change = heldChangeAt(run, entry.path);
    const held = change ? heldReason(change, entry.path) : sourceEntryProblem(entry.id, entry.path, entry.hash, run);
    if (held) entry.held = held;
    const slug = entrySlug(entry.value);
    if (slug === null) continue;
    run.documentSlugs.set(slug, [...(run.documentSlugs.get(slug) ?? []), entry.id]);
  }
}

const PROTECTED = (path) => path === 'settings.json' || path === 'redirects.json' || path === 'services.json' || (path.startsWith('menus/') && path.endsWith('.json'));

// A Reviewer reads the site and changes nothing in it (ADR 0008), and a data source's account
// changes nothing but what its source writes (source-accounts.js): the last change to a source
// file, whatever its kind, where it is one of theirs that is never meant, or null.
const heldChangeAt = (run, path) => heldChange(run.changes?.[path]);

// An original a Reviewer changed, or a source's account where it changes nothing, is none the site
// takes: the posts and settings that show it are refused, naming it.
const heldOriginals = (images, changes) => (path) => (heldChange(changes?.[path]) ? { reason: heldReason(changes[path], path) } : images(path));

// Why a Reviewer's or a non-Admin's change to one of an Admin's files is refused, as a refusal's
// details, or null. A file back at what was last accepted is no change, whoever touched it last.
// One whose pusher the feed has not named yet waits (unconfirmed.js). `hash` and `accepted`: the
// file's hash now, undefined where it is gone, and the one last accepted.
function adminProblem(run, path, { hash = run.source.hashes.get(path), accepted = run.ledger.files[path] } = {}) {
  const change = run.changes?.[path];
  const held = heldChangeAt(run, path);
  if (!change || (change.admin !== false && !held)) return null;
  if (hash === accepted) return null;
  if (held) return { reason: heldReason(held, path) };
  return notAnAdmin(change, 'refusal.admin-file', { values: { file: path } });
}

function readAdminFiles(run) {
  const { source } = run;
  run.gated = new Map();
  const paths = new Set([...source.hashes.keys(), ...Object.keys(run.changes ?? {}).filter(PROTECTED)]);
  for (const path of paths) {
    const problem = adminProblem(run, path);
    if (problem) {
      run.gated.set(path, problem.reason);
      run.refusals.push(named({ file: path, ...problem }));
    }
  }
  run.settingsSource = source.settings?.value ?? {};
  const unusable = source.settings?.refused || run.gated.has('settings.json') || !isObject(run.settingsSource);
  if (source.settings && !source.settings.refused && !isObject(run.settingsSource)) run.refusals.push(named({ file: 'settings.json', reason: say('refusal.setting-shape') }));
  run.settingsRefused = Boolean(unusable);
  run.chosen = unusable ? run.ledger.chosen : about('settings.json', () => chosenIn(run.settingsSource));
  // A file an Admin has not accepted says nothing here: the rules go on as they were.
  const rulesUsable = source.redirects && !source.redirects.refused && !run.gated.has('redirects.json');
  const read = about(REDIRECTS_FILE, () => readRules(rulesUsable ? source.redirects.value : { rules: [] }, { adminPaths: adminPaths(run.site) }));
  run.rules = read;
  run.rulesRefused = Boolean(source.redirects?.refused || run.gated.has('redirects.json') || read.problems.length > 0);
  for (const { setting, entry, reason } of read.problems) run.refusals.push(named({ file: REDIRECTS_FILE, setting, entry, reason }));
  for (const { entry, reason } of read.warnings) run.warnings.push(named({ file: REDIRECTS_FILE, entry, reason }));
  if (!run.rulesRefused) for (const warning of undeclaredRules(source.redirects?.value)) run.warnings.push(named({ file: REDIRECTS_FILE, ...warning }));
  if (run.rulesRefused) run.rules = { exact: [], patterns: [], released: [], problems: [], warnings: [] };
  // The automatic old addresses an Admin removed, while the file lists them; a file not taken says
  // nothing of them, and what the ledger has taken stays.
  else run.ledger = withReleased(run.ledger, read.released);
}

// A post chosen as a legal page whose source a non-Admin was the last to change, which
// a file back at what was last accepted is not.
function legalChangedBy(post, run) {
  if (!run.chosen.legalPages.includes(post.id)) return null;
  const change = run.changes?.[post.path];
  if (!change || change.admin !== false || post.hash === run.ledger.posts[post.key]?.source) return null;
  return change;
}

// A post's source changed by a Reviewer, or by a source's account where it changes nothing, which
// is not back at what was last accepted: the change, or null.
function heldPost(post, run) {
  const change = heldChangeAt(run, post.path);
  if (!change || post.hash === run.ledger.posts[post.key]?.source) return null;
  return change;
}

// A post made from a feed is the feed reader's alone (ADR 0079): a change to its source file by
// anyone else, which is not back at what was last accepted, is held as a Reviewer's is, whether the
// file says it is a feed's or its last accepted version did, so that taking away what marks it
// takes nothing from the feed. One whose pusher Forgejo has not named yet waits (unconfirmed.js).
// One the feed reader released since, by taking away what marks it, is a post like any other,
// whoever changed it after, and one whose release or deletion no one is ever named for is an
// Admin's to change, `letGo`. A path no one is known to have changed, as in a developer's own
// checkout, is held to no one.
const feedReaderLets = (change) => change.feedReader === true || change.released === true || change.letGo === true;

function feedPostTaken(post, run) {
  const change = run.changes?.[post.path];
  if (!change || feedReaderLets(change)) return null;
  const accepted = run.ledger.posts[post.key];
  if (!(isFeedPost(post.fields) || accepted?.fromFeed === true)) return null;
  if (!post.gone && post.hash === accepted?.source) return null;
  return change;
}

// A post on the site whose source file a Reviewer took away, or a non-Admin where it is a legal
// page, is held like any other change of theirs: what it stands on comes from the ledger, as it
// does for every refused post. An Admin who wants a legal page gone chooses another page
// first, which frees it. A deletion an Admin has said yes to, as to a data source's run held back,
// stands, whoever pushed it: else a post its source withdrew after someone else had deleted it would
// stay for good, and the yes with it. While Forgejo may still name who pushed it, it waits as any
// other does, so that a run goes live whole (ADR 0028).
function holdPostsTaken(run) {
  const { source, ledger, site } = run;
  const present = new Set(source.posts.map((post) => post.key));
  for (const [key, entry] of Object.entries(ledger.posts)) {
    const id = key.split('/').at(-1);
    if (!entry.path || present.has(key)) continue;
    // Its file is in its type's collection's folder, or, the start page's, named by its type.
    const type = startFileAt(entry.path, site)?.type ?? Object.values(site.types).find((one) => one.collection === entry.path.split('/')[0]);
    if (!type) continue;
    const path = `${type.collection}/${key}.md`;
    if (run.granted.has(key) && !run.changes?.[path]?.unconfirmed) continue;
    const legal = run.chosen.legalPages.includes(id) && run.changes?.[path]?.admin === false;
    const feed = entry.fromFeed === true && run.changes?.[path] && !feedReaderLets(run.changes[path]);
    const sourced = sourcePostProblem({ path, key, type, gone: true }, run) !== null;
    if (!legal && !feed && !sourced && !heldChangeAt(run, path)) continue;
    const tag = key.includes('/') ? key.split('/')[0] : null;
    source.posts.push({ key, id, tag, language: tag ? site.languages.find((one) => one.tag === tag) ?? null : site.languages[0] ?? null, type, path, hash: null, fields: {}, body: '', bodyLine: 1, title: entry.title, gone: true });
  }
  source.posts.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

// Whether a post is on the site's way: published, its date come, or a draft a live preview
// shows, from its own moment on, or from now where it has none, as the site stands at the
// moment `now` (ADR 0032). A post ahead of its moment waits for it in a preview as on the site.
// A draft is otherwise nobody's business but its editor's, and is not checked.
function previewStateOf(post, run) {
  if (post.on || post.waiting || !run.preview.has(post.path)) return;
  const date = momentOf(post.fields.date ?? '');
  if (date && new Date(date) > run.now && post.path !== run.share) {
    post.waiting = date;
    return;
  }
  // On the preview alone, where it yields to every post on its own way, as it would once
  // published.
  post.on = true;
  post.forPreview = true;
  post.notFound = run.chosen.notFound === post.id;
  keepSetMoment(post, run);
  if (run.several && post.language === null) {
    refuse(run, post, { reason: say('refusal.language-folder', { folder: post.tag ?? say('about.collection-folder') }) });
    post.keepsNothing = true;
  }
}

// Whether a post is on the site's way by its own status and moment.
function ownStateOf(post, run) {
  const { status = DRAFT } = post.fields;
  post.on = false;
  // Nothing a Reviewer changed goes on the site, and nothing they took away leaves it, so this
  // comes first of all.
  const held = heldPost(post, run);
  if (held) {
    post.on = true;
    post.held = true;
    post.notFound = run.chosen.notFound === post.id;
    refuse(run, post, { reason: heldReason(held, post.path) });
    return;
  }
  // Nor does anything anyone but the feed reader changed in a feed's post.
  const taker = feedPostTaken(post, run);
  if (taker) {
    post.on = true;
    post.held = true;
    post.notFound = run.chosen.notFound === post.id;
    const released = !post.gone && !isFeedPost(post.fields);
    refuse(run, post, notTheirs(taker, post.gone ? 'refusal.feed-post-gone' : 'refusal.feed-post', { from: { feed: true }, ...(released ? { unnamed: RELEASE_UNCONFIRMED } : {}) }));
    return;
  }
  // Nor does anything anyone but its source's account changed in a post made from a source, nor
  // what a source's account changed beyond what its source writes (source-accounts.js).
  const sourced = sourcePostProblem(post, run);
  if (sourced) {
    post.on = true;
    post.held = true;
    post.notFound = run.chosen.notFound === post.id;
    refuse(run, post, sourced);
    return;
  }
  if (post.unreadable) {
    post.on = true;
    refuse(run, post, { reason: post.unreadable.reason, line: post.unreadable.line });
    return;
  }
  // A legal page on the site stays until an Admin says otherwise, so this comes before
  // anything that would take it off: a draft's status, a date ahead, a file gone.
  const taking = run.ledger.posts[post.key]?.path ? legalChangedBy(post, run) : null;
  if (taking) {
    post.on = true;
    post.notFound = run.chosen.notFound === post.id;
    refuse(run, post, post.gone ? notAnAdmin(taking, 'refusal.admin-legal-gone', { unnamed: 'refusal.pusher-unconfirmed-gone' }) : notAnAdmin(taking, 'refusal.admin-legal'));
    return;
  }
  // The post a share link shows is shown as a draft is, whatever its own status says.
  if (status === DRAFT || status === null || post.path === run.share) return;
  if (status !== PUBLISHED && status !== SCHEDULED) {
    post.on = true;
    refuse(run, post, { field: 'status', reason: say('refusal.status', { status: String(status) }) });
    return;
  }
  let date = post.fields.date === undefined || post.fields.date === null || post.fields.date === '' ? undefined : momentOf(post.fields.date);
  // A scheduled post's triggers, where it gives others than a moment alone, are reckoned with
  // every other post's publishing, once each post's own state is known (ADR 0076).
  if (status === SCHEDULED && triggersGiven(post.fields[TRIGGERS])) {
    const schedule = scheduleOf(post, run);
    if (schedule.refused) {
      post.on = true;
      return;
    }
    if (schedule.rows) {
      post.triggers = schedule.rows;
      post.triggersKey = schedule.key;
      return;
    }
    date = schedule.moment;
    post.dated = date;
    post.momentField = TRIGGERS;
  }
  if (status === SCHEDULED && !date) {
    post.on = true;
    refuse(run, post, { field: date === null ? 'date' : 'status', reason: date === null ? say('refusal.field-moment', { field: fieldValued(post.type, 'date'), value: String(post.fields.date) }) : say('refusal.scheduled-date') });
    return;
  }
  // A scheduled post seen waiting for its moment is remembered with it, so that it goes
  // live at it with nothing to say. One whose moment had passed when it was first read
  // goes live at once, with that moment as its date, and says so (ADR 0069).
  if (status === SCHEDULED && (new Date(date) > run.now || run.ledger.awaited[post.key] === date)) post.awaited = date;
  if (date && new Date(date) > run.now) {
    post.waiting = date;
    return;
  }
  if (status === SCHEDULED && !post.awaited) post.passed = date;
  goesOn(post, run);
}

// A member of a publishing set that went out is dated by the set's moment, in every later build
// too, while its own moment is what it was then, so that its address, its file and the triggers
// that wait for its publishing all reckon from that one moment (ADR 0084).
function keepSetMoment(post, run) {
  const previous = run.ledger.posts[post.key];
  const set = previous?.publishedWith;
  if (set === undefined) return;
  const own = post.dated ?? momentOf(post.fields.date ?? '') ?? previous.taken ?? run.nowText;
  if (set.own !== own) return;
  post.dated = set.at;
  post.setKept = true;
}

// A post on the site's way, by its own status and moment or by its triggers.
function goesOn(post, run) {
  post.on = true;
  keepSetMoment(post, run);
  if (run.several && post.language === null) {
    refuse(run, post, { reason: say('refusal.language-folder', { folder: post.tag ?? say('about.collection-folder') }) });
    post.keepsNothing = true;
    return;
  }
  post.notFound = run.chosen.notFound === post.id;
  const change = legalChangedBy(post, run);
  if (change) refuse(run, post, notAnAdmin(change, 'refusal.admin-legal'));
}

// The scheduled posts whose triggers have come to hold go out, dated by the moment they did, and
// the others wait, for the moment they will come to hold where it is known (ADR 0076). One the
// ledger saw waiting for the same triggers goes out with nothing to say, as one does that comes
// to hold in the build that first reads it; one whose triggers had held before the site first
// read it says so, as a passed moment does (ADR 0069).
function releaseByTriggers(run) {
  reckonTriggers(run);
  for (const post of run.source.posts) {
    if (!post.triggers) continue;
    const at = post.holdsAt;
    if (at === null || at > run.nowText) {
      post.waiting = at;
      post.awaits = true;
      post.awaited = post.triggersKey;
      continue;
    }
    post.dated = at;
    if (run.ledger.awaited[post.key] === post.triggersKey || at === run.nowText) post.awaited = post.triggersKey;
    else post.passedTriggers = at;
    goesOn(post, run);
  }
}

// The start page an Admin chose, which is the site's start page where it is on the site's
// way, of a type with an address: `startPage` on the post. On a site in several languages each
// language's start page is the chosen post's translation in it, and a language whose translation
// is not on the site's way has the site's own start page (ADR 0042). The page for addresses not
// found, which has no address, is none. The settings page says so of each, as it says of a chosen
// post that cannot serve, and the site shows its own start page.
function chooseStartPage(run) {
  const id = run.chosen.startPage;
  if (id === null) return;
  const warn = (key, values) => run.warnings.push(named({ file: 'settings.json', setting: `${START_PAGE}.page`, reason: say(key, values) }));
  if (id === run.chosen.notFound) return warn('warning.start-page-not-found');
  const usable = (run.postsById.get(id) ?? []).filter((one) => one.on && !one.keepsNothing && one.type.address !== null);
  if (usable.length === 0) return warn('warning.start-page-none');
  if (!run.several) {
    usable[0].startPage = true;
    return undefined;
  }
  for (const language of run.site.languages) {
    const post = usable.find((one) => one.tag === language.tag);
    if (post) post.startPage = true;
    else warn('warning.start-page-language', { language: { language: language.tag } });
  }
  return undefined;
}

// A member of a publishing set refused in an earlier run of this one, which holds the others back,
// is refused as it was, and holds what its kept file held, as a Reviewer's change is.
function keepRefusedBefore(post, run) {
  const before = run.refusedBefore.get(post.key);
  if (!before || run.refused.has(post.key)) return;
  post.on = true;
  post.held = true;
  run.refused.set(post.key, before);
}

// A post's own problems, what no other post can change.
function checkPost(post, run) {
  if (post.unreadable || post.keepsNothing || post.gone || post.held) return;
  if (post.title === null) refuse(run, post, { field: 'title', reason: say('refusal.title-empty') });
  else if (MARKUP.test(post.title)) refuse(run, post, { field: 'title', reason: say('refusal.title-markup') });
  const slug = slugOf(post);
  if (slug.reason) refuse(run, post, { field: 'slug', reason: slug.reason });
  const other = otherAddressesIn(post);
  if (other.reason) refuse(run, post, { field: 'otherAddresses', reason: other.reason });
  const original = originalAddressOf(post);
  if (original?.reason) refuse(run, post, { reason: original.reason });
  const { problems } = fieldsOf(post, contextFor(post, run, ''), {});
  for (const problem of problems) refuse(run, post, problem);
  const hands = handsFor(post, run, '');
  for (const problem of bodyProblems(post, hands)) refuse(run, post, inBody(problem, post));
}

// The address of the original a post's text was first published at, as a feed's post has its
// item's link (ADR 0079): { address }, { reason } where it is no whole web address, or null where
// the post has none.
function originalAddressOf(post) {
  const given = post.fields[ORIGINAL_ADDRESS];
  if (given === undefined || given === null || given === '') return null;
  const address = typeof given === 'string' ? canonicalAddress(given.trim()) : null;
  return address === null ? { reason: say('refusal.original-address', { address: valueShown(given) }) } : { address };
}

// The body elements a feed's item held that its post's type does not take, which the feed reader
// left out and named in the source file (ADR 0079): a warning naming them, or none. And one of an item
// taken as its text alone, which it says too.
function feedWarnings(post) {
  if (!isFeedPost(post.fields)) return [];
  const { dropped: named, textOnly } = post.fields[FEED_ITEM];
  const dropped = Array.isArray(named) ? named.filter((one) => typeof one === 'string' && /^[a-z-]+$/.test(one)) : [];
  return [
    ...(dropped.length > 0 ? [{ reason: say('warning.feed-dropped', { elements: { and: dropped.map((one) => say(`body.element.${one}`)) } }) }] : []),
    ...(textOnly === true ? [{ reason: say('warning.feed-text-only') }] : []),
  ];
}

// The start page an Admin chose has its file at the content folder's root, whose name holds
// no slug, so its file holds its own `slug`, and in a hierarchical type its parent's path,
// `parent`, where it has one: what reads the content files back, as a seed does, gives it its
// own place again.
function startPlace(post) {
  if (!post.startPage) return [];
  const segments = post.place.name.split('/');
  return [['slug', JSON.stringify(segments.at(-1))], ...(segments.length > 1 ? [['parent', JSON.stringify(segments.slice(0, -1).join('/'))]] : [])];
}

// A post's whole file, with its derived fields, or a body's problems as refusals.
function writePost(post, run) {
  const path = post.place.file;
  const from = climb(path);
  const previous = run.ledger.posts[post.key];
  const taken = previous?.taken ?? run.nowText;
  const context = contextFor(post, run, from);
  const hands = handsFor(post, run, from);
  const { body, problems, warnings, embeds } = writtenBody(post, hands);
  for (const problem of problems) refuse(run, post, inBody(problem, post));
  if (problems.length > 0) return;
  const date = post.dated ?? momentOf(post.fields.date ?? '') ?? taken;
  const fields = fieldsOf(post, context, { date, modified: 'PENDING', ...(post.setDated || post.setKept || post.versionDated ? { setDate: date } : {}) });
  for (const problem of fields.problems) refuse(run, post, problem);
  if (fields.problems.length > 0) return;
  const lines = [['title', JSON.stringify(post.title)], ...startPlace(post), ...fields.lines];
  if (run.several) {
    const key = translationKeyOf(post, run);
    if (key) lines.push(['translationKey', JSON.stringify(key)]);
  }
  if (post.place.address !== null) {
    const old = oldAddressesOf(post, run);
    if (old.length > 0) lines.push(['oldAddresses', JSON.stringify(old)]);
    post.oldAddresses = old;
    const others = allOthers(post).sort((a, b) => (a.address < b.address ? -1 : a.address > b.address ? 1 : 0));
    if (others.length > 0) lines.push(['otherAddresses', JSON.stringify(others)]);
  }
  const original = originalAddressOf(post);
  if (original?.address) lines.push([ORIGINAL_ADDRESS, JSON.stringify(original.address)]);
  // What the post's videos' services said is no change of the post's, so its last change leaves it out.
  const published = publishedHash(lines, body);
  const videos = videoFactsOf(post, run, post.type.fields.some((field) => field.name === 'date') ? date : taken);
  if (videos.line) lines.push(videos.line);
  const first = !previous?.published;
  // A post's last change is the moment its coming version went out, in the build it goes out in.
  const changed = post.version?.first ? post.version.outAt : first ? date : run.nowText;
  const modified = previous?.published === published ? previous.modified : changed;
  const finished = lines.map(([key, value]) => [key, value === 'PENDING' ? modified : value]);
  post.written = {
    path,
    contents: fileText(finished, body),
    published,
    date,
    modified,
    taken,
    embeds,
    warnings: [
      ...(post.passed && !post.setDated ? [{ field: post.momentField ?? 'date', reason: say(post.version ? 'warning.version-passed' : 'warning.scheduled-passed', { moment: { moment: post.passed } }) }] : []),
      ...(post.passedTriggers && !post.setDated ? [{ field: TRIGGERS, reason: say(post.version ? 'warning.version-triggers-passed' : 'warning.triggers-passed', { moment: { moment: post.passedTriggers } }) }] : []),
      ...feedWarnings(post),
      ...(post.alikeWarnings ?? []),
      ...(post.copyWarnings ?? []),
      ...warnings.map((warning) => inBody(warning, post)),
      ...fields.warnings,
      ...videos.warnings,
    ],
    terms: [...post.termIds],
    masters: post.masters,
    documents: post.documents,
    fromFeed: isFeedPost(post.fields),
    fromSource: sourceOfPost(post.fields),
  };
}

// A translation's key: 16 lowercase hexadecimal characters, written only when the release
// holds another member of the set. The same ID in each language is the set, or the key
// the source gives where the editing tool wrote one.
const setOf = translationSetOf;

function translationKeyOf(post, run) {
  const set = setOf(post);
  const members = run.source.posts.filter((one) => one !== post && setOf(one) === set && (run.live.has(one.key) || (run.refused.has(one.key) && run.ledger.posts[one.key]?.path)));
  if (members.length === 0) return null;
  return TRANSLATION_KEY_PATTERN.test(set) ? set : sha256(set).slice(0, 16);
}

// Two posts of one set in one language: the later taken is refused.
function checkSets(run) {
  const before = run.refused.size;
  const live = run.source.posts.filter((post) => run.live.has(post.key));
  const groups = groupBy(live, (post) => `${setOf(post)}\n${post.tag}`);
  for (const group of groups.values()) {
    const [first, ...rest] = [...group].sort((a, b) => earlier(run, a, b));
    for (const post of rest) refuse(run, post, { reason: say('refusal.set-twice', { holder: first.title ?? first.id }) });
  }
  return run.refused.size !== before;
}

// Round on round until nothing more is refused: a post that goes keeps its last file,
// which changes where a link to it leads and what a later post may hold.
function settle(run) {
  for (;;) {
    if (holdAddresses(run)) continue;
    if (run.several && checkSets(run)) continue;
    const before = run.refused.size;
    aboutEach(run.source.posts.filter((post) => run.live.has(post.key)), readFrom, (post) => writePost(post, run));
    if (run.refused.size !== before) continue;
    break;
  }
  // What an earlier round wrote of a post refused in a later one is no one's.
  for (const post of run.source.posts) if (run.refused.has(post.key)) delete post.written;
}

// The file of the coming version a post's content is from, or null: the one the post is written
// from in this run, or the one the version writer's save brought into the post's own file, which
// the file's last change names while it is as that save wrote it.
const fromVersionOf = (post, run) => (post.written && !run.refused.has(post.key) ? post.version?.path ?? run.changes?.[post.path]?.versionFile ?? null : null);

// Of `said`, refusals or warnings, the first MOST_TOLD of each file and each dataset, more than anyone
// reads: the rest are told once those are mended.
const MOST_TOLD = 1000;
function firstOfEach(said) {
  const told = new Map();
  return said.filter(({ file, dataset }) => {
    const about = file ?? dataset;
    told.set(about, (told.get(about) ?? 0) + 1);
    return about === undefined || told.get(about) <= MOST_TOLD;
  });
}

function assemble(run, datasets) {
  const { source, ledger } = run;
  for (const warning of run.roundWarnings) run.warnings.push(warning);
  const files = new Map(datasets.files.map(({ path, contents }) => [path, contents]));
  const keep = new Set(datasets.keep);
  for (const refusal of datasets.refusals) run.refusals.push(refusal);
  for (const warning of datasets.warnings) run.warnings.push(warning);
  const masters = new Map();
  const documents = new Map();
  const embeds = new Set();
  notFoundFiles(run, files);
  for (const post of source.posts) {
    if (run.refused.has(post.key)) {
      const previous = ledger.posts[post.key];
      if (post.keepsNothing || post.notFound || !previous?.path) continue;
      keep.add(previous.path);
      for (const path of previous.names?.terms ?? []) keep.add(path);
      for (const name of previous.names?.media ?? []) keep.add(`media/${name}`);
      for (const { slug, type } of (previous.names?.documents ?? []).map(documentOfName).filter(Boolean)) for (const path of [documentFile(slug, type), factsFile(slug)]) keep.add(path);
      for (const service of previous.names?.embeds ?? []) embeds.add(service);
      continue;
    }
    if (!post.written) continue;
    if (!post.written.notFound) files.set(post.written.path, post.written.contents);
    for (const [path, contents] of post.written.masters) masters.set(path, contents);
    for (const document of post.written.documents.values()) for (const file of document.files) documents.set(file.path, file);
    for (const service of post.written.embeds ?? []) embeds.add(service);
  }
  termFiles(run, files);
  let settings = { refused: true, masters: new Map(), values: null };
  if (!run.settingsRefused) settings = about('settings.json', () => settingsFiles(run, files));
  for (const [path, contents] of settings.masters) masters.set(path, contents);
  if (settings.refused) for (const path of ledger.settingsMedia) keep.add(path);
  const design = designFiles(run, files, (path, hash) => adminProblem(run, path, { hash, accepted: run.ledger.design.hashes[path] }));
  for (const path of design.keep) keep.add(path);
  menuFiles(run, files);
  about(REDIRECTS_FILE, () => redirectsFile(run, files));
  about('services.json', () => consentFile(run, files, settings, embeds));
  // Warnings of a post that is live, in the order of its blocks.
  for (const post of source.posts) {
    if (run.refused.has(post.key) || !post.written) continue;
    for (const warning of post.written.warnings) run.warnings.push(ofPost(post, warning));
  }
  const next = [...source.posts.map((post) => post.waiting), ...versionMoments(run), datasets.next].filter(Boolean).sort()[0] ?? null;
  const updated = nextLedger(run, settings, datasets.ledger, design.ledger);
  for (const [path, contents] of masters) if (contents !== undefined) files.set(path, contents);
  for (const [path, file] of documents) files.set(path, file);
  files.set(POST_IDS_FILE, ledgerFile(updated));
  const refusals = firstOfEach([...run.refusals, ...source.posts.flatMap((post) => run.refused.get(post.key) ?? []), ...versionRefusals(run)]);
  return {
    // A document's file comes as the seam gives it, its contents a function that reads them, with
    // its hash, by which the content folder's writer leaves the same bytes alone.
    files: [...files].map(([path, contents]) => (documents.get(path) === contents ? contents : { path, contents })).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
    refusals,
    warnings: firstOfEach(run.warnings),
    keep: [...keep].sort(),
    ledger: updated,
    // What the site has taken of an Admin's, by which its design's store tells a design of the site's
    // from another's (src/design/store.js): each design's mark, and the hash of the settings.
    design: { taken: updated.design?.taken ?? [], settings: updated.files['settings.json'] ?? null },
    posts: [...source.posts.filter((post) => !post.gone).map((post) => ({
      file: ownOf(post).path,
      id: post.id,
      type: post.type.name,
      title: ownOf(post).title ?? post.id,
      state: stateOf({ refused: run.refused.has(post.key), live: Boolean(post.written), heldBack: Boolean(post.heldBack), waits: Boolean(post.waiting || post.awaits) }),
      status: STATUSES.has(ownOf(post).fields.status) ? ownOf(post).fields.status : DRAFT,
      at: post.waiting ?? null,
      // The member of its publishing set that holds it back, and why (ADR 0084).
      // A live preview shows one held by a draft or a refusal from now, as it shows a draft.
      ...(post.heldBack && !run.refused.has(post.key) && (!post.written || post.forPreview) ? { heldBy: heldByOf(post) } : {}),
      // Whether it has gone out once, which frees it of every publishing set for good.
      ...(wentOut(post.key, updated) ? { wentOut: true } : {}),
      // A scheduled post's triggers, in their rows, each ticked where it has happened, and its
      // terms, which another post's trigger may wait for (ADR 0076).
      ...(post.triggers ? { triggers: shownTriggers(post, run), terms: termIdsOf(post, run), ...(post.assumed ? { assumed: true } : {}), ...(post.awaits && post.holdsAt === null ? { untimed: true } : {}) } : {}),
      address: updated.posts[post.key]?.address ?? null,
      shown: Boolean(updated.posts[post.key]?.path),
      // The coming version's file its content is from (ADR 0098): the one it is written from, or
      // the one the version writer's save brought into its own file, while that save is its file's
      // last. A share link of the coming version ends by it (ADR 0032).
      ...(fromVersionOf(post, run) ? { fromVersion: fromVersionOf(post, run) } : {}),
      // The date its content file holds, where its type has one: its own file's, or the moment it
      // went out by its triggers, with its publishing set or by a coming version that dated it,
      // which no source file says. A coming version's form gives the version the post's date from
      // it (ADR 0098).
      ...(post.written && post.type.fields.some((field) => field.kind === 'date') ? { date: post.written.date } : {}),
      // The automatic old addresses its content file holds, which the Redirects page lists.
      ...(post.written && post.oldAddresses?.length > 0 ? { oldAddresses: post.oldAddresses } : {}),
      // The old addresses an Admin removed that count no more, since it was live there again, which
      // the Redirects page takes out of the source's redirects.json at its next save.
      ...(lapsedOf(updated.posts[post.key]).length > 0 ? { lapsed: lapsedOf(updated.posts[post.key]) } : {}),
      ...(run.refused.has(post.key) ? { wanted: addressWanted(post, run) } : {}),
      // The data source that alone changes it, by its name, whose form opens read-only (ADR 0079).
      ...(sourceHolding(post, run) ? { source: sourceHolding(post, run) } : {}),
      // The post the 404 page is written from, by its content file, in its language.
      ...(post.written?.notFound ? { notFound: post.written.path } : {}),
    })), ...versionReports(run)],
    // What became of each declared dataset, and the moments its rows wait for (datasets.js).
    datasets: datasets.datasets,
    // The data sources whose last run the site does not show (source-accounts.js).
    sourcesBehind: sourcesBehind(run, datasets.datasets),
    // What the site still shows of what they wrote, whatever their source files say (kept-of-sources.js).
    keptOfSources: keptOfSources(run, datasets.datasets),
    termPages: [...(run.termPages ?? [])].map(([key, { term, tag, address }]) => ({ file: termSourceIn(term, tag), title: tag ? nameIn(term, tag) || term.label : term.label, address, ...(run.termOld?.get(key) ? { oldAddresses: [...run.termOld.get(key)].sort() } : {}) })),
    next,
  };
}

export { deletion } from './guard.js';
