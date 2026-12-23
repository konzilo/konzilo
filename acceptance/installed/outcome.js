// What a run in installed browsers came to (scripts/browsers.js, ADR 0014): each browser `passed`,
// `failed`, with why, or `waits`, with what it waits for, { name, version, outcome, why, seconds },
// `version` null where it is not installed. One that waits was not checked, and so has not passed.
// `but`: what is not proved in a browser that passed, where something is not.

export const STATUS = Object.freeze({ passed: 0, failed: 1, waits: 2 });

const called = ({ name, version }) => (version ? `${name} ${version}` : name);
const count = (results, outcome) => results.filter((one) => one.outcome === outcome).length;

// The lines a person reads of `results`, which were had against `site`, in words.
export function toldOf(results, site) {
  const line = (one) => {
    if (one.outcome === 'waits') return `${called(one)}${one.version ? '' : ', not installed'}: waits for ${one.why}`;
    return `${called(one)}: ${one.outcome === 'passed' ? `passed in ${one.seconds.toFixed(0)} s${one.but ? `, ${one.but}` : ''}` : `failed: ${one.why}`}`;
  };
  return [
    `sign-in with both factors, a save and a publish in the browsers installed here, against ${site}:`,
    ...results.map((one) => `  ${line(one)}`),
    `${count(results, 'passed')} passed, ${count(results, 'failed')} failed, ${count(results, 'waits')} wait${count(results, 'waits') > 0 ? ': a browser that waits has not passed' : ''}`,
  ];
}

// How the run ends: well where every browser passed, and as `waits` where none failed and one waits.
export function statusOf(results) {
  if (results.length === 0 || count(results, 'failed') > 0) return STATUS.failed;
  return count(results, 'waits') > 0 ? STATUS.waits : STATUS.passed;
}

// `results` as the server test reads what a part of the live run came to (server/lib/live-part.js),
// each browser a test of it.
export const asLiveResult = (results) => ({
  passed: count(results, 'passed'),
  failed: results.filter(({ outcome }) => outcome === 'failed').map((one) => `${called(one)}: ${one.why}`),
  skipped: results.filter(({ outcome }) => outcome === 'waits').map((one) => ({ name: called(one), why: `${called(one)} waits for ${one.why}`, waits: true })),
});
