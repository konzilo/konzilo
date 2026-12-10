// The link to the live preview in the same place on every view of the editor (ADR 0032): at the
// start of the right-hand buttons of Sveltia's top bar, and, in a form, which covers that bar, at the
// same place in the form's own, before its Save. The patched Sveltia hands each place as it draws it,
// `konziloTopBar` the top bar's buttons and `konziloFormBar` the word of a save under way, which
// stands just before Save.

import { interfaceLanguage, say } from '../interface-language.js';
import { formOf } from '../lock/keeper.js';
import { liveLink, pageShown, startOf } from './live.js';
import { liveLinkIn } from './live-link.js';
import './live-link.css';

const formIsOpen = (hash) => formOf(hash) !== null || /^#\/collections\/[^/?]+\/new(?:[/?]|$)/.test(hash);

// The question before a form with unsaved changes is left, answered.
const asked = () => new Promise((answer) => {
  const question = document.createElement('dialog');
  question.className = 'konzilo-live-link-question';
  question.setAttribute('aria-labelledby', 'konzilo-live-link-question-heading');
  question.setAttribute('aria-describedby', 'konzilo-live-link-question-words');
  const heading = document.createElement('h2');
  heading.id = 'konzilo-live-link-question-heading';
  heading.textContent = say('preview.leaveTitle');
  const words = document.createElement('p');
  words.id = 'konzilo-live-link-question-words';
  words.textContent = say('preview.leaveWords');
  const actions = document.createElement('div');
  actions.className = 'konzilo-live-link-actions';
  let answered = false;
  const done = (yes) => {
    if (answered) return;
    answered = true;
    if (question.open) question.close();
    question.remove();
    answer(yes);
  };
  const button = (text, yes) => {
    const made = document.createElement('button');
    made.type = 'button';
    made.textContent = text;
    made.addEventListener('click', () => done(yes));
    actions.append(made);
    return made;
  };
  const stay = button(say('preview.stay'), false);
  button(say('preview.leave'), true);
  question.append(heading, words, actions);
  question.addEventListener('close', () => done(false));
  document.body.append(question);
  question.showModal();
  stay.focus();
});

// The draft of the form the link stands in, by Sveltia's own way to it from an element.
const draftAt = (element) => globalThis.konziloCopyHands?.draftAt(element) ?? null;

export function registerLiveLink({ origin, collections, starts }) {
  const start = startOf(starts, interfaceLanguage());
  const words = { name: say('preview.live'), post: say('preview.livePost'), start: say('preview.liveStart'), unsaved: say('preview.liveUnsaved'), refused: say('preview.liveRefused') };
  const link = () => liveLink({ hash: globalThis.location.hash, origin, start, posts: collections, shown: pageShown.get() });

  // A link that draws itself anew as the view and the preview's page change, until it is gone with
  // the bar it stands in, once it has been in it.
  const placed = (shownHere) => {
    const element = liveLinkIn(document, {
      link,
      words,
      modified: () => {
        const draft = draftAt(element);
        return draft !== null && Boolean(globalThis.konziloSveltia?.modified(draft));
      },
      ask: asked,
      keep: async () => {
        const draft = draftAt(element);
        if (draft === null) return;
        draft.interacted = true;
        try {
          await globalThis.konziloSveltia?.saveBackup(draft);
        } catch (error) {
          console.warn(`The draft backup: ${error.message}`);
        }
      },
      go: (href) => globalThis.location.assign(href),
    });
    let drawn = false;
    const follow = () => {
      drawn ||= element.isConnected;
      if (drawn && !element.isConnected) {
        stop();
        globalThis.removeEventListener('hashchange', follow);
        return;
      }
      element.hidden = !shownHere();
      element.follow();
    };
    const stop = pageShown.watch(follow);
    globalThis.addEventListener('hashchange', follow);
    // Drawn once the bar is in the page.
    queueMicrotask(follow);
    return element;
  };

  // The top bar's link stands behind a form, which has its own; and a form's, which Sveltia keeps a
  // moment after the form is left, goes with it.
  globalThis.konziloTopBar = (buttons) => {
    buttons.prepend(placed(() => !formIsOpen(globalThis.location.hash)));
  };
  globalThis.konziloFormBar = (afterIt) => {
    afterIt.before(placed(() => formIsOpen(globalThis.location.hash)));
  };
}
