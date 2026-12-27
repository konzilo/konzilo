// Coming versions in the intake (ADR 0098): a coming version is a source file of its own that names
// its post, and it is taken as a post is, by its status, its moment or its triggers. A draft is
// off; a scheduled one waits for its moment, which it holds apart from its date, or for its
// triggers; a published one is on. One that is on replaces its post: the post is read from the
// version's file from then on, under the post's own key, so that its content file, its address and
// its entry of the ledger are the post's, and what refuses it is the version's alone. Of several
// that are on, the one that went out last is the post.
//
// A coming version's date may not lie after the moment it goes out: its post would be published
// with a date ahead, and a published post dated ahead waits for its date, off the site. One that
// would go out so is refused at that moment, and its post stays as it is.
//
// It is no post of its own: it is in no list of the run's posts, so nothing links to it or chooses
// it, it holds no address, and its going out is no publishing that another post's trigger waits
// for. While its post is not on the site's way by its own file, it waits, whatever its status.
//
// One coming version may be asked for as its post, and is then on whatever its status, and its
// post in that run: the one a live preview asks for, and the one a share link's run shares, so
// that the link shows it in its post's place (ADR 0032).

import { DATE_BY_MOMENT, NO_POST, POST_UNPUBLISHED, REPLACED, VERSION_MOMENT, VERSION_OF } from '../format/coming-version.js';
import { FEED_ITEM, isFeedPost } from '../format/feed-post.js';
import { momentOf } from '../format/moment.js';
import { DRAFT, POST_STATUSES, PUBLISHED, SCHEDULED } from '../format/post-status.js';
import { SOURCE_ITEM } from '../format/source-post.js';
import { TRIGGERS, triggersGiven } from '../format/triggers.js';
import { givenId } from './chosen-posts.js';
import { heldByOf } from './publishing-sets.js';
import { aboutEach, groupBy, isLive, ofPost, readFrom, stateOf } from './run.js';
import { heldChange, heldReason, sourceHolding } from './source-accounts.js';
import { publishedMoment, scheduleOf, shownTriggers } from './triggers.js';
import { notAnAdmin } from './unconfirmed.js';
import { fieldValued, say } from './words.js';

const STATUSES = new Set(POST_STATUSES);

const given = (value) => value !== undefined && value !== null && value !== '';

function refuse(run, version, details) {
  const list = run.versionRefusals.get(version.path) ?? [];
  list.push(ofPost(version, details));
  run.versionRefusals.set(version.path, list);
}

// The post a coming version names: the post of its type with that ID, in its language's folder on a
// site in several, or null where no source file is that post's.
function postOf(version, run) {
  if (version.versionOf === null) return null;
  const post = run.posts.get(version.tag ? `${version.tag}/${version.versionOf}` : version.versionOf);
  return post && !post.gone && post.type === version.type ? post : null;
}

/**
 * Each coming version's own state, once every post's own is known: `versionOf`, the ID it names,
 * and `post`, the post, where there is one; `on`, where it is published, or scheduled with its
 * moment come, with `outAt`, that moment; `waiting`, the moment it waits for; `triggers`, where it
 * waits for more than a moment, which are reckoned with the posts'; `due`, where it is scheduled
 * or published; and `why`, where it is off for having no post. What refuses it is kept by its
 * path, `run.versionRefusals`, with what refused it in an earlier run of this one,
 * `run.failedVersions`.
 */
export function readVersions(run) {
  run.versionRefusals = new Map(run.failedVersions);
  aboutEach(run.source.versions, readFrom, (version) => ownStateOf(version, run));
}

