// The dialog behind the button on an image in the field: its alt text, its focal point, and taking
// it out, which asks first. It gives { alt, focalPoint } or { remove: true } when an answer is
// reached, and null when it was left, with nothing changed. `address` is the picture to describe,
// when there is one to show, on which the focal point `focalPoint`, { x, y } or null, is moved by the `frames` of
// the site's aspect ratios (ADR 0055, image/focal-point.js).

import { answeringDialog, dialogAnswers, dialogForm, made, textRow } from './dialog.js';
import { focalPointPicker } from '../image/focal-point.js';
import { say } from '../interface-language.js';

export function editImage({ alt, address = null, focalPoint = null, frames = [], root = document.body }) {
  return new Promise((resolve) => {
    const dialog = answeringDialog(say('body.imageEdit'), resolve);

    const picker = address === null ? null : focalPointPicker(dialog.body, { address, focalPoint, frames });

    const form = dialogForm(dialog.body);
    const field = textRow(form, say('body.alt'), { required: true });
    field.value = alt;
    const note = made('p', 'konzilo-dialog-note', form);
    note.setAttribute('role', 'alert');
    dialogAnswers(form, dialog, { button: say('body.imageRemove'), words: say('body.imageRemoveAsk'), aside: say('body.imageRemoveAside'), keepWords: say('body.imageKeep') });

    field.addEventListener('input', () => {
      note.textContent = '';
      field.removeAttribute('aria-invalid');
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const written = field.value.trim();
      if (written !== '') {
        dialog.finish({ alt: written, focalPoint: picker ? picker.read() : focalPoint });
        return;
      }
      note.textContent = say('body.noAlt');
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    });

    dialog.open(root, field);
    field.setSelectionRange(alt.length, alt.length);
  });
}
