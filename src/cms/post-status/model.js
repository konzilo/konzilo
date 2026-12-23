// How a post stands in its form (ADR 0098), as values, with no React: whether the form draws the
// status as the one line of a published post, what a new coming version's form holds by what it
// is begun from, what the form lists of the post's coming versions, and where a person lands who
// leaves a coming version's form.
//
// A form's values are as Sveltia holds them, a flat map from each value's key path, such as
// `group-status.status` or `topics.0`, to the value, one map for each language.

import { DATE_BY_MOMENT, VERSION_OF } from '../../format/coming-version.js';
import { momentOf } from '../../format/moment.js';
import { DRAFT, POST_STATUSES, PUBLISHED, SCHEDULED } from '../../format/post-status.js';
import { GROUP_PREFIX } from '../groups/widget.js';

// The status group, and the group of the publishing set on a site in several languages, by the
// key paths of what they hold.
const STATUS_GROUP = `${GROUP_PREFIX}status`;
const SET_GROUP = `${GROUP_PREFIX}set`;
const within = (key, path) => key === path || key.startsWith(`${path}.`);

/**
 * Whether a post stands published in a language, so that its form draws its status as one line:
 * its file says published, or says scheduled while the site shows it, since it then went out at
 * its moment or by its triggers. What the form holds unsaved decides nothing, so that a draft
 * whose editor chooses *Published* keeps its three choices until it is saved.
 * @param {{ saved: string | null, live: boolean }} post the status its file holds, null where it
 *   has none, and whether the publish status says it is live
 */
export const standsPublished = ({ saved, live }) => saved === PUBLISHED || (saved === SCHEDULED && live === true);

/**
 * The status a post's file holds in a language, a draft's where it names none the site knows, or
 * null for a post never saved and for a language with no file: by the entry Sveltia holds now,
 * which a save brings up to date, else by the entry the form was opened from.
 * @param {object} form
 * @param {object | null} form.draft Sveltia's draft of the form
 * @param {object[]} form.entries the entries Sveltia holds
 * @param {string} form.locale the language as Sveltia names it, its one name on a site in one
 * @param {string} form.path the key path of the status
 */
export function savedStatus({ draft, entries, locale, path }) {
  const content = savedContent({ draft, entries, locale });
  if (!content) return null;
  return POST_STATUSES.includes(content[path]) ? content[path] : DRAFT;
}

// What a post's file holds in a language, as Sveltia read it, flat, or null for a post never
// saved and for a language with no file: by the entry Sveltia holds now, else by the entry the
// form was opened from.
export function savedContent({ draft, entries, locale }) {
  const opened = draft?.originalEntry;
  if (!opened) return null;
  return (entries.find(({ id }) => id === opened.id) ?? opened).locales?.[locale]?.content ?? null;
}

/**
 * The title a post is named by in the questions of its form's acts and of its coming versions':
 * the one its saved file holds in a language, as Sveltia read it, so that what a form holds unsaved
 * names nothing; null where Sveltia holds no file of the post in that language, or it has no title.
 * @param {object} post
 * @param {object[]} post.entries the entries Sveltia holds
 * @param {string} post.collection the collection of the post's type
 * @param {string} post.id the post's ID
 * @param {string} post.locale the language as Sveltia names it, its one name on a site in one
 */
export function savedTitle({ entries, collection, id, locale }) {
  const file = entries.find(({ slug, locales }) => slug === id && locales?.[locale]?.path?.startsWith(`${collection}/`))?.locales[locale];
  const title = file?.content?.[`${GROUP_PREFIX}name.title`] ?? file?.content?.title;
  return typeof title === 'string' && title.trim() !== '' ? title : null;
}

/**
 * Whether a post may have gone out at its moment, before the service has said how it stands: its
 * file says scheduled for a moment alone, and that moment is not ahead.
 * @param {{ saved: string | null, date: string, triggers: *, now: string }} post
 */
export function maybeOut({ saved, date, triggers, now }) {
  if (saved !== SCHEDULED || (Array.isArray(triggers) && triggers.length > 0)) return false;
  const moment = momentOf(date ?? '');
  return Boolean(moment) && moment <= momentOf(now);
}

/**
 * What the form of a post that went out holds in a language from then on, which its next save
 * writes: the status published; and, for one that went out by its triggers, whose file holds no
 * date, the date the site gave it, the moment the triggers came to hold, with the triggers gone.
 * Its content file and its address then stay as they are, since a published post is dated by its
 * file, and its triggers are read of a scheduled post alone. A post that went out at a moment
 * alone holds that moment as its date already.
 * @param {object} values what the form holds in the language, flat
 * @param {string | undefined} date the date the post's content file holds, as the publish status
 *   tells it, undefined for a type with no date
 * @returns {object} the form's values, flat
 */
