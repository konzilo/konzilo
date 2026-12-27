// A coming version's form (ADR 0098), as values, with no React: the other coming versions of a
// type as the source holds them, and the check at Save of a moment another coming version of the
// same post has.

import { DATE_BY_MOMENT, VERSION_MOMENT, VERSION_OF } from '../../format/coming-version.js';
import { momentOf } from '../../format/moment.js';
import { postHead, PUBLISHED, SCHEDULED, textOf } from '../../format/post-status.js';
import { triggersGiven } from '../../format/triggers.js';
import { frontMatterOf } from '../groups/source.js';
import { filesOf, inPane, paneLanguageOf } from '../publishing/status.js';

// What a coming version's source file says of when it goes out: { title, versionOf, status, moment,
// triggers }, `title` its own, null where it gives none, `versionOf` the ID of its post, `status` a
// draft's where it gives none the site knows, `moment` to the second in UTC, or null, and
// `triggers` its rows, or null where it has none.
export function versionHead(text) {
  const fields = frontMatterOf(text);
  const { title, status } = postHead(fields);
  return {
    title,
    versionOf: textOf(fields[VERSION_OF]),
    status,
    moment: momentOf(fields[VERSION_MOMENT] ?? ''),
    triggers: triggersGiven(fields.triggers) ? fields.triggers : null,
  };
}

/**
 * The coming versions in `folder` of the source, a type's, or a language's of them on a site in
 * several, as `reader` reads it (source.js, sourceReader()): each { id, ...versionHead() }, in the
 * order of their files' names, none where the source holds no such folder, and without a file that
 * went as it was read, or whose fields cannot be read, which the site refuses.
 */
export async function versionsIn(reader, folder) {
  const names = (await reader.names(folder) ?? []).filter((name) => !name.startsWith('.') && name.endsWith('.md')).sort();
  const read = await Promise.all(names.map(async (name) => {
    const text = await reader.text(`${folder}/${name}`);
    if (text === null) return null;
    try {
      return { id: name.slice(0, -'.md'.length), ...versionHead(text) };
    } catch {
      return null;
    }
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
 * Where a coming version's form dates its post after the moment the version goes out, which the
 * intake refuses at that moment, since the post would be published with a date ahead and leave
 * the site until then: { date, moment }, each to the second in UTC, `moment` the one it goes out
 * at, its own where it is scheduled for a moment alone and now where it is published; or null where
 * they agree, a date at the moment among them, and where the moment is not known at Save: a draft,
 * one that waits for triggers, one that dates its post by the moment it goes out, and one with no
 * date.
 * @param {object} values the form's values in one language
 * @param {string} now the moment of the Save, as an ISO 8601 text
 */
export function dateAfterOut(values, now) {
  if (values[DATE_BY_MOMENT] === true) return null;
  const date = momentOf(values.date ?? '');
  if (!date) return null;
  const moment = values.status === SCHEDULED && !triggersGiven(values.triggers) ? momentOf(values[VERSION_MOMENT] ?? '') : values.status === PUBLISHED ? momentOf(now) : null;
  return moment && Date.parse(date) > Date.parse(moment) ? { date, moment } : null;
}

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

// The language of a form's pane as a tag of the site's, by what Sveltia calls the pane, `pane`, as
// inPane() finds the pane's files (paneLanguageOf()): undefined until the pane is known, and null on
// a site in one language, whose one pane Sveltia gives a name of its own, and whose files are in no
// language's folder.
export const languageOfPane = (pane) => (pane === undefined ? undefined : paneLanguageOf(pane));
