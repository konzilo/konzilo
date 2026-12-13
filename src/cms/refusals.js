// A refusal or a warning as the editor shows it, in its interface language (ADR 0066): by
// the name and values it carries, from the field's early check, the preview or the publish
// status alike (refusals.js). A build's record may come from another version of the core,
// whose names these catalogues lack; such a reason is shown in the British English it carries.

import { messageIn, partsIn, placeIn, reasonIn, wordsIn } from '../refusals.js';
import { interfaceLanguage, languageName, say } from './interface-language.js';

const known = (show, about) => {
  try {
    return show();
  } catch {
    return about?.reason ?? about?.message ?? '';
  }
};

// A reason in the interface language: by its name, else in the words it came in.
export const wordsShown = (words) => known(() => wordsIn(interfaceLanguage(), words), words);

// A moment as a value of a reason's words, which shows it in the reader's own form and time zone.
export const momentValue = (at) => ({ moment: new Date(at).toISOString() });

// A refusal's or a warning's reason alone in the interface language: by its name and values,
// else in the words it came in, as a site's own reason does.
export const reasonShown = (refusal) => known(() => reasonIn(interfaceLanguage(), refusal), refusal);

// A refusal or a warning of a post, which the post's form or row already names: where in
// the post, and why, `block 2.1 (list): …`. The line of its source file says nothing to
// an editor, who never sees it.
export function refusalShown(refusal) {
  const reason = reasonShown(refusal);
  const place = placeIn(interfaceLanguage(), { ...refusal, line: undefined });
  return place ? `${place}: ${reason}` : reason;
}

// A refusal told in three parts in the interface language, { short, what, how }: a short name of
// a few words, what is wrong, and what to do, as the catalogues tell a refusal of the body check
// (partsIn()). `about` is a refusal as the intake and the preview give it, or a reason as the
// early check gives it, by its name and values or in a site's own words. One the catalogues tell
// in no parts, a reason in a site's own words, a refusal that stands on no block and one by a name
// these catalogues lack, is told by its one sentence as what is wrong, with no short name and
// nothing of its own to do, each null.
export function partsShown(about) {
  const parts = known(() => partsIn(interfaceLanguage(), about), null);
  if (parts) return parts;
  return { short: null, what: typeof about === 'string' ? about : known(() => reasonIn(interfaceLanguage(), about), about), how: null };
}

// A refusal or a warning of a file, which nothing else names: the file too.
export const fileRefusalShown = (refusal) => known(() => messageIn(interfaceLanguage(), { ...refusal, line: undefined }), { reason: refusal?.message ?? refusal?.reason });

// A refusal at Save about one language of a post, on a site in several, named by it first as the
// editor's switcher names it, `Swedish (Sweden): …`, the main language's too, so that an editor with
// two forms side by side knows which to change; as it is where `language` is null, on a site in one.
export const aboutLanguage = (language, words) => (language ? `${languageName(language, { alone: true })}: ${words}` : words);

// A refusal at Save, from a check before Sveltia saves, a `preSave` handler: thrown, so that the
// save stops, and shown in Sveltia's dialog under the editor's own words, since nothing failed.
// The patched dialog asks for those words by the reason it shows, and tells a refusal from a
// failure by it, so only the latest reason thrown here has them (patches.json).
// `above`: those words, the body's by default, since most refusals at Save are its.
let refusedAtSave = null;
let wordsOfRefusal = null;
const wordsAbove = (shown) => (refusedAtSave !== null && shown === refusedAtSave ? wordsOfRefusal : undefined);

export function refuseAtSave(reason, above = say('body.refused')) {
  refusedAtSave = reason;
  wordsOfRefusal = above;
  globalThis.__KONZILO_REFUSAL_WORDS__ = wordsAbove;
  throw new Error(reason);
}
