// What a form or the *Datasets* page saves across a change of the site's code (ADR 0091): the
// editor's configuration names the last migration step of the code it was written from, and at Save
// the page first tells by itself whether there is anything to bring forward: from the configuration
// as it now stands, written again with each change of code before any build runs its steps, and
// from the source's record of the step it has been brought through. Only where its own code's step,
// or the source's, is behind the code's last step, or where it cannot tell, does it ask the service
// for the code's last step in use and the step the source had been brought through, as the file
// stood when the form opened it; and where either is behind, what it saves, in each language, is
// brought through the steps after the earlier by the service before it is written, so that it
// reaches the source in the shape of the code in use. Where the service must be asked and cannot
// be, or a step cannot bring it forward, the save is refused, and nothing is saved in a shape older
// than the code's. A site with no steps, and a form and a source at the code's last step, never
// ask the service, and so a save there never waits on it.

import { languageOfPath } from '../form-language.js';
import { plain } from '../plain.js';
import { askSignedIn } from '../service.js';
import { STEPS_RECORD } from '../../migrations/record.js';

const STEPS = '/_konzilo/steps';

// The last step of the code in use, as the editor's configuration, which `get` fetches, names it as
// it now stands, 0 where it names none; thrown where it cannot be read.
export const codeStepOf = (get) => async () => {
  const answer = await get('./config.json', { cache: 'no-store' });
  if (!answer.ok) throw new Error(`the configuration could not be read: ${answer.status}`);
  return (await answer.json())?.konzilo?.steps ?? 0;
};

// The step the source's record names, as `reader`, a sourceReader() of source.js, reads it on the
// branch the editor saves to, 0 where there is none; thrown where it cannot be read, or names none.
export const sourceStepOf = (reader) => async () => {
  const text = await reader.text(STEPS_RECORD);
  if (text === null) return 0;
  const step = JSON.parse(text)?.step;
  if (!Number.isSafeInteger(step) || step < 0) throw new Error(`${STEPS_RECORD} names no step`);
  return step;
};

// Whether the page can tell by itself that a save has nothing to bring forward: where `code()`, the
// code in use, has no step, or where neither `own`, its own code's step, nor `source()`, the
// source's record, is behind it. Where either cannot be told, it cannot, and the service is asked.
async function nothingBehind({ own, code, source }) {
  try {
    const last = await code();
    if (!Number.isSafeInteger(last)) return false;
    if (last === 0) return true;
    if (own < last) return false;
    const reached = await source();
    return Number.isSafeInteger(reached) && reached >= last;
  } catch {
    return false;
  }
}

// Neither is told unless a page names it, so that the service is asked.
const untold = async () => null;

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
// the steps made has changed them since, else none, which the service is always asked about.
// `code()` and `source()`: the last step of the code in use and the source's record, as
// codeStepOf() and sourceStepOf() give them. Gives the entry with each language's data brought
// forward, or null where it needs nothing; throws NotBrought where the service must be asked and
// cannot be, or a step cannot bring it forward.
export async function broughtForward(entry, { own, at = [], ask, credential, code = untold, source = untold }) {
  if (at.length === 0 && await nothingBehind({ own, code, source })) return null;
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
// form's save is: { text }, or { refusal }, by its name and values, where the service must be asked
// and cannot be, or a step cannot bring it forward.
export async function datasetBroughtForward({ path, text, own, ask, credential, code = untold, source = untold }) {
  if (await nothingBehind({ own, code, source })) return { text };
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
