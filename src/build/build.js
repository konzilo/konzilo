// One build (ADR 0031): the source as it stands, through the intake, committed in the content
// repository, through Astro and made what visitors get, and then recorded, so that nothing says
// live before visitors have it. There is one builder per site and it does one thing at a time,
// so it needs no lock. Nothing is built again for the same content, code, origin and launch.

import { constants, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { versionKeyOf } from '../format/coming-version.js';
import { DOCUMENTS_FOLDER } from '../format/documents.js';
import { keyOfPath, POST_IDS_FILE } from '../format/write.js';
import { grantedWithin, grantsAny, NOTHING_GRANTED } from '../granted.js';
import { stopReason, STOPPED_BY_GUARD } from '../intake/guard.js';
import { failure } from '../intake/words.js';
import { commandWithin, TookTooLong } from './command.js';
import { keptInRelease } from './kept.js';
import { SHARE_PATH } from '../share-builds.js';
import { SOURCE_SUCCESSES, successesShown } from '../source-successes.js';
import { FOR_THE_WEB_SERVER } from './release.js';
import { markdownMarks, releaseDocuments, releaseHeaders, webRules } from './web-server.js';

// How many times a build runs the migration steps where another save keeps coming before theirs.
const STEP_TRIES = 3;

// Why a build made no release, by its name, which the publish status shows in the interface
// language, and in British English, which the build log writes.
export const NOT_READ = failure('failure.not-read');
export const CHECK_BROKE = failure('failure.check-broke');
export const NOT_BUILT = failure('failure.not-built');
export const NOT_RELEASED = failure('failure.not-released');
export const TOOK_TOO_LONG = failure('failure.took-too-long');

// What a run of the intake reported of each post, with each post's version and what it was
// refused for or warned of, by name and values, and in British English. A reason a site's check
// of a component gives by name keeps its texts, `texts`, which it is told by in the interface
// language (refusals.js), since the publish status has nothing else of the site's. What a refusal
// of a body says of a setting and of what would put it right is left out: the status tells a
// saved version in one sentence, and holds no body to change.
function postsFrom(report, versions) {
  const about = (list, file) => list.filter((one) => one.file === file).map(({ field = null, block = null, line = null, name, values, texts, pusher, reason, message }) => ({ field, block, line, ...(name ? { name, values } : {}), ...(texts ? { texts } : {}), ...(pusher ? { pusher } : {}), reason, message }));
  return Object.fromEntries((report?.posts ?? []).map((post) => [post.file, {
    id: post.id,
    type: post.type,
    title: post.title,
    state: post.state,
    at: post.at,
    // The member of its publishing set that holds it back, and whether it has gone out once, which
    // frees it of every set (ADR 0084).
    ...(post.heldBy ? { heldBy: post.heldBy } : {}),
    ...(post.wentOut ? { wentOut: true } : {}),
    // A coming version's file: the ID of the post it names, why it waits or is off, where it has a
    // reason of its own, and the moment it went out, once it has (ADR 0098).
    ...(post.versionOf !== undefined ? { versionOf: post.versionOf } : {}),
    ...(post.why ? { why: post.why } : {}),
    ...(post.out ? { out: post.out } : {}),
    // The coming version's file a post's content is from: the one it is written from, or the one
    // brought into its own file, by which a share link of that coming version ends (ADR 0032).
    ...(post.fromVersion ? { fromVersion: post.fromVersion } : {}),
    // A scheduled post's triggers and its terms, which the editor's check at Save looks for a
    // cycle among (ADR 0076).
    ...(post.triggers ? { triggers: post.triggers, terms: post.terms ?? [] } : {}),
    address: post.address,
    shown: post.shown,
    // The date its content file holds, which a coming version's form gives a version without one
    // (ADR 0098).
    ...(post.date ? { date: post.date } : {}),
    // The automatic old addresses its content file holds, which the Redirects page lists.
    ...(post.oldAddresses ? { oldAddresses: post.oldAddresses } : {}),
    // The old addresses an Admin removed whose entry counts no more, which the Redirects page takes
    // out of the source's redirects.json at its next save.
    ...(post.lapsed ? { lapsed: post.lapsed } : {}),
    // The data source that alone changes it, whose form the editor opens read-only (ADR 0079).
    ...(post.source ? { source: post.source } : {}),
    version: versions[post.file],
    refusals: about(report.refusals, post.file),
    warnings: about(report.warnings, post.file),
  }]));
}

// Each post of `posts` with the refusals foreseen for it in `before`, the last record's posts,
// where it still waits there and here, at the same version and for the same moment (ADR 0031), or
// is held back by its publishing set for the same moment in both (ADR 0084).
function stillForeseen(posts, before) {
  return Object.fromEntries(Object.entries(posts).map(([file, post]) => {
    const was = before[file];
    const same = (post.state === 'waiting' || post.state === 'held-back') && was?.state === post.state && was.version === post.version && was.at === post.at && was.foreseen?.length > 0;
    return [file, same ? { ...post, foreseen: was.foreseen } : post];
  }));
}

// Each term's page in the release, by the term's source file, from what a run of the intake
// reported: the address a link to the term leads to, which the list of titles shows (ADR 0035).
const termPagesFrom = (report) => Object.fromEntries((report.termPages ?? []).map(({ file, address }) => [file, address]));

// The old addresses of each term's page, by the term's source file, which the Redirects page lists
// (ADR 0036).
const termOldFrom = (report) => Object.fromEntries((report.termPages ?? []).filter(({ oldAddresses }) => oldAddresses).map(({ file, oldAddresses }) => [file, oldAddresses]));

const heldBy = (posts) => Object.fromEntries(Object.entries(posts).filter(([, { state }]) => state === 'live').map(([file, { version }]) => [file, version]));

// `site`: the site's name. `origin`: its public host's. `launched`: whether its builds are for the
// launched site, which loads the tag manager (ADR 0050). `code`: what names its code as it stands.
// `source`, `content`: as repositories.js gives them. `roles`: as roles.js gives it. `control`:
// as record.js gives it. `live`: as release.js gives it. `intake(checkout, roles, confirmed)` gives
// { status, report, detail } and `astro()` the folder it built into, or throws; either rejects
// with TookTooLong (command.js) where its command had not ended within the builder's time limit.
// `index()` makes the site's search index of the release in use (search-index.js), or throws.
// `steps`: the site's migration steps, as contentSteps() of steps.js gives them, which a build
// runs over the source before its intake where the code has a step the source has not been
// brought through, and goes on with what they saved (ADR 0091); none where the builder runs none.
// `purges`: { take(), done() }, `take()` whether a purge has been made since the last build that
// took one in, and `done()` called once a build has (ADR 0078). `forgetShares()`: removes every
// share link's build and what it was made in, which a build that takes a purge in calls, as they
// may hold what the purge took (ADR 0032). `adminPaths`: the addresses of the site's admin path, as
// adminPaths() of format/admin-path.js gives them, which the release's rules lead to the editor
// (ADR 0093); none where it is switched off. `bringIn`: the save that brings each coming version
// that has gone out into its post's own source file, as versionSave() of version-save.js gives it,
// made once a build has left its release current, with what that build read and who pushed each
// commit, as `roles` wrote it (ADR 0098); none where the builder makes none. `handed`: the pages an
// update's trial build made, as provenPages() of proven.js gives them, which the first build takes in
// place of Astro's where they are what it would make (ADR 0013), and lets go whatever it does; none
// where none are handed over. What became of them the build log's line says in one word, `trial`:
// `taken`, `unneeded` where the release in use is what they would make, else what they were made of
// that differs, the first of `content`, `code`, `origin`, `launched` and `sources`, or `broken` where
// they cannot be read.
//
// A build whose intake or site's build took too long runs once more from the start, since what
// holds a command up, Node's deadlock as it exits (nodejs/node#67596), comes by chance; its line in
// the build log says why. One that takes too long again fails, with a reason of its own, and the
// release in use stays. A build that fails otherwise is not tried again.
export function siteBuild({ site, origin, launched = false, code, source, content, roles, control, live, intake, astro, adminPaths = [], steps = null, bringIn = null, index = async () => {}, purges = { take: async () => false, done: () => {} }, forgetShares = () => {}, handed = { look: () => null, forget: () => {} }, now = () => new Date(), warn = console.error }) {
  // A release's moment, in ISO 8601's basic form, to the millisecond: a builder makes one build at
  // a time, each running Git and the intake, so no two start within one, while two of one save may
  // well start within a second, as a launch soon after a build, and a name they shared would
  // leave the second with no release.
  const stamp = (date) => date.toISOString().replace(/[-:]/g, '');

  // The content repository is a copy here until this has worked. A push that fails goes with
  // the next one, and costs visitors nothing.
  const pushing = async () => {
    try {
      await content.push();
    } catch (error) {
      warn(`The content repository could not be pushed: ${error.message}`);
    }
  };

  // What an intake that was stopped may have written in part, undone, so that the next try reads
  // the content repository as its last commit left it.
  const undoing = async () => {
    try {
      await content.undo();
    } catch (error) {
      warn(`What the stopped intake wrote could not be undone: ${error.message}`);
    }
  };

  // The search index (ADR 0053), made once `current` is switched, and at this builder's first build,
  // since nothing says whether an index of the release in use was kept. One that cannot be made
  // costs visitors nothing but search: the release stays live, the build's line says
  // `unindexed`, and the next build makes it, of the same release too, however well one made
  // before went. `indexed`: whether the index is of the release in use.
  let indexed = false;
  const indexing = async () => {
    try {
      await index();
      indexed = true;
      return false;
    } catch (error) {
      indexed = false;
      warn(`The search index could not be made: ${error.message}`);
      return true;
    }
  };

  // The coming versions that went out, brought into their posts' own files, once the build's
  // record says what is live. A save that cannot be made fails no build: the intake's rule gives
  // the same site with it and without, and the next build makes it, which the service's clock asks
  // for while the source stands as this build read it (service/editors.js). One refused since a
  // file has changed since the build read it is left for the build that reads that change.
  const bringingIn = async ({ report, versions, pushers }) => {
    if (!bringIn) return;
    try {
      const answer = await bringIn({ folder: source.folder, versions, report, pushers });
      if (answer.conflict) warn('The coming versions that went out were not brought into their posts\' files, since a file has been saved since the build read it; the next build brings them');
    } catch (error) {
      warn(`The coming versions that went out could not be brought into their posts' files, and the next build tries again: ${error.message}`);
    }
  };

  // One try of a build. `confirmed()`: the code of a deletion an operator has confirmed, taken
  // once for the build, whichever try reads it. `retried`: why the try before was stopped, or
  // null for the first. Gives the build's record, or, where a command of the first try took too
  // long, why, as TookTooLong.
  const attempt = async ({ confirmed, retried }) => {
    const previous = control.record();
    const started = now();
    let pushes = [];
    // When a build found `main` moved back, carried on from build to build, which the service says for a
    // while; and what the build log says of it once.
    let movedBack = previous?.movedBack ?? null;
    let moved = null;
    // What became of the pages an update's trial handed over, which the build log says; null where
    // none were.
    let trial = null;
    const stoppedBy = (error, finishing) => {
      if (!retried) return error;
      warn(`A command of the build took too long again, so the build failed: ${error.message}`);
      return finishing();
    };
    // A build whose intake reported nothing keeps what the last build read of each post, and
    // `read`, the version of each file it read itself, which its reason fails (status.js). A post
    // that still waits, at the same version and for the same moment, keeps the refusals the last
    // check of the waiting posts foresaw for it, whatever the build's outcome, until the next check
    // replaces or clears them (waiting.js). `unconfirmed`: each unconfirmed change, which is on its
    // way and neither live nor failed, as unconfirmedApart() gives it (intake/unconfirmed.js); and
    // `pushes`: of the pushes the build read, when the builder first read each and when the feed was
    // found to name it, or that it has not (roles.js), for the gate's reports to read (ADR 0008).
    const finish = ({ source: read = previous?.source ?? null, reason = null, stopped = null, report = null, versions = {}, release = previous?.release ?? null, unindexed = false }) => {
      const posts = report ? stillForeseen(postsFrom(report, versions), previous?.posts ?? {}) : previous?.posts ?? {};
      const refusals = report?.refusals ?? previous?.refusals ?? [];
      const record = {
        source: read,
        at: now().toISOString(),
        outcome: reason === null && refusals.length === 0 ? 'live' : 'failed',
        reason,
        stopped,
        next: report ? report.next ?? null : previous?.next ?? null,
        release,
        ...(report === null && Object.keys(versions).length > 0 ? { read: versions } : {}),
        posts,
        // The term pages of the release in use: a build that made none keeps those before it.
        terms: reason === null && report ? termPagesFrom(report) : previous?.terms ?? {},
        termOldAddresses: reason === null && report ? termOldFrom(report) : previous?.termOldAddresses ?? {},
        // A post whose file was taken away is among no posts, so its refusal is told here.
        refusals: refusals.filter(({ post, gone }) => !post || gone),
        warnings: (report?.warnings ?? previous?.warnings ?? []).filter(({ post }) => !post),
        unconfirmed: report ? report.unconfirmed ?? [] : previous?.unconfirmed ?? [],
        ...(pushes.length > 0 ? { pushes } : {}),
        // What the site has taken of an Admin's, as the intake says once it has written anything.
        ...(report?.design ?? previous?.design ? { design: report?.design ?? previous.design } : {}),
        ...(movedBack ? { movedBack } : {}),
      };
      control.writeRecord(record);
      control.log({
        at: record.at,
        site,
        outcome: record.outcome,
        failures: [...(reason ? [reason] : []), ...refusals],
        ...(unindexed ? { unindexed: true } : {}),
        ...(retried ? { retried: retried.message } : {}),
        ...(moved ? { movedBack: moved } : {}),
        ...(trial ? { trial } : {}),
        ...(record.unconfirmed.length > 0 ? { unconfirmed: record.unconfirmed.map(({ file }) => file) } : {}),
        ...(pushes.length > 0 ? { pushes } : {}),
      });
      return record;
    };

    // After a purge both checkouts go, as they hold what it took, and the history they hold is no
    // more; the release is made anew, and none from before stays, which may hold it too.
    let purged = false;
    let purgesRead = true;
    try {
      purged = await purges.take();
    } catch (error) {
      purgesRead = false;
      warn(`The build could not tell whether a purge was made: ${error.message}`);
    }
    if (purged) {
      source.forget();
      content.forget();
      forgetShares();
      handed.forget();
    }

    // When each data source last succeeded, read before the source is, so that whatever a success
    // told here wrote is in the source this build reads.
    const succeeded = control.successes();

    // The source brought up to date, and which commit it is, left for the service, which counts a data
    // source's run made under a long build by what that build brings (ADR 0028).
    const refreshed = async () => {
      const commit = await source.refresh();
      control.buildingFrom(commit);
      return commit;
    };

    let head;
    try {
      head = await refreshed();
    } catch (error) {
      warn(`The build could not read the source: ${error.message}`);
      return finish({ reason: NOT_READ });
    }
    // Forgejo lets nobody push to `main` by force (source-branches.js), so that where it no longer holds
    // the save the last build read, though no purge has rewritten it, whoever runs the server has moved
    // it back. The site is built as it stands now, and says so.
    if (purgesRead && !purged && previous?.source && previous.source !== head && !await source.holds(previous.source)) {
      warn(`The source's main no longer holds ${previous.source}, which the last build read: it was moved back to ${head} in Forgejo, so the site is built without what was saved later`);
      movedBack = { at: now().toISOString() };
      moved = { from: previous.source, to: head };
    }
    // The site's migration steps the source has not been brought through, run and saved before
    // anything is read of it; a save another made first runs them again over the source as it then
    // stands, a few times at most.
    for (let tried = 1; steps; tried += 1) {
      let brought;
      try {
        brought = await steps({ folder: source.folder, versions: await source.versions(), previous });
      } catch (error) {
        warn(`The migration steps could not be run: ${error.message}`);
        return finish({ source: head, reason: CHECK_BROKE });
      }
      if (brought.failure) {
        warn(`The migration steps stopped the build: ${brought.failure.reason}`);
        return finish({ source: head, reason: brought.failure });
      }
      if (brought.ran === false) break;
      if (brought.conflict && tried >= STEP_TRIES) {
        warn('The migration steps could not be saved, since other saves kept coming first');
        return finish({ source: head, reason: CHECK_BROKE });
      }
      try {
        head = await refreshed();
      } catch (error) {
        warn(`The build could not read the source: ${error.message}`);
        return finish({ reason: NOT_READ });
      }
      if (brought.saved) break;
    }
    // Each Admin's yes to a data source's run held back (record.js), read once the source is, so
    // that a yes the service wrote before the commit it is for is here whenever that commit is.
    const grants = control.grants();

    let versions;
    let report;
    let held;
    try {
      versions = await source.versions();
      const awaited = await source.commitsOf(head, previous?.source ?? null);
      await content.prepare();
      held = await roles.read({ source, awaited });
      pushes = held.pushes ?? [];
      const ran = await intake(source.folder, held, confirmed(), { granted: grants.map(({ name: _name, id: _id, ...yes }) => yes) });
      report = ran.report;
      // The builder waits on no more pushes than a change that waits for its account to be named
      // waits on.
      if (report) {
        const waits = new Set((report.unconfirmed ?? []).map(({ commit }) => commit));
        roles.waitOn?.([...waits]);
        pushes = pushes.map(({ waiting, ...push }) => (waiting && waits.has(push.commit) ? { ...push, waiting } : push));
      }
      if (ran.status === STOPPED_BY_GUARD) {
        // The record keeps how many rows of each dataset would go, not which, since a dataset may
        // hold many; the intake's report names them.
        const { datasets = [], ...stopped } = report.stopped;
        const reason = stopReason(report.stopped);
        warn(`The deletion guard stopped the build, code ${stopped.code}: ${reason.reason}`);
        return finish({ source: head, reason, stopped: { ...stopped, datasets: datasets.map(({ rows, ...dataset }) => dataset) }, report, versions });
      }
      if (ran.status !== 0) throw new Error(ran.detail);
    } catch (error) {
      if (error instanceof TookTooLong) {
        await undoing();
        return stoppedBy(error, () => finish({ source: head, reason: TOOK_TOO_LONG, versions }));
      }
      warn(`The check broke: ${error.message}`);
      return finish({ source: head, reason: CHECK_BROKE, versions });
    }

    // What the site's build is told of it, so that a template can say how new a source's data is: the
    // last success the site shows. A build for which it changed makes the release anew.
    const successes = successesShown(succeeded, { before: previous?.release?.fingerprint?.sources, behind: report.sourcesBehind });

    let fingerprint;
    let proven;
    // What the release shows that the source, as this build read it, no longer says, by which the
    // service counts what a data source's run removes (kept.js, ADR 0028).
    let shown;
    try {
      // Before the commit, so that a builder killed between the two leaves a note of what the content
      // repository may hold, which costs a question at most, and never content no note tells of.
      control.noteContent(head);
      fingerprint = { content: await content.commit(`Publish ${head.slice(0, 12)}`), code, origin, ...(launched ? { launched } : {}), sources: successes };
      // A yes whose commit this build read is spent but for what of its removal is still to be made,
      // as while Forgejo has not named who pushed it (intake/granted-left.js), so that it never
      // waives the guard for a later post or row of the same key; one whose commit it has not read,
      // or is not known yet, waits whole. What is left is a yes for the source as this build read it,
      // so that the next looks only at what was saved since (still-granted.js).
      for (const { name, id, commit, ...granted } of grants) {
        if (commit === null || !await source.holds(commit)) continue;
        const left = grantedWithin(granted, report.grantedLeft ?? NOTHING_GRANTED);
        if (grantsAny(left)) control.grantLeft(name, id, head, left);
        else control.ungrant(name, id);
      }
      const keptOfSources = await keptInRelease(report.keptOfSources, { source, previous: previous?.release });
      shown = { held: heldBy(postsFrom(report, versions)), ...(keptOfSources ? { keptOfSources } : {}) };
      const same = !purged && previous?.release && live.current() === previous.release.name && JSON.stringify(previous.release.fingerprint) === JSON.stringify(fingerprint);
      proven = handed.look(fingerprint);
      if (proven) trial = same ? 'unneeded' : proven.word;
      if (same) {
        const unindexed = indexed ? false : await indexing();
        await pushing();
        const { keptOfSources: _before, ...release } = previous.release;
        const record = finish({ source: head, report, versions, release: { ...release, source: head, ...shown }, unindexed });
        await bringingIn({ report, versions, pushers: held.pushers });
        return record;
      }
    } catch (error) {
      warn(`The build could not commit the content: ${error.message}`);
      return finish({ source: head, reason: CHECK_BROKE, report, versions });
    }

    if (proven?.pages === null) warn(`The pages the update's trial made were not taken over, since ${proven.why}`);
    let built = proven?.pages ?? null;
    try {
      built ??= await astro({ environment: { [SOURCE_SUCCESSES]: JSON.stringify(successes) } });
    } catch (error) {
      if (error instanceof TookTooLong) return stoppedBy(error, () => finish({ source: head, reason: TOOK_TOO_LONG, report, versions }));
      warn(`Astro could not build the site: ${error.stderr ?? error.message}`);
      return finish({ source: head, reason: NOT_BUILT, report, versions });
    }

    const name = `${stamp(started)}-${head.slice(0, 12)}`;
    try {
      const given = (file) => (existsSync(join(built, file)) ? readFileSync(join(built, file), 'utf8') : '');
      const holds = (path) => statSync(join(built, path), { throwIfNoEntry: false })?.isFile() === true;
      const marks = markdownMarks(given('_markdown'), holds);
      const documents = releaseDocuments(given('_documents'), holds);
      live.publish(built, name, webRules({ headers: given('_headers'), redirects: given('_redirects'), origin, documents, adminPaths }), marks, { alone: purged, documents });
    } catch (error) {
      warn(`The release could not be put in place: ${error.message}`);
      return finish({ source: head, reason: NOT_RELEASED, report, versions });
    }

    const unindexed = await indexing();
    await pushing();
    if (purged) purges.done();
    const record = finish({ source: head, report, versions, release: { name, at: now().toISOString(), source: head, fingerprint, ...shown }, unindexed });
    await bringingIn({ report, versions, pushers: held.pushers });
    return record;
  };

  return async function build() {
    let code;
    const confirmed = () => {
      if (code === undefined) code = control.takeConfirmed();
      return code;
    };
    try {
      const tried = await attempt({ confirmed, retried: null });
      if (!(tried instanceof TookTooLong)) return tried;
      warn(`A command of the build took too long, so the build runs once more from the start: ${tried.message}`);
      return await attempt({ confirmed, retried: tried });
    } finally {
      handed.forget();
    }
  };
}

// The intake as a program of its own, so that it can break without taking the builder along.
// `limit`: how long it may take, in milliseconds (src/arrangement.js); one still running then is
// stopped, and the function rejects with TookTooLong. A run for a share link's build names its own
// content folder, `content`, and the post it shares, `share` (ADR 0032). A run for the check of the
// waiting posts names the build's moment, `foresee`, and writes nothing (ADR 0031); one whose
// `signal` aborts is stopped at once, and the function rejects with the signal's reason. `heavy`: the
// file that keeps which originals took too much (src/intake/heavy-originals.js), if any. What a run
// that ended well says of a file whose reading broke, which it refused alone, goes to the log, `warn`.
export function intakeCommand({ program, siteFolder, contentFolder, environment, limit, heavy = null, warn = console.error }) {
  const command = commandWithin(limit);
  return async (checkout, { admins, reviewers, pushers, unconfirmed = null }, confirmed, { content = contentFolder, share = null, foresee = null, signal = null, granted = [] } = {}) => {
    const given = granted.some(grantsAny) ? grantedFile(granted) : null;
    const args = [program, checkout, '--admins', admins, '--reviewers', reviewers, '--pushers', pushers, ...(unconfirmed ? ['--unconfirmed', unconfirmed] : []), '--site', siteFolder, '--content', content, ...(heavy ? ['--heavy', heavy] : []), ...(confirmed ? ['--confirm', confirmed] : []), ...(given ? ['--granted', given.file] : []), ...(share ? ['--share', share] : []), ...(foresee ? ['--now', foresee, '--foresee'] : [])];
    try {
      const { stdout, stderr } = await command(process.execPath, args, { env: environment, signal });
      if (stderr.trim() !== '') warn(stderr.trim());
      return { status: 0, report: JSON.parse(stdout) };
    } catch (error) {
      if (error instanceof TookTooLong || (signal?.aborted && error === signal.reason)) throw error;
      if (error.code === STOPPED_BY_GUARD && error.stderr.trim() !== '') warn(error.stderr.trim());
      if (error.code === STOPPED_BY_GUARD) return { status: STOPPED_BY_GUARD, report: JSON.parse(error.stdout) };
      return { status: error.code ?? 1, detail: error.stderr ?? error.message };
    } finally {
      given?.remove();
    }
  };
}

// The Admins' yeses to data sources' runs held back, `granted`, each with the commit it was written
// for, in a file of its own for the intake to read, as a list of many rows is too long for a command
// line: { file, remove() }.
function grantedFile(granted) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-granted-'));
  const file = join(folder, 'granted.json');
  writeFileSync(file, JSON.stringify(granted));
  return { file, remove: () => rmSync(folder, { recursive: true, force: true }) };
}

