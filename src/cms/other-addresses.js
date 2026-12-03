// The check at Save of a post's other addresses on a site in several languages (ADR 0036): each
// translation has its own list, and an address has one holder, so a list that repeats an address
// another translation's gives is refused, naming the address and that translation's language. The
// intake reads lists the same in each translation, as files written while the list was alike in
// every language hold them, with a warning, which this check ends at the post's next save. What
// else the intake refuses of an address is its own.

import { isSource, keyOf } from '../format/redirects.js';
import { interfaceLanguage, say } from './interface-language.js';
import { plain } from './plain.js';
import { refuseAtSave } from './refusals.js';

/**
 * The lists of an entry Sveltia saves, as plain data, each { language, list }: its `data`'s, in the
 * language whose folder its `path` lies in, the main language's unless the post is not in it, else
 * the first of `locales`, the site's languages' tags in their order, that is none of its `i18n`'s
 * others; then each of those in their order.
 */
export function otherAddressesAtSave(entry, locales) {
  const others = Object.keys(entry.i18n ?? {});
  const folders = String(entry.path ?? '').split('/');
  const first = locales.find((locale) => folders.includes(locale)) ?? locales.find((locale) => !others.includes(locale)) ?? locales[0];
  const listOf = (data) => (Array.isArray(data?.otherAddresses) ? data.otherAddresses : []);
  return [
    { language: first, list: listOf(entry.data) },
    ...locales.filter((locale) => others.includes(locale)).map((language) => ({ language, list: listOf(entry.i18n[language].data) })),
  ];
}

/**
 * The first address a translation's list repeats of an earlier one's, { address, language, other },
 * `language` the translation whose list repeats it, `other` the one whose list gives it first, or
 * null. An address is matched as the site answers it, `/a` and `/a/` alike; a list's repeat of its
 * own address and what is no path are the intake's to refuse.
 */
export function sharedOther(lists) {
  const given = new Map();
  for (const { language, list } of lists) {
    const own = new Map();
    for (const entry of list ?? []) {
      if (!isSource(entry?.address)) continue;
      const key = keyOf(entry.address);
      if (given.has(key)) return { address: entry.address, language, other: given.get(key) };
      own.set(key, language);
    }
    for (const [key, holder] of own) given.set(key, holder);
  }
  return null;
}

// A language's name in the interface language, by its tag, with its region, as Sveltia names each
// language's pane.
const languageName = (tag) => {
  try {
    return new Intl.DisplayNames([interfaceLanguage()], { type: 'language', languageDisplay: 'standard' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
};

// On a site in several languages, a save whose translations share an other address stops,
// naming it.
export function registerOtherAddresses(CMS, config) {
  const locales = config.i18n?.locales ?? [];
  if (locales.length < 2) return;
  const listed = new Set((config.collections ?? []).filter((one) => one.fields?.some((field) => field.name === 'otherAddresses')).map((one) => one.name));
  CMS.registerEventListener({
    name: 'preSave',
    handler: ({ entry }) => {
      if (!listed.has(entry.get('collection'))) return;
      const shared = sharedOther(otherAddressesAtSave(plain(entry), locales));
      if (shared === null) return;
      refuseAtSave(say('otherAddresses.shared', { address: shared.address, language: languageName(shared.language), other: languageName(shared.other) }));
    },
  });
}
