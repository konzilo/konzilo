// Copying from another language's form, on a site in several languages (ADR 0064): a field, a
// field group or the whole post, the core's own fields and Sveltia's alike (plan.js), as unsaved
// changes in the values Sveltia's own copy writes, which Revert Changes takes back. It fills only
// the fields that are empty, and asks before it writes over one that holds something.
//
// The patched Sveltia hands its own copy to the core, `konziloCopying` for whether a field's or a
// pane's *Copy from* has anything to copy and `konziloCopyFrom` for the copy itself, from its
// field's menu and its pane header's; and a way to the draft of the form an element is drawn in,
// and its notice of a copy, `konziloCopyHands`, through which a field group's menu copies too
// (patches.json). Sveltia's *Translate from* is left as it is.

import { made, madeButton } from '../elements.js';
import { interfaceLanguage, languageName, say } from '../interface-language.js';
import { applyCopy, copyPlan } from './plan.js';
import './copy.css';

const hands = () => globalThis.konziloCopyHands;

// What a copy from `sourceLanguage` into `targetLanguage` would change in the draft, of the field
// or group at `keyPath`, or of the whole post: nothing while either language is off for the post.
function planOf(draft, { sourceLanguage, targetLanguage, keyPath = '' }) {
  if (!draft?.currentLocales?.[sourceLanguage] || !draft.currentLocales[targetLanguage]) return [];
  return copyPlan({ fields: draft.fields, source: draft.currentValues?.[sourceLanguage], target: draft.currentValues?.[targetLanguage], keyPath });
}

// The fields named in a list in the interface language: `A, B and C`.
const listed = (labels) => new Intl.ListFormat(interfaceLanguage(), { type: 'conjunction' }).format(labels);

// The question before a copy writes over what a language holds: whether to write over it, or,
// where the copy fills empty fields too, to fill those alone. Gives 'over', 'empty' or null.
let question = null;
let actions = null;
function questionDialog() {
  if (question) return question;
  question = made('dialog', 'konzilo-copy-question');
  question.setAttribute('aria-labelledby', 'konzilo-copy-heading');
  question.setAttribute('aria-describedby', 'konzilo-copy-words');
  made('h2', null, question, '').id = 'konzilo-copy-heading';
  made('p', null, question, '').id = 'konzilo-copy-words';
  actions = made('div', 'konzilo-copy-actions', question);
  return question;
}
function ask({ over, fills, sourceLanguage, targetLanguage }) {
  const dialog = questionDialog();
  return new Promise((answer) => {
    const language = languageName(targetLanguage);
    const source = languageName(sourceLanguage);
    const fields = listed(over.map((unit) => unit.label));
    dialog.querySelector('h2').textContent = say('copy.title');
    dialog.querySelector('p').textContent = `${say(over.length === 1 ? 'copy.heldOne' : 'copy.heldMany', { fields, language })} ${say(fills > 0 ? 'copy.fillsEmpty' : 'copy.writesOver', { source })}`;
    actions.replaceChildren();
    let answered = false;
    const done = (chosen) => {
      if (answered) return;
      answered = true;
      if (dialog.open) dialog.close();
      answer(chosen);
    };
    const cancel = madeButton('konzilo-copy-button', say('copy.cancel'), actions, () => done(null));
    const empty = fills > 0 ? madeButton('konzilo-copy-button', say('copy.emptyOnly'), actions, () => done('empty')) : null;
    madeButton('konzilo-copy-button konzilo-copy-button-over', say(fills > 0 ? 'copy.overToo' : 'copy.over'), actions, () => done('over'));
    dialog.onclose = () => done(null);
    if (!dialog.isConnected) document.body.append(dialog);
    dialog.showModal();
    // What changes nothing written is where the focus starts.
    (empty ?? cancel).focus();
  });
}

/**
 * Copies into a form's language from another, as unsaved changes: the empty fields, and, where the
 * editor answers so, those that hold something of their own.
 * @param {object} copy
 * @param {object} copy.draft Sveltia's draft of the form
 * @param {{ sourceLanguage: string, targetLanguage: string, keyPath?: string }} copy.options
 * @param {(status: string, message: string, count: number, sourceLanguage: string) => void} [copy.told]
 *   Sveltia's notice of a copy
 */
export async function copyFrom({ draft, options, told = hands()?.told }) {
  const plan = planOf(draft, options);
  const tell = (status, message, count) => told?.(status, message, count, options.sourceLanguage);
  if (plan.length === 0) {
    tell('info', 'copy.none', 0);
    return;
  }
  const over = plan.filter((unit) => unit.over);
  let answer = 'over';
  if (over.length > 0) {
    answer = await ask({ over, fills: plan.length - over.length, ...options });
    if (answer === null) return;
  }
  // The form as it stands once the question is answered.
  const chosen = planOf(draft, options).filter((unit) => answer === 'over' || !unit.over);
  applyCopy(draft.currentValues[options.targetLanguage], chosen);
  tell('success', 'copy.complete', chosen.length);
}

/**
 * The languages a field or a group drawn at `element` may be copied from, each whether the copy has
 * anything to copy: every other language of the form, where the field is written in each.
 * @param {Element} element an element of the field, in its pane
 * @param {string} keyPath the field's or group's key path
 * @param {string} locale the language of the field's pane
 * @returns {Array<{ locale: string, label: string, copies: boolean, copy: () => Promise<void> }>}
 */
export function copiesInto(element, keyPath, locale) {
  const draft = hands()?.draftAt(element);
  if (!draft || !locale) return [];
  return Object.keys(draft.currentLocales ?? {}).filter((one) => one !== locale).map((sourceLanguage) => {
    const options = { sourceLanguage, targetLanguage: locale, keyPath };
    return {
      locale: sourceLanguage,
      label: say('copy.from', { language: languageName(sourceLanguage) }),
      copies: planOf(draft, options).length > 0,
      copy: () => copyFrom({ draft, options }),
    };
  });
}

export function registerCopy() {
  globalThis.konziloCopying = ({ draft, options }) => Object.fromEntries(planOf(draft, options).map((unit) => [unit.key, { value: unit.values, format: 'plain' }]));
  globalThis.konziloCopyFrom = copyFrom;
}
