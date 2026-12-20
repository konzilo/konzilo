// The dialog of a post list, its query builder (ADR 0039): for a new one from `/post-list`, and
// for one that stands, by a click on its sentence or Enter, where it can also be taken out, which
// asks first. It offers what the site's lists may name, `lists` (post-list.js), and each setting
// shows its default; `within` is the type of the post the list sits in, which a list ordered as
// related checks, or null where it is not known. Terms are chosen by name, from `terms(taxonomy)`, which gives a taxonomy's
// terms, each { id, name }, or null where the source cannot be read, and kept by ID; a term no
// longer there is left out, with a warning. The dialog opens with the terms the field has read,
// `names`, each taxonomy's by its name, and reads them afresh, so that it opens as it will stand
// once they come and moves nothing from under a press as they do. At Done the list goes through its own check, the one
// the intake and the build run, and a refusal is shown in the interface language. It gives
// { settings }, { remove: true }, or null when it was left, with nothing changed.

import { readPostList } from '../../format/post-list.js';
import rules from '../../format/rules.json' with { type: 'json' };
import { wordsShown } from '../refusals.js';
import { say } from '../interface-language.js';
import { answeringDialog, button, capitalised, checkRow, choices, dialogAnswers, dialogForm, made, selectRow, textRow } from './dialog.js';
import { listGiven, newList, postChoices, withoutGone } from './post-list.js';

const ORDERED = new Set(['number', 'integer', 'date']);
const OPERATORS = [['=', 'body.listOpIs'], ['!=', 'body.listOpIsNot'], ['<', 'body.listOpBelow'], ['<=', 'body.listOpAtMost'], ['>', 'body.listOpAbove'], ['>=', 'body.listOpAtLeast']];
// A field of the type `post` that takes several posts includes the post a condition names, or does
// not; one that takes one post at most is it, or is not (ADR 0088).
const INCLUDING = [['=', 'body.listOpIncludes'], ['!=', 'body.listOpIncludesNot']];
const ATTRIBUTES = rules.elements['post-list'].directive.attributes;

const numberRow = (parent, words, { min, max } = {}) => {
  const input = textRow(parent, words);
  input.type = 'number';
  if (min !== undefined) input.min = String(min);
  if (max !== undefined) input.max = String(max);
  input.step = '1';
  return input;
};