function ownStateOf(version, run) {
  version.on = false;
  version.versionOf = givenId(version.fields[VERSION_OF]);
  const post = postOf(version, run);
  if (post) {
    version.post = post;
    // What the ledger keeps of it, while its file names the same post.
    const kept = run.ledger.versions?.[version.key];
    version.kept = kept?.post === post.key ? kept : null;
  }
  // Nothing a Reviewer changed goes on the site, nor what a source's account changed, which writes
  // no coming version (source-accounts.js).
  const held = heldChange(run.changes?.[version.path]);
  if (held) return refuse(run, version, { reason: heldReason(held, version.path) });
  if (version.unreadable) return refuse(run, version, { reason: version.unreadable.reason, line: version.unreadable.line });
  if (!post) {
    version.why = NO_POST;
    return undefined;
  }
  // A post made from a feed or from a data source is its feed's or its source's alone, and has none.
  if (isFeedPost(post.fields) || run.ledger.posts[post.key]?.fromFeed === true || sourceHolding(post, run)) {
    return refuse(run, version, { reason: say('refusal.version-post-made', { title: post.title ?? post.id }) });
  }
  // A legal page's coming version is an Admin's alone, as a change to the page is, whatever its status.
  const pushed = run.changes?.[version.path];
  if (run.chosen.legalPages.includes(post.id) && pushed?.admin === false) {
    return refuse(run, version, notAnAdmin(pushed, 'refusal.admin-legal-version'));
  }
  const { status = DRAFT } = version.fields;
  if (status === DRAFT || status === null) return undefined;
  if (status !== PUBLISHED && status !== SCHEDULED) return refuse(run, version, { field: 'status', reason: say('refusal.version-status', { status: String(status) }) });
  version.due = true;
  if (status === PUBLISHED) {
    version.on = true;
    return undefined;
  }
  let moment;
  if (triggersGiven(version.fields[TRIGGERS])) {
    const schedule = scheduleOf(version, run, { moment: VERSION_MOMENT, both: 'refusal.triggers-moment', refuse: (details) => refuse(run, version, details) });
    if (schedule.refused) return undefined;
    if (schedule.rows) {
      version.triggers = schedule.rows;
      version.triggersKey = schedule.key;
      return undefined;
    }
    moment = schedule.moment;
    version.momentField = TRIGGERS;
  } else {
    moment = given(version.fields[VERSION_MOMENT]) ? momentOf(version.fields[VERSION_MOMENT]) : undefined;
  }
  if (moment === null) return refuse(run, version, { field: VERSION_MOMENT, reason: say('refusal.field-moment', { field: fieldValued(version.type, VERSION_MOMENT), value: String(version.fields[VERSION_MOMENT]) }) });
  if (moment === undefined) return refuse(run, version, { field: 'status', reason: say('refusal.scheduled-moment') });
  // One seen waiting for its moment goes out at it with nothing to say; one whose moment had passed
  // when it was first read goes out at once, and says so, as a scheduled post does (ADR 0069).
  if (new Date(moment) > run.now || version.kept?.awaited === moment) version.awaited = moment;
  if (new Date(moment) > run.now) {
    version.waiting = moment;
    return undefined;
  }
  if (!version.awaited) version.passed = moment;
  version.on = true;
  // One that went out with its publishing set went out at the set's moment, and stays out at it
  // while its own moment is what it was then (ADR 0084).
  const set = version.kept?.out === undefined ? undefined : version.kept.publishedWith;
  version.outAt = set?.own === moment ? set.at : moment;
  return undefined;
}

// A coming version whose triggers have come to hold is on from the moment they did, and one whose
// have not waits, for the moment they will where it is known, as a scheduled post does (ADR 0076).
function byTriggers(version, run) {
  const at = version.holdsAt;
  if (at === null || at > run.nowText) {
    version.waiting = at;
    version.awaits = true;
    version.awaited = version.triggersKey;
    return;
  }
  version.outAt = at;
  if (version.kept?.awaited === version.triggersKey || at === run.nowText) version.awaited = version.triggersKey;
  else version.passedTriggers = at;
  version.on = true;
}

/**
 * Takes each coming version that waits for more than a moment by its triggers, once they are
 * reckoned with the posts', and before the publishing sets are held, which hold one that is due.
 */
export function releaseVersionsByTriggers(run) {
  for (const version of run.source.versions) if (version.triggers) byTriggers(version, run);
}

