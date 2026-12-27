// The core's own migration steps over source files (ADR 0091), as the builder runs them before the
// site's own steps at every build, and the service for editors before the site's over a revision
// *History* shows and over a form's save it is asked to bring forward. The steps themselves are
// core-settings.js's, for the site's design (ADR 0100) those of src/design/steps.js, and for the posts
// of a site on Konzilo's built-in templates (ADR 0011) core-lists.js's; they need no record, so a file
// in the new shape is left as it is.

import { DESIGN_PATH } from '../design/files.js';
import { designTextForward } from '../design/steps.js';
import { say } from '../intake/words.js';
import { british } from '../refusals.js';
import { LISTS_STEP, listsNamed } from './core-lists.js';
import { coreSettings } from './core-settings.js';
import { placeOf, SETTINGS, textOf, valueOf } from './files.js';

// The core's steps over `files`, each { path, text }, as the source holds them, for `site`, the
// site description as checked: { changed, notes }, `changed` each file a step changed, { at, path,
// text, by }, `at` its place in `files`, `text` its new text and `by` the names of the steps that
// changed it; `notes` what a step could not bring forward, each { step, file, setting, name,
// values }. A file that cannot be read is left for the intake to refuse, and so is one a step fails on,
// whatever the fault, with a note that names no setting, so that one file never stops the others.
// `builtIn`: whether the site runs
// Konzilo's built-in templates, and so Konzilo's own site description. `runs`, `designSteps`: the
// release that runs and the steps for a design, else those of src/design/steps.js.
export function coreSteps(files, site, { builtIn = false, runs, designSteps } = {}) {
  const changed = [];
  const notes = [];
  const over = (step, file, bring) => {
    try {
      bring();
    } catch (error) {
      notes.push({ step, file, name: 'migration.step-failed', values: { step, detail: error.message } });
    }
  };
  for (const [at, { path, text }] of files.entries()) {
    if (typeof text !== 'string') continue;
    if (path === DESIGN_PATH) {
      over('design', path, () => {
        const design = designTextForward(text, { runs, steps: designSteps });
        if (design !== null) changed.push({ at, path, ...design });
      });
    } else if (path === SETTINGS) {
      over('settings', path, () => {
        const brought = coreSettings(valueOf('settings', text), site);
        for (const note of brought.notes) notes.push({ ...note, file: path });
        if (brought.by.length > 0) changed.push({ at, path, text: textOf('settings', brought.value, text), by: brought.by });
      });
    } else if (builtIn && placeOf(path, site)?.kind === 'posts') {
      over(LISTS_STEP, path, () => {
        const named = listsNamed(text);
        if (named !== text) changed.push({ at, path, text: named, by: [LISTS_STEP] });
      });
    }
  }
  return { changed, notes };
}

// What `notes` say of the files a step failed on, a line each, by the file's path, in British English.
export const notesOfFiles = (notes) => notes.filter(({ setting }) => setting === undefined).map(({ file, name, values }) => `${file}: ${british(say(name, values))}`);
