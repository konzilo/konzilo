// The check at Save of the start page an Admin chooses on a site in several languages (ADR 0033,
// ADR 0042): a choice is refused until the chosen page has a translation in every language, which
// counts once it has a source file in that language, whatever its status, so that no language's
// visitors ever meet a page in another language. Each language whose translation later cannot
// serve has the site's own start page, which the build warns of.

// Where a translation of the chosen page is, from Sveltia's configuration `config`: { folder,
// locales }, the folder of the collection the start page is chosen among and each language's
// tag, the main language's first, or null on a site in one language, or one that offers no
// choice of start page.
export function startPageChoice(config) {
  const locales = config.i18n?.locales ?? [];
  if (locales.length < 2) return null;
  const settings = (config.collections ?? []).find((one) => one.name === 'settings')?.files?.find((one) => one.file === 'settings.json');
  const group = settings?.fields?.find((one) => one.name === 'startPage');
  const among = group?.fields?.find((one) => one.name === 'page')?.collection;
  const folder = (config.collections ?? []).find((one) => one.name === among)?.folder;
  if (!folder) return null;
  const main = config.i18n.default_locale;
  return { folder, locales: [main, ...locales.filter((one) => one !== main)] };
}

// The languages, by tag, in which the post `id` has no source file, of `choice` (startPageChoice()),
// `exists(path)` telling whether the source holds a file at a path: none where it has one in each.
export async function lackingTranslations(id, choice, exists) {
  const held = await Promise.all(choice.locales.map((locale) => exists(`${choice.folder}/${locale}/${id}.md`)));
  return choice.locales.filter((_, index) => !held[index]);
}

// A language's name, by its tag among the site's `locales`, in the language of the tag `reader`:
// the name of its language subtag (`Swedish`), or of its whole tag where another of the site's
// languages shares the subtag (`British English`), as a language switcher names it.
export function languageNamed(tag, locales, reader) {
  const subtag = tag.split('-')[0];
  const code = locales.filter((one) => one.split('-')[0] === subtag).length > 1 ? tag : subtag;
  try {
    return new Intl.DisplayNames([reader], { type: 'language' }).of(code) ?? tag;
  } catch {
    return tag;
  }
}
