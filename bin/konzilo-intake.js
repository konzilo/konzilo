#!/usr/bin/env node
// Read a checkout of the source repository at one commit, and write the content folder,
// in the site's build, as the site's user. The checks are one function with no input or
// output of its own (src/intake/index.js); this is what reads and writes for it.
//
//   konzilo-intake <checkout> (--admins <file> --reviewers <file> --pushers <file> [--unconfirmed <file>] | --no-roles) [--site <folder>] [--content <folder>] [--confirm <code>] [--granted <file>] [--heavy <file>] [--now <moment>] [--share <path> | --foresee]
//
// --admins    a JSON list of the accounts that are Admins
// --reviewers a JSON list of the accounts that are Reviewers, who change nothing
// --pushers   a JSON object giving, by each commit, the account that pushed it, as the host
//             recorded it, since what a commit says of its author anyone can write
// --unconfirmed a JSON list of the commits whose pusher the host has not named yet, which the
//             builder still waits for: an unconfirmed change, last made by one of them, is held
//             at the version last accepted, as a refusal holds it, and reported apart from the
//             refusals, as `unconfirmed`, never let through (src/intake/unconfirmed.js)
// --no-roles  hold nothing to a role, as in a developer's own checkout: said out loud,
//             so that a build that forgets the list stops rather than lets everyone through
// --site      the site repository, whose site-description.json it reads; here by default
// --content   the content folder; $KONZILO_CONTENT or `content` by default
// --confirm   the code of a deletion the guard stopped, which holds for this build alone
// --granted   a JSON file of what a person has said yes to removing in another way, each Admin's
//             yes to a data source's run held back, [{ commit, posts, dated, rows }], `commit` the
//             source commit it was written for, or null (src/granted.js). What the source has held
//             again since that commit is left out (src/still-granted.js); the rest the guard neither
//             counts nor puts in the code (src/intake/guard.js), and a deletion of one of its `posts`
//             stands, whoever pushed it (src/intake/index.js)
// --heavy     a file of its own, outside the content folder, that keeps from run to run which images
//             took more memory or time than there is for one (src/intake/heavy-originals.js), so
//             that none is tried again; without it, each run tries them all
// --now       the moment it runs at, an ISO 8601 date and time with its offset or Z, as
//             2026-11-03T12:00:00Z; the clock's by default. What it writes follows the
//             moment, which posts are published and the service registry's `revised`
//             among it, so that given one moment it writes the same bytes on any day
// --share     the source file of the post a share link shows, by its path in the checkout,
//             which is written as it is saved, now, whatever its own status and moment, as
//             a share link's build has it beside what is published (ADR 0032); a coming
//             version's file is written in its post's place (ADR 0098)
// --foresee   write nothing, and report what would refuse each scheduled post that waits, as
//             the site will stand at its moment, with every post out by then, or, for one whose
//             moment nothing known tells, as the site stands now (ADR 0031): the builder's check
//             of the waiting posts, made from the content folder its last build left
//
// It asks the service of each video a post's body embeds what it says of the video, for the
// structured data, once for each save of a post: for a post published or scheduled whose source
// file the ledger does not know, at the service's oEmbed endpoint, each no
// longer than the time limit, and hands what they say to the intake (src/intake/videos.js,
// ADR 0090). The version writer's save of a post's file is no such save, and asks nothing
// (ADR 0098). With --foresee or --share it asks nothing, and the facts the ledger kept stand, and
// so it does where KONZILO_VIDEO_SERVICES is `off`, which keeps a build from asking anything outside
// the site, as a test's local copy does.
//
// KONZILO_ADMIN_ORIGIN, where set, names the admin host, to which no link may lead and which no
// service an Admin declares may name; KONZILO_ORIGIN, where set, the site's own origin, whose
// host no such service may name either.
//
// It prints what the build reports, as JSON: { refusals, warnings, unconfirmed, posts, termPages,
// written, removed, next, granted, grantedLeft, sourcesBehind, keptOfSources }, `unconfirmed` each
// change still waited for, as unconfirmedApart() gives it (src/intake/unconfirmed.js), `granted`
// what of --granted this build removes and `grantedLeft` what of it is still to be removed
// (src/intake/granted-left.js), both { posts, dated, rows }, of every yes together, `sourcesBehind` the data sources whose last
// run the site does not show (src/intake/source-accounts.js), and `keptOfSources` what the site
// still shows of what they wrote, whatever their source files say (src/intake/kept-of-sources.js);
// with --foresee, { foreseen }, each waiting post's foreseen refusals by its source file
// (src/intake/foresee.js); when the guard stops it, { stopped, refusals, warnings, posts, next },
// `stopped` what would go and the deletion's code (src/intake/guard.js).
// A refusal is data, and exits 0, with other posts published. It exits 3 when the guard
// stops it, having written and removed nothing; 1 when the check itself breaks, with
// nothing written; 2 for a wrong call, a --granted file of another shape among them.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { FEED_READER, isFeedPost } from '../src/format/feed-post.js';
import { sourceAccount } from '../src/format/source-post.js';
import { keyOfPath, POST_IDS_FILE } from '../src/format/write.js';
import { MEDIA_FOLDER } from '../src/format/masters.js';
import { datasetFiles, postFiles, sourceFilesIn, walk, writeContent } from '../src/intake/content-folder.js';
import { componentChecksOf } from '../src/intake/component-checks.js';
import { DESIGN_FOLDER, DESIGN_PATH, SAVED_PATH } from '../src/design/files.js';
import { MOST_BYTES } from '../src/design/read.js';
import { inDesign, knownHistory, savedWhole, SETTINGS_PATH } from '../src/design/whose.js';
import { checkoutHistory } from '../src/intake/checkout-history.js';
import { designIn } from '../src/intake/design.js';
import { documentsIn, imageOriginalsIn } from '../src/source-checkout.js';
import { heavyOriginals } from '../src/intake/heavy-originals.js';
import { imagesFrom, mastersAtOnce, namedOriginals } from '../src/intake/images.js';
import { foresee } from '../src/intake/foresee.js';
import { deletion, intake } from '../src/intake/index.js';
import { grantedLeft } from '../src/intake/granted-left.js';
import { STOPPED_BY_GUARD } from '../src/intake/guard.js';
import { brokenSaid } from '../src/intake/run.js';
import { postParts, sha256 } from '../src/intake/source.js';
import { askVideoFacts, videosToAsk } from '../src/intake/videos.js';
import { exitOnceWritten } from '../src/exit-once-written.js';
import { MIGRATOR } from '../src/migrations/migrator.js';
import { savedIn, VERSION_WRITER } from '../src/format/version-save.js';
import { mergedGranted, yesesOf } from '../src/granted.js';
import { stillGranted } from '../src/still-granted.js';
import { readSiteDescription, SITE_DESCRIPTION_FILE } from '../src/site-description.js';

