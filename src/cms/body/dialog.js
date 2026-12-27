// What the field's dialogs are made of: their rows, each a control with its words, which a
// component's frame holds too, and the dialog itself. A dialog stands over the whole page, outside
// the editor, so that what happens in it is no change to the text until it closes with an answer.

import { atDefault, refusalOf } from './component-attributes.js';
import { say } from '../interface-language.js';

export const made = (tag, className, parent) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  parent?.append(element);
  return element;
};

export const button = (className, words, parent) => {
  const element = made('button', className, parent);
  element.type = 'button';
  element.textContent = words;
  return element;
};

export function textRow(parent, words, { required = false } = {}) {
  const row = made('label', 'kz-dialog-row', parent);
  made('span', '', row).textContent = words;
  const input = made('input', '', row);
  input.type = 'text';
  input.required = required;
  return input;
}

// Words as a note shows them, with a capital first.
export const capitalised = (words) => words.charAt(0).toUpperCase() + words.slice(1);

// A menu of `list`, each [value, shown], under `words`.
export function selectRow(parent, words, list) {
  const row = made('label', 'kz-dialog-row', parent);
  made('span', '', row).textContent = words;
  const select = made('select', '', row);
  choices(select, list);
  return select;
}

// A box to tick, with `words` beside it.
export function checkRow(parent, words) {
  const row = made('div', 'kz-dialog-check', parent);
  const label = made('label', '', row);
  const box = made('input', '', label);
  box.type = 'checkbox';
  made('span', '', label).textContent = words;
  return box;
}

// What a menu offers, in place of what it offered: `list`, each [value, shown].
export function choices(select, list) {
  select.replaceChildren();
  for (const [value, shown] of list) {
    const option = made('option', '', select);
    option.value = value;
    option.textContent = shown;
  }
}

// A value as its menu shows it: by its label in the interface language where its declaration gives it one, or as a dataset
// has one (config.js), and else as it stands.
const valueShown = (setting, value) => setting.valueLabels?.[value] ?? String(value);

// The default a control shows, or null where the attribute has none worth saying.
function defaultWords(setting) {
  if (!Object.hasOwn(setting, 'default') || setting.default === '') return null;
  if (setting.type === 'boolean') return say(setting.default ? 'body.componentDefaultOn' : 'body.componentDefaultOff');
  return say('body.componentDefault', { value: valueShown(setting, setting.default) });
}

// One attribute's control, by its declared type: a menu of its values, each by its label where
// `valueLabels` gives one, a box, a number, or text.
// `value` is the text of its value, or undefined where it is not given.
export function controlFor(parent, name, setting, change) {
  const row = made('label', 'kz-component-attribute', parent);
  row.dataset.attribute = name;
  made('span', 'kz-component-attribute-name', row).textContent = setting.label ?? name;
  const hasDefault = Object.hasOwn(setting, 'default');
  let input;
  if (setting.values) {
    input = made('select', '', row);
    if (!hasDefault) {
      const none = made('option', '', input);
      none.value = '';
      none.textContent = say(setting.required ? 'body.componentChoose' : 'body.componentNone');
      none.disabled = Boolean(setting.required);
    }
    for (const one of setting.values) {
      const option = made('option', '', input);
      option.value = String(one);
      const shown = valueShown(setting, one);
      option.textContent = hasDefault && setting.default === one ? say('body.componentDefaultValue', { value: shown }) : shown;
    }
  } else if (setting.type === 'boolean') {
    input = made('input', '', row);
    input.type = 'checkbox';
    row.classList.add('is-box');
  } else {
    input = made('input', '', row);
    input.type = setting.type === 'integer' ? 'number' : 'text';
    if (setting.type === 'integer') input.step = '1';
    if (hasDefault) input.placeholder = String(setting.default);
  }
  input.required = Boolean(setting.required);
  // Named by its label alone, which its default and its refusal beside it would otherwise join.
  input.setAttribute('aria-label', setting.label ?? name);
  const hint = defaultWords(setting);
  if (hint) made('small', 'kz-component-default', row).textContent = hint;
  const refusal = made('small', 'kz-component-refusal', row);
  refusal.hidden = true;
  refusal.setAttribute('role', 'alert');

  // The text of the value the control shows, or undefined where it stands for no value given.
  const read = () => {
    if (setting.type === 'boolean') {
      const next = String(input.checked);
      return atDefault(setting, next) || (!hasDefault && next === 'false') ? undefined : next;
    }
    const next = input.value;
    return next === '' || atDefault(setting, next) ? undefined : next;
  };
  const refuse = (value) => {
    const words = value === undefined ? null : refusalOf(setting, value, name);
    refusal.textContent = words ?? '';
    refusal.hidden = words === null;
    input.setCustomValidity(words ?? '');
    input.toggleAttribute('aria-invalid', words !== null);
  };
  const show = (value) => {
    if (setting.values) {
      const shown = value ?? (hasDefault ? String(setting.default) : '');
      // A value from the source that is none of its values, shown as it stands until changed.
      input.querySelector('option[data-stray]')?.remove();
      if (shown !== '' && !setting.values.some((one) => String(one) === shown)) {
        const stray = made('option', '', input);
        stray.value = shown;
        stray.textContent = shown;
        stray.dataset.stray = '';
      }
      input.value = shown;
    } else if (setting.type === 'boolean') input.checked = (value ?? String(setting.default ?? false)) === 'true';
    else if (input.ownerDocument.activeElement !== input) input.value = value ?? '';
    refuse(value);
  };
  input.addEventListener(setting.values || setting.type === 'boolean' ? 'change' : 'input', () => {
    const value = read();
    refuse(value);
    change(name, value);
  });
  return { show };
}