// The site's own build, with nothing of the builder's credentials in its environment. It gives
// the folder it wrote the pages into, which it clears first, so that pages a build left behind,
// one that was stopped among them, are never taken for this one's. `limit`: how long it may take,
// in milliseconds; one still running then is stopped, and the function rejects with TookTooLong.
// A share link's build gives Astro `args` of its own, more of the `environment`, and the folder it
// writes into, `built`.
export function astroBuild({ folder, environment, limit, built = `${folder}/dist` }) {
  const command = commandWithin(limit);
  return async ({ args = [], environment: more = {}, built: into = built } = {}) => {
    rmSync(into, { recursive: true, force: true });
    await command('npm', ['run', 'build', '--silent', ...(args.length > 0 ? ['--', ...args] : [])], { cwd: folder, env: { ...environment, ...more } });
    if (!existsSync(into)) throw new Error(`no pages in ${into}`);
    return into;
  };
}

// A share link's build in the site's folder (ADR 0032): its content folder and the folder Astro
// writes its pages into, beside the public build's.
const SHARE_CONTENT = 'share-content';
const SHARE_DIST = 'share-dist';

// Astro's cache, in which its content layer keeps each entry with the file it was read from: one
// for the public build and one for the share links', so that neither takes an entry for the
// other's, which Astro refuses as two files with one ID. The share links' is put in place for
// their build alone, and the public one back after it; the builder then removes the share links'
// with the rest of what the build was made in (shareWorkFolders()).
const ASTRO_CACHE = 'node_modules/.astro';
const PUBLIC_CACHE = 'node_modules/.astro-public';
const SHARE_CACHE = 'node_modules/.astro-share';

