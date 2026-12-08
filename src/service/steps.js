// A site's migration steps as the service for editors uses them (ADR 0091): to bring what comes in
// in a shape before the code's to the code's shape before it is shown or saved, a revision of a
// form's *History*, the last revision of a deleted entry the *Deleted* page restores, and a save
// from a form opened before the code changed. The steps are read from the site's folder as it
// stands at each call, and run in a process of their own that reads them alone (migrations/).

import { stringify } from 'yaml';

import { isObject } from '../checks.js';
import { valueOf } from '../migrations/files.js';
import { stepRunner } from '../migrations/steps.js';

// `siteFolder`: the site's code, whose `migrations/` holds the steps. `site()`: the site description
// in use, as checked. Gives { highest(), forward(files) }, as stepRunner() gives them, `forward` with
// the site description in use.
export function siteSteps({ siteFolder, site }) {
  const runner = stepRunner({ siteFolder });
  return { highest: () => runner.highest(), forward: (files) => runner.forward(files, site()) };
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

// A form's content as Sveltia saves it, as the text of its file: a post's fields as its frontmatter
// and `body` as its body, anything else as its JSON.
const asText = (path, content) => {
  if (!path.endsWith('.md')) return `${JSON.stringify(content, null, 2)}\n`;
  const { body = '', ...data } = content;
  return `---\n${Object.keys(data).length === 0 ? '' : stringify(data)}---\n${typeof body === 'string' ? body : ''}`;
};

// What a form opened before the code changed saves, `files`, each { path, content }, its content
// as Sveltia saves it, brought through every step of `steps` after `from`, the step the form's own
// code had reached: { files }, each as given, its content in the shape of the code in use, or
// { failed }, the step that failed, the file and why.
export async function forwardContents(steps, { from, files }) {
  const brought = await steps.forward(files.map(({ path, content }) => ({ path, text: asText(path, content), from })));
  if (brought.failed) return { failed: brought.failed };
  const given = files.map((file) => file);
  for (const { at, path, text } of brought.changed) {
    const value = valueOf(path.endsWith('.md') ? 'posts' : 'json', text);
    given[at] = { path, content: path.endsWith('.md') ? { ...value.data, body: value.body } : value };
  }
  return { files: given };
}

// Whether `given` is what a form asks to bring forward: { from, files }, `from` a step, and at most
// MOST_FILES files, each { path, content }, `content` an object, its path as `isPath()` takes one.
const MOST_FILES = 50;
export const isForwardAsked = (given, isPath) => isObject(given)
  && Number.isSafeInteger(given.from) && given.from >= 0
  && Array.isArray(given.files) && given.files.length <= MOST_FILES
  && given.files.every((file) => isObject(file) && isPath(file.path) && isObject(file.content));
