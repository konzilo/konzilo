// A scheduled post's triggers in the intake (ADR 0076): read from its source file, and the
// moment each post's triggers came to hold, or come to, reckoned over every post at once, since
// a post that waits for another's publishing goes out in the build that publishes it, a chain of
// them in one build, each after the one it waited for.
//
// What has happened counts however late it is seen: a trigger is a state, a moment passed or a
// matching post published, and not something a build must have been running to see. A post that
// went out stays out, by the ledger's `released`, whatever becomes of what released it later.
//
// On a site in several languages, a translation's post-published trigger is met only by a post
// published in its own language, its words matched against that language's titles and its terms
// against the terms its translations there hold (ADR 0076). A site in one language has one.
//
// A member of a publishing set is published at the set's moment, the latest of its members', and
// not at all while one of them has none (ADR 0084), as every post outside the set sees it. Inside
// the set, a member waits for another's own moment, since the set goes out whole in one build, a
// chain of its members in it, and is never held by itself.
//
// A coming version's triggers are reckoned with the posts' (ADR 0098): it waits for a post's
// publishing as a post does, never for that of the post it is a version of, and its own going out
// is no publishing that anything waits for. A post a coming version gave another date, its own or
// the moment it went out, is published, as a trigger counts it, at the date it had before. What a
// post is, its title and its terms, is what it is written from: its coming version's, once that is
// out, as it is its own file's once the version is brought into it. Which coming versions are out
// is known only once the triggers are reckoned, so a run is made with what the run before it found
// each post written from, `run.faces` (facesOf()).

import { holdsAt, kindOf, latestMoment, meets, momentAlone, readTriggers, TRIGGERS } from '../format/triggers.js';
import { momentOf } from '../format/moment.js';
import { refuse } from './run.js';
import { sha256 } from './source.js';
import { nameIn } from './terms.js';
import { say } from './words.js';

const PROBLEMS = Object.freeze({
  shape: () => say('refusal.triggers-shape'),
  moment: (value) => say('refusal.trigger-moment', { value }),
  since: () => say('refusal.trigger-since'),
  type: (value) => say('refusal.trigger-type', { type: value }),
  window: () => say('refusal.trigger-window'),
});

const given = (value) => value !== undefined && value !== null && value !== '';

/**
 * A scheduled post's triggers from its source file, which gives them: { moment } for a moment
 * alone, which is a scheduled post as it always was; { rows, key } for others, `key` naming them
 * in the ledger; or { refused: true }, the post refused here. A coming version's are read the same
 * way, `own` saying what differs: `moment`, the key it holds a moment of its own under, `both`,
 * the refusal of one that holds that and triggers, and `refuse(details)`, which refuses it.
 */
export function scheduleOf(post, run, own = {}) {
  const { moment = 'date', both = 'refusal.triggers-date', refuse: refuseIt = (details) => refuse(run, post, details) } = own;
  if (given(post.fields[moment])) {
    refuseIt({ field: TRIGGERS, reason: say(both) });
    return { refused: true };
  }
  const read = readTriggers(post.fields[TRIGGERS], { types: Object.keys(run.site.types) });
  if (read.problem) {
    refuseIt({ field: TRIGGERS, reason: PROBLEMS[read.problem](read.value) });
    return { refused: true };
  }
  const alone = momentAlone(read.rows);
  if (alone) return { moment: alone };
  return { rows: read.rows, key: sha256(JSON.stringify(read.rows)) };
}

// The IDs of the terms a post's fields name, and of those above them.
function termsOf(post, run) {
  const found = new Set();
  for (const field of post.type.fields) {
    if (field.kind !== 'terms' || !field.taxonomy) continue;
    const value = post.fields[field.name];
    for (const id of given(value) ? (Array.isArray(value) ? value : [value]) : []) {
      found.add(String(id));
      for (const one of run.terms.get(`${field.taxonomy.collection}/${id}`)?.chain ?? []) found.add(one.id);
    }
  }
  return found;
}

