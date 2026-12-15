// Publishing sets in the intake (ADR 0084): posts set to be published with one another go out
// together, in the first build at which every member is due, each dated by the moment the last of
// them was, or not at all. A member still a draft, refused, or due later holds the others back. A
// post's translations form a set by default on a site in several languages, unless an Editor
// uncoupled them, and the sets an Editor makes tie posts language by language. What must go out
// together is each connected whole of these ties.
//
// A post that has gone out once is free of every set, also after it is taken off the site, so a
// translation added to a post already out holds nothing, and a set that went out stays out, dated
// by its moment, which the ledger keeps.
//
// A coming version of a post is a member as a post is (ADR 0098): a set names it by its own ID, its
// files in its languages form a set by default, and it goes out at the set's moment. It holds the
// others while it is a draft, refused, or waiting for its post, which is not published.

import { NO_POST, POST_UNPUBLISHED } from '../format/coming-version.js';
import { momentOf } from '../format/moment.js';
import { PUBLISHING_SETS_FILE, readSets, TRANSLATIONS_TOGETHER } from '../format/publishing-sets.js';
import { groupBy } from './run.js';
import { heldChange, heldReason } from './source-accounts.js';
import { named, say } from './words.js';

// A translation's set: the same ID in each language, or the key the source gives where the editing
// tool wrote one.
export function translationSetOf(post) {
  const given = post.fields.translationKey;
  return typeof given === 'string' && given !== '' ? given : post.id;
}

// Whether a post has gone out once, by the ledger: then it is free of every set for good.
export const wentOut = (key, ledger) => (ledger.posts[key]?.paths ?? []).length > 0;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The sets an Editor made, as `run.idSets`, each the IDs of its posts. A file a Reviewer was the
 * last to change, which is not back at what was last taken, and a file the intake cannot read, are
 * refused, and the sets last taken, which the ledger keeps, stand meanwhile.
 */
export function readPublishingSets(run) {
  const file = run.source.publishingSets;
  const kept = Array.isArray(run.ledger.sets) ? run.ledger.sets : [];
  const refused = (reason) => {
    run.refusals.push(named({ file: PUBLISHING_SETS_FILE, reason }));
    run.idSets = kept;
  };
  let read = { sets: [] };
  if (file?.refusal) return refused(file.refusal.reason === undefined ? say('refusal.publishing-sets') : { name: file.refusal.name, values: file.refusal.values });
  if (file) read = readSets(file.value);
  if (read.problem) return refused(say('refusal.publishing-sets'));
  const change = run.changes?.[PUBLISHING_SETS_FILE];
  if (heldChange(change) && !same(read.sets, kept)) return refused(heldReason(change, PUBLISHING_SETS_FILE));
  run.idSets = read.sets;
}

// Whether a member is a coming version, which names its post, and not a post.
const isVersion = (member) => member.versionOf !== undefined;

// Whether a member has gone out once, by the ledger: a post by its own entry, and a coming version
// by its own, which keeps the moment it went out while its file stands.
const outBefore = (member, ledger) => (isVersion(member) ? member.kept?.out !== undefined : wentOut(member.key, ledger));

// Whether two members are translations of each other: two posts of one translation set, or two
// files of one coming version, which share its ID.
const translations = (a, b) => isVersion(a) === isVersion(b) && (isVersion(a) ? a.id === b.id : translationSetOf(a) === translationSetOf(b));

// Each whole that must go out together, of two members or more, as lists of posts and of coming
// versions: the members tied by a set an Editor made, language by language, and the translations of
// a post, or the files of a coming version in its languages, that are coupled, of the members that
// have never gone out. A set an Editor made ties no member whose ID has gone out in any language,
// as the editor's form counts it, so a translation added later holds nothing and is held by
// nothing. A coming version that names no post is off for good, and is no member.
function wholes(run) {
  const versions = run.source.versions.filter((version) => version.why !== NO_POST);
  const members = [...run.source.posts.filter((post) => !post.gone), ...versions];
  const free = members.filter((member) => !outBefore(member, run.ledger));
  const outIds = new Set(members.filter((member) => outBefore(member, run.ledger)).map((member) => member.id));
  const parent = new Map(free.map((member) => [member.key, member.key]));
  const find = (key) => {
    while (parent.get(key) !== key) key = parent.get(key);
    return key;
  };
  const tie = (tied) => {
    for (const member of tied.slice(1)) {
      const [a, b] = [find(tied[0].key), find(member.key)];
      if (a !== b) parent.set(b, a);
    }
  };
  if (run.several) {
    // Uncoupled where each translation says so, since the form writes the choice alike in each. Two
    // posts of one set in one language are no translations of each other, and the later is refused
    // for it, so such a set is tied by nothing.
    for (const group of [...groupBy(run.source.posts, translationSetOf).values(), ...groupBy(versions, (version) => version.id).values()]) {
      if (group.every((member) => member.fields[TRANSLATIONS_TOGETHER] === false)) continue;
      if (new Set(group.map((member) => member.tag)).size < group.length) continue;
      tie(group.filter((member) => parent.has(member.key)));
    }
  }
  for (const ids of run.idSets) {
    const byLanguage = groupBy(free.filter((member) => ids.includes(member.id) && !outIds.has(member.id)), (member) => member.tag);
    for (const tied of byLanguage.values()) tie(tied);
  }
  return [...groupBy(free, (member) => find(member.key)).values()].filter((group) => group.length > 1);
}

// The moment a post on the site's way by its own is published: its own date, else the one the
// intake first took it at, else now.
const ownMoment = (post, run) => post.dated ?? momentOf(post.fields.date ?? '') ?? run.ledger.posts[post.key]?.taken ?? run.nowText;

