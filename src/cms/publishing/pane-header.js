// How a pane's language stands, in the pane's header, on a site in several languages (ADR 0064):
// the publish status of that language's file, in a word or two beside the pane's switcher, or that
// the language is disabled for the post, with Sveltia's own action to enable it, in Sveltia's words
// for both, which its switcher and its notice in the pane's body use, so that one act has one word. The patched
// Sveltia hands each pane header's place for it, and the pane's facts each time they change,
// `konziloPaneHeader` (patches.json). Who holds the lock is said once, in the line above the form,
// never here. A site in one language, and a pane that holds the preview, show nothing.

import { made, madeButton } from '../elements.js';
import { languageName, say } from '../interface-language.js';
import { signedInCredential } from '../credential.js';
import { everyFile, filesOf, inPane, readStatus, statusWords, watchedStatus } from './status.js';

// A coming version's form shows its own file's status, a post's and two of its own: that it waits
// for its post, and that it has none (ADR 0098).
const SHORT = { live: 'paneState.live', 'being-published': 'paneState.being', failed: 'paneState.failed', scheduled: 'paneState.scheduled', 'held-back': 'paneState.heldBack', draft: 'paneState.draft', 'waiting-for-post': 'paneState.waitsForPost', 'no-post': 'paneState.noPost' };
// A status whose tone warns, a scheduled post the check foresees refused and one held back that
// will stay held at its moment, says so in words too, never by the dot's colour alone.
const WARNED = { scheduled: 'paneState.scheduledWarned', 'held-back': 'paneState.heldBackWarned', 'waiting-for-post': 'paneState.waitsForPostWarned' };

/**
 * What a pane's header says, from the pane's facts, { several, mode, locale, on, saved, readonly,
 * collection, id }, `id` the post's, undefined for one never saved, `saved` whether the pane's
 * language has a file, `on` whether it is turned on for the post; and the publish status as the
 * service answers it, undefined before it has, null where it cannot be told. Gives null for nothing,
 * { off: true, turnOn } for a language turned off, `turnOn` whether it may be turned on here, or
 * { tone, words } for the status, its tone as the publish status has it.
 */
export function paneState({ several, mode, locale, on, saved, readonly, collection, id }, status) {
  if (!several || mode !== 'edit' || !locale) return null;
  if (!on) return { off: true, turnOn: !readonly };
  if (!saved || !id) return { tone: 'quiet', words: say('paneState.notSaved') };
  if (!status) return null;
  const [post] = inPane(filesOf(everyFile(status), collection, id), locale);
  // A save the service has not seen yet.
  const shown = post ?? { status: 'being-published', stillShown: false };
  const { tone } = statusWords(shown);
  const words = (tone === 'bad' && WARNED[shown.status]) || SHORT[shown.status] || SHORT['being-published'];
  return { tone, words: say(words) };
}

// The publish status every pane header shows, read while one is drawn and kept for the next.
const headers = new Set();
let latest;
let watch = null;
const follow = (header) => {
  headers.add(header);
  header(latest);
  watch ??= watchedStatus({
    read: () => readStatus({ credential: signedInCredential }),
    changed: (status) => {
      latest = status;
      for (const one of headers) one(status);
    },
  });
  return () => {
    headers.delete(header);
    if (headers.size > 0) return;
    watch?.close();
    watch = null;
  };
};

// What the header shows in its place, `holder`: the status, its dot and its words, the language
// named for a screen reader; or that the language is disabled, with a button to enable it. Drawn only
// where it changes, in a line that stays, so that a screen reader is told of a change once, and a
// focused button keeps the focus while the status is read again.
const drawn = new WeakMap();
function draw(holder, facts, state) {
  const key = JSON.stringify([facts.locale, state]);
  if (drawn.get(holder) === key) return;
  drawn.set(holder, key);
  holder.hidden = state === null;
  if (state === null) {
    holder.replaceChildren();
    return;
  }
  holder.querySelector('.konzilo-pane-state-enable')?.remove();
  let line = holder.querySelector('.konzilo-pane-state-line');
  if (!line) {
    line = made('span', 'konzilo-pane-state-line', holder);
    line.setAttribute('role', 'status');
  }
  line.replaceChildren();
  delete line.dataset.tone;
  delete line.dataset.state;
  const language = languageName(facts.locale);
  if (!state.off) {
    line.dataset.tone = state.tone;
    made('span', 'konzilo-pane-state-dot', line).setAttribute('aria-hidden', 'true');
  } else line.dataset.state = 'off';
  made('span', 'konzilo-pane-state-unseen', line, `${languageName(facts.locale, { alone: true })}: `);
  made('span', null, line, state.off ? say('paneState.disabled') : state.words);
  if (state.off && state.turnOn) madeButton('konzilo-pane-state-enable', say('paneState.enable'), holder, facts.turnOn, say('paneState.enableLanguage', { language }));
}

// Each pane header's place, `holder`, as the patched Sveltia hands it with the pane's facts, again
// whenever they change; gives what lets go of it, which Sveltia calls before the next and as the
// header goes.
export function registerPaneHeader() {
  globalThis.konziloPaneHeader = (holder, facts) => {
    if (!facts.several || facts.mode !== 'edit') {
      draw(holder, facts, null);
      return undefined;
    }
    return follow((status) => draw(holder, facts, paneState(facts, status)));
  };
}
