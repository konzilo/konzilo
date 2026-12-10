// The link to the live preview in the same place on every view of the editor (ADR 0032): at the
// start of the right-hand buttons of Sveltia's top bar, and, in a form, which covers that bar, at the
// same place in the form's own, before its Save. The patched Sveltia hands each place as it draws it,
// `konziloTopBar` the top bar's buttons and `konziloFormBar` the word of a save under way, which
// stands just before Save.

import { interfaceLanguage, say } from '../interface-language.js';
import { formOf } from '../lock/keeper.js';
import { ask } from '../question.js';
import { folderOf, isNewEntry, liveLink, pageShown, startOf } from './live.js';
import { liveLinkIn } from './live-link.js';
import './live-link.css';

const formIsOpen = (hash) => formOf(hash) !== null || isNewEntry(hash);

// The question before a form with unsaved changes is left: whether to leave, the focus starting on
// staying.
const asked = async () => (await ask({
  title: say('preview.leaveTitle'),
  words: say('preview.leaveWords'),
  answers: [{ words: say('preview.stay'), answer: false, first: true }, { words: say('preview.leave'), answer: true }],
})) === true;

// The draft of the form the link stands in, by Sveltia's own way to it from an element.
const draftAt = (element) => globalThis.konziloCopyHands?.draftAt(element) ?? null;

export function registerLiveLink({ origin, collections, starts, folders }) {
  const start = startOf(starts, interfaceLanguage());
  const folder = folderOf(folders, interfaceLanguage());
  const words = { name: say('preview.live'), post: say('preview.livePost'), start: say('preview.liveStart'), unsaved: say('preview.liveUnsaved'), refused: say('preview.liveRefused') };
  const link = () => liveLink({ hash: globalThis.location.hash, origin, start, posts: collections, folder, shown: pageShown.get() });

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
