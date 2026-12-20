// The hosted trial's results (ADR 0109), with no reading of its own: what a group's job writes of
// its run, and what the check on the Mac makes of every job's result against the plan it was given
// and the run GitHub says it was, so that nothing a runner writes can make a pass the plan did not
// ask for, nor hide a failure. A result is data: it is read as JSON, held to its shape and bounds,
// and never run.

import { timeOf } from './gate-budgets.js';
import { sanitisedValue } from './sanitise.js';

// What a result says it is, and the most it may hold.
export const KIND = 'konzilo-hosted-result';
export const LIMIT = 256 * 1024;

const ENGINES = ['chromium', 'firefox', 'webkit'];
const short = (text, most = 400) => (typeof text === 'string' && text.length > most ? `${text.slice(0, most)}…` : text);

// A file's state from its runs in one gate, as the gate judges it: passed, within its budget or
// within it when run once more; red; over its budget in both runs; or incomplete, lost to the
// machine, stopped or not run.
export function stateOf(entry) {
  const runs = entry?.runs ?? [];
  if (runs.length === 0) return { state: 'incomplete', why: 'it did not run' };
  if (runs.some(({ result }) => result === 'red')) return { state: 'failed', why: 'red' };
  if (runs.some(({ result }) => result !== 'passed')) return { state: 'incomplete', why: runs.find(({ result }) => result !== 'passed').result };
  const { state } = timeOf(entry);
  if (state === 'over') return { state: 'failed', why: 'over its time budget in both runs' };
  if (state === 'over, unconfirmed') return { state: 'incomplete', why: 'over its time budget, and not run once more' };
  return { state: 'passed', why: state === 'over once' ? 'over its time budget once, within it when run once more' : state === 'unbudgeted' ? 'with no time budget' : 'within its time budget' };
}

// The tests a run of node --test failed, as its spec reporter lists them after `✖ failing tests:`
// at the end of `output`: each test's name and the first line of its error, at most `most` lines.
export function failedIn(output, most = 20) {
  const at = String(output ?? '').lastIndexOf('✖ failing tests:');
  if (at === -1) return [];
  const lines = String(output).slice(at).split('\n').slice(1).map((line) => line.trimEnd());
  const kept = [];
  for (const [index, line] of lines.entries()) {
    if (/^✖ /.test(line)) kept.push(short(line, 300));
    else if (/^ {2}\S/.test(line) && /^✖ /.test(lines[index - 1] ?? '')) kept.push(short(line, 300));
    if (kept.length >= most) break;
  }
  return kept;
}

// What a failure report says in a few words (acceptance/lib/failure-report.js): its verdict, the
// test, its error's message and where it was thrown.
export const failureOf = (report) => ({
  verdict: report?.verdict ?? null,
  step: report?.failing?.step ?? null,
  test: short(report?.failing?.test ?? null, 300),
  message: short(report?.failing?.error?.message ?? null),
  at: short(report?.failing?.error?.stack?.[0]?.trim() ?? null, 200),
});

// The result a group's job writes, from its record's events and what it read: { kind, plan, group,
// run, identity, tools, phases, disk, files }, each of `files` { file, state, why, budget, runs }, a
// run's engines those its browsers were launched in, and its failures what `reports` holds of each
// of its failure reports by its path; sanitised, and its failures left out where the result would
// be over LIMIT.
export function resultOf({ plan, group, events, identity, phases, disk, run, tools = {}, reports = {} }) {
  const planned = plan.groups.find((one) => one.group === group)?.files ?? [];
  const byFile = new Map();
  for (const event of events.filter(({ kind }) => kind === 'file')) {
    const entry = byFile.get(event.file) ?? { file: event.file, budget: event.budget ?? null, runs: [] };
    entry.runs.push({
      result: event.result, ms: event.ms ?? null, second: Boolean(event.second), code: event.code ?? null, tests: event.tests ?? null,
      engines: event.engines ?? null, sites: event.sites ?? null, profiles: event.profiles ?? null, reach: event.reach ?? null,
      unmeasured: (event.unmeasured ?? []).slice(0, 3).map((line) => short(line, 200)), failures: (event.reports ?? []).slice(0, 5).map((path) => failureOf(reports[path])), failed: (event.failed ?? []).slice(0, 20),
    });
    byFile.set(event.file, entry);
  }
  const files = [...new Set([...planned, ...byFile.keys()])].map((file) => {
    const entry = byFile.get(file) ?? { file, budget: null, runs: [] };
    return { ...entry, ...stateOf(entry) };
  });
  // What names the result, the plan's hash, the commits and the run, as it is, and the rest sanitised.
  const named = { kind: KIND, version: 1, plan: plan.hash, commit: plan.commit, group, run: { id: run?.id ?? null, attempt: run?.attempt ?? null, commit: run?.commit ?? null, workflowSha: run?.workflowSha ?? null } };
  const result = { ...named, ...sanitisedValue({ workflow: run?.workflow ?? null, runner: run?.runner ?? null, identity: identity ? { parts: identity.parts, own: identity.own } : null, tools, phases, disk, files }) };
  // Within its bound, by its failures' texts first.
  if (Buffer.byteLength(JSON.stringify(result)) > LIMIT) {
    for (const entry of result.files) {
      for (const one of entry.runs) {
        one.failures = [];
        one.failed = [];
      }
    }
  }
  return result;
}

