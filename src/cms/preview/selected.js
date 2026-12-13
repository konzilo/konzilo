// Which block is selected in a field, for the preview's pane, which tells the page of it, so that
// the page draws the line round a refused block whole while the selected block is that block or
// stands in it (ADR 0032). A field tells it whenever it changes, and that none is selected when it
// goes; the pane hears it as it is told, and a pane that comes after the field finds it here.

import { SELECTED_EVENT } from './paths.js';

// The block selected in each language's field, by the language of its pane, and the one last told
// of, whatever its field's language.
const held = new Map();
let last = null;

// `path`: the selected block's path as the page marks it, `1.0`, or null where none is selected.
// `locale`: the language of the field's pane, or null where it has none.
export function tellSelected(path, locale = null) {
  held.set(locale, path);
  last = path;
  globalThis.dispatchEvent(new CustomEvent(SELECTED_EVENT, { detail: { path, locale } }));
}

// The block selected in the field of the language `locale`, or null; with no language, as a pane
// of a site in one language has none, the block last told of.
export const selectedIn = (locale) => (locale === null || locale === undefined ? last : held.get(locale) ?? null);
