// What a form or the *Datasets* page saves across a change of the site's code (ADR 0091): the
// editor's configuration names the last migration step of the code it was written from, and at Save
// the page asks the service for the code's in use and the step the source had been brought through,
// as the file stood when the form opened it. Where either is behind the code in use, what it saves,
// in each language, is brought through the steps after the earlier by the service before it is
// written, so that it reaches the source in the shape of the code in use. Where the service cannot
// be asked, or a step cannot bring it forward, the save is refused, and nothing is saved in a shape
// older than the code's.

import { languageOfPath } from '../form-language.js';
import { plain } from '../plain.js';
import { askSignedIn } from '../service.js';

const STEPS = '/_konzilo/steps';

// What refuses a save the steps could not bring forward, or where the service could not be asked:
// `refusal`, the reason by its name and values, and `above`, the name of the words over it.
export class NotBrought extends Error {
  constructor(refusal, above) {
    super(refusal.name);
    this.name = 'NotBrought';
    this.refusal = refusal;
    this.above = above;
  }
}

const unchecked = () => new NotBrought({ name: 'steps.notAsked', values: {} }, 'steps.unchecked');
const notBrought = () => new NotBrought({ name: 'steps.notBrought', values: {} }, 'steps.refused');

// The service's answer as JSON, or NotBrought thrown where it cannot be asked or answers otherwise.
async function asked(address, init, { credential, ask }) {
  let answer;
  try {
    answer = await askSignedIn(address, init, { credential, ask });
  } catch {
    throw unchecked();
  }
  if (answer?.status === 422) throw notBrought();
  if (!answer?.ok) throw unchecked();
  try {
    return await answer.json();
  } catch {
    throw unchecked();
  }
}

// The step to bring a save forward from: the earlier of `own`, the last step of the page's own
// code, and the step the source had been brought through at each of `at`, the commits the form's
// files were opened at, or as the source stands now where none is named; and the last step of the
// code in use. Throws NotBrought where the service cannot be asked.
async function stepsOf({ own, at, credential, ask }) {
  let step = 0;
  let from = own;
  for (const commit of at.length === 0 ? [null] : at) {
    const told = await asked(commit === null ? STEPS : `${STEPS}?${new URLSearchParams({ at: commit })}`, {}, { credential, ask });
    if (!Number.isSafeInteger(told?.step) || !Number.isSafeInteger(told?.reached)) throw unchecked();
    step = told.step;
    from = Math.min(from, told.reached);
  }
  return { from, step };
}

// `files`, each { path, content } or { path, text }, brought through the steps after `from`.
const broughtThrough = async ({ from, files, credential, ask }) => (await asked(STEPS, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ from, files }),
}, { credential, ask })).files;

// The file of each language the entry saves, { locale, path, content }, the main language's first:
// on a site in several, each other's in its own language's folder, where the main one's is in its.
function filesOf(entry) {
  const path = entry.get('path');
  const own = languageOfPath(path);
  const files = [{ locale: null, path, content: plain(entry.get('data')) }];
  if (own === null) return files;
  for (const [locale, one] of entry.get('i18n')?.entries() ?? []) {
    const data = one?.get?.('data');
    if (data) files.push({ locale, path: path.replace(`/${own}/`, `/${locale}/`), content: plain(data) });
  }
  return files;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// `entry`, as Sveltia hands it to `preSave`, an Immutable map. `own`: the last step of the form's
// own code, as its configuration names it. `at`: the commits its files were opened at, where a save
// the steps made has changed them since, else none. Gives the entry with each language's data
// brought forward, or null where it needs nothing; throws NotBrought where the service cannot be
// asked, or a step cannot bring it forward.
export async function broughtForward(entry, { own, at = [], ask, credential }) {
  const { from, step } = await stepsOf({ own, at, credential, ask });
  if (from >= step) return null;
  const files = filesOf(entry);
  const brought = await broughtThrough({ from, files: files.map(({ path, content }) => ({ path, content })), credential, ask });
  if (!Array.isArray(brought) || brought.length !== files.length) throw unchecked();
  if (files.every(({ content }, at) => same(content, brought[at]?.content))) return null;
  return files.reduce((made, { locale }, at) => {
    const { content } = brought[at];
    if (locale === null) return made.set('data', made.get('data').clear().merge(content));
    return made.setIn(['i18n', locale, 'data'], made.getIn(['i18n', locale, 'data']).clear().merge(content));
  }, entry);
}

// The text of a dataset's file the *Datasets* page saves, `text` at `path`, brought forward as a
// form's save is: { text }, or { refusal }, by its name and values, where the service cannot be
// asked, or a step cannot bring it forward.
export async function datasetBroughtForward({ path, text, own, ask, credential }) {
  try {
    const { from, step } = await stepsOf({ own, at: [], credential, ask });
    if (from >= step) return { text };
    const [brought] = await broughtThrough({ from, files: [{ path, text }], credential, ask }) ?? [];
    if (typeof brought?.text !== 'string') throw unchecked();
    return { text: brought.text };
  } catch (error) {
    if (!(error instanceof NotBrought)) throw error;
    return { refusal: { name: error.refusal.name === 'steps.notBrought' ? 'steps.datasetNotBrought' : 'steps.datasetNotAsked', values: {} } };
  }
}