// The folders in the site's folder that a share link's build is made in, each of which holds the
// post's text: its content folder, the pages Astro wrote and Astro's cache of its entries.
export const shareWorkFolders = (siteFolder) => [SHARE_CONTENT, SHARE_DIST, SHARE_CACHE].map((name) => join(siteFolder, name));

const moved = (from, to) => {
  if (!existsSync(from)) return;
  rmSync(to, { recursive: true, force: true });
  renameSync(from, to);
};

// The public build's cache back where Astro reads it, should a share link's build have been stopped
// while it held the place; which the builder makes sure of at its start.
export function settleAstroCache(siteFolder) {
  if (!existsSync(join(siteFolder, PUBLIC_CACHE))) return;
  moved(join(siteFolder, ASTRO_CACHE), join(siteFolder, SHARE_CACHE));
  moved(join(siteFolder, PUBLIC_CACHE), join(siteFolder, ASTRO_CACHE));
}

async function withShareCache(siteFolder, work) {
  settleAstroCache(siteFolder);
  moved(join(siteFolder, ASTRO_CACHE), join(siteFolder, PUBLIC_CACHE));
  moved(join(siteFolder, SHARE_CACHE), join(siteFolder, ASTRO_CACHE));
  try {
    return await work();
  } finally {
    moved(join(siteFolder, ASTRO_CACHE), join(siteFolder, SHARE_CACHE));
    moved(join(siteFolder, PUBLIC_CACHE), join(siteFolder, ASTRO_CACHE));
  }
}

