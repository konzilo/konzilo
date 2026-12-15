// A coming version's form (ADR 0098), as values, with no React: the other coming versions of a
// type as the source holds them, and the check at Save of a moment another coming version of the
// same post has.

import { VERSION_MOMENT, VERSION_OF } from '../../format/coming-version.js';
import { momentOf } from '../../format/moment.js';
import { DRAFT, POST_STATUSES, SCHEDULED } from '../../format/post-status.js';
import { triggersGiven } from '../../format/triggers.js';
import { frontMatterOf } from '../groups/source.js';
import { filesOf, inPane } from '../publishing/status.js';

// A text a file gives, of digits alone a number to YAML and still the text; or null.
const textOf = (value) => (typeof value === 'number' ? String(value) : typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

// What a coming version's source file says of when it goes out: { title, versionOf, status, moment,
// triggers }, `title` its own, null where it gives none, `versionOf` the ID of its post, `status` a
// draft's where it gives none the site knows, `moment` to the second in UTC, or null, and
// `triggers` its rows, or null where it has none.
export function versionHead(text) {
  const fields = frontMatterOf(text);
  return {
    title: textOf(fields.title),
    versionOf: textOf(fields[VERSION_OF]),
    status: POST_STATUSES.includes(fields.status) ? fields.status : DRAFT,
    moment: momentOf(fields[VERSION_MOMENT] ?? ''),
    triggers: triggersGiven(fields.triggers) ? fields.triggers : null,
  };
}

/**
 * The coming versions in `folder` of the source, a type's, or a language's of them on a site in
 * several, as `reader` reads it (source.js, sourceReader()): each { id, ...versionHead() }, in the
 * order of their files' names, none where the source holds no such folder, and without a file that
 * went as it was read.
 */
export async function versionsIn(reader, folder) {
  const names = (await reader.names(folder) ?? []).filter((name) => !name.startsWith('.') && name.endsWith('.md')).sort();
  const read = await Promise.all(names.map(async (name) => {
    const text = await reader.text(`${folder}/${name}`);
    return text === null ? null : { id: name.slice(0, -'.md'.length), ...versionHead(text) };
  }));
  return read.filter(Boolean);
}

/**
 * The coming version among `others`, as versionsIn() gives them, that is scheduled for the moment
 * the form's is, of the same post: one scheduled for a moment alone, since what triggers wait for
 * is no moment known ahead. Null where there is none, and where the form's has no moment.
 * @param {object[]} others
 * @param {{ id: string | null, versionOf: string, moment: string }} form the form's own ID, null
 *   before its first save, the ID of its post, and its moment
 */
export function otherAtMoment(others, { id, versionOf, moment }) {
  const at = momentOf(moment ?? '');
  if (!at || !versionOf) return null;
  return others.find((other) => other.id !== id && other.versionOf === versionOf && other.status === SCHEDULED && other.triggers === null && other.moment === at) ?? null;
}

// A post's publish status that says that nothing of it is on the site: it is a draft, it waits,
// or its publishing set holds it back. A coming version of it goes out only once it is published.
const UNPUBLISHED = new Set(['draft', 'scheduled', 'held-back']);

/**
 * The post a coming version is of, as the publish status says of it, `status` what the service
 * answers: { title, date, unpublished }, its title, its ID where the last build read none, the date
 * its content file holds, to the second in UTC, null where that build wrote none, and whether
 * nothing of it is published; or null where the source holds no file of the post.
 * @param {object} status
 * @param {{ collection: string, id: string, language: string | null }} post the collection of its
 *   type, its ID, and on a site in several languages the tag of the language its file is in
 */
export function postKnown(status, { collection, id, language }) {
  const [file] = inPane(filesOf(status?.posts ?? [], collection, id), language);
  return file ? { title: file.title ?? id, date: momentOf(file.date ?? ''), unpublished: UNPUBLISHED.has(file.status) } : null;
}

// The language of a form's pane as a tag of the site's, by what Sveltia calls the pane, `pane`, and
// the site's languages, `languages`, none on a site in one: undefined until the pane is known, and
// null on a site in one language, whose one pane Sveltia gives a name of its own, and whose files
// are in no language's folder.
export const languageOfPane = (pane, languages) => (pane === undefined ? undefined : languages.includes(pane) ? pane : null);
