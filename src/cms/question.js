// The editor's one question in a dialog of its own, where Sveltia has none to ask with: before a
// copy from another language writes over what a field holds (copy/register.js), before a form
// with unsaved changes is left for the live preview (preview/live-link-register.js), and before a
// post is unpublished (post-status/register.js). Each is a confirmation, which interrupts the work
// and asks for an answer before anything is done, so it is an alert dialog (WAI-ARIA Authoring
// Practices, Alert Dialog), as Sveltia's own confirmations are: one dialog, drawn in Sveltia's
// colours, so that it follows light and dark mode, its heading naming it and its words describing
// it, each answer a button, where the focus starts on the one given, and Escape answers none.
//
// A question with one choice to make among several, such as what a new coming version begins
// from, is asked by choose(): the choices are radio buttons in a group named by its legend, one
// chosen at first, where the focus starts, under them a button that leaves and one that goes on
// with what is chosen, which Enter presses too, and Escape leaves.

import { made, madeButton } from './elements.js';
import './question.css';

let question = null;
let actions = null;
function questionDialog() {
  if (question) return question;
  question = made('dialog', 'kz-question');
  question.setAttribute('role', 'alertdialog');
  question.setAttribute('aria-labelledby', 'konzilo-question-heading');
  question.setAttribute('aria-describedby', 'konzilo-question-words');
  made('h2', null, question, '').id = 'konzilo-question-heading';
  made('p', null, question, '').id = 'konzilo-question-words';
  actions = made('div', 'kz-question-actions', question);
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
    const buttons = answers.map((one) => madeButton(`kz-question-button${one.danger ? ' kz-question-button-danger' : ''}`, one.words, actions, () => done(one.answer)));
    // Told a moment after the dialog closes, so what comes while it is open is of the question before.
    dialog.onclose = () => {
      if (!dialog.open) done(null);
    };
    if (!dialog.isConnected) document.body.append(dialog);
    dialog.showModal();
    buttons[Math.max(0, answers.findIndex((one) => one.first))].focus();
  });
}

let choice = null;

/**
 * Asks for one choice among several, and gives the value of the one chosen, or null where the
 * dialog was left without one.
 * @param {object} asked
 * @param {string} asked.title what is asked
 * @param {string} [asked.words] what it is about, where there is more to say
 * @param {string} asked.legend what the choices are of, which names their group
 * @param {Array<{ words: string, value: * }>} asked.choices the choices, in their order
 * @param {*} asked.chosen the value of the one chosen at first
 * @param {string} asked.go the words of the button that goes on with what is chosen
 * @param {string} asked.cancel the words of the button that leaves
 * @returns {Promise<*>}
 */
export function choose({ title, words = '', legend, choices, chosen, go, cancel }) {
  choice?.remove();
  const dialog = made('dialog', 'kz-question kz-choice');
  choice = dialog;
  dialog.setAttribute('aria-labelledby', 'konzilo-choice-heading');
  made('h2', null, dialog, title).id = 'konzilo-choice-heading';
  if (words !== '') {
    made('p', null, dialog, words).id = 'konzilo-choice-words';
    dialog.setAttribute('aria-describedby', 'konzilo-choice-words');
  }
  const form = made('form', null, dialog);
  const group = made('fieldset', 'kz-choice-group', form);
  made('legend', null, group, legend);
  const radios = choices.map((one, at) => {
    const label = made('label', 'kz-choice-one', group);
    const radio = made('input', null, label);
    radio.type = 'radio';
    radio.name = 'konzilo-choice';
    radio.value = String(at);
    radio.checked = one.value === chosen;
    made('span', null, label, one.words);
    return radio;
  });
  if (!radios.some((radio) => radio.checked) && radios.length > 0) radios[0].checked = true;
  const buttons = made('div', 'kz-question-actions', form);
  return new Promise((answer) => {
    let answered = false;
    const done = (value) => {
      if (answered) return;
      answered = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      answer(value);
    };
    madeButton('kz-question-button', cancel, buttons, () => done(null));
    made('button', 'kz-question-button kz-choice-go', buttons, go).type = 'submit';
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const at = radios.findIndex((radio) => radio.checked);
      done(at === -1 ? null : choices[at].value);
    });
    // Enter on a choice goes on with it in every engine, whichever of them submit a form from a
    // radio button by themselves.
    group.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      form.requestSubmit();
    });
    dialog.onclose = () => done(null);
    document.body.append(dialog);
    dialog.showModal();
    radios.find((radio) => radio.checked)?.focus();
  });
}
