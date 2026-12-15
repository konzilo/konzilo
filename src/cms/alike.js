// At Save, a post's languages hold the same value of each field of the site's own held the same in
// every language (ADR 0042): Sveltia writes the main language's into every language's file, and
// a save whose languages hold different values, as a file written otherwise may, is refused,
// naming each such field, so that the editor changes it in the main language, where it is written.
// The configuration's `konzilo.alike` names the fields, by collection (config.js). In another
// language's pane, each field held the same in each that Sveltia draws says where it is written,
// as the core's groups do.

import { sameValue } from '../format/alike.js';
import { VERSION_OF_WIDGET } from './coming-version/widget.js';
import { GROUP_WIDGET } from './groups/widget.js';
import { postValues } from './groups/values.js';
import { COMING_VERSIONS_WIDGET } from './post-status/widget.js';
import { PUBLISHING_WIDGET } from './publishing/widget.js';
import { SHARES_WIDGET } from './shares/widget.js';
import { languageOfPath } from './form-language.js';
import { languageName, languageTag, say } from './interface-language.js';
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

// What holds nothing in a post's file, how it stands on the site, its coming versions and its
// share links, which is written nowhere; what names a coming version's post, which nobody writes
// by hand; and the core's group, which says where it is written itself (groups/register.js).
const SAYS_NOTHING = new Set([GROUP_WIDGET, PUBLISHING_WIDGET, COMING_VERSIONS_WIDGET, SHARES_WIDGET, VERSION_OF_WIDGET]);

/**
 * `config`, Sveltia's configuration, with each field held the same in every language that Sveltia
 * draws on its own, outside a group of the core's, saying in another language's pane where it is
 * written, in the words the core's group says it in: its hint per language, `hint_localized`, its
 * own in the main language's pane, and in each other's that it is written in the main language,
 * which a patch of Sveltia's shows there, where a field drawn read-only shows no hint (ADR 0029,
 * ADR 0042). Unchanged on a site in one language.
 */
export function notedAlike(config) {
  const main = config.i18n?.default_locale ?? null;
  if (main === null) return config;
  const note = say('groups.alike', { language: languageName(main) });
  const noted = (fields) => fields.map((field) => (field.i18n !== 'duplicate' || SAYS_NOTHING.has(field.widget) ? field : {
    ...field,
    hint_localized: Object.fromEntries(config.i18n.locales.map((locale) => [locale, locale === main ? field.hint ?? '' : note])),
  }));
  return {
    ...config,
    collections: (config.collections ?? []).map((collection) => (Array.isArray(collection.fields) && collection.i18n ? { ...collection, fields: noted(collection.fields) } : collection)),
  };
}

export function registerAlike(CMS, config, alike = {}) {
  const main = config.i18n?.default_locale ?? null;
  if (main === null) return;
  CMS.registerEventListener({
    name: 'preSave',
    handler: ({ entry }) => {
      const fields = alike[entry.get('collection')] ?? [];
      if (fields.length === 0) return;
      // The form in each language: the one Sveltia gives as the entry's own, the main language's
      // unless it has no file, and each other's.
      const forms = [
        { language: languageOfPath(entry.get('path')) ?? main, data: postValues(entry.get('data')) },
        ...[...(entry.get('i18n')?.entries() ?? [])].map(([language, held]) => ({ language, data: postValues(held?.get?.('data')) })),
      ];
      const differing = differingAlike(forms, fields, main);
      if (differing.length === 0) return;
      const fieldsNamed = new Intl.ListFormat(languageTag(), { type: 'conjunction' }).format(differing);
      refuseAtSave(say('alike.differs', { fields: fieldsNamed, language: languageName(main) }), say('alike.refused'));
    },
  });
}
