// The check before a save (ADR 0097): the bodies as the draft holds them, by the editor's one
// list of the open form's refusals (form-refusals/list.js), which has the live preview's answer
// to each, and where the preview gives none, the intake's own check in the browser, the early
// check. A post whose status is a draft is saved whatever its page's refusals. One published or
// scheduled is stopped while its page has any: a thrown error stops the save, with how many there
// are, how to go on, and each refusal in the interface language, each named
// by its language on a site in several, the main language's too, and the draft stays in the form.
// On such a site each language has a status of its own, and only a language that is published or
// scheduled stops the save. A post that stands published in its form has no status Draft to
// choose there, so the words name the way to put its work away that it has, *New coming version*
// (ADR 0098). The intake remains the check that counts, so a check that could not
// run lets the save through, and the field has told the editor it is off.

import { DRAFT, PUBLISHED, SCHEDULED } from '../../format/post-status.js';
import { handsFor, loadFormulas, loadReader, refusalsOf, takesFormulas } from './check.js';
import { ownLanguage } from '../form-language.js';
import { openRefusals } from '../form-refusals/list.js';
import { postValues } from '../groups/values.js';
import { say } from '../interface-language.js';
import { aboutLanguage, reasonShown } from '../refusals.js';

// The early check's refusals of one body, as the body check gives them (format/body.js), or null
// where the check could not run. `body`: the type's body, as the configuration has it.
export async function earlyRefusalsOf(text, body) {
  const reader = await loadReader();
  if (!reader) return null;
  const formula = takesFormulas(body.elements) ? await loadFormulas() : null;
  try {
    return refusalsOf(text, handsFor(reader, { ...body, formula }));
  } catch (error) {
    console.warn(`The early check could not run: ${error.message}`);
    return null;
  }
}

// What each language of the entry holds, by its language on a site in several, `i18n` its
// languages: the entry's own data's (ownLanguage()), and each other's; by none on a site in one,
// `i18n` null. Each with its status, a draft's where it names none, and its body.
const languagesOf = (entry, i18n) => {
  const places = [{ locale: ownLanguage(entry, i18n), data: entry.get('data') }];
  for (const [locale, held] of entry.get('i18n')?.entries() ?? []) places.push({ locale, data: held.get('data') });
  return places.map(({ locale, data }) => {
    const { status = DRAFT, body } = postValues(data) ?? {};
    return { locale, status, body };
  }).filter(({ body }) => typeof body === 'string');
};

/**
 * The refusal of an entry at Save, or null where it may be saved.
 * @param {object} entry the entry, as Sveltia hands one to `preSave`
 * @param {object} body the type's body, as the configuration has it, with the site's languages,
 *   `i18n`, null on a site in one
 * @param {object} [list] the editor's list of the open form's refusals
 * @param {{ published: (locale: string | null) => boolean }} [stands] whether the post stands
 *   published in its form in a language, null on a site in one, so that its form offers no status
 *   *Draft*
 * @returns {Promise<{ above: string, reason: string } | null>} the words above the reason, and
 *   the reason, one refusal a line
 */
export async function refusalAtSave(entry, body, list = openRefusals, stands = { published: () => false }) {
  const going = languagesOf(entry, body.i18n ?? null).filter(({ status }) => status === PUBLISHED || status === SCHEDULED);
  if (going.length === 0) return null;
  const settled = await list.settled(going.map(({ locale, body: text }) => ({ locale, body: text })), (text) => earlyRefusalsOf(text, body));
  const lines = settled.flatMap(({ locale, refusals }) => refusals.map((refusal) => aboutLanguage(locale, `${say('body.block', { path: refusal.block.path })}: ${reasonShown(refusal)}`)));
  if (lines.length === 0) return null;
  const reason = lines.join('\n');
  if (settled.some(({ locale, refusals }) => refusals.length > 0 && stands.published(locale))) {
    const newVersion = say('postStatus.newVersion');
    return { above: lines.length === 1 ? say('body.problemsStoppedPublishedOne', { newVersion }) : say('body.problemsStoppedPublishedMany', { n: lines.length, newVersion }), reason };
  }
  const draft = say('form.draft');
  return { above: lines.length === 1 ? say('body.problemsStoppedOne', { draft }) : say('body.problemsStoppedMany', { n: lines.length, draft }), reason };
}