// The moment a post on the site's way by its own is published: its own date, else the one the
// intake first took it at, else now.
const ownMoment = (post, run) => post.dated ?? momentOf(post.fields.date ?? '') ?? run.ledger.posts[post.key]?.taken ?? run.nowText;

/**
 * The moment a post on the site's way is published, as a trigger of another post counts it: its
 * own, but, while its date is one a coming version gave it, the date it had before, which the
 * ledger keeps, since a coming version's going out is no publishing (ADR 0098).
 */
export function publishedMoment(post, run) {
  const own = ownMoment(post, run);
  const kept = run.ledger.posts[post.key]?.versionDate;
  return kept && kept.at === own && momentOf(kept.before ?? '') === kept.before ? kept.before : own;
}

/**
 * What each post written from its coming version is, for a trigger of another post, once a run is
 * over: by the post's key, { title, terms }, its title and the IDs of its terms as it is written.
 * None where nothing waits for triggers, which alone ask.
 */
export function facesOf(run) {
  if (![...run.source.posts, ...run.source.versions].some((post) => post.triggers)) return new Map();
  const written = run.source.posts.filter((post) => post.version && post.written && !run.refused.has(post.key));
  return new Map(written.map((post) => [post.key, { title: post.title ?? '', terms: [...termsOf(post, run)].sort() }]));
}

// What a post is, for a trigger: as the run before found it written from its coming version, else
// as its own file gives it.
const faceOf = (post, run) => run.faces.get(post.key) ?? { title: post.title ?? '', terms: termsOf(post, run) };

// The triggers a post went out by before and the moment it did, { triggers, at }, as the ledger
// keeps them, a post's among `released` and a coming version's in its own entry.
const releasedBefore = (post, run) => {
  if (post.versionOf === undefined) return run.ledger.released?.[post.key];
  return post.kept?.triggers ? { triggers: post.kept.triggers, at: post.kept.out } : undefined;
};

/**
 * The moment each scheduled post's triggers came, or come, to hold, by every post's publishing as
 * it stands at `run.now`, with what is still to come: `holdsAt` on each post with `triggers`, null
 * where nothing known will make them hold; `out`, the moment it went out at by the ledger, where it
 * has; `by`, for each post-published trigger, the post that made it happen first; and `assumed`,
 * where a live preview took a trigger it knows nothing of as happening on time. A post that is
 * refused, or `run.excluded` names, publishes nothing that counts.
 */
