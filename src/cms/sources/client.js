// What the *Sources* page asks of the service (ADR 0079), and what it makes of the answers: the data
// sources, saving one's settings and whether it is off, running one at once, with how the run went,
// and confirming its run held back, by the moment of the held run it was shown; each problem beside
// its setting, or at the top of the form where it has none; why a run failed, which the
// *Publishing* page says too; and a count in the interface language's plural. It holds no React.

import { labelIn } from '../../catalogues.js';
import { VALUE_AT_MOST } from '../../service/source-settings.js';
import { RUN_TIME, SOURCE_FAILURES } from '../../sources/failures.js';
import { interfaceLanguage, languageTag, say } from '../interface-language.js';
import { wordsShown } from '../refusals.js';
import { askAsAdmin, fetching } from '../service.js';
import { momentShown } from '../submissions/client.js';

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

// The source `name` run at once, with its settings as saved: how it went, { ran, failure, sources },
// `ran` `succeeded`, `held` or `failed`, `failure` the failure kept where it failed, else null, and
// `sources` as readSources() gives them; { off } or { paused } where it was not run; { broke } where
// the run broke off without an outcome; { adminOnly }; or null.
export const runSource = ({ credential, name, ask = fetching() }) => askAsAdmin(`${SOURCES_PATH}/${name}/run`, { method: 'POST' }, {
  credential,
  ask,
  read: async (answer) => {
    if (answer.status === 409) {
      const { off, paused } = await answer.json();
      return off ? { off: true } : paused ? { paused: true } : null;
    }
    if (answer.status === 502) return (await answer.json()).broke ? { broke: true } : null;
    if (!answer.ok) return null;
    const { ran, failure = null, ...sources } = await answer.json();
    return { ran, failure, sources };
  },
});

// The run of the source `name` held back at `at`, the one the page showed, confirmed: { written };
// { replaced } where that run is no longer the one held, or none is; { unfit }, the failure, where
// the held run no longer fits the site description; { off } where the source was turned off before it
// was written; { paused } while an Admin's purge waits or runs; { failure } where it could not be
// written; { adminOnly }; or null.
export const confirmSource = ({ credential, name, at, ask = fetching() }) => askAsAdmin(`${SOURCES_PATH}/${name}/confirm`, withJson('POST', { at }), {
  credential,
  ask,
  read: async (answer) => {
    if (answer.status === 409) {
      const { failure, off } = await answer.json();
      return failure ? { unfit: failure } : off ? { off: true } : { replaced: true };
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

// The posts a held run would take off the site, { titles, legalTitles, dated }, one text of each:
// those withdrawn, a legal page first, since an Admin is to choose another before they say yes, and
// then those dated ahead, each with when it would be back, or that it stays, being a legal page.
export const heldPostsShown = ({ titles = [], legalTitles = [], dated = [] }) => [
  ...legalTitles.map((title) => say('sources.heldWithdrawnLegalPost', { title })),
  ...titles.map((title) => say('sources.heldWithdrawnPost', { title })),
  ...dated.map(({ title, date, legal }) => say(legal ? 'sources.heldDatedLegalPost' : 'sources.heldDatedPost', { title, moment: momentShown(date) })),
];

// What a held run's count holds that went before that run in a change not published yet, as while
// Forgejo has not named who pushed an earlier one, or a build under way brings what it took away,
// which the site may never have shown, so that the Admin is told of both.
export const earlierPostsShown = (earlier) => countShown({ one: 'sources.heldEarlierPosts.one', other: 'sources.heldEarlierPosts.other' }, earlier);
const earlierRowsShown = (earlier) => countShown({ one: 'sources.heldEarlierRows.one', other: 'sources.heldEarlierRows.other' }, earlier);

// The rows of a dataset a held run would take off the site, { label, count, total, earlier }.
export function heldRowsShown({ label, count, total, earlier = 0 }) {
  const rows = countShown({ one: 'sources.heldRows.one', other: 'sources.heldRows.other' }, total, { count: { number: count }, dataset: labelShown(label) });
  return earlier > 0 ? `${rows} ${earlierRowsShown(earlier)}` : rows;
}

// Why a run failed, by its kind as the service keeps it (src/sources/failures.js).
const FAILURES = {
  [SOURCE_FAILURES.THREW]: 'sources.failureThrew',
  [SOURCE_FAILURES.INVALID]: 'sources.failureInvalid',
  [SOURCE_FAILURES.TOO_LARGE]: 'sources.failureTooLarge',
  [SOURCE_FAILURES.DATASET_TOO_LARGE]: 'sources.failureDatasetTooLarge',
  [SOURCE_FAILURES.NOT_SAVED]: 'sources.failureNotSaved',
};
const OTHER_FAILURE = 'sources.failureOther';

// What the last build refused of what a source wrote, a post by its title and a dataset by its
// label, and one whose last change no one was named for, which may be another's than the source's,
// as that.
export const refusedPostShown = ({ title, unconfirmed = false }) => say(unconfirmed ? 'sources.unconfirmedPost' : 'sources.refusedPost', { title });
export const refusedDatasetShown = ({ label, unconfirmed = false }) => say(unconfirmed ? 'sources.unconfirmedDataset' : 'sources.refusedDataset', { dataset: labelShown(label) });

// Why a run failed, { kind, message, reasons }, in the interface language: its kind's text, with the
// time a run may take where it took longer, the module's message where it threw, and each reason
// where its answer was refused: where in the answer it lies and why for one of no shape the core
// takes, and what was too large, which its words name, a dataset with what to do.
export function sourceFailureShown({ kind, message, reasons }) {
  if (kind === SOURCE_FAILURES.TIMEOUT) {
    const minutes = RUN_TIME / 60_000;
    return wordsShown({ name: new Intl.PluralRules(languageTag()).select(minutes) === 'one' ? 'sources.failureTimeout.one' : 'sources.failureTimeout.other', values: { minutes: { number: minutes } } });
  }
  const why = (reasons ?? []).map(({ at, reason }) => (kind === SOURCE_FAILURES.INVALID ? `${at} ${wordsShown(reason)}` : wordsShown(reason))).join('; ');
  return say(Object.hasOwn(FAILURES, kind) ? FAILURES[kind] : OTHER_FAILURE, { message: message ?? '', reasons: why });
}

const PROBLEMS = {
  malformed: 'sources.problemMalformed',
  'too-long': 'sources.problemTooLong',
  unknown: 'sources.problemUnknown',
};
// A problem no Admin could make in the page's fields, but only the page itself, in what it sent.
const SENT = 'sources.problemSent';

// The service's problems, by where each is, as the page shows them: { fields, form }, `fields` each
// beside its setting, by the setting's name, or beside the choice to run it, `off`, and `form` those
// with no field of their own, the request's or its settings' whole, at the top of the form.
export function sourceProblemsShown(problems) {
  const fields = {};
  const form = [];
  for (const [place, problem] of Object.entries(problems)) {
    if (place.startsWith('settings.')) fields[place.slice('settings.'.length)] = say(PROBLEMS[problem] ?? PROBLEMS.malformed, { most: new Intl.NumberFormat(languageTag()).format(VALUE_AT_MOST) });
    else if (place === 'off') fields.off = say(SENT);
    else form.push(say(SENT));
  }
  return { fields, form: [...new Set(form)] };
}
