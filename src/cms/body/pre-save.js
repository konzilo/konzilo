// The check before a save: the body as the draft holds it, through the intake's own check in
// the browser. A thrown error stops the save, with each reason in the interface language, each
// named by its language on a site in several, the main language's too, and the draft stays in the
// form. The intake remains the check that counts, so a check that
// could not run lets the save through, and the field has told the editor it is off.

import { handsFor, loadFormulas, loadReader, refusalsOf, takesFormulas } from './check.js';
import { aboutLanguage, wordsShown } from '../refusals.js';
import { say } from '../interface-language.js';
import { ownLanguage } from '../form-language.js';

// Each language's body, by its language on a site in several, `i18n` its languages: the entry's own
// data's (ownLanguage()), and each other's; by none on a site in one, `i18n` null.
const bodiesOf = (entry, i18n) => {
  const bodies = [{ locale: ownLanguage(entry, i18n), body: entry.getIn(['data', 'body']) }];
  for (const [locale, data] of entry.get('i18n')?.entries() ?? []) bodies.push({ locale, body: data.getIn(['data', 'body']) });
  return bodies.filter(({ body }) => typeof body === 'string');
};

const words = ({ path, reason }) => (path ? `${say('body.block', { path })}: ${wordsShown(reason)}` : wordsShown(reason));

// The refusal of an entry, one problem a line, or null where it may be saved. `body`: the type's
// body, as the configuration has it, and the site's languages, `i18n`, null on a site in one.
export async function refusalOf(entry, body) {
  const reader = await loadReader();
  if (!reader) return null;
  const formula = takesFormulas(body.elements) ? await loadFormulas() : null;
  const refused = [];
  try {
    for (const { locale, body: value } of bodiesOf(entry, body.i18n ?? null)) {
      for (const problem of refusalsOf(value, handsFor(reader, { ...body, formula }))) refused.push(aboutLanguage(locale, words(problem)));
    }
  } catch (error) {
    console.warn(`The early check could not run: ${error.message}`);
    return null;
  }
  return refused.length === 0 ? null : refused.join('\n');
}