/**
 * Lets each coming version that is on replace its post, once every post's place on the site's way
 * is known, by its own state, its triggers and its publishing set, and its own by its triggers and
 * its publishing set, which holds it back as it holds a post. A coming version whose post is
 * not on the site's way by the post's own file, a draft, one that waits or is held back, or one
 * refused before its content was read, waits for its post, `why`. Of several of one post that are
 * on, the one that went out last is the post, of two at one moment the one whose file's path sorts
 * last, and each other is `replaced`. One published is out from the build that first took it so,
 * which the ledger keeps.
 *
 * In a live preview (ADR 0032) a post the preview alone shows, a draft, is published for the
 * coming versions the preview shows, `run.preview`, and for no other, so that a share link's build
 * shows the post it shares as it is saved. The one coming version that is asked for as its post
 * (askedVersion()), in a live preview or by a share link's run, is its post whatever its own state
 * and whatever else has gone out; and where a live preview asks for the post's own file,
 * `run.coming`, no coming version replaces it.
 */
export function takeVersionsOut(run) {
  const one = askedVersion(run);
  const asked = (version) => version === one;
  // A share link's run has no moment but now, so what it shares is its post as from the moment it
  // waits for, where one is known, so that a post it dates by that moment is shown with the date
  // it will have, and else as from now. A live preview stands at the moment it shows.
  if (one && run.coming === null && !one.on) one.outAt = typeof one.waiting === 'string' ? one.waiting : undefined;
  const due = run.source.versions.filter((version) => (version.due || asked(version)) && !run.versionRefusals.has(version.path));
  for (const versions of groupBy(due, (version) => version.post.key).values()) {
    const [{ post }] = versions;
    const shown = (version) => asked(version) || !post.forPreview || run.preview.has(version.path);
    if (!post.on || run.refused.has(post.key)) {
      for (const version of versions) waitForPost(version);
      continue;
    }
    for (const version of versions) if (!shown(version)) waitForPost(version);
    const out = versions.filter((version) => shown(version) && (version.on || asked(version)));
    if (post.path === run.coming) {
      for (const version of out) version.on = false;
      continue;
    }
    for (const version of out) {
      version.on = true;
      version.outAt ??= version.kept?.out ?? run.nowText;
    }
    // One dated after the moment it goes out stays where it is, and the run is made again
    // without it (failedVersions()).
    for (const version of out.splice(0)) {
      if (datedAfter(version)) refuseDate(version, run);
      else out.push(version);
    }
    out.sort(byGoingOut(asked));
    const last = out.pop();
    for (const version of out) {
      version.replaced = true;
      version.why = REPLACED;
    }
    if (last) replace(post, last, run);
  }
}

// The order in which the coming versions of one post that are on replace one another, the last of
// them being the post: by the moment each went out, of two at one moment by their files' paths, and
// the one that is asked for, `asked(version)`, after every other.
const byGoingOut = (asked) => (a, b) => {
  if (asked(a) !== asked(b)) return asked(a) ? 1 : -1;
  if (a.outAt !== b.outAt) return a.outAt < b.outAt ? -1 : 1;
  return a.path < b.path ? -1 : 1;
};

// The one coming version that is asked for as its post in this run, or undefined: the one a live
// preview asks for, `run.coming`, or the one a share link's run shares, `run.share` (ADR 0032). It
// is on whatever its own status, its moment, its triggers and its publishing set say, a draft too,
// and is its post whatever other coming version of the post is on. One that has no post, or that
// is refused, is asked for as nothing.
function askedVersion(run) {
  const path = run.coming ?? run.share;
  const version = path === null ? undefined : run.source.versions.find((one) => one.path === path);
  return version?.post && !run.versionRefusals.has(version.path) ? version : undefined;
}

// Whether a coming version holds a date of its own that lies after the moment it goes out. One
// that dates its post by that moment holds none that counts.
function datedAfter(version) {
  if (version.fields[DATE_BY_MOMENT] === true || !given(version.fields.date)) return false;
  const date = momentOf(version.fields.date);
  return date !== null && date > version.outAt;
}

// Refuses a coming version dated after the moment it goes out, at that moment.
function refuseDate(version, run) {
  version.on = false;
  version.refusedOut = true;
  refuse(run, version, { field: 'date', reason: say('refusal.version-date-after', { date: { moment: momentOf(version.fields.date) }, moment: { moment: version.outAt } }) });
}

