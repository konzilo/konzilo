// What the authors field (authors/field.js) and the field of the type `post` (posts/field.js) share:
// the items a field has chosen as chips, in the order the editor gives them, which is the order saved
// and published, and a box that finds more. The box lists the items not chosen yet that what is
// typed finds, and opens to list them all; the arrow keys go through the list and Enter takes one. A
// chip is dragged, or moved with the arrow keys, Home and End on its name, into its place, and
// removed with its own control or Delete. A field of one item at most holds one chip, which a choice
// replaces, and a field that holds all it takes shows no box.
//
// The field says what each item is: `nameOf(id)`, its name, or null where it is not known;
// `chipOf(id, { movable })`, what its chip shows, { name, title, missing, about }, `title` on hover
// alone, `about` beside the name, which describes the name and the control to remove it to whoever
// cannot see it, and `movable` whether it can be dragged; `offered(typed, chosen)`, the
// items not chosen that `typed` finds, each { id, name, about }; and `emptyWords(typed)`, what the
// list says where it lists none. `words` names its own words in the catalogues, each whole, so that
// the catalogues' check finds it: `inOrder`, `moveHint`, `moved`, `remove`, `removed`, `added`,
// `search` and `showAll`. `kind` names its own class beside each shared one, `konzilo-<kind>-chip` beside
// `konzilo-chips-chip`, so that it draws what is its own.

import '../body/field.css';
import { button } from '../body/dialog.js';
import { made } from '../elements.js';
import { say } from '../interface-language.js';
import { ESCAPE_EVENT } from './escape.js';
import './field.css';

let fields = 0;

export const sameIds = (one, other) => one.length === other.length && one.every((id, at) => id === other[at]);

