// Publishing sets (ADR 0084): things set to be published with one another, which go out together,
// at the moment the last of them is due, or not at all, and are each free of the set once out.
//
// The sets an Editor makes are kept in one file of the core's own at the root of the source
// repository, so that a save of one post never writes another post's source file:
//
//   { "sets": [ { "members": [ { "post": "<ID>" }, { "post": "<ID>" } ] } ] }
//
// Each member is an object that names what it is by its one key, a post by its ID, which is every
// translation's, so that something other than a post could join a set later beside it without
// renaming anything. A coming version of a post is named as a post is, by its own ID (ADR 0098). A post's translations go out together too, unless an Editor uncouples them by
// `translationsTogether: false` in the post's source file, absent meaning coupled. The editor and
// the intake both read and write the file here.

export const PUBLISHING_SETS_FILE = 'publishing-sets.json';
export const TRANSLATIONS_TOGETHER = 'translationsTogether';
// The field of a post's form that picks the others it is published with, which its file never holds.
export const PUBLISHED_WITH = 'publishedWith';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const POST_ID = /^[A-Za-z0-9_-]+$/;

/**
 * The sets a file holds, as parsed: { sets }, each set the IDs of its posts, sorted, sets that
 * share a post joined into one and sets of fewer than two left out; or { problem }, `shape` for a
 * file of another shape. A member of another kind than a post is passed over, so that a later kind
 * reads as nothing here.
 */
export function readSets(value) {
  if (!isObject(value) || !Array.isArray(value.sets)) return { problem: 'shape' };
  const lists = [];
  for (const set of value.sets) {
    if (!isObject(set) || !Array.isArray(set.members)) return { problem: 'shape' };
    const ids = [];
    for (const member of set.members) {
      if (!isObject(member)) return { problem: 'shape' };
      if (!Object.hasOwn(member, 'post')) continue;
      if (typeof member.post !== 'string' || !POST_ID.test(member.post)) return { problem: 'shape' };
      ids.push(member.post);
    }
    lists.push(ids);
  }
  return { sets: joined(lists) };
}

/** Lists of IDs, those that share one joined, each sorted, without one alone. */
export function joined(lists) {
  const parent = new Map();
  const find = (id) => {
    while (parent.get(id) !== id) {
      parent.set(id, parent.get(parent.get(id)));
      id = parent.get(id);
    }
    return id;
  };
  for (const list of lists) {
    for (const id of list) if (!parent.has(id)) parent.set(id, id);
    for (const id of list.slice(1)) {
      const [a, b] = [find(list[0]), find(id)];
      if (a !== b) parent.set(b, a);
    }
  }
  const groups = new Map();
  for (const id of parent.keys()) {
    const root = find(id);
    if (!groups.has(root)) groups.set(root, new Set());
    groups.get(root).add(id);
  }
  return [...groups.values()].map((group) => [...group].sort()).filter((group) => group.length > 1).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** The other IDs in the set of the post `id`, sorted, an empty list where it is in none. */
export const othersOf = (sets, id) => (sets.find((set) => set.includes(id)) ?? []).filter((one) => one !== id);

/**
 * The sets after the post `id` has `added` put in its set, which joins their sets to it, and
 * `removed` taken out of it, and without `gone`, the IDs of posts that are no more: the lists of
 * IDs, as readSets() gives them.
 */
export function changedSets(sets, id, { added = [], removed = [], gone = [] }) {
  const out = new Set([...removed, ...gone]);
  const own = new Set([id, ...othersOf(sets, id), ...added.flatMap((one) => [one, ...othersOf(sets, one)])]);
  const kept = sets.filter((set) => !set.some((one) => own.has(one)));
  return joined([...kept.map((set) => set.filter((one) => !out.has(one))), [...own].filter((one) => !out.has(one) || one === id)]);
}

/** The file for `sets`, the lists of IDs, as the editor writes it. */
export function setsFile(sets) {
  return `${JSON.stringify({ sets: sets.map((set) => ({ members: set.map((post) => ({ post })) })) }, null, 2)}\n`;
}