const usage = () => {
  console.error('usage: konzilo-intake <checkout> (--admins <file> --reviewers <file> --pushers <file> [--unconfirmed <file>] | --no-roles) [--site <folder>] [--content <folder>] [--confirm <code>] [--granted <file>] [--heavy <file>] [--now <moment>] [--share <path> | --foresee]');
  process.exit(2);
};

let parsed;
try {
  parsed = parseArgs({ allowPositionals: true, options: { site: { type: 'string' }, content: { type: 'string' }, confirm: { type: 'string' }, granted: { type: 'string' }, heavy: { type: 'string' }, now: { type: 'string' }, share: { type: 'string' }, foresee: { type: 'boolean' }, admins: { type: 'string' }, reviewers: { type: 'string' }, pushers: { type: 'string' }, unconfirmed: { type: 'string' }, 'no-roles': { type: 'boolean' } } });
} catch {
  usage();
}
const [given] = parsed.positionals;
if (!given || parsed.positionals.length > 1) usage();
if (Boolean(parsed.values.admins) === Boolean(parsed.values['no-roles'])) usage();
if (parsed.values.foresee && parsed.values.share !== undefined) usage();
if (Boolean(parsed.values.admins) !== Boolean(parsed.values.pushers) || Boolean(parsed.values.admins) !== Boolean(parsed.values.reviewers)) usage();
if (parsed.values.unconfirmed !== undefined && !parsed.values.pushers) usage();