// A coming version that waits for its post, which is not published: one that is due, and the one
// that is asked for, which has no place to be shown in.
function waitForPost(version) {
  version.on = false;
  version.why = POST_UNPUBLISHED;
}

/**
 * The fields a post has from its coming version's, `version`, and its own file's, `own`: the
 * version's, without what marks a post as a feed's or a source's, and with the translation set the
 * post's own file names, where it names one. The save that brings the version into the post's own
 * file writes these (build/version-save.js).
 */
export function postFieldsFrom(version, own) {
  const { [FEED_ITEM]: _feed, [SOURCE_ITEM]: _source, translationKey: _set, ...fields } = version;
  if (given(own.translationKey)) fields.translationKey = own.translationKey;
  return fields;
}

// The post read from its coming version from here on: its file's path, by which what refuses it and
// what it is warned of name the version, its fields, its body and its title. What the post's own
// file gave stays as `own`, which the ledger goes on by for what it remembers of that file. The
// post's date is the version's own, or, where the version says so, the moment it went out, and one
// the version holds no date for stays dated as it was; its key, its ID, its type, its language and
// the translation set it is of stay the post's. What marks a post as a feed's or a source's is read
// in no coming version. A post that the moment of its own publishing set dates stays dated by it
// where the version holds the date the post's own file held then, as it does through a save of its
// own file (ADR 0084): the post's date stays when the version goes out, and is the same once the
// version is in the post's own file. A field held the same in every language is aligned once every
// coming version that is on has replaced its post (alike.js).
function replace(post, version, run) {
  const fields = postFieldsFrom(version.fields, post.fields);
  post.own = { path: post.path, hash: post.hash, fields: post.fields, title: post.title, dated: post.dated, published: publishedMoment(post, run) };
  post.version = version;
  // Whether this is the build it goes out in, whose moment is then the post's last change.
  version.first = version.kept?.out === undefined;
  Object.assign(post, { path: version.path, hash: version.hash, fields, body: version.body, bodyLine: version.bodyLine, title: version.title, alikeWarnings: undefined });
  post.versionDated = version.fields[DATE_BY_MOMENT] === true;
  if (post.versionDated || given(fields.date)) {
    const setAt = post.versionDated ? null : setMomentFor(post, fields, run);
    post.dated = post.versionDated ? version.outAt : setAt ?? undefined;
    post.setKept = setAt !== null;
  } else {
    // The date it has by its own file, where no other moment dates it.
    post.dated ??= momentOf(post.own.fields.date ?? '') ?? undefined;
    post.keepsDate = true;
  }
  post.setDated = false;
  // One that went out with its publishing set later than by itself waited, and has nothing to say.
  post.passed = version.setDated ? undefined : version.passed;
  post.passedTriggers = version.setDated ? undefined : version.passedTriggers;
  post.momentField = version.momentField ?? VERSION_MOMENT;
}

// The moment of the publishing set a post went out with, where the date its coming version holds,
// in `fields`, is the post's own moment from then: the set's of this run, where the post goes out
// with one in it, else the one the ledger keeps. Null where no set's moment dates the post.
function setMomentFor(post, fields, run) {
  const kept = run.ledger.posts[post.key];
  const own = momentOf(fields.date ?? '') ?? kept?.taken ?? run.nowText;
  if (typeof post.setAt === 'string') return post.ownAt === own ? post.setAt : null;
  return kept?.publishedWith?.own === own ? kept.publishedWith.at : null;
}

/**
 * The coming versions that were their posts and were refused as them, and those refused as they
 * would have gone out, for a date after that moment: each by its file's path, with its refusals,
 * which name it. The run is made again without each, so that its post is written from the coming
 * version before it, or from the post's own file, and its publishing set is held by it.
 */
export const failedVersions = (run) => [
  ...run.source.posts.filter((post) => post.version && run.refused.has(post.key)).map((post) => [post.version.path, run.refused.get(post.key)]),
  ...run.source.versions.filter((version) => version.refusedOut).map((version) => [version.path, run.versionRefusals.get(version.path)]),
];

