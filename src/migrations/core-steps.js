// The core's own migration steps over source files (ADR 0091), as the builder runs them before the
// site's own steps at every build, and the service for editors before the site's over a revision
// *History* shows and over a form's save it is asked to bring forward. The steps themselves are
// core-settings.js's, for the site's design (ADR 0100) those of src/design/steps.js, and for the posts
// of a site on Konzilo's built-in templates (ADR 0011) core-lists.js's; they need no record, so a file
// in the new shape is left as it is.

import { DESIGN_PATH } from '../design/files.js';
import { designTextForward } from '../design/steps.js';
import { LISTS_STEP, listsNamed } from './core-lists.js';
import { coreSettings } from './core-settings.js';
import { placeOf, SETTINGS, textOf, valueOf } from './files.js';

// The core's steps over `files`, each { path, text }, as the source holds them, for `site`, the
// site description as checked: { changed, notes }, `changed` each file a step changed, { at, path,
// text, by }, `at` its place in `files`, `text` its new text and `by` the names of the steps that
// changed it; `notes` what a step could not bring forward, each { step, file, setting, name,
// values }. A file that cannot be read is left for the intake to refuse. `builtIn`: whether the site runs
// Konzilo's built-in templates, and so Konzilo's own site description. `runs`, `designSteps`: the
// release that runs and the steps for a design, else those of src/design/steps.js.
export function coreSteps(files, site, { builtIn = false, runs, designSteps } = {}) {
  const changed = [];
  const notes = [];
  for (const [at, { path, text }] of files.entries()) {
    if (typeof text !== 'string') continue;
    if (path === DESIGN_PATH) {
      const design = designTextForward(text, { runs, steps: designSteps });
      if (design !== null) changed.push({ at, path, ...design });
    }
    if (builtIn && placeOf(path, site)?.kind === 'posts') {
      const named = listsNamed(text);
      if (named !== text) changed.push({ at, path, text: named, by: [LISTS_STEP] });
    }
    if (path !== SETTINGS) continue;
    const brought = coreSettings(valueOf('settings', text), site);
    for (const note of brought.notes) notes.push({ ...note, file: path });
    if (brought.by.length > 0) changed.push({ at, path, text: textOf('settings', brought.value, text), by: brought.by });
  }
  return { changed, notes };
}
