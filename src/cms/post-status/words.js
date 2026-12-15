// The words of the question at *Unpublish* (ADR 0098), by case, and of what is said once the post
// is unpublished. The question is asked once, in its heading, naming the post; under it, each
// sentence where it is so: what a visitor then meets at the post's address; on a site in several
// languages, that the post's other translations stay as they are; how many of its coming versions
// then wait, and what they hold back with them; that the share links open to its coming versions
// end for good; that the post, or the translation, stays as a draft; and that what the form holds
// unsaved stays in it. Where the coming versions cannot be read, it says what may be so. It holds
// no React.

import { languageName, say } from '../interface-language.js';
import { hasVersionIn, heldWith, waitingOnce } from './model.js';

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
