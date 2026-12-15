// The words of a post's form that say how it stands (ADR 0098): how the list of its coming
// versions and the choice of what to begin from name one, the question at *Unpublish*, by case,
// and what is said once the post is unpublished.
//
// A coming version is named by how it stands, by its own title, as the live preview's toolbar
// names one, so that two that stand alike read apart (WCAG 2.4.4), and by its moment where it has
// one; who saved it last follows apart, and the choice of what to begin from names it as the list
// does, the two parted by a full stop.
//
// The question at *Unpublish* is asked once, in its heading, naming the post; under it, each
// sentence where it is so: what a visitor then meets at the post's address; on a site in several
// languages, that the post's other translations stay as they are; how many of its coming versions
// then wait, and what they hold back with them; that the share links open to its coming versions
// end for good; that the post, or the translation, stays as a draft; and that what the form holds
// unsaved stays in it. Where the coming versions cannot be read, it says what may be so. It holds
// no React.

import { languageName, languageTag, say } from '../interface-language.js';
import { shortWords } from '../publishing/status.js';
import { hasVersionIn, heldWith, waitingOnce } from './model.js';

// A moment, naming its time zone, as the live preview's toolbar names one: 1 March 2031 at 09:00
// CET.
const MOMENT = { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' };
const momentShown = (at) => new Date(at).toLocaleString(languageTag(), MOMENT);

/**
 * How a coming version is named, as rowsOf() gives it, in the language of the pane: { link,
 * saved }, `link` how it stands, with its own title and its moment where it has them, and `saved`
 * who saved it last and when, '' where that is not known.
 * @param {{ file: object | null, title: string | null }} row
 * @param {string | null} language the tag of the pane's language, null on a site in one
 */
export function rowWords({ file, title }, language = null) {
  const status = file === null ? say('postStatus.notInLanguage', { language: languageName(language) }) : shortWords(file).words;
  const moment = file?.moment ? momentShown(file.moment) : null;
  const link = title === null
    ? (moment ? say('postStatus.rowMoment', { status, moment }) : status)
    : (moment ? say('postStatus.rowTitledMoment', { status, title, moment }) : say('postStatus.rowTitled', { status, title }));
  if (!file?.saved?.moment) return { link, saved: '' };
  const at = momentShown(file.saved.moment);
  return { link, saved: file.saved.account ? say('postStatus.saved', { moment: at, account: file.saved.account.name }) : say('postStatus.savedAt', { moment: at }) };
}

/** How the choice of what to begin from names a coming version: as the list does, in one line. */
export function choiceWords(row, language = null) {
  const { link, saved } = rowWords(row, language);
  return saved === '' ? link : `${link}. ${saved}`;
}

// What a visitor meets at the address, by pageOf().
const PAGE = { 'not-found': 'postStatus.unpublishPage', 'own-start': 'postStatus.unpublishStartPage', none: 'postStatus.unpublishNoPage' };

// What the coming versions that wait hold back with them, by heldWith(): what goes out together
// with one, its translations and its publishing set, either alone, or nothing.
function holdsWords({ translations, set }) {
  const together = say('form.translationsTogether');
  if (translations && set) return say('postStatus.unpublishHolds', { together });
  if (translations) return say('postStatus.unpublishHoldsTranslations', { together });
  return set ? say('postStatus.unpublishHoldsSet') : null;
}

/**
 * The question at *Unpublish*: { title, words }.
 * @param {object} asked
 * @param {string} asked.title the post's title
 * @param {string | null} asked.language the tag of the pane's language, null on a site in one
 * @param {'not-found' | 'own-start' | 'none'} asked.page what a visitor meets at its address, by
 *   pageOf()
 * @param {object[] | null} asked.versions what the service answers of the post's coming versions,
 *   null where it cannot be read
 * @param {string[][] | null} asked.sets the publishing sets, each its members' IDs, null where they
 *   cannot be read
 * @param {boolean} asked.modified whether the form holds unsaved changes
 */
export function unpublishQuestion({ title, language, page, versions, sets, modified }) {
  const several = language !== null;
  const waiting = versions === null ? null : waitingOnce(versions, language);
  const waits = waiting === null ? say('postStatus.unpublishWaitsUnknown') : waiting === 1 ? say('postStatus.unpublishWaits.one') : waiting > 1 ? say('postStatus.unpublishWaits.other', { n: waiting }) : null;
  const held = waiting === null ? { translations: several, set: true } : heldWith({ versions, language, sets });
  const words = [
    say(PAGE[page]),
    several ? say('postStatus.unpublishOthers') : null,
    waits,
    waiting === 0 ? null : holdsWords(held),
    versions === null || hasVersionIn(versions, language) ? say('postStatus.unpublishShares') : null,
    say(several ? 'postStatus.unpublishKeptTranslation' : 'postStatus.unpublishKept'),
    modified ? say('postStatus.unpublishUnsaved') : null,
  ];
  return {
    title: several ? say('postStatus.unpublishTitleIn', { title, language: languageName(language) }) : say('postStatus.unpublishTitle', { title }),
    words: words.filter(Boolean).join(' '),
  };
}

/** What is said once a post is unpublished, on a site in several languages of its translation. */
export const unpublishedWords = (language) => say(language === null ? 'postStatus.unpublished' : 'postStatus.unpublishedTranslation');
