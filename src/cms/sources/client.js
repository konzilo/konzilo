// What the *Sources* page asks of the service (ADR 0079), and what it makes of the answers: the data
// sources, saving one's settings and whether it is off, running one at once and confirming its run
// held back, by the moment of the held run it was shown; each problem beside its setting; why a run
// failed, which the *Publishing* page says too; and a count in the interface language's plural. It
// holds no React.

import { labelIn } from '../../catalogues.js';
import { VALUE_AT_MOST } from '../../service/source-settings.js';
import { RUN_TIME, SOURCE_FAILURES } from '../../sources/failures.js';
import { interfaceLanguage, languageTag, say } from '../interface-language.js';
import { wordsShown } from '../refusals.js';
import { askAsAdmin, fetching } from '../service.js';

const SOURCES_PATH = '/_konzilo/sources';
const withJson = (method, given) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(given) });

// What the service answers, as the page takes it: { sources }, { problems } for settings it refused,
// { off } or { paused } for a run it did not make, { adminOnly } for one who may write and is no
// Admin, or null where it cannot be told.
const answered = (address, init, { credential, ask }) => askAsAdmin(address, init, {
  credential,
  ask,
  read: async (answer) => {
    if (answer.status === 400) {
      const { problems } = await answer.json();
      return problems ? { problems } : null;
    }
    if (answer.status === 409) {
      const { off, paused } = await answer.json();
      return off ? { off: true } : paused ? { paused: true } : null;
    }
    return answer.ok ? { sources: await answer.json() } : null;
  },
});

// The sources, { sources: [...] }, as { sources }.
export const readSources = ({ credential, ask = fetching() }) => answered(SOURCES_PATH, { method: 'GET' }, { credential, ask });

// What an Admin saves of the source `name`, { settings, off }.
export const saveSource = ({ credential, name, given, ask = fetching() }) => answered(`${SOURCES_PATH}/${name}`, withJson('PUT', given), { credential, ask });

// The source `name` run at once, with its settings as saved.
export const runSource = ({ credential, name, ask = fetching() }) => answered(`${SOURCES_PATH}/${name}/run`, { method: 'POST' }, { credential, ask });

// The run of the source `name` held back at `at`, the one the page showed, confirmed: { written };
// { replaced } where that run is no longer the one held, or none is; { unfit }, the failure, where
// the held run no longer fits the site description; { paused } while an Admin's purge waits or runs;
// { failure } where it could not be written; { adminOnly }; or null.
export const confirmSource = ({ credential, name, at, ask = fetching() }) => askAsAdmin(`${SOURCES_PATH}/${name}/confirm`, withJson('POST', { at }), {
  credential,
  ask,
  read: async (answer) => {
    if (answer.status === 409) {
      const { failure } = await answer.json();
      return failure ? { unfit: failure } : { replaced: true };
    }
    if (answer.status === 423) return { paused: true };
    if (answer.status === 502) {
      const { failure } = await answer.json();
      return failure ? { failure } : null;
    }
    return answer.ok ? { written: true } : null;
  },
});

// A label of the site description's, a source's or a setting's, in the interface language.
export const labelShown = (label) => String(labelIn(label, interfaceLanguage()));

// A count in the interface language's plural: the text `names.one` or `names.other`, as the language
// says of `count`, its `{number}` the count grouped as the language groups its digits, beside
// `values`.
export function countShown(names, count, values = {}) {
  const name = new Intl.PluralRules(languageTag()).select(count) === 'one' ? names.one : names.other;
  return wordsShown({ name, values: { ...values, number: { number: count } } });
}

// Why a run failed, by its kind as the service keeps it (src/sources/failures.js).
const FAILURES = {
  [SOURCE_FAILURES.TIMEOUT]: 'sources.failureTimeout',
  [SOURCE_FAILURES.THREW]: 'sources.failureThrew',
  [SOURCE_FAILURES.INVALID]: 'sources.failureInvalid',
  [SOURCE_FAILURES.TOO_LARGE]: 'sources.failureTooLarge',
  [SOURCE_FAILURES.NOT_SAVED]: 'sources.failureNotSaved',
};
const OTHER_FAILURE = 'sources.failureOther';

// Why a run failed, { kind, message, reasons }, in the interface language: its kind's text, with the
// module's message where it threw, and each reason where its answer was refused: where in the answer
// it lies and why for one of no shape the core takes, and what was too large, which its words name.
export function sourceFailureShown({ kind, message, reasons }) {
  const why = (reasons ?? []).map(({ at, reason }) => (kind === SOURCE_FAILURES.INVALID ? `${at} ${wordsShown(reason)}` : wordsShown(reason))).join('; ');
  return say(Object.hasOwn(FAILURES, kind) ? FAILURES[kind] : OTHER_FAILURE, { message: message ?? '', reasons: why });
}

const PROBLEMS = {
  malformed: 'sources.problemMalformed',
  'too-long': 'sources.problemTooLong',
  unknown: 'sources.problemUnknown',
};

// The service's problems, by where each is, as the page shows each beside its setting, by the
// setting's name, or beside the choice to run it, `off`.
export const sourceProblemsShown = (problems) => Object.fromEntries(Object.entries(problems).map(([place, problem]) => [
  place.startsWith('settings.') ? place.slice('settings.'.length) : place,
  say(PROBLEMS[problem] ?? PROBLEMS.malformed, { most: new Intl.NumberFormat(languageTag()).format(VALUE_AT_MOST) }),
]));
