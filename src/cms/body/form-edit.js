// The dialog for a form: for a new one from `/form`, and behind the pen on one that stands, where
// it can also be taken out, which asks first. It chooses the form by its label among those the
// site declares and, where the chosen form allows it, takes its button's text, empty for the
// form's own; choosing a form that allows none drops the text (ADR 0045). It gives
// { name, button } or { remove: true } when an answer is reached, and null when it was left,
// with nothing changed.

import { answeringDialog, dialogAnswers, dialogForm, selectRow, textRow } from './dialog.js';
import { allowsButton } from './forms.js';
import { say } from '../interface-language.js';

// `forms`: the names the site declares, in its order; `labels`: each one's label in the
// interface language, its name where it has none; `editable` as allowsButton() takes it.
export function editForm({ form = null, forms, labels = {}, editable = {}, root = document.body }) {
  return new Promise((resolve) => {
    const dialog = answeringDialog(say(form === null ? 'body.formAdd' : 'body.formEdit'), resolve);

    const shape = dialogForm(dialog.body);
    const which = selectRow(shape, say('body.formWhich'), forms.map((name) => [name, labels[name] ?? name]));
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
    dialogAnswers(shape, dialog, form === null ? null : { button: say('body.formRemove'), words: say('body.formRemoveAsk'), keepWords: say('body.formKeep') });

    shape.addEventListener('submit', (event) => {
      event.preventDefault();
      const written = allowsButton(which.value, editable) ? text.value.trim() : '';
      dialog.finish({ name: which.value, button: written === '' ? null : written });
    });

    dialog.open(root, which);
  });
}
