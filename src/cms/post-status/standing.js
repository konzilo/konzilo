// Whether the post of the form that is open stands published there (ADR 0098), for a check at
// Save, which is handed the entry and nothing of its form: the status field tells of the form it
// draws, and of each language of a post that went out at its moment, whose file still says
// scheduled. It holds no React.

import { PUBLISHED } from '../../format/post-status.js';
import { GROUP_PREFIX } from '../groups/widget.js';
import { ONE_LANGUAGE } from '../history/language.js';
import { savedStatus } from './model.js';

// The key path of a post's status in its form.
export const STATUS_PATH = `${GROUP_PREFIX}status.status`;

// What Sveltia hands the core, once it has loaded: its own ways with a form's values and its
// entries, and with the form an element is drawn in (patches.json).
export const sveltia = () => globalThis.konziloSveltia ?? null;
export const forms = () => globalThis.konziloForms ?? null;

// What a draft of Sveltia's holds, as plain data of the core's own, which a later change of the
// draft does not reach.
export const copied = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

// Where Sveltia keeps the draft of the post's form the status field last drew, and none once a
// form of another kind is drawn.
let shown = null;
export function markFormShown(store) {
  shown = store ?? null;
}

// Marks a language of `draft`, by Sveltia's name for it, as one whose post went out at its
// moment, so that its form holds the status published while its file says scheduled.
export function markWentOut(draft, locale) {
  draft.konziloWentOut = { ...draft.konziloWentOut, [locale]: true };
}
export const wentOut = (draft, locale) => draft?.konziloWentOut?.[locale] === true;

/**
 * Whether the post of the open form stands published in `language`, the tag of a language of the
 * site, null on a site in one: its file says so, or it went out at its moment. False where no
 * post's form is open.
 */
export function publishedInForm(language) {
  const draft = shown?.current ?? null;
  if (!draft) return false;
  const locale = language ?? ONE_LANGUAGE;
  return savedStatus({ draft, entries: sveltia()?.entries() ?? [], locale, path: STATUS_PATH }) === PUBLISHED || wentOut(draft, locale);
}
