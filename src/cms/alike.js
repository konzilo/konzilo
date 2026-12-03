// At Save, a post's languages hold the same value of each field of the site's own held the same in
// every language (ADR 0042): Sveltia writes the main language's into every language's file, and
// a save whose languages hold different values, as a file written otherwise may, is refused,
// naming each such field, so that the editor changes it in the main language, where it is written.
// The configuration's `konzilo.alike` names the fields, by collection (config.js).

import { sameValue } from '../format/alike.js';
import { postValues } from './groups/values.js';
import { languageTag, say } from './interface-language.js';
import { refuseAtSave } from './refusals.js';

/**
 * The labels of the fields among `fields`, each { name, label, type }, whose value differs in any
 * language of `forms`, each { language, data }, its values flat, from the main language's, `main`,
 * in the order of `fields`.
 */
export function differingAlike(forms, fields, main) {
  const first = forms.find((one) => one.language === main)?.data ?? {};
  const others = forms.filter((one) => one.language !== main);
  return fields.filter((field) => others.some(({ data }) => !sameValue(field.type, first[field.name], data?.[field.name]))).map((field) => field.label);
}

// A language, by its tag, as the interface language names it.
export const languageName = (tag) => new Intl.DisplayNames([languageTag()], { type: 'language' }).of(tag) ?? tag;

export function registerAlike(CMS, config, alike = {}) {
  const main = config.i18n?.default_locale ?? null;
  if (main === null) return;
  // The language of a source file, by its folder.
  const languageAt = (path) => (typeof path === 'string' && path.split('/').length > 2 ? path.split('/').at(-2) : null);
  CMS.registerEventListener({
    name: 'preSave',
    handler: ({ entry }) => {
      const fields = alike[entry.get('collection')] ?? [];
      if (fields.length === 0) return;
      // The form in each language: the one Sveltia gives as the entry's own, the main language's
      // unless it has no file, and each other's.
      const forms = [
        { language: languageAt(entry.get('path')) ?? main, data: postValues(entry.get('data')) },
        ...[...(entry.get('i18n')?.entries() ?? [])].map(([language, held]) => ({ language, data: postValues(held?.get?.('data')) })),
      ];
      const differing = differingAlike(forms, fields, main);
      if (differing.length === 0) return;
      const fieldsNamed = new Intl.ListFormat(languageTag(), { type: 'conjunction' }).format(differing);
      refuseAtSave(say('alike.differs', { fields: fieldsNamed, language: languageName(main) }), say('alike.refused'));
    },
  });
}
