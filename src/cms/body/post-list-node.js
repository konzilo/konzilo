// A post list in the field (ADR 0039): a block that holds the directive as its source wrote it,
// so that opening a value changes no byte, and shows it as the sentence of what it lists. A click
// on the sentence, or Enter with the list chosen, opens its dialog again; what the dialog changes
// is one edit, which writes the list in the format's order (post-list.js).

import { keymap } from '@milkdown/kit/prose/keymap';
import { NodeSelection } from '@milkdown/kit/prose/state';
import { $command, $prose, $view } from '@milkdown/kit/utils';

import { say } from '../interface-language.js';
import { made } from './dialog.js';
import { answered, directiveNode, putAtCursor } from './nodes.js';
import { editPostList } from './post-list-edit.js';
import { postsAmong } from '../posts/choices.js';
import { listLine, listSentence, listSettings, withoutGone } from './post-list.js';

export const POST_LIST = 'konzilo_post_list';
const EDIT_EVENT = 'konzilo-post-list-edit';

export const postListNode = directiveNode(POST_LIST, 'konziloPostList', { attrs: { value: { validate: 'string' } } });

// A list from its dialog in place of an empty block, or after the block at the cursor.
export const insertPostList = $command('KonziloInsertPostList', () => (line) => (state, dispatch) => {
  if (!line) return false;
  if (dispatch) putAtCursor(state, dispatch, state.schema.nodes[POST_LIST].create({ value: line }));
  return true;
});

// Enter on a list that is chosen opens its dialog, as a click on its sentence does.
export const postListKeys = $prose(() => keymap({
  Enter: (state, _, view) => {
    const { selection } = state;
    if (!(selection instanceof NodeSelection) || selection.node.type.name !== POST_LIST) return false;
    view?.nodeDOM(selection.from)?.dispatchEvent(new CustomEvent(EDIT_EVENT));
    return true;
  },
}));

// What a list's conditions choose among while the editor is open: each taxonomy's terms, read once
// and again as a dialog opens, so that a term added meanwhile is there to choose, and the posts a
// condition on a field of the type `post` chooses (ADR 0088). `terms(folder)` gives the terms of
// the folder, each { id, name }, or is null where the source cannot be read; `posts` is the list of
// titles with every post in it (titles.js), or null; and `language` the tag of the language being
// edited, which a post is named in, or null.
export function conditionReader(terms, posts = null, language = null) {
  const read = new Map();
  const ask = (taxonomy) => {
    const asked = Promise.resolve(terms(taxonomy.folder));
    read.set(taxonomy.folder, asked);
    asked.catch(() => read.delete(taxonomy.folder));
    return asked;
  };
  return {
    known: (taxonomy) => (terms ? read.get(taxonomy.folder) ?? ask(taxonomy) : Promise.resolve(null)),
    fresh: (taxonomy) => (terms ? ask(taxonomy) : Promise.resolve(null)),
    posts,
    language,
  };
}

// How a list shows in the field: its sentence, a button to its dialog, and a warning for each
// term it names that is no longer there.
function postListControls(initial, view, getPos, lists, reader, within) {
  let node = initial;
  const dom = made('div', 'konzilo-post-list-field');
  dom.contentEditable = 'false';
  made('span', 'konzilo-post-list-label', dom).textContent = say('body.postList');
  const sentence = made('button', 'konzilo-post-list-sentence', dom);
  sentence.type = 'button';
  sentence.title = say('body.listEdit');
  sentence.addEventListener('mousedown', (event) => event.preventDefault());
  const warnings = made('ul', 'konzilo-post-list-warnings', dom);
  let names = {};

  const settingsOf = () => listSettings(node.attrs.value);
  const show = () => {
    const byId = new Map(Object.values(names).flatMap((list) => list ?? []).map(({ id, name }) => [id, name]));
    const read = Object.fromEntries(Object.entries(names).filter(([, list]) => list !== null));
    const { settings, gone } = withoutGone(settingsOf(), lists, read);
    const titled = postsAmong(reader.posts?.held() ?? [], Object.keys(lists.types ?? {}), reader.language);
    sentence.textContent = listSentence(settings, lists, (id) => byId.get(id) ?? null, (id) => titled.get(id)?.title ?? null);
    warnings.replaceChildren();
    for (const { plural, id } of gone) made('li', '', warnings).textContent = say('body.listTermGone', { taxonomy: plural, term: id });
  };
  let asked = null;
  const readNames = () => {
    const type = settingsOf().type;
    if (type === asked) return;
    asked = type;
    // The posts a condition names, by their titles, once the list of them has come.
    if (reader.posts && settingsOf().where.some(({ field }) => lists.types?.[type]?.fields?.[field]?.type === 'post')) {
      void reader.posts.read().then(() => {
        if (!view.isDestroyed) show();
      }, () => {});
    }
    const taxonomies = lists.types?.[type]?.taxonomies ?? [];
    void Promise.all(taxonomies.map((taxonomy) => reader.known(taxonomy).then((list) => [taxonomy.name, list], () => [taxonomy.name, null]))).then((read) => {
      if (asked !== type || view.isDestroyed) return;
      names = Object.fromEntries(read);
      show();
    });
  };

  const edit = async () => {
    if (!view.editable) return;
    const answer = await editPostList({ settings: settingsOf(), lists, within, terms: (taxonomy) => reader.fresh(taxonomy), posts: reader.posts, language: reader.language });
    if (view.isDestroyed) return;
    answered(view, getPos, node, answer, ({ settings }) => {
      const line = listLine(settings, lists);
      return line === listLine(settingsOf(), lists) ? null : { value: line };
    });
    asked = null;
    readNames();
    view.focus();
  };
  sentence.addEventListener('click', edit);
  dom.addEventListener(EDIT_EVENT, edit);

  show();
  readNames();
  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      show();
      readNames();
      return true;
    },
    stopEvent: ({ target }) => sentence.contains(target),
    ignoreMutation: () => true,
  };
}

export const postListView = (lists, reader, within) => $view(postListNode.node, () => (node, view, getPos) => postListControls(node, view, getPos, lists, reader, within));

// A list from `/post-list`: its dialog, and the list it sets up put in.
export const addPostList = (lists, reader, within) => editPostList({ lists, within, terms: (taxonomy) => reader.fresh(taxonomy), posts: reader.posts, language: reader.language }).then((answer) => (answer?.settings ? listLine(answer.settings, lists) : null));
