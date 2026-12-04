// The start page an Admin chooses: the post named in the core's settings group `startPage`
// (settings-groups.json), which the site shows at its start page's address in place of the start
// page of its own design, and at no other address. The intake writes the post's file as its type
// writes it, its derived fields among them, with its own `slug` and its parent's path, `parent`,
// which the file's name does not hold, named by the post's type: on a site in one language at the
// content folder's root, `start.<type>.md`, at `/`; on a site in several, the chosen post's
// translation in each language, `start/<tag>.<type>.md`, at that language's prefix (ADR 0042).
// The site reads each as a post of that type, and the intake leaves the choice out of the
// settings file. Its address is the start page's, and a link, a menu entry or a rule that leads
// to it by its ID leads there; its address before is one of its old addresses. A site whose Admin
// chooses none, or a language whose translation of the chosen post cannot serve, shows the site's
// own start page.

import { existsSync } from 'node:fs';
import { join } from 'node:path';

// The group's name, in the source's settings file and on the Site settings page.
export const START_PAGE = 'startPage';

// The folder of the start pages' files on a site in several languages.
export const START_FOLDER = 'start';

// The start page's content file, for a post of the type `type`, as the site description
// declares it, by its name: in the language of the tag `tag` on a site in several languages, or
// on a site in one language, where `tag` is null.
export function startFile(type, tag = null) {
  return tag === null ? `start.${type.name}.md` : `${START_FOLDER}/${tag}.${type.name}.md`;
}

// The glob of the start page's content files, for a post of the type `type`, by its name: its one
// file on a site in one language, where `tags` is null, and on a site in several each language's
// in the folder `start`, `start/{en-GB,sv-SE}.<type>.md`, by the languages' tags `tags`.
export function startPattern(type, tags = null) {
  if (tags === null) return startFile(type);
  return `${START_FOLDER}/${tags.length === 1 ? tags[0] : `{${tags.join(',')}}`}.${type.name}.md`;
}

// The tags of the languages of the site description `site` (as checked) on a site in several, or
// [null] on a site in one language, whose start page's file names none.
const tagsOf = (site) => ((site.languages ?? []).length > 1 ? site.languages.map((language) => language.tag) : [null]);

// The start page's content files in the content folder at `content`, each { type, file, tag },
// the type of the site description `site` (as checked) it is a post of, its file's name and the
// tag of its language on a site in several, else null: the ones the intake writes where an Admin
// chose a start page that can serve.
export function startPageFiles(content, site) {
  return Object.values(site.types).flatMap((type) => tagsOf(site).flatMap((tag) => (existsSync(join(content, startFile(type, tag))) ? [{ type, file: startFile(type, tag), tag }] : [])));
}

// The type of the site description `site` (as checked) whose start page's file is at `path` in
// the content folder, and its language's tag, { type, tag }, or null for any other path.
export function startFileAt(path, site) {
  for (const type of Object.values(site.types)) for (const tag of tagsOf(site)) if (startFile(type, tag) === path) return { type, tag };
  return null;
}

// The ID the site's collection of the post's type gives the start page's entry, which no
// post's slug or path can be, since every one of those has a segment before its slashes: `/` on a
// site in one language, and the language's folder and a slash, `<tag>/`, on a site in several,
// whose post entries are `<tag>/<slug>`.
export const START_ENTRY = '/';

// The start page's entry's ID, in the language of the tag `tag`, null on a site in one language.
export function startEntryId(tag = null) {
  return tag === null ? START_ENTRY : `${tag}/`;
}

// Whether an entry's ID is a start page's (startEntryId()).
export function isStartEntryId(id) {
  return typeof id === 'string' && id.endsWith('/');
}

// The start page's address, on a site in one language.
const START_ADDRESS = '/';

// The address of a language's start page, a path from the site's root, `language` one of the
// site's `languages`, as the site description gives them: its prefix on a site in several
// languages, `/sv/`, and the root on any other.
export function startAddressIn(language, languages) {
  return languages.length > 1 && language ? `/${language.prefix}/` : START_ADDRESS;
}
