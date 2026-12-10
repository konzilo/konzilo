// The editor's one question in a dialog of its own, where Sveltia has none to ask with: before a
// copy from another language writes over what a field holds (copy/register.js), and before a form
// with unsaved changes is left for the live preview (preview/live-link-register.js). One dialog,
// drawn in Sveltia's colours, so that it follows light and dark mode, its heading naming it and its
// words describing it, each answer a button, where the focus starts on the one given, and Escape
// answers none.

import { made, madeButton } from './elements.js';
import './question.css';

let question = null;
let actions = null;
function questionDialog() {
  if (question) return question;
  question = made('dialog', 'konzilo-question');
  question.setAttribute('aria-labelledby', 'konzilo-question-heading');
  question.setAttribute('aria-describedby', 'konzilo-question-words');
  made('h2', null, question, '').id = 'konzilo-question-heading';
  made('p', null, question, '').id = 'konzilo-question-words';
  actions = made('div', 'konzilo-question-actions', question);
  return question;
}

/**
 * Asks a question, and gives the answer chosen, or null where the dialog was closed without one.
 * @param {object} asked
 * @param {string} asked.title the question
 * @param {string} asked.words what it is about
 * @param {Array<{ words: string, answer: *, danger?: boolean, first?: boolean }>} asked.answers
 *   the buttons, in their order, `danger` for one that writes over or loses something, set apart,
 *   and `first` for the one the focus starts on, the first where none is
 * @returns {Promise<*>}
 */
export function ask({ title, words, answers }) {
  const dialog = questionDialog();
  return new Promise((answer) => {
    dialog.querySelector('h2').textContent = title;
    dialog.querySelector('p').textContent = words;
    actions.replaceChildren();
    let answered = false;
    const done = (chosen) => {
      if (answered) return;
      answered = true;
      if (dialog.open) dialog.close();
      answer(chosen);
    };
    const buttons = answers.map((one) => madeButton(`konzilo-question-button${one.danger ? ' konzilo-question-button-danger' : ''}`, one.words, actions, () => done(one.answer)));
    dialog.onclose = () => done(null);
    if (!dialog.isConnected) document.body.append(dialog);
    dialog.showModal();
    buttons[Math.max(0, answers.findIndex((one) => one.first))].focus();
  });
}
