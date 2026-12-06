// What the editor's field of the type `post` offers and shows (ADR 0088), from the service's list of
// titles with every post in it (src/service/titles.js, `?posts=every`): the posts of the types the
// field chooses among, one by ID, since a field holds the same ID in each language; what words
// typed find, as an internal link's search finds titles (body/link-targets.js); and each chosen post,
// a deleted one as none. It holds no editor.

import { say } from '../interface-language.js';
import { matchingTitles } from '../body/link-targets.js';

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

// The posts of `among` (postsAmong()) whose title holds every word of `query`, or every post where
// nothing is typed, leaving out those `chosen`, by ID, at most `most`.
export function postsMatching(among, query, chosen, { most = 50 } = {}) {
  const offered = [...among.values()].filter((entry) => !chosen.includes(entry.id));
  if (query.trim() === '') return offered.slice(0, most);
  return matchingTitles(offered, query, { most });
}

// Whether a listed post is published, else what it is, in the interface language.
const stateOf = (entry) => {
  if (entry.published) return say('body.linkPublished');
  if (entry.status === 'draft') return say('body.linkDraft');
  if (entry.status === 'scheduled') return say('body.linkScheduled');
  return say('body.linkNotPublished');
};

// What a listed post is: its type, by its label of `labels`, its language where it is another than
// `language`, the pane's, and its state.
export function aboutPost(entry, labels, language = null) {
  const other = entry.language !== undefined && entry.language !== null && entry.language !== language ? entry.language : null;
  return [labels[entry.type] ?? entry.type, other, stateOf(entry)].filter(Boolean).join(' · ');
}

// Each chosen post, by its ID in `ids`, in their order: { id, entry }, its entry of `among`, null for
// one that is not listed, as a deleted post is not, and undefined while no list has come.
export function choicesShown(ids, among) {
  return ids.map((id) => ({ id, entry: among === null ? undefined : among.get(id) ?? null }));
}
