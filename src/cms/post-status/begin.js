// Beginning a coming version (ADR 0098): a new form of the collection of its type's coming
// versions, filled from what it is begun from, and saved at its first Save, as a new post is. The
// collection begins no entry by itself, so Sveltia shows a new form of it only where the core
// began it: the core notes what it begins and goes to the collection's address of a new entry, and
// the patched Sveltia tells it of each new form it makes there, `konziloNewForm` (patches.json),
// which the core then marks as its own and fills, as Sveltia fills a form from a draft backup.
// Where the form it is begun from held unsaved changes that it took, a draft backup of the new
// form is kept at once, so that they are in the browser's keeping before anything is typed; else
// the new form counts as unchanged until something is written in it, and keeps none.
//
// A type's coming versions that are not yet saved share one draft backup, so one may be left from
// an earlier beginning, of any post. Sveltia's own offer of it is taken back, since it comes
// before the form is filled; the core then lets it go, or offers it over the filled form where it
// is of the same post and nothing was taken that it would replace (oldBackupOf()).
//
// And where a person lands who leaves a coming version's form: Sveltia's way back from a form, its
// way on after a deletion and the read-only line's way back all lead to the list of the form's
// collection, and a coming version stands in no list, so the address of that list leads on to the
// form of the post the coming version is of, where its coming versions are listed, or, where
// nothing tells the post or the post is gone, to the list of the type's posts.

import { VERSION_OF } from '../../format/coming-version.js';
import { begunValues, landingOf, oldBackupOf } from './model.js';
import { copied, forms, sveltia } from './standing.js';

const newAddress = (collection) => `#/collections/${encodeURIComponent(collection)}/new`;

// What is begun and not yet filled, and the post of the coming version begun last.
let waiting = null;
let begunOf = null;
// The post of the saved coming version whose form was drawn last, as the form's own field tells
// it: a coming version deleted in its form is in Sveltia's keeping no more when its way on is
// taken, and its post is then told by nothing else.
let shownOf = null;

/**
 * Tells of the form of a saved coming version that is drawn: its collection, its ID and the ID of
 * the post it names.
 */
export function markVersionShown({ collection, id, post }) {
  shownOf = post ? { collection, id, post } : null;
}

/**
 * Begins a coming version: goes to a new form of `collection`, which is filled once Sveltia has
 * made it.
 * @param {object} begun
 * @param {string} begun.collection the collection of the type's coming versions
 * @param {string} begun.post the ID of the post it is a coming version of
 * @param {'post' | 'version' | 'nothing'} begun.from what it is begun from
 * @param {Record<string, object> | null} begun.values what that holds in each language, by
 *   Sveltia's name for the language, flat; null for nothing
 * @param {Record<string, boolean> | null} begun.locales which languages it has on
 * @param {boolean} begun.keep whether it takes unsaved changes, to be kept in a draft backup
 */
export function beginVersion({ collection, post, from, values = null, locales = null, keep = false }) {
  waiting = { collection, post, from, values, locales, keep };
  begunOf = { collection, post };
  globalThis.location.hash = newAddress(collection);
}