/**
 * What the ledger keeps of the coming versions, `versions`, by each one's file's path without its
 * extension, while the file stands: `post`, the key of the post it names; `awaited`, what a
 * scheduled one was seen waiting for, its moment or its triggers by their hash; and, once it has
 * gone out, `out`, the moment it did, with `triggers`, the hash of the triggers it went out by,
 * where it did, by which it stays out while it keeps them, and `publishedWith`, { posts, at, own },
 * where it went out with a publishing set, as a post's entry names its set (ADR 0084); and `taken`,
 * the moment the intake first took one set to published that its publishing set holds back, from
 * which it is due. One the ledger has nothing to keep of has no entry.
 */
export function versionsLedger(run) {
  const entries = [];
  for (const version of run.source.versions) {
    if (!version.post) continue;
    const out = version.replaced || isLive(version, run);
    const set = version.setAt ? { posts: version.publishedWith, at: version.setAt, own: version.ownAt } : version.kept?.publishedWith;
    const entry = {
      post: version.post.key,
      ...(version.awaited ? { awaited: version.awaited } : {}),
      ...(version.heldBack && version.fields.status === PUBLISHED ? { taken: version.kept?.taken ?? run.nowText } : {}),
      ...(out ? { out: version.outAt, ...(version.triggers ? { triggers: version.triggersKey } : {}), ...(set ? { publishedWith: set } : {}) } : {}),
    };
    if (Object.keys(entry).length > 1) entries.push([version.key, entry]);
  }
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/**
 * What became of each coming version's source file, as the intake reports a post's: its `file`,
 * its own `id`, its `type` and `title`; its `state`, `refused`, `live`, where its post is written
 * from it, `held-back`, where its publishing set holds it back, with `heldBy`, the member that
 * does, `waiting` or `off`; its own `status`; `at`, the moment it waits for; `versionOf`, the ID
 * of the post it names, null where it names none; `why`, where it waits for its post or is off for
 * having none or for being replaced (format/coming-version.js); `out`, the moment it went out, once
 * it has, with `wentOut`; `by`, the account that saved it last, where its post is written from it
 * and one is known; `postDate`, the date its post keeps, where its post is written from it and it
 * holds none; and its triggers as a post's are shown. It has no address and nothing shows it as
 * a post.
 */
export function versionReports(run) {
  return run.source.versions.map((version) => {
    const refused = run.versionRefusals.has(version.path);
    const live = !refused && isLive(version, run);
    const why = refused || live ? undefined : version.why;
    const held = !refused && !live && Boolean(version.heldBack);
    const waits = Boolean(version.waiting) || Boolean(version.awaits) || why === POST_UNPUBLISHED;
    const out = live || Boolean(version.replaced);
    return {
      file: version.path,
      id: version.id,
      type: version.type.name,
      title: version.title ?? version.id,
      state: stateOf({ refused, live, heldBack: held, waits }),
      status: STATUSES.has(version.fields.status) ? version.fields.status : DRAFT,
      at: version.waiting ?? null,
      versionOf: version.versionOf,
      ...(held ? { heldBy: heldByOf(version) } : why ? { why } : {}),
      // Once out it is free of every publishing set, as a post is (ADR 0084).
      ...(out ? { out: version.outAt, wentOut: true } : {}),
      // The account that saved it last, where one is known, which the save that brings it into its
      // post's own file names.
      ...(live && run.changes?.[version.path]?.by ? { by: run.changes[version.path].by } : {}),
      // The date its post keeps, where the version's file holds none, which that save writes.
      ...(live && version.post.keepsDate ? { postDate: version.post.written.date } : {}),
      ...(version.triggers && !refused ? { triggers: shownTriggers(version, run), ...(version.assumed ? { assumed: true } : {}), ...(version.awaits && version.holdsAt === null ? { untimed: true } : {}) } : {}),
      address: null,
      shown: false,
    };
  });
}

// The moments the coming versions wait for, among which the next build's is.
export const versionMoments = (run) => run.source.versions.filter((version) => !run.versionRefusals.has(version.path)).map((version) => version.waiting);

// Every refusal of a coming version, in the order of their files.
export const versionRefusals = (run) => run.source.versions.flatMap((version) => run.versionRefusals.get(version.path) ?? []);