// The yeses that the file --granted names holds, each with the commit it was written for, or none where
// it is not given; a file that cannot be read, or holds no such list, is a wrong call, so that a yes of
// another shape never reaches the guard.
const yesesGiven = () => {
  if (parsed.values.granted === undefined) return [];
  let read = null;
  try {
    read = yesesOf(JSON.parse(readFileSync(parsed.values.granted, 'utf8')));
  } catch {
    // Read as no yes, below.
  }
  if (read === null) {
    console.error(`konzilo-intake: ${parsed.values.granted} holds no yeses of the shape [{ commit, posts, dated, rows }]`);
    process.exit(2);
  }
  return read;
};
const yeses = yesesGiven();

// A moment in ISO 8601, a date and a time with its offset, so that it is the same moment
// wherever it runs.
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
const now = parsed.values.now === undefined ? new Date() : new Date(parsed.values.now);
if (parsed.values.now !== undefined && (!MOMENT.test(parsed.values.now) || Number.isNaN(now.valueOf()))) usage();

const checkout = resolve(given);
const siteFolder = resolve(parsed.values.site ?? '.');
const content = resolve(parsed.values.content ?? process.env.KONZILO_CONTENT ?? 'content');

// Who last changed each of the paths: whoever pushed the commit it is from (src/file-history.js). A commit no
// one is known to have pushed is no Admin's, no Reviewer's and not the feed reader's. A Reviewer is one
// whatever else their account is (ADR 0008), and the feed reader is the one account that changes a post made
// from a feed (ADR 0079), until it releases the post by a commit that takes away what marks it, as a feed
// removed does: a path whose newest commit of the feed reader's left it without that is `released`, whoever
// changed it after. The feed reader never writes a post again once it released it, so that release came after
// the version a build last accepted wherever that version was still the feed's. A migration step's save is no
// change of its own (ADR 0091): what it changed counts as changed by whoever changed it before, and only a file
// nobody else ever changed counts as the migrator's, as an Admin's. An Admin's save of a design whole counts
// for each file of its folder, those it left as they were among them (src/design/whose.js), and so does one
// whose pusher is not named yet. The version writer's save of a post's file, which brings a coming version that
// went out into it (ADR 0098), counts as a save by the account that saved the coming version last, which the
// save's message names: what that account could not have saved gains nothing by it, and no message counts but
// one the version writer pushed. Such a file is as the save wrote it while no migration step has saved it
// since, and then names the coming version's file it was brought in from, `versionFile`, by which what the
// videos' services said of the coming version is the post's (src/intake/videos.js). A path whose last change no
// one is known to have pushed names its commit, `commit`, and one whose pusher the host has not named yet as
// `unconfirmed` too. `age` is how many commits are newer. A path from two commits, alike on both sides of a
// merge, is told by the one the site takes the least of. A feed's post, as `ledger` has it, changed after a
// release from its feed that no one is known to have pushed names the release, `release`, { commit, waits },
// `waits` whether the host may still name who did. One an Admin changed after such a release, or after a
// deletion of a feed's or a data source's post that no one is known to have pushed, which the host can no
// longer be waited for to name, is `letGo`: the feed or the source writes the post no more, and would else hold
// it for good (ADR 0008).
function lastChanges(history, { paths, reading, changeBy, by: pushedBy, waits, ledger = null }) {
  const changes = {};
  // The paths a migration step's save changed that no one else has changed since it.
  const migrated = new Set();
  // The feed reader's newest commit of each path someone else changed after it.
  const feedReaders = {};
  // The commits no one is known to have pushed of each feed's or data source's post someone else
  // changed after them, and the account whose the post is did not, newest first; and the paths that
  // account's own newest commit has been passed of.
  const unnamedBefore = {};
  const own = new Set();
  const holderOf = (path) => {
    const accepted = path.endsWith('.md') ? ledger?.posts?.[keyOfPath(path)] : undefined;
    if (accepted?.fromFeed === true) return FEED_READER;
    return typeof accepted?.fromSource === 'string' ? sourceAccount(accepted.fromSource) : null;
  };
  // The version writer's commit of each path it was the last to change.
  const brought = {};
  const migrators = { by: MIGRATOR, admin: true, reviewer: false, feedReader: false };
  const passes = (sha, path) => {
    if (!reading.passes(sha)) return false;
    migrated.add(path);
    return true;
  };
  const from = history.from(history.commits[0].sha, paths, { ...reading, passes });
  // How little the site takes of a change, least first.
  const trust = ({ by, admin, reviewer, feedReader }) => [reviewer, by !== null && !admin && !feedReader, by === null, feedReader, admin].indexOf(true);
  for (const [path, commits] of from) {
    if (commits.length === 0) continue;
    const [change] = commits.map((sha) => ({ sha, ...changeBy(pushedBy(sha), sha) })).sort((a, b) => trust(a) - trust(b));
    const { sha, ...rest } = change;
    changes[path] = { ...rest, age: history.age(sha) };
    if (rest.by === VERSION_WRITER) brought[path] = sha;
  }
  for (const { sha: hash, changed } of history.commits) {
    const by = pushedBy(hash);
    if (by === MIGRATOR) continue;
    for (const path of changed) {
      // Only what came before the commit the path is from.
      const [newest] = from.get(path);
      if (newest === undefined || history.age(hash) <= history.age(newest)) continue;
      const holder = holderOf(path);
      if (holder !== null && (by === holder || changes[path].by === holder)) own.add(path);
      if (by === null && holder !== null && !own.has(path)) (unnamedBefore[path] ??= []).push(hash);
      if (by === FEED_READER && !changes[path].feedReader && !Object.hasOwn(feedReaders, path)) feedReaders[path] = hash;
    }
  }
  const saved = savesOf(new Set(Object.values(brought)));
  for (const [path, hash] of Object.entries(brought)) {
    const said = saved.get(hash)?.find(({ post }) => post === path);
    if (said) changes[path] = { ...(said.by === MIGRATOR ? migrators : changeBy(said.by)), ...(migrated.has(path) ? {} : { versionFile: said.version }) };
  }
  for (const [path, hash] of Object.entries(feedReaders)) {
    if (path.endsWith('.md') && releasedAt(hash, path)) changes[path].released = true;
  }
  for (const [path, hashes] of Object.entries(unnamedBefore)) {
    const commit = hashes.find((hash) => releasedBy(hash, path));
    if (commit) changes[path].release = { commit, waits: waits(commit) };
    // The newest of them that released, took away or brought back the post says whose it is.
    const last = hashes.find((hash) => releasedBy(hash, path) || deletedBy(hash, path) || broughtBackBy(hash, path));
    if (changes[path].admin && last && !waits(last) && !broughtBackBy(last, path)) changes[path].letGo = true;
  }
  for (const path of migrated) changes[path] ??= migrators;
  return changes;
}

