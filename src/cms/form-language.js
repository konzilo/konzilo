// The language a source file or a form's pane is in, on a site in several languages, where each
// language has its folder of files and Sveltia shows each language's form in a pane of its own.

// A file's language, by its folder: the tag of the folder it is in, `articles/sv-SE/<id>.md`, or
// null for a file of a site in one language, which has none.
export const languageOf = ({ file }) => (file.split('/').length > 2 ? file.split('/').at(-2) : null);

// The language of the source file at `path`, as Sveltia gives an entry's path at Save, by its
// folder (languageOf()), or null where it gives none.
export const languageOfPath = (path) => (typeof path === 'string' ? languageOf({ file: path }) : null);

// Whether a field, or a group of the core's, is written in each language, by its own `i18n` as
// Sveltia reads it: `true`, or `translate`, which Sveltia reads alike; not one the same in each,
// `duplicate`, nor one with none.
export const writtenInEach = (i18n) => i18n === true || i18n === 'translate';

// The language of the data Sveltia hands as an entry's own at Save, on a site in several, `i18n`
// its languages as the editor's configuration has them: its file's, which is the main language's
// unless it has no file; null on a site in one, `i18n` null, and for an entry of a collection held
// in no language, such as the image library's, which has no other language's data either.
export function ownLanguage(entry, i18n) {
  if (!i18n) return null;
  const tag = languageOf({ file: entry.get('path') ?? '' });
  if (i18n.locales.includes(tag)) return tag;
  return entry.get('i18n')?.size > 0 ? i18n.default_locale : null;
}

// The language of the pane `element` is drawn in, by the tag Sveltia gives the pane, or null where
// it is drawn in none.
export const paneLocaleOf = (element) => element?.closest('[data-locale]')?.dataset.locale ?? null;

// Whether a click in the preview of `locale`, the language it shows, is for the field drawn at
// `element`: only where the field's pane is in that language. Null, the preview of a site in one
// language, is for every field.
export const forPaneOf = (element, locale) => locale === null || locale === undefined || paneLocaleOf(element) === locale;

// The language of the pane a field is drawn in, by the tag Sveltia gives the pane, as `[ref,
// locale]`: the ref goes on the field's outermost element, and the locale is undefined until the
// field is drawn, then the pane's tag, or null where the pane has no language.
export function usePaneLocale(React) {
  const host = React.useRef(null);
  const [locale, setLocale] = React.useState(undefined);
  React.useEffect(() => {
    setLocale(paneLocaleOf(host.current));
  });
  return [host, locale];
}
