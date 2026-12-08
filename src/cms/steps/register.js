// A form across a change of the site's code (ADR 0091): at Save, after every other check, what it
// saves is brought to the shape of the code in use (forward.js), and once the save has gone in, its
// editor is asked, once, to load the page again, so that the form shows its fields as they are now.
// A save the steps cannot bring forward, or one with something to bring forward that the service
// cannot be asked about, is refused, and nothing is saved in an older shape; on a site with no
// steps, or where the form and the source are at the code's last step, the service is not asked. A form whose file only the steps' save changed since it
// opened is not refused as older than the latest (alone.js). It draws its question as the lock's
// are drawn (lock/lock.css).

import { signedInCredential } from '../credential.js';
import { made, madeButton } from '../elements.js';
import { revisionsPage } from '../history/client.js';
import { say } from '../interface-language.js';
import { refuseAtSave, wordsShown } from '../refusals.js';
import { sourceOf, sourceReader } from '../source.js';
import { savedByStepsAlone } from './alone.js';
import { broughtForward, codeStepOf, NotBrought, sourceStepOf } from './forward.js';

// `config`: Sveltia's configuration, which names the source. `own`: the last step of the editor's
// own code, as its configuration names it. `code()` and `source()`: the last step of the code in
// use and the source's record, as codeStepOf() and sourceStepOf() give them.
export function registerSteps(CMS, config, {
  own = 0,
  ask = (...args) => globalThis.fetch(...args),
  credential = signedInCredential,
  code = codeStepOf((...args) => globalThis.fetch(...args)),
  source = sourceStepOf(sourceReader({ ...sourceOf(config), credential })),
} = {}) {
  let asked = false;
  // Whether the save under way was brought forward, which the question waits for.
  let brought = false;
  // The commits a form's files were opened at, by each file's path, where only the steps' save
  // changed them since, as the check against the latest save found them, for the save that follows.
  const openedAt = new Map();

  // The question over the page, which says what happened, and leaves the editor to choose when.
  const askToReload = () => {
    if (asked) return;
    asked = true;
    const dialog = made('dialog', 'konzilo-lock-dialog');
    const heading = made('h2', '', dialog, say('steps.reloadTitle'));
    const told = made('p', '', dialog, say('steps.reloadText'));
    heading.id = 'konzilo-steps-heading';
    told.id = 'konzilo-steps-told';
    told.tabIndex = -1;
    dialog.setAttribute('aria-labelledby', heading.id);
    dialog.setAttribute('aria-describedby', told.id);
    const actions = made('div', 'konzilo-lock-actions', dialog);
    madeButton('konzilo-lock-button', say('lock.reloadNow'), actions, () => globalThis.location.reload());
    madeButton('konzilo-lock-button', say('steps.later'), actions, () => dialog.close());
    document.body.append(dialog);
    dialog.showModal();
    // On the words, so that Enter, held from the save, loads nothing again.
    told.focus();
  };

  // Asked by the patched Sveltia's check against the latest save (patches.json): whether only the
  // steps' save changed the form's files since it opened, so that its save is not refused.
  globalThis.konziloStepsAlone = async (draft, current) => {
    try {
      const commits = await savedByStepsAlone({
        draft,
        current,
        revisions: async (path) => (await revisionsPage({ path, credential, ask })).revisions ?? [],
        readAt: (path, commit) => globalThis.konziloReadAt(path, commit),
        parse: (file) => globalThis.konziloSveltia.parse(file),
      });
      if (commits === null) return false;
      for (const { path } of Object.values(current.locales)) if (path) openedAt.set(path, commits);
      return true;
    } catch (error) {
      console.warn(`Whether only the migration steps saved this form since it opened could not be told: ${error.message}`);
      return false;
    }
  };

  CMS.registerEventListener({
    name: 'preSave',
    handler: async ({ entry }) => {
      brought = false;
      const at = openedAt.get(entry.get('path')) ?? [];
      openedAt.clear();
      let made;
      try {
        made = await broughtForward(entry, { own, at, ask, credential, code, source });
      } catch (error) {
        if (error instanceof NotBrought) refuseAtSave(wordsShown(error.refusal), say(error.above));
        throw error;
      }
      if (made === null) return undefined;
      brought = true;
      return made;
    },
  });
  // Only once the save has gone in, so that the question never stands in its way, nor says it
  // went in before it has.
  CMS.registerEventListener({
    name: 'postSave',
    handler: () => {
      if (!brought) return;
      brought = false;
      askToReload();
    },
  });
}
