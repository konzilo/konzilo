// The dialog for an embed's address: for a new one from `/embed`, and behind the pen on one that
// stands, where it can also be taken out, which asks first. It takes no address the site could not
// embed, in the site's words. It gives { address } or { remove: true } when an answer is reached,
// and null when it was left, with nothing changed.

import { embedOf } from '../../format/embeds.js';
import rules from '../../format/rules.json' with { type: 'json' };
import { answeringDialog, capitalised, dialogAnswers, dialogForm, made, textRow } from './dialog.js';
import { wordsShown } from '../refusals.js';
import { say } from '../interface-language.js';

export function editEmbed({ address = null, root = document.body } = {}) {
  return new Promise((resolve) => {
    const dialog = answeringDialog(say(address === null ? 'body.embedAdd' : 'body.embedEdit'), resolve);

    const form = dialogForm(dialog.body);
    const field = textRow(form, say('body.embedAddress'), { required: true });
    field.value = address ?? '';
    field.spellcheck = false;
    const names = Object.values(rules.embeds.services).map(({ name }) => name).join(', ');
    made('p', 'konzilo-dialog-aside', form).textContent = say('body.embedServices', { names });
    const note = made('p', 'konzilo-dialog-note', form);
    note.setAttribute('role', 'alert');
    dialogAnswers(form, dialog, address === null ? null : { button: say('body.embedRemove'), words: say('body.embedRemoveAsk'), keepWords: say('body.embedKeep') });

    field.addEventListener('input', () => {
      note.textContent = '';
      field.removeAttribute('aria-invalid');
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const written = field.value.trim();
      const refused = written === '' ? say('body.embedNoAddress') : wordsShown(embedOf(written, rules).reason);
      if (!refused) {
        dialog.finish({ address: written });
        return;
      }
      note.textContent = capitalised(refused);
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    });

    dialog.open(root, field);
    field.setSelectionRange(field.value.length, field.value.length);
  });
}