const took = (ms) => (typeof ms === 'number' ? `${Math.round(ms / 1000)} s` : '?');
const gib = (kib) => (typeof kib === 'number' ? `${(kib / 1024 / 1024).toFixed(1)} GiB` : '?');

// What a public log shows of a result: the group, its phases and free disk, and each file's state.
export function linesOf(result) {
  if (result?.kind !== KIND) return ['hosted-job: the result is not one of the hosted trial'];
  const lines = [`hosted-job: group ${result.group} of plan ${String(result.plan).slice(0, 12)} on ${String(result.commit).slice(0, 12)}`];
  lines.push(`  phases: ${(result.phases ?? []).map(({ name, ms, ok }) => `${name} ${took(ms)}${ok ? '' : ' (failed)'}`).join(', ')}`);
  lines.push(`  free disk: ${Object.entries(result.disk ?? {}).map(([at, kib]) => `${at} ${gib(kib)}`).join(', ')}`);
  for (const { file, state, why, runs } of result.files ?? []) {
    lines.push(`  ${file}: ${state}, ${why}, ${runs.map(({ ms, engines }) => `${took(ms)}${engines?.length ? ` in ${engines.join(', ')}` : ''}`).join(' then ')}`);
    // What its result keeps of the tests it failed, already sanitised, a few lines.
    if (state !== 'passed') for (const line of runs.flatMap((one) => one.failed ?? []).slice(0, 6)) lines.push(`      ${line.trim()}`);
  }
  return lines;
}

export { ENGINES };

// The workflow whose runs a check takes, by its path in the repository.
export const WORKFLOW = '.github/workflows/hosted-trial.yml';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const head = (commit) => String(commit ?? '?').slice(0, 12);
const ENDED = { cancelled: 'cancelled', timed_out: 'timed out', skipped: 'skipped', neutral: 'neutral', action_required: 'waiting for an approval' };

// What is wrong with a group's result, or null: its shape, and that it is of this plan, commit,
// run and attempt.
const wrongWith = (result, { plan, run }) => {
  if (!isObject(result) || result.kind !== KIND || !Array.isArray(result.files) || !result.files.every((one) => isObject(one) && typeof one.file === 'string')) return 'its result is not one of the hosted trial';
  if (result.commit !== plan.commit) return 'its result is of another commit';
  if (result.plan !== plan.hash) return 'its result is of another plan';
  if (!isObject(result.run) || String(result.run.id) !== String(run.id)) return 'its result is of another run';
  return null;
};

const RESULTS = new Set(['passed', 'red', 'lost', 'interrupted']);
const and = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

// A file's state from its entry in a result, `budget` the plan's, in milliseconds, and `expected`
// the engines its last run on the Mac launched, where known: its runs held to their shape, each
// engine one the gate has, and the engines those of the Mac's run.
function judged(entry, { budget, expected }) {
  if (!entry) return { state: 'incomplete', why: 'its group wrote no result of it' };
  const runs = Array.isArray(entry.runs) ? entry.runs : [];
  const shaped = runs.every((one) => isObject(one) && RESULTS.has(one.result) && (one.ms === null || Number.isFinite(one.ms)) && (one.engines === null || (Array.isArray(one.engines) && one.engines.every((name) => typeof name === 'string'))));
  if (!shaped) return { state: 'incomplete', why: 'its runs are not as a result holds them', doubt: true };
  const first = runs.find((one) => !one.second);
  const engines = [...new Set(runs.flatMap((one) => one.engines ?? []))].sort();
  const strange = engines.filter((name) => !ENGINES.includes(name));
  const state = stateOf({ budget, runs: runs.map(({ result, ms, second }) => ({ result, ms, second: Boolean(second) })) });
  if (state.state === 'failed') return state;
  if (runs.filter((one) => !one.second).length > 1 || runs.filter((one) => one.second).length > 1) return { state: 'incomplete', why: 'it ran twice, where it runs once and once more only over its budget', doubt: true };
  if (strange.length > 0) return { state: 'incomplete', why: `it ran in ${and(strange)}, an engine the gate has not`, doubt: true };
  if (expected && first && first.engines && [...first.engines].sort().join(' ') !== [...expected].sort().join(' ')) return { state: 'incomplete', why: `it ran in ${and([...first.engines].sort()) || 'no engine'}, where it last ran in ${and([...expected].sort()) || 'no engine'} on the Mac` };
  return state;
}

