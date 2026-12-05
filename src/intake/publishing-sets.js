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

import { momentOf } from '../format/moment.js';
import { PUBLISHING_SETS_FILE, readSets, TRANSLATIONS_TOGETHER } from '../format/publishing-sets.js';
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

// Each whole that must go out together, of two posts or more, as lists of posts: the posts tied
// by a set an Editor made, language by language, and the translations of a post that is coupled,
// of the posts that have never gone out. A set an Editor made ties no post whose ID has gone out in
// any language, as the editor's form counts it, so a translation added later holds nothing and is
// held by nothing.
function wholes(run) {
  const free = run.source.posts.filter((post) => !post.gone && !wentOut(post.key, run.ledger));
  const outIds = new Set(run.source.posts.filter((post) => !post.gone && wentOut(post.key, run.ledger)).map((post) => post.id));
  const parent = new Map(free.map((post) => [post.key, post.key]));
  const find = (key) => {
    while (parent.get(key) !== key) key = parent.get(key);
    return key;
  };
  const tie = (posts) => {
    for (const post of posts.slice(1)) {
      const [a, b] = [find(posts[0].key), find(post.key)];
      if (a !== b) parent.set(b, a);
    }
  };
  if (run.several) {
    const translations = new Map();
    for (const post of run.source.posts) {
      const set = translationSetOf(post);
      if (!translations.has(set)) translations.set(set, []);
      translations.get(set).push(post);
    }
    // Uncoupled where each translation says so, since the form writes the choice alike in each. Two
    // posts of one set in one language are no translations of each other, and the later is refused
    // for it, so such a set is tied by nothing.
    for (const posts of translations.values()) {
      if (posts.every((post) => post.fields[TRANSLATIONS_TOGETHER] === false)) continue;
      if (new Set(posts.map((post) => post.tag)).size < posts.length) continue;
      tie(posts.filter((post) => parent.has(post.key)));
    }
  }
  for (const ids of run.idSets) {
    const byLanguage = new Map();
    for (const post of free) {
      if (!ids.includes(post.id) || outIds.has(post.id)) continue;
      if (!byLanguage.has(post.tag)) byLanguage.set(post.tag, []);
      byLanguage.get(post.tag).push(post);
    }
    for (const posts of byLanguage.values()) tie(posts);
  }
  const groups = new Map();
  for (const post of free) {
    const root = find(post.key);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(post);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

// The moment a post on the site's way by its own is published: its own date, else the one the
// intake first took it at, else now.
const ownMoment = (post, run) => post.dated ?? momentOf(post.fields.date ?? '') ?? run.ledger.posts[post.key]?.taken ?? run.nowText;

// How a member stands by itself: `refused`; `draft`; `triggers`, waiting for triggers nothing
// known tells the moment of; or due at its moment `at`.
function standing(post, run) {
  if (run.refused.has(post.key) || run.refusedBefore.has(post.key)) return { why: 'refused' };
  if (post.on) return { at: ownMoment(post, run) };
  if (typeof post.waiting === 'string') return { at: post.waiting };
  if (post.awaits) return { why: 'triggers' };
  return { why: 'draft' };
}

const ORDER = ['refused', 'draft', 'triggers'];

/**
 * The wholes that must go out together, as `run.wholes`, which the triggers reckon with before the
 * sets are held: a post outside a whole sees a member published at the whole's moment.
 */
export function reckonWholes(run) {
  run.wholes = wholes(run);
}

/**
 * Holds back each member of a set that is not wholly due, naming the member that holds it, `heldBy`
 * { post, why, at }, `why` the holder's being refused, a draft, waiting for triggers or due at a
 * later moment, `at`, the set's moment where every member's is known; and dates each member of a
 * set that goes out by the set's moment where its own is earlier, `setAt`. Takes the wholes from
 * `run.wholes`.
 */
export function holdSets(run) {
  for (const whole of run.wholes) {
    const members = whole.map((post) => ({ post, ...standing(post, run) }));
    const timed = members.every((one) => typeof one.at === 'string');
    const setAt = timed ? members.map((one) => one.at).sort().at(-1) : null;
    let holder = null;
    for (const why of ORDER) holder ??= members.find((one) => one.why === why) ?? null;
    if (holder === null && setAt > run.nowText) holder = { ...members.find((one) => one.at === setAt), why: 'moment' };
    if (holder === null) {
      for (const { post, at } of members) {
        post.setAt = setAt;
        post.ownAt = at;
        post.publishedWith = whole.filter((one) => one !== post).map((one) => one.key).sort();
        if (at < setAt) {
          post.dated = setAt;
          post.setDated = true;
        }
      }
      continue;
    }
    for (const member of members) {
      if (member.post === holder.post || member.why === 'draft' || member.why === 'refused') continue;
      if (member.why === 'triggers' || (member.at === setAt && !member.post.on)) continue;
      member.post.on = false;
      member.post.waiting = holder.why === 'moment' ? setAt : null;
      member.post.heldBack = { by: holder.post, why: holder.why, at: holder.why === 'moment' ? setAt : null };
    }
  }
}

/**
 * The refused members that hold back a member that went out, once a run is over: a refusal found
 * after the sets were reckoned, which the run is made again with, so that no member goes out
 * without the others.
 */
export const refusedInSets = (run) => run.wholes.flatMap((whole) => {
  const refused = whole.filter((post) => run.refused.has(post.key));
  return refused.length > 0 && whole.some((post) => post.written && !run.refused.has(post.key)) ? refused.map((post) => post.key) : [];
});

// The member that holds a post back, as the intake reports it: { file, id, type, title, why, at },
// `translation` where it is the post's own translation.
export function heldByOf(post) {
  const { by, why, at } = post.heldBack;
  return { file: by.path, id: by.id, type: by.type.name, title: by.title ?? by.id, why, at, ...(translationSetOf(by) === translationSetOf(post) ? { translation: true } : {}) };
}
