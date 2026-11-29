// The dialog behind the pen on a gallery (ADR 0055): its images in their order, each with its alt
// text, its focal point, which *Focal point…* moves in a dialog of its own by the `frames` of the
// site's aspect ratios (image/focal-point.js), a way to move or remove each, to add more and to
// take the gallery out, which asks first. Nothing changes until it is done, so an image goes from
// its row without asking. It gives { images } in their new order, as they were handed in with the
// alt text as written and the focal point, `focalPoint`, as moved, { remove: true }, or null when
// it was left. `choose` gives more images, or null where there is no library.

import { answeringDialog, button, dialogAnswers, dialogForm, made } from './dialog.js';
import { moveFocalPoint } from '../image/focal-point.js';
import { say } from '../interface-language.js';

export function editGallery({ images, choose = null, picture = null, frames = [], root = document.body }) {
  return new Promise((resolve) => {
    const dialog = answeringDialog(say('body.galleryEdit'), resolve, 'konzilo-gallery-editing');

    const form = dialogForm(dialog.body, 'konzilo-gallery-form');
    const list = made('ul', 'konzilo-gallery-rows', form);
    const rows = new Map();

    let dragged = null;
    const clearMark = () => {
      for (const marked of list.querySelectorAll('[data-drop]')) delete marked.dataset.drop;
    };
    // The row under the pointer, and which side of it.
    const landingOf = ({ target, clientY }) => {
      const row = target.closest?.('.konzilo-gallery-row');
      if (!row) return null;
      const { top, height } = row.getBoundingClientRect();
      return { row, after: clientY >= top + height / 2 };
    };

    const addRow = (entry) => {
      const row = made('li', 'konzilo-gallery-row', list);
      // Only the handle drags: Firefox lets no field in something draggable take the mouse.
      const handle = made('span', 'konzilo-gallery-handle', row);
      handle.textContent = '≡';
      handle.title = say('body.galleryDrag');
      handle.setAttribute('aria-hidden', 'true');
      handle.draggable = true;
      handle.addEventListener('dragstart', (event) => {
        dragged = row;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-konzilo-row', '');
        event.dataTransfer.setDragImage(row, 20, 20);
      });

      const thumbnail = made('img', 'konzilo-gallery-thumbnail', row);
      thumbnail.alt = '';
      const shown = Promise.resolve(picture?.(entry.src)).catch(() => null);
      void shown.then((address) => {
        if (address) thumbnail.src = address;
      });

      const label = made('label', 'konzilo-gallery-alt', row);
      made('span', '', label).textContent = say('body.alt');
      const input = made('input', '', label);
      input.type = 'text';
      input.value = entry.alt;
      input.addEventListener('input', () => input.removeAttribute('aria-invalid'));

      // The keyboard stays with the row, on the way back once it has reached an end.
      const move = (className, words, sign, shift) => {
        const control = button(className, sign, row);
        control.title = words;
        control.setAttribute('aria-label', words);
        control.addEventListener('click', () => {
          shift();
          control.focus();
          if (document.activeElement !== control) row.querySelector(className === 'konzilo-gallery-up' ? '.konzilo-gallery-down' : '.konzilo-gallery-up').focus();
        });
      };
      move('konzilo-gallery-up', say('body.imageEarlier'), '↑', () => row.previousElementSibling?.before(row));
      move('konzilo-gallery-down', say('body.imageLater'), '↓', () => row.nextElementSibling?.after(row));

      // Its focal point, moved over its picture, where there is one to show.
      const held = { focalPoint: entry.focalPoint ?? null };
      const focal = button('konzilo-gallery-focal', '⌖', row);
      focal.title = say('image.focalPointEdit');
      focal.setAttribute('aria-label', say('image.focalPointEdit'));
      focal.addEventListener('click', async () => {
        const address = await shown;
        if (!address) return;
        const answer = await moveFocalPoint({ address, focalPoint: held.focalPoint, frames });
        if (answer !== null) held.focalPoint = answer.focalPoint;
        focal.focus();
      });

      const remove = button('konzilo-gallery-row-remove', '✕', row);
      remove.title = say('body.imageRemove');
      remove.setAttribute('aria-label', say('body.imageRemove'));
      remove.addEventListener('click', () => {
        rows.delete(row);
        row.remove();
      });
      rows.set(row, { entry, input, held });
    };
    for (const entry of images) addRow(entry);

    // WebKit takes no drop where this is not said on the way in, as well as on the way over.
    list.addEventListener('dragenter', (event) => {
      if (dragged === null) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    });
    list.addEventListener('dragover', (event) => {
      if (dragged === null) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      clearMark();
      const landing = landingOf(event);
      if (landing) landing.row.dataset.drop = landing.after ? 'after' : 'before';
    });
    list.addEventListener('drop', (event) => {
      if (dragged === null) return;
      event.preventDefault();
      const landing = landingOf(event);
      if (landing && landing.row !== dragged) {
        if (landing.after) landing.row.after(dragged);
        else landing.row.before(dragged);
      }
      clearMark();
      dragged = null;
    });
    list.addEventListener('dragend', () => {
      clearMark();
      dragged = null;
    });

    if (choose) {
      button('konzilo-gallery-add', say('body.galleryAdd'), form).addEventListener('click', async () => {
        const chosen = await choose();
        for (const entry of chosen ?? []) addRow(entry);
      });
    }
    const note = made('p', 'konzilo-dialog-note', form);
    note.setAttribute('role', 'alert');
    dialogAnswers(form, dialog, { button: say('body.galleryRemove'), words: say('body.galleryRemoveAsk'), aside: say('body.imageRemoveAside'), keepWords: say('body.galleryKeep') });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const ordered = [...list.children].map((row) => rows.get(row));
      const blank = ordered.filter(({ input }) => input.value.trim() === '');
      for (const { input } of blank) input.setAttribute('aria-invalid', 'true');
      if (blank.length > 0) {
        note.textContent = say('body.noAlt');
        blank[0].input.focus();
        return;
      }
      dialog.finish({ images: ordered.map(({ entry, input, held }) => ({ ...entry, alt: input.value.trim(), focalPoint: held.focalPoint })) });
    });

    dialog.open(root);
  });
}