// The verdict of one attempt of a run: `plan` the controller's, `run` what GitHub says of the run,
// { id, attempt, commit, path }, `jobs` its jobs in that attempt, [{ name, conclusion, attempt }],
// `results` what the attempt's groups wrote, as read, and `expected` each file's engines in its
// last run on the Mac, where the gate record has them. Gives { attempt, outcome, files,
// problems }, each planned file once, { file, group, state, why }, its state passed, failed or
// incomplete; the attempt passed where each file passed, failed where one failed, else incomplete.
export function verdictOf({ plan, run, jobs = [], results = [], expected = {} }) {
  const problems = [];
  if (run.commit !== plan.commit) problems.push(`the run is on ${head(run.commit)}, not the plan's ${head(plan.commit)}`);
  if (run.path !== WORKFLOW) problems.push(`the run is of ${run.path}, not of ${WORKFLOW}`);
  const files = [];
  const judge = (group, file, state, why, doubt = false) => files.push({ file, group, state, why, attempt: run.attempt, ...(doubt ? { doubt } : {}) });
  for (const { group, files: planned } of plan.groups) {
    const theJob = jobs.filter((one) => one.name === `group ${group}` && Number(one.attempt) === Number(run.attempt));
    const all = results.filter((one) => isObject(one) && one.group === group);
    const attemptOf = (one) => Number(isObject(one.run) ? one.run.attempt : NaN);
    const mine = all.filter((one) => attemptOf(one) === Number(run.attempt));
    // What keeps the whole group from counting, if anything, and whether that puts it in doubt
    // rather than leaving it unrun.
    let none = null;
    let doubt = false;
    if (problems.length > 0) [none, doubt] = ['the run cannot be trusted', true];
    else if (theJob.length === 0) none = `no job of group ${group} in attempt ${run.attempt}`;
    else if (ENDED[theJob[0].conclusion]) none = `its job ended ${ENDED[theJob[0].conclusion]}`;
    else if (mine.length === 0 && all.length > 0) none = `its result is of attempt ${attemptOf(all[0])}, not ${run.attempt}`;
    else if (mine.length === 0) none = 'no result';
    else if (mine.length > 1) [none, doubt] = [`${mine.length} results of group ${group} in attempt ${run.attempt}`, true];
    else [none, doubt] = [wrongWith(mine[0], { plan, run }), true];
    if (none) {
      for (const file of planned) judge(group, file, 'incomplete', none, doubt);
      continue;
    }
    const entries = mine[0].files;
    const extra = entries.map(({ file }) => file).filter((file) => !planned.includes(file));
    const twice = planned.filter((file) => entries.filter((one) => one.file === file).length > 1);
    // Each file's state from its runs and the budget the plan holds it to, never as the result says it.
    const states = planned.map((file) => {
      const entry = entries.find((one) => one.file === file);
      return { file, ...judged(entry, { budget: plan.budgets?.[file] ?? null, expected: expected[file] }) };
    });
    let wrong = extra.length > 0 ? `its group ran ${extra.join(', ')}, which the plan gave it not` : twice.length > 0 ? `its group ran ${twice.join(', ')} twice` : null;
    if (!wrong && theJob[0].conclusion === 'failure' && states.every(({ state }) => state === 'passed')) wrong = 'its job failed, though its result says every file passed';
    for (const { file, state, why, doubt: unsure } of states) judge(group, file, wrong ? 'incomplete' : state, wrong ?? why, Boolean(wrong) || Boolean(unsure));
  }
  const outcome = files.some(({ state }) => state === 'failed') ? 'failed' : files.every(({ state }) => state === 'passed') ? 'passed' : 'incomplete';
  return { attempt: run.attempt, outcome, files, problems };
}