export function reckonTriggers(run) {
  const waiting = [...run.source.posts, ...run.source.versions].filter((post) => post.triggers);
  if (waiting.length === 0) return;
  // What publishes nothing that counts: a post refused or gone, and, outside its own set, one
  // `run.excluded` names.
  const counts = (post) => !post.gone && !run.refused.has(post.key) && !run.versionRefusals.has(post.path);
  const wholeOf = new Map((run.wholes ?? []).flatMap((whole) => whole.map((post) => [post.key, whole])));
  const together = (a, b) => wholeOf.has(a.key) && wholeOf.get(a.key) === wholeOf.get(b.key);
  const moments = new Map();
  for (const post of run.source.posts) {
    if (post.triggers || !counts(post)) continue;
    const moment = post.on ? publishedMoment(post, run) : post.waiting ?? null;
    if (moment) moments.set(post.key, moment);
  }
  // A coming version in a publishing set is due at its own moment, which the set's moment is
  // reckoned from, and one still a draft has none.
  for (const version of run.source.versions) {
    if (version.triggers || !wholeOf.has(version.key)) continue;
    const moment = version.on ? version.outAt ?? version.kept?.taken ?? run.nowText : version.waiting ?? null;
    if (moment) moments.set(version.key, moment);
  }
  for (const post of waiting) {
    const held = releasedBefore(post, run);
    if (held?.triggers === post.triggersKey && momentOf(held.at ?? '') === held.at) post.out = held.at;
    moments.set(post.key, post.out ?? null);
  }
  const candidates = run.source.posts.filter(counts).map((post) => ({ post, ...faceOf(post, run) }));
  const assumeAfter = run.assume ? momentOf(run.assume) : null;

  // The moment `other` is published, as `post` sees it: its own inside its set, else its set's.
  const publishedAt = (other, post) => {
    if (together(other, post)) return moments.get(other.key) ?? null;
    if (run.excluded.has(other.key)) return null;
    const whole = wholeOf.get(other.key);
    if (!whole) return moments.get(other.key) ?? null;
    let latest = null;
    for (const member of whole) {
      const at = counts(member) && !run.excluded.has(member.key) ? moments.get(member.key) ?? null : null;
      if (at === null) return null;
      if (latest === null || at > latest) latest = at;
    }
    return latest;
  };

  // The moment a trigger of `post` happens, or null, and what made it happen.
  const happening = (post, trigger) => {
    if (typeof trigger.moment === 'string') return { at: trigger.moment };
    let first = null;
    for (const { post: other, title, terms } of candidates) {
      if (other.id === (post.versionOf ?? post.id) || other.tag !== post.tag) continue;
      const at = publishedAt(other, post);
      if (at === null || at < trigger.since) continue;
      if (!meets(trigger.published, { type: other.type.name, title, terms, at }, trigger.since)) continue;
      if (first === null || at < first.at) first = { at, by: other };
    }
    if (first) return first;
    // In a live preview, what the timeline knows nothing of is taken to happen on time: by the
    // latest of the post's own moments, where that is still to come.
    const latest = assumeAfter ? latestMoment(post.triggers) : null;
    return latest && latest > assumeAfter ? { at: latest, assumed: true } : { at: null };
  };

  // Round on round, as a post that waits for another learns when that one goes out, until
  // nothing changes; a cycle never comes to hold by itself.
  for (let round = 0; round <= waiting.length; round += 1) {
    let changed = false;
    for (const post of waiting) {
      if (post.out) continue;
      const at = holdsAt(post.triggers, (trigger) => happening(post, trigger).at);
      if (at !== moments.get(post.key)) {
        moments.set(post.key, at);
        changed = true;
      }
    }
    if (!changed) break;
  }
  for (const post of waiting) {
    post.holdsAt = moments.get(post.key);
    post.happened = post.triggers.map((row) => row.map((trigger) => happening(post, trigger)));
    post.assumed = !post.out && post.holdsAt !== null && post.happened.flat().some(({ at, assumed }) => assumed && at === post.holdsAt);
  }
}

// A term's name in a post's language, where its file there gives one, else in the main language's.
const termName = (term, post) => (term ? nameIn(term, post.tag) || term.label : null);

/**
 * A post's triggers as its publish status shows them, in their rows: a moment, { moment,
 * happened }, or another post's publishing, { published, since, happened, by }, its conditions in
 * their rows, a type's with its `label` and a term's with its `name` in the post's language, and `by` the title of the post whose publishing made it
 * happen; `happened` whether it has, as the site stands at `run.now`.
 */
export function shownTriggers(post, run) {
  const now = run.nowText;
  return post.triggers.map((row, r) => row.map((trigger, t) => {
    const { at, by = null } = post.happened?.[r]?.[t] ?? { at: null };
    const happened = at !== null && at <= now && !post.happened[r][t].assumed;
    if (kindOf(trigger) === 'moment') return { moment: trigger.moment, happened };
    const published = trigger.published.map((conditions) => conditions.map((condition) => {
      const kind = kindOf(condition);
      if (kind === 'term') return { ...condition, name: termName(run.termsById.get(condition.term), post) ?? condition.term };
      if (kind === 'type') return { ...condition, label: run.site.types[condition.type]?.label ?? condition.type };
      return condition;
    }));
    return { published, since: trigger.since, happened, ...(happened && by ? { by: by.title ?? by.id } : {}) };
  }));
}

// A post's terms by ID, for the editor's check that no posts wait for each other in a cycle.
export const termIdsOf = (post, run) => [...termsOf(post, run)].sort();