// The history of the checkout and who changed what in it: `history`, `paths`, every file it has ever had,
// `by(commit)`, the account that pushed one, or null, `admin(login)`, `waits(commit)`, whether the host may
// still name who pushed it, `changeBy(login, commit)`, a change as lastChanges() gives it, and `reading`, how
// a file's origin is told (src/file-history.js, src/design/whose.js).
function readHistory({ admins, reviewers, pushers, unconfirmed }) {
  const history = checkoutHistory(checkout);
  const paths = new Set();
  for (const { changed } of history.commits) for (const path of changed) paths.add(path);
  const by = (commit) => (Object.hasOwn(pushers, commit) ? pushers[commit] : null);
  const admin = (login) => login !== null && admins.includes(login) && !reviewers.includes(login);
  const waits = (commit) => unconfirmed.has(commit);
  const changeBy = (login, commit = null) => ({ by: login, admin: admin(login), reviewer: login !== null && reviewers.includes(login), feedReader: login === FEED_READER, ...(login === null && commit !== null ? { commit, ...(waits(commit) ? { unconfirmed: commit } : {}) } : {}) });
  const covers = savedWhole(history, { counts: (commit) => admin(by(commit)) || waits(commit), markAt: (commit) => fileAt(commit, SAVED_PATH)?.toString('utf8') ?? null, files: [...paths].filter(inDesign) });
  return { history, paths, by, admin, waits, changeBy, reading: { passes: (commit) => by(commit) === MIGRATOR, covers } };
}

// The bytes of the file at `path` as the commit left it, or null where it holds none, or one of more than
// `most` bytes.
function fileAt(commit, path, most = 1024 * 1024 * 64) {
  try {
    return execFileSync('git', ['cat-file', 'blob', `${commit}:${path}`], { cwd: checkout, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: most });
  } catch {
    return null;
  }
}