export function wentOutValues(values, date) {
  const triggers = `${STATUS_GROUP}.triggers`;
  const byTriggers = Object.keys(values).some((key) => key.startsWith(`${triggers}.`));
  const kept = Object.fromEntries(Object.entries(values).filter(([key]) => !byTriggers || !within(key, triggers)));
  const moment = byTriggers ? momentOf(date ?? '') : null;
  return { ...kept, ...(moment ? { [`${STATUS_GROUP}.date`]: moment } : {}), [`${STATUS_GROUP}.status`]: PUBLISHED };
}

/**
 * What the form of a post that stands published holds in a language once its fields have been
 * cleared or given their defaults, by Sveltia's menu of the form, which gives the status group a
 * value of its own, whole, in the place of its fields, or by the group's own: the status published
 * still, with nothing over it, and the rest as it was cleared. The form draws no choice of a status
 * for such a post, so nobody could give it back, and a default, a draft's, would take the post off
 * the site at the next save, which *Unpublish* alone does, and asks first.
 * @param {object} values what the form holds in the language, flat
 * @returns {object} the form's values, flat
 */
export function stillPublishedValues(values) {
  const { [STATUS_GROUP]: _whole, ...held } = values;
  return { ...held, [`${STATUS_GROUP}.status`]: PUBLISHED };
}

/**
 * Whether a save would take a post that stands published off the site by its date: it is saved as
 * published with a date that lies ahead, and the site shows a post from its date on (ADR 0031).
 * @param {{ published: boolean, status: string, date: *, now: string }} post whether it stands
 *   published in its form, the status and the date the save writes, and the moment of the save
 */
export function leavesByDate({ published, status, date, now }) {
  if (!published || status !== PUBLISHED) return false;
  const moment = momentOf(date ?? '');
  return Boolean(moment) && moment > momentOf(now);
}

// Of the status group, what a new coming version takes from what it is begun from: the post's
// date, and from another coming version its choice to date the post by the moment it goes out.
// Its status is a draft's, and it has no moment, no triggers and no publishing set of its own yet.
const TAKEN = { post: ['date'], version: ['date', DATE_BY_MOMENT] };

/**
 * What a new coming version's form holds in one language.
 * @param {object} begun
 * @param {'post' | 'version' | 'nothing'} begun.from the post's form as it stands, another coming
 *   version of the post, or nothing
 * @param {object} begun.values what it is begun from holds in the language, flat
 * @param {object} begun.own what the new form holds as Sveltia made it, flat
 * @param {string} begun.post the ID of the post it is a coming version of
 * @returns {object} the new form's values, flat
 */
export function begunValues({ from, values, own, post }) {
  if (from === 'nothing') return { ...own, [VERSION_OF]: post };
  const taken = Object.fromEntries(Object.entries(values).filter(([key]) => {
    if (within(key, SET_GROUP) || key === STATUS_GROUP) return false;
    if (!key.startsWith(`${STATUS_GROUP}.`)) return true;
    return TAKEN[from].some((name) => within(key, `${STATUS_GROUP}.${name}`));
  }));
  // Of what the new form holds as Sveltia made it, only what stands apart from what is taken: a
  // field Sveltia gave a value of its own, such as a group's empty one, would else stand over the
  // values taken for what the field holds, and a value under one that is taken whole beside it.
  const apart = Object.fromEntries(Object.entries(own).filter(([key]) => !Object.keys(taken).some((other) => other !== key && (within(other, key) || within(key, other)))));
  return { ...apart, ...taken, [`${STATUS_GROUP}.status`]: DRAFT, [VERSION_OF]: post };
}

/**
 * What becomes of the draft backup left from an earlier beginning of a coming version of the same
 * type, where a new one is begun: `offer`, where it is of the same post and the new one takes no
 * unsaved changes with it, so that work lost with a tab is found where it was begun; `let-go`,
 * where it is of another post, which restoring it would make the new form a coming version of, or
 * where the new one takes unsaved changes with it, which no other keeping holds; `none` where there
 * is no such backup. A type's coming versions that are not yet saved share the one backup.
 * @param {object} begun
 * @param {{ currentValues?: Record<string, object> } | null | undefined} begun.backup the backup,
 *   as Sveltia keeps it, with what its form held in each language, flat
 * @param {string} begun.post the ID of the post the new coming version is of
 * @param {boolean} begun.taking whether the new one takes unsaved changes with it
 * @returns {'offer' | 'let-go' | 'none'}
 */
export function oldBackupOf({ backup, post, taking }) {
  if (!backup) return 'none';
  const same = Object.values(backup.currentValues ?? {}).some((values) => String(values?.[VERSION_OF] ?? '') === post);
  return same && !taking ? 'offer' : 'let-go';
}

