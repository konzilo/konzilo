// A post's translations and the fields of the site's own (ADR 0042): a field held the same in
// every language is read from the main language's file, and one written per language from each
// translation's own. A translation's file that lacks a field held the same in each, as every file
// written before the field was is, takes the main language's value with nothing to say, and the
// editor writes it into every file at the post's next save; one that holds another value takes
// the main language's too, and is warned of. A translation that lacks a required value of a field
// written per language, as a file saved while the field was held the same in each does, takes the
// main language's value until it is saved with its own, and is warned of, where it would otherwise
// be refused. A post with no file in the main language keeps its own values.
//
// A post written from its coming version (ADR 0098) is aligned as it is then written: the main
// language's values are those of what the post is written from in the main language, its coming
// version there once that has gone out and its own file until then, and a translation written from
// a coming version holds that version's file's own values where a post holds its own file's. A
// coming version that waits, or is a draft, gives no other file anything. So the site reads the
// same once a coming version is in its post's own file.

import { isUnset, sameValue } from '../format/alike.js';
import { isOwnField } from '../format/field-kinds.js';
import { translationSetOf } from './publishing-sets.js';
import { say } from './words.js';

// Gives each translation in a language other than the main one its values of the fields of the
// site's own, as its `fields`, and the warnings they give as its `alikeWarnings`, each { field,
// reason }, which its content file's warnings take.
export function alignTranslations(run) {
  if (!run.several) return;
  alignAmong(run.source.posts);
}

/**
 * Aligns again the translations of each post that a coming version has replaced in some language,
 * once the coming versions that are on have replaced their posts, each as it is now written.
 */
export function alignReplaced(run) {
  if (!run.several) return;
  const replaced = new Set(run.source.posts.filter((post) => post.version).map(setOf));
  if (replaced.size > 0) alignAmong(run.source.posts.filter((post) => replaced.has(setOf(post))));
}

const setOf = translationSetOf;

// Aligns the translations of each set. What a translation's file holds itself stays as its
// `given`, which a later alignment reads; a post written from its coming version holds the
// version's.
function alignAmong(posts) {
  const mains = new Map();
  for (const post of posts) {
    if (post.language?.main && !post.gone && !post.unreadable && !mains.has(setOf(post))) mains.set(setOf(post), post);
  }
  for (const post of posts) {
    if (post.gone || post.unreadable || !post.language || post.language.main) continue;
    const main = mains.get(setOf(post));
    if (!main || main.type.name !== post.type.name) continue;
    const given = post.version ? post.fields : post.given ?? post.fields;
    const fields = { ...given };
    const warnings = [];
    for (const field of post.type.fields.filter(isOwnField)) {
      const own = given[field.name];
      const first = main.fields[field.name];
      if (!field.translated) {
        if (!isUnset(own) && !sameValue(field.type, first, own)) warnings.push({ field: field.name, reason: say('warning.alike-differs', { language: { language: main.language.tag } }) });
        if (isUnset(first)) delete fields[field.name];
        else fields[field.name] = first;
      } else if (field.required && isUnset(own) && !isUnset(first)) {
        fields[field.name] = first;
        warnings.push({ field: field.name, reason: say('warning.translation-lacks', { language: { language: main.language.tag } }) });
      }
    }
    if (!post.version) post.given = given;
    post.fields = fields;
    post.alikeWarnings = warnings;
  }
}