// Fills the new form `draft` with what was begun.
async function fill(draft, { post, from, values, locales, keep }) {
  const hands = sveltia();
  const left = oldBackupOf({ backup: await forms()?.backupOf(draft), post, taking: keep });
  if (left === 'let-go') await forms().letBackupGo(draft);
  // Every language the new form holds, and every one that what it is begun from holds: Sveltia
  // makes a new form's values for the languages it starts with alone.
  const held = copied(draft.currentValues) ?? {};
  const languages = [...new Set([...Object.keys(held), ...Object.keys(values ?? {})])];
  const currentValues = Object.fromEntries(languages.map((locale) => {
    const source = values?.[locale];
    return [locale, begunValues({ from: source ? from : 'nothing', values: source ?? {}, own: held[locale] ?? {}, post })];
  }));
  const on = copied(draft.currentLocales) ?? {};
  const currentLocales = Object.fromEntries(Object.keys(on).map((locale) => [locale, locales && Object.hasOwn(locales, locale) ? locales[locale] === true : on[locale]]));
  await hands.restore(draft, { currentLocales, currentSlugs: copied(draft.currentSlugs), currentValues, files: {}, pendingEntries: [] });
  if (keep) {
    // Its post alone is where it starts from, and the rest counts as changed: Sveltia's *Revert All
    // Changes* gives each field what the form starts from, and nobody could name the post again.
    // Each language's values are given anew, whole, since Sveltia looks once at each it is given.
    for (const locale of Object.keys(currentValues)) draft.originalValues[locale] = { ...copied(draft.originalValues[locale]), [VERSION_OF]: post };
    draft.interacted = true;
    await hands.saveBackup(draft);
    return;
  }
  // What it was filled with is where it starts from, so that a form left with nothing written in
  // it leaves no draft backup to be offered at the next beginning.
  for (const locale of Object.keys(currentValues)) draft.originalValues[locale] = copied(draft.currentValues[locale]);
  if (left === 'offer') forms().offerBackup(draft);
}

/**
 * @param {string[]} versions the collections of the types' coming versions, by name
 * @param {(collection: string) => string} postsOf the collection of the posts a collection of
 *   coming versions is of
 */
export function registerBeginning({ versions, postsOf }) {
  // Each new form Sveltia makes: the one the core began is marked, so that Sveltia shows it, and
  // filled, with Sveltia's offer of a draft backup taken back until it is; another of a collection
  // of coming versions, one a reload or a typed address asked for, is not shown, and the offer for
  // it is taken back too.
  globalThis.konziloNewForm = (draft) => {
    const begun = waiting;
    waiting = null;
    if (!draft || !versions.includes(draft.collectionName)) return draft;
    if (begun?.collection !== draft.collectionName) {
      begunOf = null;
      forms()?.takeOfferBack();
      return draft;
    }
    draft.konziloBegun = true;
    forms()?.takeOfferBack();
    void fill(draft, begun).catch((error) => console.warn(`The new coming version could not be filled: ${error.message}`));
    return draft;
  };

  // The post a coming version's form is of, by the form's address: a saved one's by what Sveltia
  // holds of it, else by what its form told while it was drawn, and a new one's by what was begun
  // last.
  const postOf = (hash) => {
    const found = /^#\/collections\/([^/?]+)\/(?:entries\/([^/?]+)|(new))/.exec(hash ?? '');
    if (!found) return null;
    const collection = decodeURIComponent(found[1]);
    if (!versions.includes(collection)) return null;
    if (found[3]) return begunOf?.collection === collection ? begunOf.post : null;
    const id = decodeURIComponent(found[2]);
    const entry = (sveltia()?.entries() ?? []).find(({ slug }) => slug === id);
    const named = Object.values(entry?.locales ?? {}).map((one) => one?.content?.[VERSION_OF]).find((one) => typeof one === 'string' || typeof one === 'number');
    if (named !== undefined) return String(named);
    if (shownOf?.collection === collection && shownOf.id === id) return shownOf.post;
    return begunOf?.collection === collection ? begunOf.post : null;
  };

  // The list of a collection of coming versions leads on, in the place of the address it was
  // reached by, so that the way back in the browser does not return to it.
  let last = globalThis.location?.hash ?? '';
  const follow = () => {
    const from = last;
    last = globalThis.location.hash;
    const found = /^#\/collections\/([^/?]+)\/?(?:\?.*)?$/.exec(last);
    const collection = found ? decodeURIComponent(found[1]) : null;
    if (collection === null || !versions.includes(collection)) return;
    last = landingOf({ posts: postsOf(collection), post: postOf(from), entries: sveltia()?.entries() ?? [] });
    globalThis.location.replace(last);
  };
  globalThis.addEventListener?.('hashchange', follow);
  if (globalThis.location) follow();
}