// What the store of the site's design is told of its history up to now (src/design/whose.js), by what the
// run took of it, `result`, of the design `design` that the source holds.
const historyOfDesign = ({ history, by, admin, waits, reading }, design, result) => knownHistory(history, {
  from: history.commits[0].sha,
  by,
  admin,
  waits,
  reading,
  taken: result.design.taken,
  // The design's own file is so where there is none and was none; another where the design has it.
  accepts: (path) => {
    const here = design?.hashes.get(path);
    return here === result.ledger.design?.hashes[path] && (here !== undefined || path === DESIGN_PATH);
  },
  versionsAt: async (commit) => {
    const listed = execFileSync('git', ['ls-tree', '-r', '-z', commit, '--', `${DESIGN_FOLDER}/`], { cwd: checkout, encoding: 'utf8', maxBuffer: 1024 * 1024 * 64 });
    return new Map(listed.split('\0').filter(Boolean).map((entry) => {
      const at = entry.indexOf('\t');
      return [entry.slice(at + 1), entry.slice(0, at).split(' ')[2]];
    }));
  },
  textAt: async (commit) => fileAt(commit, DESIGN_PATH, MOST_BYTES)?.toString('utf8') ?? '',
  takenAt: async (commit) => {
    const settings = fileAt(commit, SETTINGS_PATH);
    return settings !== null && sha256(settings) === result.design.settings;
  },
});

// What each of the version writer's saves `commits` brought into a post's file, as its message
// says: by the commit, each { post, version, out, by } (format/version-save.js).
function savesOf(commits) {
  if (commits.size === 0) return new Map();
  const log = execFileSync('git', ['log', '--no-walk', '--stdin', '--format=%x00%H%n%B'], { cwd: checkout, encoding: 'utf8', input: [...commits].join('\n'), maxBuffer: 1024 * 1024 * 64 });
  return new Map(log.split('\0').slice(1).map((commit) => {
    const at = commit.indexOf('\n');
    return [commit.slice(0, at), savedIn(commit.slice(at + 1)).brought];
  }));
}

// Whether the commit `hash` left the post at `path` with what marks it as a feed's, or null where
// it holds no such post.
function feedPostAt(hash, path) {
  let contents;
  try {
    contents = execFileSync('git', ['show', `${hash}:${path}`], { cwd: checkout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1024 * 1024 * 64 });
  } catch {
    return null;
  }
  const { fields } = postParts(contents);
  return fields === undefined ? null : isFeedPost(fields);
}

// Whether the commit `hash` left the post at `path` without what marks it as a feed's.
const releasedAt = (hash, path) => feedPostAt(hash, path) === false;

// Whether the commit `hash` is the one that took away what marks the post at `path` as a feed's, or
// its file.
const releasedBy = (hash, path) => releasedAt(hash, path) && feedPostAt(`${hash}~1`, path) === true;
const deletedBy = (hash, path) => !holds(hash, path) && holds(`${hash}~1`, path);
// Whether it is the one that put a file there where none was, as a feed or a source does that gives
// a post again after it withdrew it.
const broughtBackBy = (hash, path) => holds(hash, path) && !holds(`${hash}~1`, path);