// A share link's build (ADR 0032): the source as the last public build read it, through the intake
// into a copy of the public content folder, with the one post shared written as it is saved, and
// through Astro below the share's own address, `/share/<ID>/`, under the policy that build works
// out, which the service enforces. A coming version shared is written in its post's place
// (ADR 0098): the page is the post's, at the post's address, and the documents are those the
// post's content file names once it is written from the coming version, which the ledger of the
// build keeps under the post, named by the coming version's entry there. `source`, `content`: as
// repositories.js gives them.
// `siteFolder`: the site's code. `roles`: as roles.js gives it. `intake`, `astro`: as
// intakeCommand() and astroBuild() give them. Gives a function of { id, path }, the link's ID and
// the post's source file, which gives { pages, headers, address, documents }: the folder of its
// pages, the headers they are served with, as [name, value], the address of the post's page, or
// null, and the documents the post names, which the pages hold and no others, each { address,
// name, hash }, as releaseDocuments() gives them, which the service serves with their own headers;
// or throws. `successes()`: when each data source last succeeded, as the public build that made the
// release in use knew it, which the site's build is told as a public build is.
export function shareBuild({ source, content, siteFolder, roles, intake, astro, successes = () => ({}) }) {
  return async ({ id, path }) => {
    const shared = join(siteFolder, SHARE_CONTENT);
    rmSync(shared, { recursive: true, force: true });
    cpSync(content.folder, shared, { recursive: true, mode: constants.COPYFILE_FICLONE, filter: (from) => from !== join(content.folder, '.git') });
    const held = (await roles.held?.()) ?? await roles.read({ source, awaited: [] });
    const ran = await intake(source.folder, held, null, { content: shared, share: path });
    if (ran.status !== 0) throw new Error(`the intake ended with ${ran.status}`);
    const built = await withShareCache(siteFolder, () => astro({
      args: ['--base', `${SHARE_PATH}/${id}/`, '--outDir', `./${SHARE_DIST}`],
      environment: { KONZILO_CONTENT: `./${SHARE_CONTENT}`, [SOURCE_SUCCESSES]: JSON.stringify(successes()) },
      built: join(siteFolder, SHARE_DIST),
    }));
    const given = (file) => (existsSync(join(built, file)) ? readFileSync(join(built, file), 'utf8') : '');
    const headers = releaseHeaders(given('_headers')).every;
    // The documents the post names, as the ledger of its build says, a coming version's under the
    // post it is shown as, and nothing else in their folder, whatever put it there.
    const ledger = JSON.parse(readFileSync(join(shared, POST_IDS_FILE), 'utf8'));
    const named = new Set((ledger.posts?.[ledger.versions?.[versionKeyOf(path)]?.post ?? keyOfPath(path)]?.names?.documents ?? []).map((name) => `/${DOCUMENTS_FOLDER}/${name}`));
    const documents = releaseDocuments(given('_documents'), (file) => statSync(join(built, file), { throwIfNoEntry: false })?.isFile() === true);
    const folder = join(built, DOCUMENTS_FOLDER);
    for (const name of existsSync(folder) ? readdirSync(folder) : []) if (!named.has(`/${DOCUMENTS_FOLDER}/${name}`)) rmSync(join(folder, name), { recursive: true, force: true });
    for (const file of FOR_THE_WEB_SERVER) rmSync(join(built, file), { force: true });
    // The page of what is shared: the post's own, or that of the post written from the coming
    // version.
    const page = ran.report.posts.find((post) => post.fromVersion === path) ?? ran.report.posts.find(({ file }) => file === path);
    return { pages: built, headers, address: page?.address ?? null, documents: documents.filter(({ address }) => named.has(address)) };
  };
}