/**
 * A post's coming versions as its form lists them, in the order the service gives them: each
 * { id, href, file, title }, `href` its form's address in the editor, `file` how its file stands
 * in the language of the form's pane, as the service answers it, null where it has no file in that
 * language, and `title` its own title there, else in its first language, null where it has none.
 * @param {object[]} versions what the service answers of the post's coming versions
 * @param {string | null} language the tag of the pane's language, null on a site in one
 */
export function rowsOf(versions, language) {
  return versions.map(({ id, collection, languages }) => {
    const file = (language === null ? languages[0] : languages.find((one) => one.language === language)) ?? null;
    return {
      id,
      href: `#/collections/${encodeURIComponent(collection)}/entries/${encodeURIComponent(id)}`,
      file,
      title: (file ?? languages[0])?.ownTitle || null,
    };
  });
}

// The statuses of a coming version's file that go out at no moment: a draft's, a refused one's, and
// one whose post is gone.
const GOES_OUT_NEVER = new Set([DRAFT, 'failed', 'no-post']);

// Whether a coming version's file, in a language, is set to go out: its file says scheduled or
// published, one saved since the last build too, and the site has not refused it.
const setToGoOut = (file) => file !== null && file.draft !== true && !GOES_OUT_NEVER.has(file.status);

/**
 * How many of a post's coming versions wait once the post is unpublished in a language: those set
 * to go out in it, which then go out only once the post is published again.
 * @param {object[]} versions what the service answers of the post's coming versions
 * @param {string | null} language the tag of the pane's language, null on a site in one
 */
export const waitingOnce = (versions, language) => rowsOf(versions, language).filter(({ file }) => setToGoOut(file)).length;

/**
 * Whether a post has a coming version in a language, whatever its status: one whose share links
 * an unpublishing of the post ends.
 */
export const hasVersionIn = (versions, language) => rowsOf(versions, language).some(({ file }) => file !== null);

/**
 * What the coming versions that wait once a post is unpublished in a language hold back with
 * them, as the intake ties them (ADR 0084): `translations`, where one has a file in another
 * language that is set to go out, which goes out with it unless an Editor uncoupled them; and
 * `set`, where one is in a publishing set, or where the sets cannot be read.
 * @param {object} waiting
 * @param {object[]} waiting.versions what the service answers of the post's coming versions
 * @param {string | null} waiting.language the tag of the pane's language, null on a site in one
 * @param {string[][] | null} waiting.sets the publishing sets, each its members' IDs, null where
 *   they cannot be read
 * @returns {{ translations: boolean, set: boolean }}
 */
export function heldWith({ versions, language, sets }) {
  const waiting = versions.filter((one) => rowsOf([one], language).some(({ file }) => setToGoOut(file)));
  return {
    translations: waiting.some(({ languages }) => languages.some((file) => file.language !== language && setToGoOut(file))),
    set: waiting.length > 0 && (sets === null || waiting.some(({ id }) => sets.some((members) => members.includes(id)))),
  };
}

/**
 * What a visitor meets at a post's address once it is unpublished: `not-found`, the page for
 * addresses not found; `own-start`, the site's own start page, where the post is the start page
 * an Admin chose; or `none`, for a post with no address, the page for addresses not found itself
 * among them (ADR 0042).
 * @param {object} post
 * @param {boolean} post.address whether a post of its type has an address
 * @param {object | null} post.settings the site's settings as the source holds them, null where
 *   they cannot be read
 * @param {string} post.id the post's ID
 * @returns {'not-found' | 'own-start' | 'none'}
 */
export function pageOf({ address, settings, id }) {
  if (!address || settings?.notFound?.page === id) return 'none';
  return settings?.startPage?.page === id ? 'own-start' : 'not-found';
}

/**
 * Where a person lands who leaves a coming version's form, as an address in the editor: the form
 * of its post, where Sveltia holds a file of that post in the collection of the type's posts, and
 * else the list of that collection. So it is where nothing tells the post, and where the post is
 * gone, as the post of a coming version restored from the *Deleted* page may be.
 * @param {object} left
 * @param {string} left.posts the collection of the type's posts
 * @param {string | null} left.post the ID of the post the coming version names, null where
 *   nothing tells it
 * @param {object[]} left.entries the entries Sveltia holds
 */
export function landingOf({ posts, post, entries }) {
  const list = `#/collections/${encodeURIComponent(posts)}`;
  if (!post) return list;
  const held = entries.some(({ slug, locales }) => slug === post && Object.values(locales ?? {}).some((one) => typeof one?.path === 'string' && one.path.startsWith(`${posts}/`)));
  return held ? `${list}/entries/${encodeURIComponent(post)}` : list;
}
