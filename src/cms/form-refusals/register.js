// The count of a page's refusals beside Save, in every form with a body, of the structure field
// and of the Crepe field alike (ADR 0097): it tells the editor's one list of the open form's
// refusals (list.js) of the bodies the form holds as they stand, in every language it holds, draws
// the count from the list, and leads to each refused block in turn (lead.js).
//
// The bodies are read from Sveltia's draft of the form, by Sveltia's own way to it from an
// element of the form (patches.json), a few times a second while the form is open: the draft says
// nothing when it changes, and holds every language's body, those of a language no pane shows and
// of a field Sveltia has not drawn yet among them.

import { inFormBar } from '../form-bar.js';
import { say } from '../interface-language.js';
import { refusalsCount } from './count.js';
import { bodiesIn } from './draft.js';
import { leader } from './lead.js';
import { openRefusals } from './list.js';
import './count.css';

// Often enough that the count follows a change within a moment, and no work while nothing changes.
const LOOKS_EVERY = 250;
// Nearest Save of what stands in a form's bar.
const NEAREST_SAVE = 10;

// The element Sveltia draws the body's field in, in the form of a language, or of the one form of a
// site in one language, or null where none is shown.
const fieldOf = (locale) => document.querySelector(locale === null ? '[data-key-path="body"]' : `[data-locale="${CSS.escape(locale)}"] [data-key-path="body"]`);

// `bodies`: each collection's body by the collection's name, as the configuration has it
// (body/register.js). `list`: the list of the open form's refusals.
export function registerRefusalsCount({ bodies, list = openRefusals }) {
  const draftAt = (element) => globalThis.konziloCopyHands?.draftAt(element) ?? null;
  // The early check of one body, loaded when the first form with a body opens.
  const checks = new Map();
  const checkOf = (body) => {
    if (!checks.has(body)) checks.set(body, (text) => import('../body/pre-save.js').then(({ earlyRefusalsOf }) => earlyRefusalsOf(text, body)));
    return checks.get(body);
  };
  const words = { one: say('body.problemsOne'), many: (n) => say('body.problemsMany', { n }), next: say('body.problemsNext') };
  // The count of the form that is open: a form left stays in the page a moment after the next is
  // drawn.
  let newest = null;

  inFormBar((afterIt) => {
    const element = refusalsCount(document, { count: () => list.refusals().length, words, lead: leader({ refusals: list.refusals, fieldOf }) });
    afterIt.before(element);
    newest = element;
    let drawn = false;
    let timer = null;
    let ends = [];
    // The form's bodies as they stand, until the bar is gone, once it has been in the page.
    const look = () => {
      drawn ||= element.isConnected;
      if (newest !== element || (drawn && !element.isConnected)) {
        clearInterval(timer);
        for (const end of ends) end();
        if (newest !== element) return;
        newest = null;
        list.form(null);
        return;
      }
      const draft = draftAt(element);
      const body = draft ? bodies.get(draft.collectionName) : null;
      list.form(body ? { bodies: bodiesIn(draft), check: checkOf(body) } : null);
    };
    timer = setInterval(look, LOOKS_EVERY);
    ends = [list.watch(() => element.follow()), list.asked(look)];
    // Read first once the bar is in the page.
    queueMicrotask(look);
  }, NEAREST_SAVE);
}