// How a member stands by itself: `refused`; `draft`; `post-unpublished`, a coming version that
// waits for its post; `triggers`, waiting for triggers nothing known tells the moment of; or due at
// its moment `at`. `whole`: the whole it is of. `heldPosts`: the keys of the posts another whole
// holds back, whose coming versions wait for them. A coming version whose post is of its own whole
// goes out with it, and waits for it no further.
function standing(member, run, whole, heldPosts) {
  if (!isVersion(member)) {
    if (run.refused.has(member.key) || run.refusedBefore.has(member.key)) return { why: 'refused' };
    if (member.on) return { at: ownMoment(member, run) };
  } else {
    if (run.versionRefusals.has(member.path)) return { why: 'refused' };
    if (!member.due) return { why: 'draft' };
    const { post } = member;
    if (!whole.includes(post) && (!post.on || run.refused.has(post.key) || heldPosts.has(post.key))) return { why: POST_UNPUBLISHED };
    // One set to published is due from the build that first took it so, which the ledger keeps
    // while its set holds it back.
    if (member.on) return { at: member.outAt ?? member.kept?.taken ?? run.nowText };
  }
  if (typeof member.waiting === 'string') return { at: member.waiting };
  if (member.awaits) return { why: 'triggers' };
  return { why: 'draft' };
}

const ORDER = ['refused', 'draft', POST_UNPUBLISHED, 'triggers'];

/**
 * The wholes that must go out together, as `run.wholes`, which the triggers reckon with before the
 * sets are held: a post outside a whole sees a member published at the whole's moment.
 */
export function reckonWholes(run) {
  run.wholes = wholes(run);
}

// How a whole stands: its members, each with how it stands by itself; `setAt`, its moment, where
// every member's is known; `holder`, the member that holds it, with why, or null where it goes out;
// and `held`, the members it holds back.
function reckoned(whole, run, heldPosts) {
  const members = whole.map((member) => ({ member, ...standing(member, run, whole, heldPosts) }));
  const timed = members.every((one) => typeof one.at === 'string');
  const setAt = timed ? members.map((one) => one.at).sort().at(-1) : null;
  let holder = null;
  for (const why of ORDER) holder ??= members.find((one) => one.why === why) ?? null;
  if (holder === null && setAt > run.nowText) holder = { ...members.find((one) => one.at === setAt), why: 'moment' };
  // A member that is itself a root of the wait, or that waits for the set's own moment by itself,
  // says so by its own state.
  const held = holder === null ? [] : members.filter((one) => one.member !== holder.member && !ORDER.includes(one.why) && !(one.at === setAt && !one.member.on));
  return { members, setAt, holder, held };
}

/**
 * Holds back each member of a set that is not wholly due, naming the member that holds it, `heldBy`
 * { by, why, at }, `why` the holder's being refused, a draft, a coming version that waits for its
 * post, waiting for triggers or due at a later moment, `at`, the set's moment where every member's
 * is known; and dates each member of a set that goes out by the set's moment where its own is
 * earlier, `setAt`, a coming version going out at it. Takes the wholes from `run.wholes`.
 *
 * A coming version waits for its post, which a set of the post's own may hold back, so the holds
 * are reckoned again until no further post is held.
 */
export function holdSets(run) {
  const heldPosts = new Set();
  let all;
  for (;;) {
    all = run.wholes.map((whole) => ({ whole, ...reckoned(whole, run, heldPosts) }));
    const before = heldPosts.size;
    for (const { held } of all) for (const { member } of held) if (!isVersion(member)) heldPosts.add(member.key);
    if (heldPosts.size === before) break;
  }
  for (const { whole, members, setAt, holder, held } of all) {
    if (holder === null) {
      for (const { member, at } of members) {
        member.setAt = setAt;
        member.ownAt = at;
        member.publishedWith = whole.filter((one) => one !== member).map((one) => one.key).sort();
        member.setDated = at < setAt;
        if (isVersion(member)) member.outAt = setAt;
        else if (at < setAt) member.dated = setAt;
      }
      continue;
    }
    for (const { member } of held) {
      member.on = false;
      member.waiting = holder.why === 'moment' ? setAt : null;
      member.heldBack = { by: holder.member, why: holder.why, at: holder.why === 'moment' ? setAt : null };
    }
  }
}

// Whether a member went out in this run: a post that is written, and a coming version its post is
// written from, or one another coming version of its post replaced at once.
const wentOutNow = (member, run) => {
  if (!isVersion(member)) return Boolean(member.written) && !run.refused.has(member.key);
  return Boolean(member.replaced) || (member.post?.version === member && Boolean(member.post.written) && !run.refused.has(member.post.key));
};

/**
 * The refused posts that hold back a member that went out, once a run is over: a refusal found
 * after the sets were reckoned, which the run is made again with, so that no member goes out
 * without the others. A coming version refused as its post is taken out of the run before this
 * (coming-versions.js), and holds its set in the run made again.
 */
export const refusedInSets = (run) => run.wholes.flatMap((whole) => {
  const refused = whole.filter((member) => !isVersion(member) && run.refused.has(member.key));
  return refused.length > 0 && whole.some((member) => wentOutNow(member, run)) ? refused.map((post) => post.key) : [];
});

// The member that holds a member back, as the intake reports it: { file, id, type, title, why, at },
// `translation` where it is the member's own translation. A coming version that holds is named by
// its post's title, as its post's own file gives it, with `versionOf`, the post's ID.
export function heldByOf(member) {
  const { by, why, at } = member.heldBack;
  const named = isVersion(by) && by.post ? by.post.own ?? by.post : by;
  return { file: by.path, id: by.id, type: by.type.name, title: named.title ?? by.title ?? by.id, why, at, ...(isVersion(by) ? { versionOf: by.versionOf } : {}), ...(translations(by, member) ? { translation: true } : {}) };
}