// `value`: the IDs chosen, in order; `changed(ids)`: told each new order; `single`: whether it takes
// one item at most; `max`: the most it takes, or undefined; `readOnly`: whether the form may not be
// changed (ADR 0073).
export function mountChips(host, { value, changed, label, kind, words, nameOf, chipOf, offered, emptyWords, single = false, max, readOnly = false, forID = '' }) {
  fields += 1;
  const own = `konzilo-chips-${fields}`;
  const said = (key, values) => say(words[key], values);
  let chosen = [...value];
  let active = -1;
  let shown = [];

  const root = made('div', `konzilo-chips konzilo-${kind}`, host);
  const hint = made('span', '', root);
  hint.id = `${own}-hint`;
  hint.hidden = true;
  hint.textContent = said('moveHint');
  const chips = made('ul', 'konzilo-chips-list', root);
  chips.setAttribute('aria-label', single ? label : said('inOrder', { label }));

  const pick = made('div', 'konzilo-chips-pick', root);
  const box = made('div', 'konzilo-chips-box', pick);
  const input = made('input', `konzilo-chips-input konzilo-${kind}-input`, box);
  input.type = 'text';
  if (forID) input.id = forID;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = said('search');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-label', label);
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', `${own}-options`);
  // The keyboard opens the list from the box itself, so the button takes the mouse alone.
  const open = button('konzilo-chips-open', '▾', box);
  open.tabIndex = -1;
  open.setAttribute('aria-label', said('showAll'));
  open.title = said('showAll');
  const popup = made('div', 'konzilo-chips-popup', box);
  popup.hidden = true;
  const list = made('ul', 'konzilo-chips-options', popup);
  list.id = `${own}-options`;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', label);
  const empty = made('p', 'konzilo-chips-empty', popup);
  const note = made('p', 'konzilo-chips-note', root);
  note.setAttribute('role', 'alert');
  // What a change did, for whoever hears the page rather than sees it.
  const spoken = made('p', 'konzilo-chips-spoken', root);
  spoken.setAttribute('role', 'status');

  const tell = (words_) => {
    spoken.textContent = words_;
  };
  // Whether a box to choose more is shown: never in a read-only form, nor where the field holds all
  // it takes, but a field of one item, whose choice replaces the one it holds.
  const full = () => !single && max !== undefined && chosen.length >= max;
  const drawPick = () => {
    pick.hidden = readOnly || full();
  };

  const emit = (next) => {
    chosen = next;
    drawChips();
    changed([...chosen]);
    if (!popup.hidden) drawList();
  };

  // Where the keys were, once the chips are drawn again.
  const focusChip = (id, part = 'name') => {
    chips.querySelector(`[data-id="${CSS.escape(id)}"] .konzilo-chips-${part}`)?.focus();
  };

  const remove = (id, part) => {
    const at = chosen.indexOf(id);
    const name = nameOf(id) ?? id;
    emit(chosen.filter((one) => one !== id));
    const beside = chosen[at] ?? chosen[at - 1];
    if (beside) focusChip(beside, part);
    else input.focus();
    tell(said('removed', { name }));
  };

  const moveTo = (id, place) => {
    const from = chosen.indexOf(id);
    const to = Math.max(0, Math.min(chosen.length - 1, place));
    if (from === to) return;
    const next = chosen.filter((one) => one !== id);
    next.splice(to, 0, id);
    emit(next);
    focusChip(id);
    tell(said('moved', { name: nameOf(id) ?? id, place: to + 1, count: chosen.length }));
  };

  let dragged = null;
  const clearMark = () => {
    for (const marked of chips.querySelectorAll('[data-drop]')) delete marked.dataset.drop;
  };
  // The chip under the pointer, and which side of it; chips stand in a row that may wrap.
  const landingOf = ({ target, clientX }) => {
    const chip = target.closest?.('.konzilo-chips-chip');
    if (!chip) return null;
    const { left, width } = chip.getBoundingClientRect();
    return { chip, after: clientX >= left + width / 2 };
  };
  const movable = () => !readOnly && !single && chosen.length > 1;

  // Each chip: its name, which takes the keys that move and remove it, what the item is where the
  // field says, which describes both the name and its control to remove it, and that control. A
  // click on the name does nothing, so it is no button.
  function drawChips() {
    chips.replaceChildren();
    for (const [at, id] of chosen.entries()) {
      const { name, title, missing = false, about = null } = chipOf(id, { movable: movable() });
      const chip = made('li', `konzilo-chips-chip konzilo-${kind}-chip`, chips);
      chip.dataset.id = id;
      chip.draggable = movable();
      if (missing) chip.dataset.missing = '';
      if (title) chip.title = title;
      const shownName = made('span', 'konzilo-chips-name', chip);
      shownName.textContent = name;
      const described = about ? made('span', 'konzilo-chips-about', chip) : null;
      if (described) {
        described.id = `${own}-about-${at}`;
        described.textContent = about;
      }
      if (readOnly) continue;
      shownName.tabIndex = 0;
      const descriptions = [described?.id, movable() ? hint.id : null].filter(Boolean);
      if (descriptions.length > 0) shownName.setAttribute('aria-describedby', descriptions.join(' '));
      shownName.addEventListener('keydown', (event) => {
        const at = chosen.indexOf(id);
        const moves = { ArrowLeft: at - 1, ArrowUp: at - 1, ArrowRight: at + 1, ArrowDown: at + 1, Home: 0, End: chosen.length - 1 };
        if (movable() && Object.hasOwn(moves, event.key)) {
          event.preventDefault();
          moveTo(id, moves[event.key]);
        } else if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault();
          remove(id, 'name');
        }
      });
      const removing = button('konzilo-chips-remove', '✕', chip);
      removing.setAttribute('aria-label', said('remove', { name }));
      removing.title = said('remove', { name });
      if (described) removing.setAttribute('aria-describedby', described.id);
      removing.addEventListener('click', () => remove(id, 'remove'));
      chip.addEventListener('dragstart', (event) => {
        dragged = id;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData(`application/x-konzilo-${kind}`, id);
      });
    }
    drawPick();
  }

  // WebKit takes no drop where this is not said on the way in, as well as on the way over.
  chips.addEventListener('dragenter', (event) => {
    if (dragged === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  });
  chips.addEventListener('dragover', (event) => {
    if (dragged === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const landing = landingOf(event);
    if (!landing) return;
    clearMark();
    landing.chip.dataset.drop = landing.after ? 'after' : 'before';
  });
  chips.addEventListener('drop', (event) => {
    if (dragged === null) return;
    event.preventDefault();
    const marked = chips.querySelector('[data-drop]');
    const landing = landingOf(event) ?? (marked ? { chip: marked, after: marked.dataset.drop === 'after' } : null);
    const moving = dragged;
    dragged = null;
    clearMark();
    if (!landing || landing.chip.dataset.id === moving) return;
    const next = chosen.filter((one) => one !== moving);
    const at = next.indexOf(landing.chip.dataset.id);
    next.splice(landing.after ? at + 1 : at, 0, moving);
    if (!sameIds(next, chosen)) emit(next);
  });
  chips.addEventListener('dragend', () => {
    clearMark();
    dragged = null;
  });

  // The items not chosen yet that what is typed finds, each by its name, and what it is where the
  // field says.
  function drawList() {
    const typed = input.value.trim();
    shown = offered(typed, chosen);
    active = shown.length === 0 ? -1 : Math.max(0, Math.min(active, shown.length - 1));
    list.replaceChildren();
    shown.forEach((item, at) => {
      const option = made('li', `konzilo-chips-option konzilo-${kind}-option`, list);
      option.id = `${own}-option-${at}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(at === active));
      if (item.about) {
        made('span', 'konzilo-chips-title', option).textContent = item.name;
        made('span', 'konzilo-chips-about', option).textContent = item.about;
      } else option.textContent = item.name;
      // The keys stay in the box while the mouse chooses.
      option.addEventListener('mousedown', (event) => event.preventDefault());
      option.addEventListener('click', () => choose(item.id));
    });
    if (active === -1) input.removeAttribute('aria-activedescendant');
    else {
      input.setAttribute('aria-activedescendant', `${own}-option-${active}`);
      list.children[active].scrollIntoView({ block: 'nearest' });
    }
    empty.textContent = shown.length > 0 ? '' : emptyWords(typed);
  }

  const openList = (at = 0) => {
    active = at;
    popup.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    drawList();
  };
  const closeList = () => {
    popup.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };

  function choose(id) {
    input.value = '';
    closeList();
    if (!chosen.includes(id)) emit(single ? [id] : [...chosen, id]);
    if (!pick.hidden) input.focus();
    else focusChip(id);
    tell(said('added', { name: nameOf(id) ?? id }));
  }

  input.addEventListener('input', () => openList(0));
  input.addEventListener('click', () => {
    if (popup.hidden) openList(0);
  });
  input.addEventListener('blur', closeList);
  input.addEventListener('keydown', (event) => {
    const step = (by) => {
      event.preventDefault();
      if (popup.hidden) {
        openList(by > 0 ? 0 : Number.MAX_SAFE_INTEGER);
        return;
      }
      if (shown.length === 0) return;
      active = (active + by + shown.length) % shown.length;
      drawList();
    };
    if (event.key === 'ArrowDown' && event.altKey) {
      event.preventDefault();
      if (popup.hidden) openList(0);
    } else if (event.key === 'ArrowDown') step(1);
    else if (event.key === 'ArrowUp') step(-1);
    else if (event.key === 'Enter') {
      if (popup.hidden || active === -1) return;
      event.preventDefault();
      choose(shown[active].id);
    } else if (event.key === 'Escape' && escape()) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  // An Escape closes the list, and then empties the box, and is the field's while it does either.
  function escape() {
    if (popup.hidden && input.value === '') return false;
    if (popup.hidden) input.value = '';
    else closeList();
    return true;
  }
  input.addEventListener(ESCAPE_EVENT, escape);
  open.addEventListener('mousedown', (event) => event.preventDefault());
  open.addEventListener('click', () => {
    input.focus();
    if (popup.hidden) openList(0);
    else closeList();
  });

  drawChips();

  return {
    // Where a field puts a control of its own beside the box, such as the authors' *Add a new author*.
    pick,
    input,
    // Draws the chips and any open list again, once what the field knows of its items has changed.
    redraw() {
      drawChips();
      if (!popup.hidden) drawList();
    },
    // Says why the items could not be read.
    warn(words_) {
      note.textContent = words_;
    },
    closeList,
    choose,
    setValue(ids) {
      if (sameIds(ids, chosen)) return;
      chosen = [...ids];
      drawChips();
      if (!popup.hidden) drawList();
    },
    destroy() {
      root.remove();
    },
  };
}
