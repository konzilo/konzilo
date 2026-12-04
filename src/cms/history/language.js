// The language a form's History follows (ADR 0074): every form has its revisions, a translation's as
// a post of its own. On a site in several languages Sveltia holds a post's languages in one draft and
// shows them in two panes, each a language's form or the preview of the form beside it, and the
// History, which stands beside the panes, follows the language of the pane nearest it: the second,
// where it holds a form, else the first. Sveltia keeps the main language in the first pane, so two
// forms side by side give the translation's History, and the swap button or the preview the other's.
// The panel lists and compares that language's file, and restores into that language alone. A site in
// one language holds one, `_default`, and its History lists, compares and restores that one file.

// The one language of a site in one language, as Sveltia names it.
export const ONE_LANGUAGE = '_default';

const edits = (pane) => pane?.mode === 'edit';

/**
 * @param {object} form
 * @param {Array<{ mode: string, locale: string } | null>} [form.panes] Sveltia's two panes, first and
 *   second, each a language's form (`edit`) or a preview, or none
 * @param {Record<string, object>} [form.values] the form's values by language, as the draft holds them
 * @returns {string} the language the History follows: the second pane's form, else the first's, else
 *   the language a pane shows, of those the form holds; else the first the form holds
 */
export function paneLanguage({ panes = [], values = {} }) {
  const [first, second] = panes;
  const held = Object.keys(values);
  const holds = (pane) => typeof pane?.locale === 'string' && (held.length === 0 || held.includes(pane.locale));
  const pane = [second, first].find((one) => edits(one) && holds(one)) ?? [first, second].find(holds);
  return pane?.locale ?? held[0] ?? ONE_LANGUAGE;
}

/**
 * @param {{ locales?: Record<string, { path?: string }> } | null | undefined} entry the entry the form
 *   was opened from, as Sveltia holds it
 * @param {string} locale a language of the form
 * @returns {string | null} the path of the form's file in that language, or null where the language
 *   has no file yet
 */
export function fileIn(entry, locale) {
  const path = entry?.locales?.[locale]?.path;
  return typeof path === 'string' && path !== '' ? path : null;
}

// A map by language narrowed to one, where it holds that one; else, as a slug every language shares
// is held, as it is.
const narrowed = (map, locale) => (map && typeof map === 'object' && Object.hasOwn(map, locale) ? { [locale]: map[locale] } : map);

/**
 * A draft as Sveltia's check of unsaved changes reads it, narrowed to one language: its values, which
 * languages it has on and its slugs in that language alone, so that another language's unsaved
 * changes do not count. The draft itself is left as it is.
 * @param {object} draft Sveltia's draft of a form
 * @param {string} locale the language
 * @returns {object} the draft narrowed, or, on a site in one language, the draft itself
 */
export function draftIn(draft, locale) {
  if (locale === ONE_LANGUAGE) return draft;
  return {
    ...draft,
    originalValues: narrowed(draft.originalValues, locale),
    currentValues: narrowed(draft.currentValues, locale),
    originalLocales: narrowed(draft.originalLocales, locale),
    currentLocales: narrowed(draft.currentLocales, locale),
    originalSlugs: narrowed(draft.originalSlugs, locale),
    currentSlugs: narrowed(draft.currentSlugs, locale),
  };
}