export function dialogOf(title) {
  const dialog = made('dialog', 'kz-dialog');
  dialog.setAttribute('aria-label', title);
  const head = made('div', 'kz-dialog-head', dialog);
  made('h2', '', head).textContent = title;
  const body = made('div', 'kz-dialog-body', dialog);
  return { dialog, head, body };
}

// The question before something is taken out, with the safe answer to hand.
export function asking({ words, aside = null, keepWords, kept, removed }) {
  const part = made('div', 'kz-dialog-asking');
  made('p', '', part).textContent = words;
  if (aside) made('p', 'kz-dialog-aside', part).textContent = aside;
  const answers = made('div', 'kz-dialog-actions', part);
  const keep = button('', keepWords, answers);
  keep.addEventListener('click', kept);
  button('kz-dialog-remove-now', say('body.removeNow'), answers).addEventListener('click', removed);
  return { part, keep };
}

// A dialog that answers once, in `resolve`: with what `finish(answer)` is given, or with null when
// it is closed any other way, by Escape or Cancel. { element, head, body, finish, closed, open }:
// `closed()` says whether it has answered, and `open(root, focused)` shows it over the page with
// the focus on `focused`.
export function answeringDialog(title, resolve, className = 'kz-dialog-narrow') {
  const { dialog, head, body } = dialogOf(title);
  if (className) dialog.classList.add(className);
  let done = false;
  const finish = (answer) => {
    if (done) return;
    done = true;
    if (dialog.open) dialog.close();
    dialog.remove();
    resolve(answer);
  };
  dialog.addEventListener('close', () => finish(null));
  return {
    element: dialog,
    head,
    body,
    finish,
    closed: () => done,
    open(root, focused) {
      root.append(dialog);
      dialog.showModal();
      focused?.focus();
    },
  };
}

// The form a dialog's answer is written in, which checks what it holds itself.
export function dialogForm(parent, className = 'kz-dialog-form') {
  const form = made('form', className, parent);
  form.noValidate = true;
  return form;
}

// The answers at the foot of `form` in `dialog`, as answeringDialog() made it: Remove, where
// `removing` says what to ask first, { button, words, aside, keepWords }, then Cancel, and Done,
// which submits the form. Remove puts the question in the form's place, and its keep answer, and
// Escape, take one step back to the form, so that what was written there before asking is not
// lost with the dialog; *Remove now* answers { remove: true }. Gives the Remove button, or null.
export function dialogAnswers(form, dialog, removing = null) {
  const actions = made('div', 'kz-dialog-actions', form);
  const remove = removing === null ? null : button('kz-dialog-remove', removing.button, actions);
  button('', say('body.cancel'), actions).addEventListener('click', () => dialog.finish(null));
  const accept = made('button', 'kz-dialog-accept', actions);
  accept.type = 'submit';
  accept.textContent = say('body.done');
  if (remove === null) return null;
  const backToForm = () => {
    question.replaceWith(form);
    remove.focus();
  };
  const { part: question, keep } = asking({ words: removing.words, aside: removing.aside ?? null, keepWords: removing.keepWords, kept: backToForm, removed: () => dialog.finish({ remove: true }) });
  remove.addEventListener('click', () => {
    form.replaceWith(question);
    keep.focus();
  });
  dialog.element.addEventListener('cancel', (event) => {
    if (!question.isConnected) return;
    event.preventDefault();
    backToForm();
  });
  return remove;
}
