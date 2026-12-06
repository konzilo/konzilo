// The authors field: an article's authors as chips, in the order the editor gives them, which is
// the order saved and published (ADR 0062), a field of chips (chips/field.js). A box suggests the
// authors whose names hold what is typed, and opens to list them all; and a new author is added in
// a dialog, which commits the author's file at once and chooses it.
//
// Its value is the authors' IDs, the names of their files. `authors` reads and adds to them
// (terms.js), or is null where there is no repository to ask, and then the field shows the IDs.

import { answeringDialog, button, made, textRow } from '../body/dialog.js';
import { mountChips } from '../chips/field.js';
import { languageTag, say } from '../interface-language.js';
import { plain } from '../plain.js';
import './field.css';

// A name as it is compared with what is typed: in small letters, without marks.
const folded = (words) => words.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase();

// The authors in the order of their names, as the interface language orders them.
const byName = (authors) => [...authors].sort((one, other) => one.name.localeCompare(other.name, languageTag()) || one.id.localeCompare(other.id));

// The field's own words in the catalogues (chips/field.js).
const WORDS = { inOrder: 'authors.inOrder', moveHint: 'authors.moveHint', moved: 'authors.moved', remove: 'authors.remove', removed: 'authors.removed', added: 'authors.added', search: 'authors.search', showAll: 'authors.showAll' };

const idsIn = (given) => {
  const held = plain(given);
  const list = Array.isArray(held) ? held : typeof held === 'string' && held !== '' ? [held] : [];
  return [...new Set(list.filter((one) => typeof one === 'string' && one !== ''))];
};

export function mountAuthorsField(host, { value, changed, authors, label, forID = '' }) {
  let known = null;
  let readable = authors !== null;

  const nameOf = (id) => known?.find((one) => one.id === id)?.name ?? null;
  const field = mountChips(host, {
    value: idsIn(value),
    changed,
    label,
    forID,
    kind: 'authors',
    words: WORDS,
    nameOf,
    chipOf: (id, { movable }) => {
      const name = nameOf(id);
      const missing = known !== null && name === null;
      return { name: name ?? id, missing, title: missing ? say('authors.missing', { id }) : movable ? say('authors.drag') : null };
    },
    offered: (typed, chosen) => (known ?? []).filter((one) => !chosen.includes(one.id) && folded(one.name).includes(folded(typed))),
    emptyWords: (typed) => (known === null ? say(readable ? 'authors.loading' : 'authors.unread') : known.length === 0 ? say('authors.noAuthors') : typed === '' ? say('authors.allChosen') : say('authors.none')),
  });

  const adding = button('konzilo-authors-new', `+ ${say('authors.new')}`, field.pick);
  adding.hidden = authors === null;
  adding.addEventListener('click', async () => {
    field.closeList();
    const added = await addAuthor({ authors, name: field.input.value.trim() });
    if (added === null) {
      adding.focus();
      return;
    }
    known = byName([...(known ?? []), added]);
    field.choose(added.id);
  });

  const ready = (authors === null ? Promise.resolve(null) : authors.list())
    .then((listed) => {
      known = byName(listed ?? []);
    })
    .catch(() => {
      readable = false;
      field.warn(say('authors.unread'));
    })
    .then(() => field.redraw());

  return {
    ready,
    setValue: (next) => field.setValue(idsIn(next)),
    destroy: () => field.destroy(),
  };
}

// The dialog for a new author: a name, and a biography where one is wanted. It gives the author as
// the authors' own add() made it, or null when it was left.
function addAuthor({ authors, name, root = document.body }) {
  return new Promise((resolve) => {
    const { element: dialog, body, finish } = answeringDialog(say('authors.newTitle'), resolve);
    // An author being added is chosen once the commit is made, so the dialog waits for it.
    dialog.addEventListener('cancel', (event) => {
      if (accept.disabled) event.preventDefault();
    });

    const form = made('form', 'konzilo-dialog-form', body);
    form.noValidate = true;
    const named = textRow(form, say('authors.name'), { required: true });
    named.value = name;
    const row = made('label', 'konzilo-dialog-row', form);
    made('span', '', row).textContent = say('authors.biography');
    const biography = made('textarea', 'konzilo-authors-biography', row);
    biography.rows = 3;
    const note = made('p', 'konzilo-dialog-note', form);
    note.setAttribute('role', 'alert');
    const actions = made('div', 'konzilo-dialog-actions', form);
    const cancel = button('', say('body.cancel'), actions);
    cancel.addEventListener('click', () => finish(null));
    const accept = made('button', 'konzilo-dialog-accept', actions);
    accept.type = 'submit';
    accept.textContent = say('authors.addNow');

    named.addEventListener('input', () => {
      note.textContent = '';
      named.removeAttribute('aria-invalid');
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (accept.disabled) return;
      if (named.value.trim() === '') {
        note.textContent = say('authors.noName');
        named.setAttribute('aria-invalid', 'true');
        named.focus();
        return;
      }
      accept.disabled = true;
      cancel.disabled = true;
      note.textContent = '';
      try {
        finish(await authors.add({ name: named.value, biography: biography.value }));
      } catch {
        note.textContent = say('authors.notAdded');
        accept.disabled = false;
        cancel.disabled = false;
        accept.focus();
      }
    });

    root.append(dialog);
    dialog.showModal();
    named.focus();
    named.setSelectionRange(named.value.length, named.value.length);
  });
}