// The attempts of a run together, `verdicts` each attempt's, the earliest first: each planned file
// failed where it failed in any attempt, since a pass after a red closes nothing, else passed
// where an attempt passed it, else incomplete; and the account of the required set, each file in
// a group, left on the Mac or kept, once. Gives { outcome, files, account }.
export function combinedOf(plan, verdicts) {
  const planned = plan.groups.flatMap(({ files }) => files);
  const files = planned.map((file) => {
    const seen = verdicts.map((verdict) => verdict.files.find((one) => one.file === file)).filter(Boolean);
    const red = seen.find(({ state }) => state === 'failed');
    const passed = seen.filter(({ state }) => state === 'passed').at(-1);
    if (red) {
      const after = seen.filter(({ state, attempt }) => state === 'passed' && attempt > red.attempt).map(({ attempt }) => attempt);
      return { file, state: 'failed', attempt: red.attempt, why: after.length > 0 ? `${red.why === 'red' ? 'red' : red.why} in attempt ${red.attempt}, and passed in attempt ${and(after.map(String))}: a pass after a red closes nothing` : `${red.why} in attempt ${red.attempt}` };
    }
    if (passed) return { file, state: 'passed', attempt: passed.attempt, why: passed.why };
    const last = seen.at(-1);
    return { file, state: 'incomplete', attempt: last?.attempt ?? null, why: last?.why ?? 'no attempt ran it', ...(seen.some(({ doubt }) => doubt) ? { doubt: true } : {}) };
  });
  const outcome = files.some(({ state }) => state === 'failed') ? 'failed' : files.length > 0 && files.every(({ state }) => state === 'passed') ? 'passed' : files.length === 0 ? 'passed' : 'incomplete';
  const places = [...planned, ...plan.local.map(({ file }) => file), ...plan.kept.map(({ file }) => file)];
  const account = {
    required: plan.required.length,
    hosted: planned.length,
    local: plan.local.length,
    kept: plan.kept.length,
    missing: plan.required.filter((file) => !places.includes(file)),
    twice: [...new Set(places.filter((file, at) => places.indexOf(file) !== at))],
  };
  return { outcome: account.missing.length > 0 || account.twice.length > 0 ? 'incomplete' : outcome, files, account };
}

// What a retry of the run runs: each planned file not passed, an open red among them, as the gate
// runs a file with an open red; and every planned file where any result of any attempt is in
// doubt. Gives { files, broad, why }.
export function retryOf(plan, verdicts) {
  const planned = plan.groups.flatMap(({ files }) => files);
  const doubt = verdicts.some((verdict) => verdict.problems.length > 0 || verdict.files.some((one) => one.doubt));
  if (doubt) return { files: [...planned].sort(), broad: true, why: Object.fromEntries(planned.map((file) => [file, 'a result of the run is in doubt, so every planned file runs'])) };
  const { files } = combinedOf(plan, verdicts);
  const due = files.filter(({ state }) => state !== 'passed');
  return { files: due.map(({ file }) => file).sort(), broad: false, why: Object.fromEntries(due.map(({ file, state, why }) => [file, state === 'failed' ? 'it has an open red' : why])) };
}

const SETUP_PHASES = ['install', 'browsers', 'reading'];
const EXECUTION_PHASES = ['acceptance', 'overruns'];
const between = (from, to) => (from && to ? Date.parse(to) - Date.parse(from) : null);

// What a run's time went on, from GitHub's own times of the run, `run`, { created_at, updated_at },
// and of its jobs, `jobs`, as its API gives them, and from each group's phases in `results`:
// { wall, plan, groups, slowest, compute }, in milliseconds, each group { group, queued, ms, setup,
// execution, report, leastFreeKiB }, `report` the time its result took to be kept.
export function timingsOf({ run, jobs, results }) {
  const plan = jobs.find(({ name }) => name === 'plan');
  const groups = jobs.filter(({ name }) => name.startsWith('group ')).map((job) => {
    const group = job.name.slice('group '.length);
    const result = results.find((one) => isObject(one) && one.group === group);
    const sum = (names) => (result ? (result.phases ?? []).filter(({ name }) => names.includes(name)).reduce((total, { ms }) => total + (ms ?? 0), 0) : null);
    const upload = (job.steps ?? []).find(({ name }) => name.startsWith('Run actions/upload-artifact@'));
    const free = Object.values(result?.disk ?? {}).filter((kib) => typeof kib === 'number');
    return { group, queued: between(job.created_at, job.started_at), ms: between(job.started_at, job.completed_at), setup: sum(SETUP_PHASES), execution: sum(EXECUTION_PHASES), report: upload ? between(upload.started_at, upload.completed_at) : null, leastFreeKiB: free.length > 0 ? Math.min(...free) : null };
  });
  const slowest = groups.reduce((most, one) => (most === null || (one.ms ?? 0) > most.ms ? { group: one.group, ms: one.ms ?? 0 } : most), null);
  const compute = [plan, ...jobs.filter(({ name }) => name.startsWith('group '))].filter(Boolean).reduce((total, job) => total + (between(job.started_at, job.completed_at) ?? 0), 0);
  return { wall: between(run.created_at, run.updated_at), plan: plan ? { queued: between(plan.created_at, plan.started_at), ms: between(plan.started_at, plan.completed_at) } : null, groups, slowest, compute };
}
