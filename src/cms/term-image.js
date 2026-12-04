// A term's image on a site in several languages (ADR 0038, ADR 0042): one image for every language,
// chosen in the main language's form, with its alt text written in each, since a screen reader reads
// it in the page's language. The field is written per language, `chosenIn` the main language's tag
// (config.js), and shows the main language's image in the others' forms, where only its alt text is
// written (image/register.js). At Save each other language's file is given the main language's image
// and focal point with its own alt text, and a save where a language's image has no alt text is
// refused, naming the field and the language, as is one where a language holds the alt text of
// another image than the main language's, which does not describe it.

import { languageName, languageTag, say } from './interface-language.js';
import { plain } from './plain.js';
import { refuseAtSave } from './refusals.js';

const hasText = (value) => typeof value === 'string' && value.trim() !== '';
const sameImage = (one, other) => JSON.stringify(one ?? null) === JSON.stringify(other ?? null);

/**
 * @param {Array<{ language: string, data: object }>} forms the form in each language, its values
 * @param {{ main: string, name: string }} field the main language's tag and the field's name
 * @returns {{ lacking: string[], images: Map<string, object | null> }} the languages whose image has
 *   no alt text, or another image's, in the order of `forms`, and the image each other language is to hold where it holds
 *   another, null for none
 */
export function imagesAtSave(forms, { main, name }) {
  const first = plain(forms.find((one) => one.language === main)?.data?.[name]);
  const chosen = typeof first?.src === 'string' && first.src !== '' ? first : null;
  const lacking = [];
  const images = new Map();
  for (const { language, data } of forms) {
    const own = plain(data?.[name]) ?? null;
    // An alt text written for another picture does not describe the chosen one.
    const another = typeof own?.src === 'string' && own.src !== '' && own.src !== chosen?.src;
    if (chosen && (!hasText(own?.alt) || another)) lacking.push(language);
    if (language === main) continue;
    const wanted = chosen ? { src: chosen.src, ...(hasText(own?.alt) ? { alt: own.alt } : {}), ...(chosen.focalPoint ? { focalPoint: chosen.focalPoint } : {}) } : null;
    if (!sameImage(own?.src ? own : null, wanted)) images.set(language, wanted);
  }
  return { lacking, images };
}

export function registerTermImage(CMS, config) {
  const main = config.i18n?.default_locale ?? null;
  if (main === null) return;
  // The field chosen in the main language, by collection, each { name, label }.
  const fields = Object.fromEntries((config.collections ?? []).flatMap((collection) => {
    const field = (collection.fields ?? []).find((one) => one.chosenIn);
    return field ? [[collection.name, { name: field.name, label: field.label }]] : [];
  }));
  // The language of a source file, by its folder.
  const languageAt = (path) => (typeof path === 'string' && path.split('/').length > 2 ? path.split('/').at(-2) : null);
  CMS.registerEventListener({
    name: 'preSave',
    handler: ({ entry }) => {
      const field = fields[entry.get('collection')];
      if (!field) return undefined;
      const own = languageAt(entry.get('path')) ?? main;
      const others = [...(entry.get('i18n')?.entries() ?? [])];
      const forms = [
        { language: own, data: plain(entry.get('data')) },
        ...others.map(([language, held]) => ({ language, data: plain(held?.get?.('data')) })),
      ];
      const { lacking, images } = imagesAtSave(forms, { main, name: field.name });
      if (lacking.length > 0) {
        const languages = new Intl.ListFormat(languageTag(), { type: 'conjunction' }).format(lacking.map((tag) => languageName(tag)));
        refuseAtSave(say('image.altLacking', { field: field.label, languages }), say('image.altRefused'));
      }
      if (images.size === 0) return undefined;
      let saved = entry;
      for (const [language, image] of images) {
        const place = language === own ? ['data', field.name] : ['i18n', language, 'data', field.name];
        saved = image === null ? saved.deleteIn(place) : saved.setIn(place, image);
      }
      return saved;
    },
  });
}
