// What a site's templates are given of a post's field of the type `post` (ADR 0088), reached as
// `@kntnt/konzilo/astro/chosen-posts`. The field itself, `entry.data.<field>`, holds each chosen
// post's title, its address, `url`, where its type has one, and its content file, `file`, one where
// the field takes one at most, else a list, in the post's language, as the intake wrote them, so a
// link needs nothing more. chosenPosts() gives the chosen posts' entries, so that a template shows
// what it needs of each, such as a speaker's name, picture and role, without reading the site
// description:
//
//   import { chosenPosts } from '@kntnt/konzilo/astro/chosen-posts';
//   const industry = entry.data.industry;
//   {industry && <a href={industry.url}>{industry.title}</a>}
//   const speakers = await chosenPosts(entry, 'speakers');
//   <ul>{speakers.map(({ entry: speaker }) => <li>{speaker.data.title}</li>)}</ul>

import { POST } from '../format/field-kinds.js';
import { isStartEntryId, startEntryId, startFile, startFileAt } from '../format/start-page.js';
import { describedSite, entryAddress, siteLanguages } from './languages.js';

// The tags of the site's languages on a site in several, else null.
const tagsOf = (languages) => (languages.length > 1 ? languages.map((language) => language.tag) : null);

// The entry a content file is, by its path in the content folder, among the types of `site` (as
// checked): { type, collection, id }, as Astro's getEntry() takes the last two, or null for a path
// that is no post's file. The start page an Admin chose is at the content folder's root, or in the
// folder `start` on a site in several languages (start-page.js).
export function entryOfFile(file, site = describedSite()) {
  if (typeof file !== 'string') return null;
  const start = startFileAt(file, site);
  if (start) return { type: start.type, collection: start.type.collection, id: startEntryId(start.tag) };
  const type = Object.values(site.types).find((one) => file.startsWith(`${one.collection}/`) && file.endsWith('.md'));
  return type ? { type, collection: type.collection, id: file.slice(type.collection.length + 1, -'.md'.length) } : null;
}

// The content file of the entry `id` of a type's collection, `type` the type as the site description
// declares it, by its `name` and `collection`: what a field of the type `post` names it by.
export function fileOfEntry(type, id, languages = siteLanguages()) {
  if (!isStartEntryId(id)) return `${type.collection}/${id}.md`;
  return startFile(type, tagsOf(languages) === null ? null : id.slice(0, -1));
}

// The posts the field `field` of the post `entry` chooses, an entry of a type's collection as Astro
// hands a template one: each { entry, url }, its entry, in the post's language, as the field holds
// it, and its address below the site's base, or null for a type without one, in the order chosen.
// None where the field chooses none, or the post's type has no such field. `getEntry`: Astro's own
// from astro:content, by default.
export async function chosenPosts(entry, field, { site = describedSite(), getEntry } = {}) {
  const type = Object.values(site.types).find((declared) => declared?.collection === entry?.collection);
  if (!type?.fields.some((one) => one.name === field && one.kind === POST)) return [];
  const read = getEntry ?? (await import('astro:content')).getEntry;
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/$/, '');
  const chosen = [];
  for (const { file } of [entry.data[field] ?? []].flat()) {
    const place = entryOfFile(file, site);
    const found = place ? await read(place.collection, place.id) : undefined;
    if (!found) continue;
    const address = entryAddress(place.type, found, site.languages);
    chosen.push({ entry: found, url: address === null ? null : `${base}${address}` });
  }
  return chosen;
}
