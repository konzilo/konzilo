// The check of the posts that wait (ADR 0031): each scheduled post that waits for its moment is run
// through the intake as it would be at that moment, against the site as it will stand then, with
// every post out by then, as the live preview reckons it (ADR 0032), so that what would refuse it
// is said before the moment. It writes nothing and publishes nothing.
//
// One run at the build's own moment gives the timeline, as the live preview's does: each waiting
// post's moment, with what the timeline knows nothing of taken to happen on time, and in that run
// each post that waits for triggers nothing known tells the moment of is shown as a draft a live
// preview shows is, so that it is checked as the site stands now. Then one run at each distinct
// moment, in order, posts sharing a moment checked together, each going on from the ledger the run
// before it left, so that a post out at an earlier moment holds what it took by the later one. A
// draft is never checked, with a moment or without.
//
// A member a publishing set holds back until the set's moment is checked at that moment, whatever
// its own status, and where another member would be refused then, it is told so as a foreseen hold,
// naming that member and what would refuse it (ADR 0084).
//
// A coming version that waits is checked as a post is, at its moment or its set's, in a run in
// which it has replaced its post, and what would refuse it is kept under its own file, its post
// told nothing (ADR 0098). One that would hold a member back is named by its post's title, with
// `versionOf`, the post's ID. One that waits for triggers nothing known tells the moment of is
// checked as the site stands now, in a run in which it is asked for as its post, as a live preview
// shows it where it is chosen.

import { isComingFolder } from '../format/coming-version.js';
import { SCHEDULED } from '../format/post-status.js';
import { intake } from './index.js';
import { postParts } from './source.js';

// Each scheduled post's source file, by what its frontmatter says, and no coming version's, which
// is shown only where it is asked for.
const scheduledFiles = (files) => files.filter(({ path, contents }) => typeof contents === 'string' && path.endsWith('.md') && !isComingFolder(path.split('/')[0]) && postParts(contents).fields?.status === SCHEDULED).map(({ path }) => path);

// The refusals of the posts `files` in a run, each flagged as foreseen, with the moment it was
// reckoned at, `at`, null for a post whose moment the timeline cannot place.
function foreseenIn(result, files, at, found) {
  for (const refusal of result.refusals) {
    if (!files.has(refusal.file)) continue;
    (found[refusal.file] ??= []).push({ ...refusal, foreseen: true, at });
  }
  for (const post of result.posts) {
    if (!files.has(post.file) || post.state !== 'held-back' || post.heldBy?.why !== 'refused') continue;
    const { file, title, versionOf } = post.heldBy;
    const refusals = result.refusals.filter((refusal) => refusal.file === file).map(({ field = null, block = null, name, values, texts, reason }) => ({ field, block, name, values, ...(texts ? { texts } : {}), reason }));
    (found[post.file] ??= []).push({ hold: true, foreseen: true, at, holder: { file, title, ...(versionOf === undefined ? {} : { versionOf }) }, refusals });
  }
}

// `options`: as intake() takes them, `now` the build's moment and `ledger` the one the build left.
// Gives what would refuse each waiting post, by its source file: each refusal as the intake reports
// it, with `foreseen: true` and `at`. A post nothing would refuse is not named.
export function foresee(options) {
  const clock = typeof options.now === 'function' ? options.now() : options.now;
  const given = { ...options, now: clock, assume: clock, preview: [], share: null };
  const found = {};
  const shown = scheduledFiles(options.files);
  const timeline = intake({ ...given, preview: shown });
  foreseenIn(timeline, new Set(timeline.posts.filter(({ untimed, state }) => untimed && state !== 'waiting').map(({ file }) => file)), null, found);
  // A coming version that waits so is asked for, each in a run of its own, since at most one is
  // its post at a time.
  for (const { file } of timeline.posts.filter(({ versionOf, untimed, state }) => versionOf !== undefined && untimed && state === 'waiting')) {
    foreseenIn(intake({ ...given, preview: shown, coming: file }), new Set([file]), null, found);
  }
  const waiting = timeline.posts.filter(({ state, at, status }) => at && ((state === 'waiting' && status === SCHEDULED) || state === 'held-back'));
  let ledger = options.ledger ?? null;
  for (const at of [...new Set(waiting.map(({ at: moment }) => moment))].sort()) {
    const result = intake({ ...given, now: new Date(at), ledger });
    foreseenIn(result, new Set(waiting.filter((post) => post.at === at).map(({ file }) => file)), at, found);
    ledger = result.ledger;
  }
  return found;
}
