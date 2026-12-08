// What a form opened before the site's code changed saves (ADR 0091): the editor's configuration
// names the last migration step of the code it was written from, and at Save the form asks the
// service for the code's in use. Where that is past its own, what it saves, in each language, is
// brought through the steps after its own by the service before Sveltia writes it, so that it
// reaches the source in the shape of the code in use.

import { askSignedIn } from '../service.js';

const STEPS = '/_konzilo/steps';

// What refuses a save the steps could not bring forward, by its name and values.
export class NotBrought extends Error {
  constructor(refusal) {
    super(refusal.name);
    this.name = 'NotBrought';
    this.refusal = refusal;
  }
}

// The file of each language the entry saves, { path, content }, the main language's first: on a
// site in several, each other's in its own language's folder, where the main one's is in its.
function filesOf(entry) {
  const path = entry.get('path');
  const parts = path.split('/');
  const main = parts.length === 3 ? parts[1] : null;
  const files = [{ locale: null, path, content: entry.get('data').toJS() }];
  for (const [locale, one] of entry.get('i18n')?.entries() ?? []) {
    const data = one?.get?.('data');
    if (main === null || !data) continue;
    files.push({ locale, path: [parts[0], locale, parts[2]].join('/'), content: data.toJS() });
  }
  return files;
}

// `entry`, as Sveltia hands it to `preSave`, an Immutable map. `own`: the last step of the form's own
// code, as its configuration names it. Gives the entry with each language's data brought forward,
// or null where it needs nothing, or where the service cannot say which step the code in use has
// reached, so that a save never waits on it; throws NotBrought where a step cannot bring it forward.
export async function broughtForward(entry, { own, ask, credential }) {
  let step;
  try {
    const answer = await askSignedIn(STEPS, {}, { credential, ask });
    step = answer?.ok ? (await answer.json()).step : null;
  } catch {
    return null;
  }
  if (!Number.isSafeInteger(step) || step <= own) return null;
  const files = filesOf(entry);
  const answer = await askSignedIn(STEPS, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ from: own, files: files.map(({ path, content }) => ({ path, content })) }),
  }, { credential, ask });
  if (answer?.status === 422) {
    const { failed } = await answer.json();
    throw new NotBrought({ name: 'steps.notBrought', values: { step: failed.step, message: failed.message } });
  }
  if (!answer?.ok) throw new NotBrought({ name: 'steps.notAsked', values: {} });
  const { files: brought } = await answer.json();
  return files.reduce((made, { locale }, at) => {
    const { content } = brought[at];
    if (locale === null) return made.set('data', made.get('data').clear().merge(content));
    return made.setIn(['i18n', locale, 'data'], made.getIn(['i18n', locale, 'data']).clear().merge(content));
  }, entry);
}
