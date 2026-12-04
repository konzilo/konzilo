// The check at Save that a group's required fields are filled in, in every language, where the
// group's own check did not run because the form never showed the group (ADR 0071). On a site in
// several languages each language's refusal is named by it, the main language's too, as the
// editor's switcher names it, so that an editor with two forms side by side knows which to change.

import { ownLanguage, writtenInEach } from '../form-language.js';
import { plain } from '../plain.js';
import { aboutLanguage } from '../refusals.js';
import { say } from '../interface-language.js';
import { missing } from './menu.js';

/**
 * The refusal of `entry`, as Sveltia hands one to `preSave`, for the required fields its groups of
 * the core's, `coreGroups`, leave empty, a line to a language, or null where none is. `i18n`: the
 * site's languages, as the editor's configuration has them, null on a site in one. A group alike in
 * every language is checked in the entry's own data alone (ownLanguage()).
 */
export function emptyAtSave(entry, coreGroups, i18n) {
  const places = [
    { language: ownLanguage(entry, i18n), place: ['data'], own: true },
    ...[...(entry.get('i18n')?.keys() ?? [])].map((language) => ({ language, place: ['i18n', language, 'data'], own: false })),
  ];
  const lines = places.map(({ language, place, own }) => {
    const empty = coreGroups
      .filter((group) => own || writtenInEach(group.i18n))
      .flatMap((group) => {
        const held = plain(entry.getIn([...place, group.name]));
        return group.field ? missing([group.field], { [group.field.name]: held }) : missing(group.fields, held);
      });
    return empty.length === 0 ? null : aboutLanguage(language, [...new Set(empty.map((one) => say('groups.required', { field: one.label })))].join(' '));
  }).filter(Boolean);
  return lines.length === 0 ? null : lines.join('\n');
}
