// A site's migration steps as the service for editors uses them (ADR 0091): to bring what comes in
// in a shape before the code's to the code's shape before it is shown or saved, a revision of a
// form's *History*, the last revision of a deleted entry the *Deleted* page restores, a save from a
// form opened before the code changed, and one from the *Datasets* page. The steps are read from
// the site's folder as it stands at each call, and run in a process of their own that reads a copy
// of them alone (migrations/).

import { isObject } from '../checks.js';
import { placeOf, textOf, valueOf } from '../migrations/files.js';
import { stepRunner } from '../migrations/steps.js';

// How much memory, in MB, the steps' process may hold here, where each call brings a form's save or
// a page of revisions forward, never the whole source, and the service's own memory is small.
const MEMORY = 64;

// `siteFolder`: the site's code, whose `migrations/` holds the steps. `site()`: the site description
// in use, as checked. Gives { highest(), place(path), forward(files) }: `highest` and `forward` as
// stepRunner() gives them, `forward` with the site description in use, and `place` where a source
// file stands in it, as placeOf() of files.js gives it.
export function siteSteps({ siteFolder, site }) {
  const runner = stepRunner({ siteFolder, memory: MEMORY });
  return { highest: () => runner.highest(), place: (path) => placeOf(path, site()), forward: (files) => runner.forward(files, site()) };
}

// `steps`: as siteSteps() gives them, or null where the service runs none. `reachedAt(commit)`: the
// step the source had been brought through at `commit`. `warn`: where a failure is said. Gives a
// function of files, each { path, text, commit }, `text` null for none, that gives each one's text
// in the shape of the code in use: brought through every step after the one its commit had
// reached, or as it was where it needs none, or where the steps cannot run, which it says.
export function forwardTexts({ steps, reachedAt, warn = console.error }) {
  return async (files) => {
    const texts = files.map(({ text }) => text);
    if (steps === null || files.length === 0) return texts;
    try {
      const highest = steps.highest();
      if (highest === 0) return texts;
      const from = await Promise.all(files.map(({ text, commit }) => (text === null ? highest : reachedAt(commit))));
      const brought = await steps.forward(files.map(({ path, text }, at) => ({ path, text, from: from[at] })));
      if (brought.failed) {
        const { step, file, message } = brought.failed;
        warn(`The migration step ${step} could not bring ${file} forward, so it is shown as it was: ${message}`);
        return texts;
      }
      for (const { at, text } of brought.changed) texts[at] = text;
      return texts;
    } catch (error) {
      warn(`The migration steps could not be run, so what they would bring forward is shown as it was: ${error.message}`);
      return texts;
    }
  };
}

// A form's content as Sveltia saves it, as a step is given it, by its kind: a post's fields and
// its `body` as { data, body }, anything else as it is.
const valueOfForm = (kind, content) => {
  if (kind !== 'posts') return content;
  const { body = '', ...data } = content;
  return { data, body: typeof body === 'string' ? body : '' };
};

// What a form or the *Datasets* page saves, `files`, each { path, content }, a form's content as
// Sveltia saves it, or { path, text }, a dataset's file as the page writes it, brought through every
// step of `steps` after `from`: { files }, each as given, in the shape of the code in use, or
// { failed }, the step that failed, the file and why. A file no step is given is left as it is.
export async function forwardContents(steps, { from, files }) {
  const kinds = files.map(({ path }) => steps.place(path)?.kind ?? null);
  const texts = files.map(({ content, text }, at) => {
    if (typeof text === 'string') return text;
    return kinds[at] === null ? null : textOf(kinds[at], valueOfForm(kinds[at], content), '');
  });
  const brought = await steps.forward(files.map(({ path }, at) => ({ path, text: texts[at], from })));
  if (brought.failed) return { failed: brought.failed };
  const given = files.map((file) => file);
  for (const { at, path, text } of brought.changed) {
    if (typeof files[at].text === 'string') {
      given[at] = { path, text };
      continue;
    }
    const value = valueOf(kinds[at], text);
    given[at] = { path, content: kinds[at] === 'posts' ? { ...value.data, body: value.body } : value };
  }
  return { files: given };
}

// Whether `given` is what a form or the *Datasets* page asks to bring forward: { from, files },
// `from` a step, and at most MOST_FILES files, each { path, content }, `content` an object, or
// { path, text }, `text` a dataset's file, its path as `isPath()` takes one.
const MOST_FILES = 50;
export const isForwardAsked = (given, isPath) => isObject(given)
  && Number.isSafeInteger(given.from) && given.from >= 0
  && Array.isArray(given.files) && given.files.length <= MOST_FILES
  && given.files.every((file) => isObject(file) && isPath(file.path) && (isObject(file.content) !== (typeof file.text === 'string')));
