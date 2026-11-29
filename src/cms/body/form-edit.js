// The dialog for a form: for a new one from `/form`, and behind the pen on one that stands, where
// it can also be taken out, which asks first. It chooses the form by its label among those the
// site declares and, where the chosen form allows it, takes its button's text, empty for the
// form's own; choosing a form that allows none drops the text (ADR 0045). It gives
// { name, button } or { remove: true } when an answer is reached, and null when it was left,
// with nothing changed.

import { asking, button, dialogOf, made, textRow } from './dialog.js';
import { allowsButton } from './forms.js';
import { say } from '../interface-language.js';

// `forms`: the names the site declares, in its order; `labels`: each one's label in the
// interface language, its name where it has none; `editable` as allowsButton() takes it.
export function editForm({ form = null, forms, labels = {}, editable = {}, root = document.body }) {
  return new Promise((resolve) => {
    const { dialog, body } = dialogOf(say(form === null ? 'body.formAdd' : 'body.formEdit'));
    dialog.classList.add('konzilo-dialog-narrow');

    let done = false;
    const finish = (answer) => {
      if (done) return;
      done = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(answer);
    };
    dialog.addEventListener('close', () => finish(null));

    const shape = made('form', 'konzilo-dialog-form', body);
    shape.noValidate = true;
    const row = made('label', 'konzilo-dialog-row', shape);
    made('span', '', row).textContent = say('body.formWhich');
    const which = made('select', '', row);
    for (const name of forms) {
      const option = made('option', '', which);
      option.value = name;
      option.textContent = labels[name] ?? name;
    }
    which.value = form?.name ?? forms[0];
    const text = textRow(shape, say('body.formButton'));
    text.value = form?.button ?? '';
    text.placeholder = say('body.formButtonOwn');
    const textRowOf = text.closest('label');
    const showText = () => {
      textRowOf.hidden = !allowsButton(which.value, editable);
    };
    which.addEventListener('change', () => {
      if (!allowsButton(which.value, editable)) text.value = '';
      showText();
    });
    showText();

    const actions = made('div', 'konzilo-dialog-actions', shape);
    const remove = form === null ? null : button('konzilo-dialog-remove', say('body.formRemove'), actions);
    button('', say('body.cancel'), actions).addEventListener('click', () => finish(null));
    const accept = made('button', 'konzilo-dialog-accept', actions);
    accept.type = 'submit';
    accept.textContent = say('body.done');

    shape.addEventListener('submit', (event) => {
      event.preventDefault();
      const written = allowsButton(which.value, editable) ? text.value.trim() : '';
      finish({ name: which.value, button: written === '' ? null : written });
    });

    if (remove) {
      const backToForm = () => {
        question.replaceWith(shape);
        remove.focus();
      };
      const { part: question, keep } = asking({ words: say('body.formRemoveAsk'), keepWords: say('body.formKeep'), kept: backToForm, removed: () => finish({ remove: true }) });
      remove.addEventListener('click', () => {
        shape.replaceWith(question);
        keep.focus();
      });
      // Escape takes one step back, so what was chosen before asking is not lost with the dialog.
      dialog.addEventListener('cancel', (event) => {
        if (!question.isConnected) return;
        event.preventDefault();
        backToForm();
      });
    }

    root.append(dialog);
    dialog.showModal();
    which.focus();
  });
}