// Whether the commit `hash` holds a file at `path`.
function holds(hash, path) {
  try {
    execFileSync('git', ['cat-file', '-e', `${hash}:${path}`], { cwd: checkout, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// The text of the file at `path` as the commit `hash` left it, or null where it holds none.
function textAt(path, hash) {
  return holds(hash, path) ? execFileSync('git', ['show', `${hash}:${path}`], { cwd: checkout, encoding: 'utf8', maxBuffer: 1024 * 1024 * 256 }) : null;
}

// The commits of the checkout made after `hash`, each with the files it changed, or none where the
// checkout does not hold that one, as where the source was read before it was made.
function commitsSince(hash) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', hash, 'HEAD'], { cwd: checkout, stdio: 'ignore' });
  } catch {
    return [];
  }
  const log = execFileSync('git', ['log', '--no-renames', '--format=%x00%H', '--name-only', '-z', `${hash}..HEAD`], { cwd: checkout, encoding: 'utf8', maxBuffer: 1024 * 1024 * 256 });
  const since = [];
  for (const part of log.split('\0').map((one) => one.replace(/^\n/, ''))) {
    if (/^[0-9a-f]{40,64}$/.test(part)) since.push({ commit: part, paths: [] });
    else if (part !== '') since.at(-1).paths.push(part);
  }
  return since;
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

try {
  const site = readSiteDescription(join(siteFolder, SITE_DESCRIPTION_FILE));
  const granted = mergedGranted(await Promise.all(yeses.map(({ commit, ...yes }) => (commit === null ? yes : stillGranted(yes, { since: commitsSince(commit), textAt, site, now })))));
  // An original, an image's or a document's, reaches the function only through a seam.
  const files = sourceFilesIn(checkout);
  const media = join(content, MEDIA_FOLDER);
  const masters = new Map(walk(media).map((path) => [relative(media, path), () => readFileSync(path)]));
  // As many masters at once as the container has processors (ADR 0005).
  const images = await imagesFrom(namedOriginals(imageOriginalsIn(checkout), files), masters, { atOnce: mastersAtOnce(), heavy: parsed.values.heavy === undefined ? null : heavyOriginals(parsed.values.heavy) });
  const ledgerFile = join(content, POST_IDS_FILE);
  const ledger = existsSync(ledgerFile) ? JSON.parse(readFileSync(ledgerFile, 'utf8')) : null;
  const pushers = parsed.values.pushers ? readJson(parsed.values.pushers) : {};
  const unconfirmed = new Set(parsed.values.unconfirmed ? readJson(parsed.values.unconfirmed) : []);
  const known = parsed.values.admins ? readHistory({ admins: readJson(parsed.values.admins), reviewers: readJson(parsed.values.reviewers), pushers, unconfirmed }) : null;
  const changes = known === null ? {} : lastChanges(known.history, { ...known, ledger });
  const pushes = { by: (commit) => (Object.hasOwn(pushers, commit) ? pushers[commit] : undefined), waits: (commit) => unconfirmed.has(commit) };
  const adminHost = process.env.KONZILO_ADMIN_ORIGIN ? new URL(process.env.KONZILO_ADMIN_ORIGIN).hostname : null;
  // The host the site is built for, which serves its own pages and so no service's.
  const publicHosts = process.env.KONZILO_ORIGIN ? [new URL(process.env.KONZILO_ORIGIN).host] : [];

  const components = await componentChecksOf(site, siteFolder);
  const datasets = datasetFiles(content);
  const design = await designIn(checkout);
  // Only the build that takes up a save asks a video's service: neither the check of the waiting
  // posts nor a share link's build.
  const asking = !parsed.values.foresee && parsed.values.share === undefined && process.env.KONZILO_VIDEO_SERVICES !== 'off';
  const asked = asking ? await askVideoFacts(videosToAsk({ files, site, ledger, changes })) : new Map();
  const videos = (key) => asked.get(key) ?? null;
  const given = { files, site, now, ledger, changes, pushes, granted, images, documents: documentsIn(checkout), design, videos, adminHost, publicHosts, components, datasetFiles: datasets };
  if (parsed.values.foresee) {
    console.log(JSON.stringify({ foreseen: foresee(given) }, null, 2));
    await exitOnceWritten(0);
  }
  const result = intake({ ...given, share: parsed.values.share ?? null });
  for (const broken of result.broken) console.error(`konzilo-intake: ${brokenSaid(broken)}`);

  const present = postFiles(content, site);
  const guard = deletion(present, result, { confirmed: parsed.values.confirm ?? null, datasets, declared: site.datasets, granted });
  if (guard.stop) {
    console.log(JSON.stringify({ stopped: { reason: guard.reason, count: guard.count, total: guard.total, paths: guard.paths, datasets: guard.datasets, code: guard.code }, refusals: result.refusals, warnings: result.warnings, unconfirmed: result.unconfirmed, posts: result.posts, next: result.next }, null, 2));
    await exitOnceWritten(STOPPED_BY_GUARD);
  }

  const { written, removed } = writeContent(content, site, result);
  const told = known === null || parsed.values.share !== undefined ? result.design : { ...result.design, history: await historyOfDesign(known, design, result) };
  console.log(JSON.stringify({ refusals: result.refusals, warnings: result.warnings, unconfirmed: result.unconfirmed, posts: result.posts, termPages: result.termPages, written, removed, next: result.next, design: told, granted: guard.granted, grantedLeft: grantedLeft(granted, { present, datasets, files, result, site, now }), sourcesBehind: result.sourcesBehind, keptOfSources: result.keptOfSources }, null, 2));
} catch (error) {
  console.error(`konzilo-intake: the check broke, and nothing was written: ${error.stack ?? error.message}`);
  await exitOnceWritten(1);
}