// `posts`: the list of titles with every post in it (titles.js), or null, from which a condition on a
// field of the type `post` chooses the post it names by search, as the field does, or this post, the
// one the list sits in, where the field chooses among its type; `language`: the tag of the language
// being edited, or null.
export function editPostList({ settings: given = null, lists, within = null, terms = () => Promise.resolve(null), names = {}, posts = null, language = null, root = document.body }) {
  return new Promise((resolve) => {
    const adding = given === null;
    const dialog = answeringDialog(say(adding ? 'body.listAdd' : 'body.listEdit'), resolve, 'konzilo-post-list-editing');

    // What the dialog holds, changed in place as the editor sets it.
    const held = structuredClone(given ?? newList());
    // Each taxonomy's terms as read, by its name, or null where they could not be read: the
    // field's at first, then those read afresh, each taxonomy once while the dialog is open.
    const known = { ...names };
    const fresh = new Set();
    const typeOf = () => lists.types?.[held.type] ?? null;
    const presentationOf = () => lists.presentations?.[held.presentation] ?? null;

    const form = dialogForm(dialog.body, 'konzilo-dialog-form konzilo-post-list-form');

    const typeNames = Object.entries(lists.types ?? {}).map(([name, type]) => [name, type.plural]);
    const type = selectRow(form, say('body.listType'), [['', say('body.listChooseType')], ...typeNames]);
    if (held.type !== undefined && !Object.hasOwn(lists.types ?? {}, held.type)) choices(type, [['', say('body.listChooseType')], [held.type, held.type], ...typeNames]);
    type.value = held.type ?? '';

    const presentationNames = Object.entries(lists.presentations ?? {}).map(([name, presentation]) => [name, presentation.label]);
    const presentation = selectRow(form, say('body.listPresentation'), [['', say('body.listChoosePresentation')], ...presentationNames]);
    if (held.presentation !== undefined && !Object.hasOwn(lists.presentations ?? {}, held.presentation)) choices(presentation, [['', say('body.listChoosePresentation')], [held.presentation, held.presentation], ...presentationNames]);
    presentation.value = held.presentation ?? '';

    const termsPart = made('div', 'konzilo-post-list-terms', form);
    const goneNote = made('ul', 'konzilo-post-list-gone', form);
    goneNote.setAttribute('role', 'status');

    const conditionsPart = made('fieldset', 'konzilo-post-list-conditions', form);

    const orderRow = made('div', 'konzilo-post-list-order', form);
    const order = selectRow(orderRow, say('body.listOrder'), []);
    const direction = selectRow(orderRow, say('body.listDirection'), [['', say('body.listDirectionDefault')], ['ascending', say('body.listAscending')], ['descending', say('body.listDescending')]]);
    direction.value = held.direction ?? '';

    const counts = made('div', 'konzilo-post-list-counts', form);
    const number = numberRow(counts, say('body.listNumber'), { min: 1, max: 100 });
    number.value = String(held.number);
    const offset = numberRow(counts, say('body.listOffset'), { min: 0 });
    offset.value = String(held.offset);

    const leaveOutThis = checkRow(form, say('body.listLeaveOutThis'));
    leaveOutThis.checked = held.leaveOutThis;
    const leaveOutShown = checkRow(form, say('body.listLeaveOutShown'));
    leaveOutShown.checked = held.leaveOutShown;
    const pages = checkRow(form, say('body.listPagesBox'));
    pages.checked = held.pages;
    const firstPage = checkRow(form, say('body.listFirstPageBox'));
    // The list with pages of its own has later pages, so it is never on the first page alone.
    const showFirstPage = () => {
      firstPage.disabled = pages.checked;
      if (pages.checked) firstPage.checked = false;
    };
    firstPage.checked = held.firstPage && !held.pages;
    showFirstPage();
    pages.addEventListener('change', showFirstPage);

    const optionsPart = made('fieldset', 'konzilo-post-list-options', form);

    const empty = textRow(form, say('body.listEmpty'));
    empty.value = held.empty ?? '';
    made('p', 'konzilo-dialog-hint', form).textContent = say('body.listEmptyHint');

    const note = made('p', 'konzilo-dialog-note', form);
    note.setAttribute('role', 'alert');
    const tell = (words) => {
      note.textContent = words ? capitalised(words) : '';
    };

    dialogAnswers(form, dialog, adding ? null : { button: say('body.listRemove'), words: say('body.listRemoveAsk'), keepWords: say('body.listKeep') });

    // The order a list of the type takes: its default first, then title, its fields, and the
    // posts related to this one where the type has taxonomies.
    const showOrder = () => {
      const kind = typeOf();
      const list = [['', say(kind?.fields?.date ? 'body.listOrderNewest' : 'body.listOrderByTitle')], ['title', say('body.listOrderTitle')]];
      for (const [name, field] of Object.entries(kind?.fields ?? {})) list.push([name, field.label ?? name]);
      if ((kind?.taxonomies ?? []).length > 0) list.push(['related', say('body.listOrderRelated')]);
      if (held.order !== undefined && !list.some(([value]) => value === held.order)) list.push([held.order, held.order]);
      choices(order, list);
      order.value = held.order ?? '';
      direction.closest('label').hidden = held.order === 'related';
    };
    order.addEventListener('change', () => {
      held.order = order.value === '' ? undefined : order.value;
      showOrder();
    });

    // A taxonomy's terms, chosen by name and shown by it, its ID where the name is not known.
    const nameOf = (taxonomy, id) => known[taxonomy]?.find((term) => term.id === id)?.name ?? id;
    const termGroup = (parent, taxonomy, key, words, ask) => {
      const row = made('div', 'konzilo-post-list-term-row', parent);
      made('span', 'konzilo-post-list-term-words', row).textContent = words;
      const chips = made('ul', 'konzilo-post-list-chips', row);
      const input = made('input', 'konzilo-post-list-term', row);
      input.type = 'text';
      input.setAttribute('aria-label', ask);
      input.spellcheck = false;
      const listed = made('datalist', '', row);
      listed.id = `konzilo-post-list-${key}-${taxonomy.name}-${Math.random().toString(36).slice(2)}`;
      input.setAttribute('list', listed.id);
      const showChips = () => {
        chips.replaceChildren();
        for (const id of held[key][taxonomy.name] ?? []) {
          const chip = made('li', 'konzilo-post-list-chip', chips);
          made('span', '', chip).textContent = nameOf(taxonomy.name, id);
          const out = button('konzilo-post-list-chip-remove', '×', chip);
          out.setAttribute('aria-label', say('body.listRemoveTerm', { term: nameOf(taxonomy.name, id) }));
          out.addEventListener('click', () => {
            held[key][taxonomy.name] = held[key][taxonomy.name].filter((one) => one !== id);
            if (held[key][taxonomy.name].length === 0) delete held[key][taxonomy.name];
            showChips();
            input.focus();
          });
        }
      };
      const showChoices = () => {
        listed.replaceChildren();
        for (const term of known[taxonomy.name] ?? []) made('option', '', listed).value = term.name;
        input.disabled = !known[taxonomy.name];
        input.placeholder = known[taxonomy.name] ? say('body.listTermByName') : say('body.listTermsUnread');
      };
      // The term the words name: the one of that name, else the one name that starts with them.
      const add = () => {
        const words = input.value.trim().toLocaleLowerCase();
        if (words === '') return;
        const all = known[taxonomy.name] ?? [];
        const term = all.find(({ name }) => name.toLocaleLowerCase() === words) ?? (all.filter(({ name }) => name.toLocaleLowerCase().startsWith(words)).length === 1 ? all.find(({ name }) => name.toLocaleLowerCase().startsWith(words)) : null);
        if (!term) {
          tell(say('body.listNoSuchTerm', { taxonomy: taxonomy.plural ?? taxonomy.name, name: input.value.trim() }));
          return;
        }
        tell(null);
        for (const other of ['include', 'exclude']) {
          if (other !== key && held[other][taxonomy.name]?.includes(term.id)) {
            held[other][taxonomy.name] = held[other][taxonomy.name].filter((one) => one !== term.id);
            if (held[other][taxonomy.name].length === 0) delete held[other][taxonomy.name];
          }
        }
        held[key][taxonomy.name] = [...new Set([...(held[key][taxonomy.name] ?? []), term.id])];
        input.value = '';
        showTerms();
        termsPart.querySelector(`[data-key="${key}"][data-taxonomy="${taxonomy.name}"]`)?.focus();
      };
      input.dataset.key = key;
      input.dataset.taxonomy = taxonomy.name;
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        add();
      });
      input.addEventListener('change', () => {
        if (known[taxonomy.name]?.some(({ name }) => name === input.value)) add();
      });
      showChips();
      showChoices();
    };

    const showGone = (gone) => {
      for (const { plural, id } of gone) made('li', '', goneNote).textContent = say('body.listTermGone', { taxonomy: plural, term: id });
    };

    const showTerms = () => {
      termsPart.replaceChildren();
      for (const taxonomy of typeOf()?.taxonomies ?? []) {
        const group = made('fieldset', 'konzilo-post-list-taxonomy', termsPart);
        made('legend', '', group).textContent = taxonomy.plural ?? taxonomy.name;
        termGroup(group, taxonomy, 'include', say('body.listIncluded'), say('body.listIncludeTerm', { taxonomy: taxonomy.plural ?? taxonomy.name }));
        termGroup(group, taxonomy, 'exclude', say('body.listLeftOut'), say('body.listExcludeTerm', { taxonomy: taxonomy.plural ?? taxonomy.name }));
      }
    };

    // The terms as known, with a term no longer there left out, and said.
    const showKnown = () => {
      const read = Object.fromEntries(Object.entries(known).filter(([, list]) => list !== null));
      const { settings: kept, gone } = withoutGone(held, lists, read);
      held.include = kept.include;
      held.exclude = kept.exclude;
      showGone(gone);
      showTerms();
    };

    // The terms of the type's taxonomies, read as the dialog opens and as the type changes.
    const readTerms = async () => {
      const wanted = (typeOf()?.taxonomies ?? []).filter(({ name }) => !fresh.has(name));
      for (const { name } of wanted) fresh.add(name);
      await Promise.all(wanted.map(async (taxonomy) => {
        known[taxonomy.name] = await Promise.resolve(terms(taxonomy)).catch((error) => {
          console.warn(`The terms of ${taxonomy.name} could not be read: ${error.message}`);
          return null;
        });
      }));
      if (dialog.closed()) return;
      showKnown();
    };

    // How each condition's row reads its value, the value control's own, or its post's.
    const valueOf = new WeakMap();
    // A condition's value as its field's type takes it.
    const valueControl = (row, field, value) => {
      row.querySelector('.konzilo-post-list-value')?.remove();
      const declared = typeOf()?.fields?.[field];
      let control;
      if (declared?.type === 'post') {
        control = postChoice(row, declared, value);
      } else if (declared?.type === 'choice' || declared?.type === 'boolean') {
        control = made('select', 'konzilo-post-list-value', row);
        const offered = declared.type === 'boolean' ? [['true', say('body.listYes')], ['false', say('body.listNo')]] : declared.options.map((one) => [one, declared.optionLabels?.[one] ?? one]);
        choices(control, offered);
      } else {
        control = made('input', 'konzilo-post-list-value', row);
        control.type = declared?.type === 'date' ? 'date' : ORDERED.has(declared?.type) ? 'number' : 'text';
        if (declared?.type === 'integer') control.step = '1';
        if (declared?.type === 'number') control.step = 'any';
      }
      if (declared?.type !== 'post') {
        control.setAttribute('aria-label', say('body.listConditionValue'));
        if (value !== undefined) control.value = value;
        valueOf.set(row, () => control.value);
      }
      row.insertBefore(control, row.querySelector('.konzilo-post-list-condition-remove'));
      return control;
    };
    // A condition's post, on a field of the type `post`: this post, where the list may name it
    // (postChoices()), or one found by search among the posts of the types the field chooses among,
    // as the field finds them (posts/field.js). The row reads `this` or the post's ID, empty while
    // none is found.
    const postChoice = (row, declared, value) => {
      const control = made('span', 'konzilo-post-list-value konzilo-post-list-choice', row);
      const offered = postChoices(declared, within, value);
      let id = value === undefined || value === 'this' ? '' : value;
      let which = null;
      if (offered.includes('this')) {
        which = made('select', 'konzilo-post-list-which', control);
        which.setAttribute('aria-label', say('body.listConditionValue'));
        choices(which, [['this', say('body.listChoiceThis')], ['post', say('body.listChoicePost')]]);
        which.value = value === undefined || value === 'this' ? 'this' : 'post';
      }
      const host = made('span', 'konzilo-post-list-post', control);
      const thisChosen = () => which !== null && which.value === 'this';
      host.hidden = thisChosen();
      which?.addEventListener('change', () => {
        host.hidden = thisChosen();
      });
      void import('../posts/field.js').then(({ mountPostsField }) => {
        if (dialog.closed()) return;
        mountPostsField(host, {
          value: id,
          changed: (next) => {
            id = next;
          },
          titles: posts,
          label: which === null ? say('body.listConditionValue') : say('body.listChoicePost'),
          types: declared.postTypes.map((name) => ({ name, label: lists.types?.[name]?.label ?? name })),
          single: true,
          language,
        });
      });
      valueOf.set(row, () => (thisChosen() ? 'this' : id));
      return control;
    };
    const operatorChoices = (select, field) => {
      const kind = typeOf()?.fields?.[field]?.type;
      if (kind === 'post' && typeOf().fields[field].most !== 1) {
        choices(select, INCLUDING.map(([op, name]) => [op, say(name)]));
        return;
      }
      choices(select, OPERATORS.filter(([op]) => ORDERED.has(kind) || op === '=' || op === '!=').map(([op, name]) => [op, say(name)]));
    };
    const conditionRow = (list, { field, op, value }) => {
      const row = made('li', 'konzilo-post-list-condition', list);
      const fields = made('select', 'konzilo-post-list-field', row);
      fields.setAttribute('aria-label', say('body.listConditionField'));
      const names = Object.entries(typeOf()?.fields ?? {}).map(([name, one]) => [name, one.label ?? name]);
      if (!names.some(([name]) => name === field)) names.push([field, field]);
      choices(fields, names);
      fields.value = field;
      const operator = made('select', 'konzilo-post-list-operator', row);
      operator.setAttribute('aria-label', say('body.listConditionOperator'));
      operatorChoices(operator, field);
      operator.value = op;
      const out = button('konzilo-post-list-condition-remove', say('body.listRemoveCondition'), row);
      valueControl(row, field, value);
      fields.addEventListener('change', () => {
        operatorChoices(operator, fields.value);
        valueControl(row, fields.value);
      });
      out.addEventListener('click', () => {
        row.remove();
        conditionsPart.querySelector('.konzilo-post-list-add-condition').focus();
      });
      return row;
    };
    const showConditions = () => {
      conditionsPart.replaceChildren();
      const fields = Object.keys(typeOf()?.fields ?? {});
      conditionsPart.hidden = fields.length === 0 && held.where.length === 0;
      made('legend', '', conditionsPart).textContent = say('body.listConditions');
      const list = made('ul', 'konzilo-post-list-condition-rows', conditionsPart);
      for (const condition of held.where) conditionRow(list, condition);
      const more = button('konzilo-post-list-add-condition', say('body.listAddCondition'), conditionsPart);
      more.disabled = fields.length === 0;
      more.addEventListener('click', () => {
        const [field] = fields;
        const row = conditionRow(list, { field, op: '=', value: undefined });
        row.querySelector('.konzilo-post-list-field').focus();
      });
    };
    const conditionsHeld = () => [...conditionsPart.querySelectorAll('.konzilo-post-list-condition')].map((row) => ({
      field: row.querySelector('.konzilo-post-list-field').value,
      op: row.querySelector('.konzilo-post-list-operator').value,
      value: valueOf.get(row)(),
    }));

    // The presentation's options by their declared types, each with its default: none.
    const showOptions = () => {
      optionsPart.replaceChildren();
      const shown = presentationOf();
      optionsPart.hidden = !shown || shown.options.length === 0;
      if (!shown) return;
      made('legend', '', optionsPart).textContent = say('body.listOptions', { presentation: shown.label ?? held.presentation });
      for (const option of shown.options) {
        const words = option.label ?? option.name;
        let control;
        if (option.type === 'boolean') {
          control = checkRow(optionsPart, words);
          control.checked = held.options[option.name] === 'true';
        } else if (option.options) {
          control = selectRow(optionsPart, words, [['', say('body.listOptionNone')], ...option.options.map((one) => [one, one])]);
          control.value = held.options[option.name] ?? '';
        } else {
          control = option.type === 'integer' ? numberRow(optionsPart, words) : textRow(optionsPart, words);
          control.value = held.options[option.name] ?? '';
        }
        control.dataset.option = option.name;
      }
    };
    const optionsHeld = () => Object.fromEntries([...optionsPart.querySelectorAll('[data-option]')].map((control) => [control.dataset.option, control.type === 'checkbox' ? String(control.checked) : control.value.trim()]).filter(([, value]) => value !== '' && value !== 'false'));

    type.addEventListener('change', () => {
      held.type = type.value === '' ? undefined : type.value;
      held.include = {};
      held.exclude = {};
      held.where = [];
      if (held.order !== undefined && held.order !== 'title' && !(held.order === 'related' ? typeOf()?.taxonomies.length > 0 : Object.hasOwn(typeOf()?.fields ?? {}, held.order))) held.order = undefined;
      goneNote.replaceChildren();
      showTerms();
      showConditions();
      showOrder();
      void readTerms();
    });
    presentation.addEventListener('change', () => {
      held.options = optionsHeld();
      held.presentation = presentation.value === '' ? undefined : presentation.value;
      showOptions();
    });

    for (const control of [type, presentation, number, offset]) control.addEventListener('input', () => tell(null));

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const whole = (input) => (/^[0-9]+$/.test(input.value.trim()) ? Number(input.value.trim()) : null);
      const count = whole(number);
      const skip = whole(offset);
      const settings = {
        ...held,
        where: conditionsHeld(),
        direction: held.order === 'related' || direction.value === '' ? undefined : direction.value,
        number: count ?? held.number,
        offset: skip ?? held.offset,
        leaveOutThis: leaveOutThis.checked,
        leaveOutShown: leaveOutShown.checked,
        pages: pages.checked,
        firstPage: firstPage.checked && !pages.checked,
        options: optionsHeld(),
        empty: empty.value.trim() === '' ? undefined : empty.value.trim(),
      };
      let refused = null;
      if (settings.type === undefined) refused = say('body.listNoType');
      else if (settings.presentation === undefined) refused = say('body.listNoPresentation');
      else if (count === null || count < 1 || count > 100) refused = say('body.listNumberRange');
      else if (skip === null) refused = say('body.listOffsetRange');
      else {
        const [problem] = readPostList(listGiven(settings, lists), lists, { attributes: ATTRIBUTES, within }).problems;
        if (problem) refused = wordsShown(problem);
      }
      if (refused) {
        tell(refused);
        return;
      }
      dialog.finish({ settings });
    });

    showKnown();
    showConditions();
    showOrder();
    showOptions();
    void readTerms();

    dialog.open(root, type);
  });
}
