// What the editor's field of the type `post` offers and shows (ADR 0088), from the service's list of
// titles with every post in it (src/service/titles.js, `?posts=every`): the posts of the types the
// field chooses among, one by ID, since a field holds the same ID in each language; what words
// typed find, as an internal link's search finds titles (body/link-targets.js), by a post's name
// in breadcrumbs as well; how each is named, by that name; and each chosen post, a deleted one as
// none. It holds no editor.

import { matchingTitles, stateOf } from '../body/link-targets.js';

// The posts of `titles` of the types named `types`, by ID, each in the order of the list: its entry
// in the language `language`, the pane's tag on a site in several, where it has one, else the first
// listed.
export function postsAmong(titles, types, language = null) {
  const among = new Map();
  for (const entry of titles ?? []) {
    if (entry.type === undefined || !types.includes(entry.type)) continue;
    const held = among.get(entry.id);
    if (!held || (language !== null && held.language !== language && entry.language === language)) among.set(entry.id, entry);
  }
  return among;
}

// The name a listed post is shown by: its name in breadcrumbs, as the service gives it with every
// post (src/service/titles.js), the name the site's breadcrumbs show it by, else its title.
export const postName = (entry) => entry.breadcrumb ?? entry.title;

// The posts of `among` (postsAmong()) whose name in breadcrumbs or title holds each word of
// `query`, or every post where nothing is typed, leaving out those `chosen`, by ID, at most `most`.
export function postsMatching(among, query, chosen, { most = 50 } = {}) {
  const offered = [...among.values()].filter((entry) => !chosen.includes(entry.id));
  if (query.trim() === '') return offered.slice(0, most);
  return matchingTitles(offered, query, { most, textsOf: (entry) => [postName(entry), entry.title] });
}

// What a listed post is: its type, by its label of `labels`, its language where it is another than
// `language`, the pane's, and its state.
export function aboutPost(entry, labels, language = null) {
  const other = entry.language !== undefined && entry.language !== null && entry.language !== language ? entry.language : null;
  return [labels[entry.type] ?? entry.type, other, stateOf(entry)].filter(Boolean).join(' · ');
}

// The name of the post `id` of `among` (postsAmong()), by postName(), or null for one not listed or
// while no list has come, `among` null.
export function nameAmong(among, id) {
  const entry = among?.get(id);
  return entry ? postName(entry) : null;
}

// A post's name by its ID (nameAmong()), of the posts of `titles` of the types named `types`, in the
// language `language` where it has one (postsAmong()); by which a post list's sentence names the
// post a condition chooses (body/post-list.js).
export function postNames(titles, types, language = null) {
  const among = postsAmong(titles, types, language);
  return (id) => nameAmong(among, id);
}

// How a listed post is shown: { name, about, detail }, `name` its name (postName()), `about` what it
// is (aboutPost()), and `detail` that with its title before it where the title is another than its
// name, so that two posts of one name can be told apart.
export function postShown(entry, labels, language = null) {
  const name = postName(entry);
  const about = aboutPost(entry, labels, language);
  return { name, about, detail: entry.title === name ? about : [entry.title, about].filter(Boolean).join(' · ') };
}

// Each chosen post, by its ID in `ids`, in their order: { id, entry }, its entry of `among`, null for
// one that is not listed, as a deleted post is not, and undefined while no list has come.
export function choicesShown(ids, among) {
  return ids.map((id) => ({ id, entry: among === null ? undefined : among.get(id) ?? null }));
}
