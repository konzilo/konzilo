// The field of the type `post` (ADR 0088): the posts a post chooses, as chips, in the order the
// editor gives them, which is the order saved and published, a field of chips (chips/field.js). A
// box finds the posts of the types the field chooses among whose titles hold what is typed, and
// opens to list them all, each by its title, its type and its state, as an internal link's search
// lists them (choices.js). A field of one post at most holds one chip, which a choice replaces. A
// chosen post since deleted shows as such, so that the editor removes it or has it restored.
//
// Its value is the posts' IDs, a list, or the one ID where the field takes one post at most. `titles`
// reads the list of titles with every post in it (body/titles.js), or is null where there is none to
// ask, and then the field shows the IDs.

import { mountChips } from '../chips/field.js';
import { say } from '../interface-language.js';
import { plain } from '../plain.js';
import { aboutPost, choicesShown, postsAmong, postsMatching } from './choices.js';

// The field's own words in the catalogues (chips/field.js).
const WORDS = { inOrder: 'posts.inOrder', moveHint: 'posts.moveHint', moved: 'posts.moved', remove: 'posts.remove', removed: 'posts.removed', added: 'posts.added', search: 'posts.search', showAll: 'posts.showAll' };

const idsIn = (given) => {
  const held = plain(given);
  const list = Array.isArray(held) ? held : held !== undefined && held !== null && held !== '' ? [held] : [];
  return [...new Set(list.filter((one) => (typeof one === 'string' && one !== '') || typeof one === 'number').map(String))];
};

// `types`: those the field chooses among, each { name, label }; `single`: whether it takes one post
// at most; `max`: the most it takes, or undefined; `language`: the pane's tag on a site in several,
// else null; `readOnly`: whether the form may not be changed (ADR 0073).
export function mountPostsField(host, { value, changed, titles, label, types, single = false, max, language = null, readOnly = false, forID = '' }) {
  const names = types.map(({ name }) => name);
  const labels = Object.fromEntries(types.map(({ name, label: shown }) => [name, shown]));
  let among = null;
  let readable = titles !== null;

  const field = mountChips(host, {
    value: idsIn(value),
    changed: (ids) => changed(single ? ids[0] ?? '' : ids),
    label,
    forID,
    kind: 'posts',
    words: WORDS,
    single,
    max,
    readOnly,
    nameOf: (id) => among?.get(id)?.title ?? null,
    chipOf: (id) => {
      const [{ entry }] = choicesShown([id], among);
      if (entry === null) return { name: say('posts.gone', { id }), missing: true, title: say('posts.goneHint') };
      if (entry === undefined) return { name: id };
      const about = aboutPost(entry, labels, language);
      return { name: entry.title, title: about, about };
    },
    offered: (typed, chosen) => (among === null ? [] : postsMatching(among, typed, chosen).map((entry) => ({ id: entry.id, name: entry.title, about: aboutPost(entry, labels, language) }))),
    emptyWords: (typed) => (among === null ? say(readable ? 'posts.loading' : 'posts.unread') : among.size === 0 ? say('posts.noPosts') : typed === '' ? say('posts.allChosen') : say('posts.none')),
  });

  const ready = (titles === null ? Promise.resolve(null) : titles.read())
    .then((listed) => {
      among = listed === null ? null : postsAmong(listed, names, language);
    })
    .catch(() => {
      readable = false;
      field.warn(say('posts.unread'));
    })
    .then(() => field.redraw());

  return {
    ready,
    setValue: (next) => field.setValue(idsIn(next)),
    destroy: () => field.destroy(),
  };
}
