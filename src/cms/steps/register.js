// A form opened before the site's code changed (ADR 0091): at Save, after every other check, what it
// saves is brought to the shape of the code in use (forward.js), and its editor is asked, once, to
// reload, so that the form shows the fields the code now has. A save the steps cannot bring forward
// is refused, naming the step, and nothing is saved in the old shape. It draws its question as the
// lock's are drawn (lock/lock.css).

import { signedInCredential } from '../credential.js';
import { made, madeButton } from '../elements.js';
import { say } from '../interface-language.js';
import { refuseAtSave, wordsShown } from '../refusals.js';
import { broughtForward, NotBrought } from './forward.js';

export function registerSteps(CMS, config, { ask = (...args) => globalThis.fetch(...args), credential = signedInCredential } = {}) {
  const own = config.konzilo?.steps ?? 0;
  let asked = false;

  // The question over the page, which says why, and leaves the editor to choose when.
  const askToReload = () => {
    if (asked) return;
    asked = true;
    const dialog = made('dialog', 'konzilo-lock-dialog');
    const heading = made('h2', '', dialog, say('steps.reloadTitle'));
    const told = made('p', '', dialog, say('steps.reloadText'));
    heading.id = 'konzilo-steps-heading';
    told.id = 'konzilo-steps-told';
    dialog.setAttribute('aria-labelledby', heading.id);
    dialog.setAttribute('aria-describedby', told.id);
    const actions = made('div', 'konzilo-lock-actions', dialog);
    madeButton('konzilo-lock-button', say('steps.reload'), actions, () => globalThis.location.reload());
    madeButton('konzilo-lock-button', say('steps.later'), actions, () => dialog.close());
    document.body.append(dialog);
    dialog.showModal();
    actions.firstElementChild?.focus();
  };

  CMS.registerEventListener({
    name: 'preSave',
    handler: async ({ entry }) => {
      let brought;
      try {
        brought = await broughtForward(entry, { own, ask, credential });
      } catch (error) {
        if (error instanceof NotBrought) refuseAtSave(wordsShown(error.refusal), say('steps.refused'));
        throw error;
      }
      if (brought === null) return undefined;
      // Once the save is under way, so that the question never stands in its way.
      setTimeout(askToReload, 0);
      return brought;
    },
  });
}
