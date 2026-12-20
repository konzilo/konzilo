// The hosted trial's check (scripts/hosted-check.js, ADR 0109): each group's result, as its job
// writes it, held to the plan the run was given and to the run GitHub says it was, every planned
// file accounted for once in each attempt; and the attempts of a run together, in which no later
// pass erases a failure, and a retry runs only what is still due, everything where anything is in
// doubt.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { combinedOf, failedIn, resultOf, retryOf, timingsOf, verdictOf } from '../scripts/hosted-check.js';
import { planOf } from '../scripts/hosted-plan.js';

const A = 'acceptance/archive.test.js';
const B = 'acceptance/backup.test.js';
const C = 'acceptance/compose.test.js';
const K = 'acceptance/kept.test.js';
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const OTHER = 'fedcba9876543210fedcba9876543210fedcba98';
const minutes = (count) => count * 60_000;
const BUDGETS = { [A]: 600, [B]: 600, [C]: 1200 };

// Three files due in two groups, C alone and A with B, and K's pass kept.
const plan = planOf({
  commit: COMMIT,
  files: [A, B, C, K],
  selection: [{ file: A, run: true, why: 'w' }, { file: B, run: true, why: 'w' }, { file: C, run: true, why: 'w' }, { file: K, run: false, why: 'kept', from: { gate: 'g-0' } }],
  budgets: { seconds: BUDGETS },
  times: { [A]: minutes(5), [B]: minutes(4), [C]: minutes(10) },
  workers: 2,
  setup: minutes(1),
  inputs: { own: { [A]: 'a', [B]: 'b', [C]: 'c', [K]: 'k' }, shared: 't', playwright: '1.64.1', node: '26.15.0' },
});
const groupOf = (file) => plan.groups.find(({ files }) => files.includes(file)).group;

const run = (attempt = 1) => ({ id: 4242, attempt, commit: COMMIT, path: '.github/workflows/hosted-trial.yml' });
const identity = { parts: { shared: 't', resolved: 'r', images: 'i', packages: 'p', node: 'v26.15.0', docker: 'd', browsers: 'b', system: 'linux', profile: 'ceilings' }, own: { [A]: 'a', [B]: 'b', [C]: 'c', [K]: 'k' } };

// A group's result as its job writes it: each of `runs` [file, result, seconds, engines, second].
const result = (group, runs, { attempt = 1, at = plan } = {}) => resultOf({
  plan: at,
  group,
  identity,
  phases: [{ name: 'acceptance', ms: 1, ok: true }],
  disk: { start: 20_000_000 },
  run: { id: 4242, attempt, commit: COMMIT },
  events: runs.map(([file, outcome, seconds, engines = ['chromium'], second = false]) => ({ kind: 'file', gate: 'hosted', file, result: outcome, ms: seconds * 1000, budget: (BUDGETS[file] ?? 600) * 1000, engines, ...(second ? { second: true } : {}) })),
});
const job = (group, conclusion = 'success', attempt = 1) => ({ name: `group ${group}`, conclusion, attempt });
const green = (attempt = 1) => ({
  plan, run: run(attempt),
  jobs: [job(groupOf(C), 'success', attempt), job(groupOf(A), 'success', attempt)],
  results: [result(groupOf(C), [[C, 'passed', 500]], { attempt }), result(groupOf(A), [[A, 'passed', 200], [B, 'passed', 200]], { attempt })],
});
const stateIn = (verdict) => Object.fromEntries(verdict.files.map(({ file, state }) => [file, state]));
const whyOf = (verdict, file) => verdict.files.find((one) => one.file === file).why;

test('passes an attempt in which every planned file passed once, in the group it was planned in', () => {
  const verdict = verdictOf(green());
  assert.equal(verdict.outcome, 'passed');
  assert.deepEqual(stateIn(verdict), { [A]: 'passed', [B]: 'passed', [C]: 'passed' });
  assert.deepEqual(verdict.problems, []);
});

test('trusts nothing of a run on another commit, of another workflow, or a result of another commit, plan or run', () => {
  const wrongSha = verdictOf({ ...green(), run: { ...run(), commit: OTHER } });
  assert.equal(wrongSha.outcome, 'incomplete');
  assert.deepEqual(stateIn(wrongSha), { [A]: 'incomplete', [B]: 'incomplete', [C]: 'incomplete' });
  assert.match(wrongSha.problems.join('\n'), /the run is on fedcba987654, not the plan's 0123456789ab/);
  const otherWorkflow = verdictOf({ ...green(), run: { ...run(), path: '.github/workflows/linux.yml' } });
  assert.equal(otherWorkflow.outcome, 'incomplete');
  assert.match(otherWorkflow.problems.join('\n'), /not of \.github\/workflows\/hosted-trial\.yml/);
  // A group whose result names another commit, or another plan, or another run.
  const forged = (change) => {
    const input = green();
    input.results[0] = { ...input.results[0], ...change };
    return verdictOf(input);
  };
  for (const change of [{ commit: OTHER }, { plan: 'f'.repeat(64) }, { run: { id: 9999, attempt: 1, commit: COMMIT } }]) {
    const verdict = forged(change);
    assert.equal(stateIn(verdict)[C], 'incomplete', JSON.stringify(change));
    assert.equal(stateIn(verdict)[A], 'passed');
  }
  assert.match(whyOf(forged({ commit: OTHER }), C), /its result is of another commit/);
  assert.match(whyOf(forged({ plan: 'f'.repeat(64) }), C), /its result is of another plan/);
  assert.match(whyOf(forged({ run: { id: 9999, attempt: 1, commit: COMMIT } }), C), /its result is of another run/);
});

test('counts a stale result, one of an earlier attempt, as none in this one', () => {
  const input = green(2);
  input.results[0] = result(groupOf(C), [[C, 'passed', 500]], { attempt: 1 });
  const verdict = verdictOf(input);
  assert.equal(stateIn(verdict)[C], 'incomplete');
  assert.match(whyOf(verdict, C), /its result is of attempt 1, not 2/);
});

test('counts a group with no job, a job cancelled, timed out or skipped, or no result, as incomplete', () => {
  const missing = verdictOf({ ...green(), jobs: [job(groupOf(A))] });
  assert.equal(stateIn(missing)[C], 'incomplete');
  assert.match(whyOf(missing, C), /no job of group g1 in attempt 1/);
  for (const conclusion of ['cancelled', 'timed_out', 'skipped']) {
    const input = green();
    input.jobs[0] = job(groupOf(C), conclusion);
    const verdict = verdictOf(input);
    assert.equal(stateIn(verdict)[C], 'incomplete', conclusion);
    assert.match(whyOf(verdict, C), new RegExp(`its job ended ${conclusion.replace('_', ' ')}`));
  }
  const noResult = verdictOf({ ...green(), results: [green().results[1]] });
  assert.equal(stateIn(noResult)[C], 'incomplete');
  assert.match(whyOf(noResult, C), /no result/);
  assert.equal(noResult.outcome, 'incomplete');
});

// The attempt with the group of A and B written from `runs`, C's as in a green one.
const withAB = (runs, more = {}) => {
  const input = green();
  input.results[1] = result(groupOf(A), runs);
  return verdictOf({ ...input, ...more });
};

test('trusts no result of a group that ran a file the plan did not give it, or a file twice', () => {
  const extra = withAB([[A, 'passed', 200], [B, 'passed', 200], [C, 'passed', 500]]);
  assert.deepEqual(stateIn(extra), { [A]: 'incomplete', [B]: 'incomplete', [C]: 'passed' });
  assert.match(whyOf(extra, A), /its group ran acceptance\/compose\.test\.js, which the plan gave it not/);
  const input = green();
  const ab = result(groupOf(A), [[A, 'passed', 200], [B, 'passed', 200]]);
  input.results[1] = { ...ab, files: [...ab.files, ab.files[1]] };
  const twice = verdictOf(input);
  assert.equal(stateIn(twice)[A], 'incomplete');
  assert.match(whyOf(twice, B), /its group ran acceptance\/backup\.test\.js twice/);
  // A file run twice where it should run once keeps its red, and passes on neither run.
  const again = withAB([[A, 'passed', 200], [B, 'red', 200], [B, 'passed', 200]]);
  assert.deepEqual([stateIn(again)[A], stateIn(again)[B]], ['passed', 'failed']);
  const cleanTwice = withAB([[A, 'passed', 200], [A, 'passed', 200], [B, 'passed', 200]]);
  assert.equal(stateIn(cleanTwice)[A], 'incomplete');
  assert.match(whyOf(cleanTwice, A), /it ran twice, where it runs once and once more only over its budget/);
});

test('fails a file that went red, or ran over its budget in both runs, and passes one over it once only', () => {
  const red = withAB([[A, 'red', 200], [B, 'passed', 200]]);
  assert.equal(red.outcome, 'failed');
  assert.deepEqual(stateIn(red), { [A]: 'failed', [B]: 'passed', [C]: 'passed' });
  // A's budget is 600 s: over it at 700 s, then over it again, or within it, when run once more.
  const over = withAB([[A, 'passed', 700], [B, 'passed', 200], [A, 'passed', 650, ['chromium'], true]]);
  assert.equal(stateIn(over)[A], 'failed');
  assert.match(whyOf(over, A), /over its time budget in both runs/);
  const once = withAB([[A, 'passed', 700], [B, 'passed', 200], [A, 'passed', 500, ['chromium'], true]]);
  assert.equal(stateIn(once)[A], 'passed');
  assert.match(whyOf(once, A), /over its time budget once/);
  const unconfirmed = withAB([[A, 'passed', 700], [B, 'passed', 200]]);
  assert.equal(stateIn(unconfirmed)[A], 'incomplete');
  const lost = withAB([[A, 'lost', 200], [B, 'interrupted', 200]]);
  assert.deepEqual([stateIn(lost)[A], stateIn(lost)[B]], ['incomplete', 'incomplete']);
});

test('counts a file run in an engine the gate has not, or in other engines than it last ran in on the Mac, as incomplete', () => {
  const strange = withAB([[A, 'passed', 200, ['chromium', 'msedge']], [B, 'passed', 200]]);
  assert.equal(stateIn(strange)[A], 'incomplete');
  assert.match(whyOf(strange, A), /it ran in msedge, an engine the gate has not/);
  const expected = { [A]: ['chromium', 'firefox', 'webkit'], [B]: ['chromium'] };
  const fewer = withAB([[A, 'passed', 200, ['chromium']], [B, 'passed', 200]], { expected });
  assert.equal(stateIn(fewer)[A], 'incomplete');
  assert.match(whyOf(fewer, A), /it ran in chromium, where it last ran in chromium, firefox and webkit on the Mac/);
  assert.equal(stateIn(fewer)[B], 'passed');
});

test('holds the job to its result: a job that failed with every file passed, or passed with one red, counts as incomplete', () => {
  const input = green();
  input.jobs[1] = job(groupOf(A), 'failure');
  const failedJob = verdictOf(input);
  assert.deepEqual([stateIn(failedJob)[A], stateIn(failedJob)[B]], ['incomplete', 'incomplete']);
  assert.match(whyOf(failedJob, A), /its job failed, though its result says every file passed/);
  const passedJob = withAB([[A, 'red', 200], [B, 'passed', 200]], {});
  assert.equal(stateIn(passedJob)[A], 'failed');
});

test('reads a result as data alone, and counts one of another shape as invalid evidence', () => {
  for (const bad of [null, 'passed', 42, [], { kind: 'konzilo-hosted-result', group: groupOf(C), files: 'all passed' }, { kind: 'something else', group: groupOf(C), files: [] }]) {
    const input = green();
    input.results[0] = bad;
    const verdict = verdictOf(input);
    assert.equal(stateIn(verdict)[C], 'incomplete', JSON.stringify(bad));
  }
  const input = green();
  input.results[0] = { ...input.results[0], files: [{ file: C, state: 'passed', why: 'trust me', runs: [] }] };
  assert.equal(stateIn(verdictOf(input))[C], 'incomplete');
});

test('keeps a failure through a green retry, and passes a file a partial retry left alone on its earlier pass', () => {
  // Attempt 1: A red, and C's job cancelled. Attempt 2 re-runs the failed jobs alone: A and B's
  // group green, C's group green; then a third attempt re-runs nothing.
  const first = green(1);
  first.results[1] = result(groupOf(A), [[A, 'red', 200], [B, 'passed', 200]]);
  first.jobs[0] = job(groupOf(C), 'cancelled', 1);
  first.jobs[1] = job(groupOf(A), 'failure', 1);
  const second = green(2);
  const verdicts = [verdictOf(first), verdictOf(second)];
  const combined = combinedOf(plan, verdicts);
  assert.equal(combined.outcome, 'failed');
  assert.deepEqual(Object.fromEntries(combined.files.map(({ file, state }) => [file, state])), { [A]: 'failed', [B]: 'passed', [C]: 'passed' });
  assert.match(combined.files.find(({ file }) => file === A).why, /red in attempt 1, and passed in attempt 2: a pass after a red closes nothing/);
  // A partial retry: only C's group in attempt 2, whose result came; B passed in attempt 1 stands.
  const partial = green(2);
  partial.jobs = [job(groupOf(C), 'success', 2)];
  partial.results = [partial.results[0]];
  const once = combinedOf(plan, [verdictOf({ ...green(1), jobs: [job(groupOf(C), 'cancelled', 1), job(groupOf(A), 'success', 1)] }), verdictOf(partial)]);
  assert.equal(once.outcome, 'passed');
  assert.deepEqual(once.files.map(({ file, attempt }) => [file, attempt]), [[C, 2], [A, 1], [B, 1]]);
});

test('accounts for the required set once: the groups, the files left on the Mac and the kept passes', () => {
  const combined = combinedOf(plan, [verdictOf(green())]);
  assert.deepEqual(combined.account, { required: 4, hosted: 3, local: 0, kept: 1, missing: [], twice: [] });
  const short = { ...plan, groups: plan.groups.map((group) => ({ ...group, files: group.files.filter((file) => file !== B) })) };
  assert.deepEqual(combinedOf(short, [verdictOf({ ...green(), plan: short })]).account.missing, [B]);
});

test('runs again only what is still due, and every planned file where any result is in doubt', () => {
  const first = green(1);
  first.results[1] = result(groupOf(A), [[A, 'red', 200], [B, 'passed', 200]]);
  first.jobs[1] = job(groupOf(A), 'failure', 1);
  first.jobs[0] = job(groupOf(C), 'cancelled', 1);
  // A's open red runs again, C has no result; B's pass stands.
  assert.deepEqual(retryOf(plan, [verdictOf(first)]), { files: [A, C], broad: false, why: { [A]: 'it has an open red', [C]: 'its job ended cancelled' } });
  assert.deepEqual(retryOf(plan, [verdictOf(green())]), { files: [], broad: false, why: {} });
  const doubted = green(1);
  doubted.results[0] = { ...doubted.results[0], plan: 'f'.repeat(64) };
  const retry = retryOf(plan, [verdictOf(doubted)]);
  assert.equal(retry.broad, true);
  assert.deepEqual(retry.files, [A, B, C]);
  assert.match(retry.why[B], /a result of the run is in doubt/);
});

test("times a run from GitHub's own times and its groups' phases: queue, setup, execution, slowest group, compute and wall time", () => {
  const at = (minute, second = 0) => `2026-12-20T20:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}Z`;
  const jobs = [
    { name: 'plan', created_at: at(10), started_at: at(10, 8), completed_at: at(10, 20), steps: [] },
    { name: 'group g1', created_at: at(10, 20), started_at: at(10, 30), completed_at: at(40), steps: [{ name: 'Run actions/upload-artifact@x', started_at: at(39, 58), completed_at: at(40) }] },
    { name: 'group g2', created_at: at(10, 20), started_at: at(11), completed_at: at(31), steps: [] },
  ];
  const results = [
    { group: 'g1', phases: [{ name: 'install', ms: 4000 }, { name: 'browsers', ms: 56_000 }, { name: 'reading', ms: 270_000 }, { name: 'acceptance', ms: 1_400_000 }, { name: 'overruns', ms: 60_000 }], disk: { start: 85_000_000, reading: 78_000_000, acceptance: 70_000_000 } },
    { group: 'g2', phases: [{ name: 'install', ms: 5000 }, { name: 'browsers', ms: 55_000 }, { name: 'reading', ms: 300_000 }, { name: 'acceptance', ms: 800_000 }], disk: { start: 85_000_000, acceptance: 75_000_000 } },
  ];
  const timings = timingsOf({ run: { created_at: at(10), updated_at: at(40, 5) }, jobs, results });
  assert.equal(timings.wall, minutes(30) + 5000);
  assert.deepEqual(timings.plan, { queued: 8000, ms: 12_000 });
  assert.deepEqual(timings.groups.map(({ group, queued, ms, setup, execution, report, leastFreeKiB }) => [group, queued, ms, setup, execution, report, leastFreeKiB]), [
    ['g1', 10_000, minutes(29) + 30_000, 330_000, 1_460_000, 2000, 70_000_000],
    ['g2', 40_000, minutes(20), 360_000, 800_000, null, 75_000_000],
  ]);
  assert.deepEqual(timings.slowest, { group: 'g1', ms: minutes(29) + 30_000 });
  // The plan's 12 s and the groups' 29 min 30 s and 20 min.
  assert.equal(timings.compute, 12_000 + minutes(49) + 30_000);
});

test("writes a result that names its plan, commit and run as they are, sanitises the rest, and stays within its bound", () => {
  const reports = { 'failures/001.json': { verdict: 'test failed', failing: { step: 'test', test: 'signs in', error: { message: 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789 refused for anna@example.com', stack: ['    at signIn (acceptance/sign-in.test.js:40:9)'] } } } };
  const written = resultOf({ plan, group: groupOf(C), identity, phases: [], disk: {}, run: { id: 4242, attempt: 1, commit: COMMIT }, events: [{ kind: 'file', file: C, result: 'red', ms: 1000, budget: 1_200_000, engines: ['webkit'], reports: ['failures/001.json'] }], reports });
  assert.equal(written.plan, plan.hash);
  assert.equal(written.commit, COMMIT);
  assert.deepEqual(written.run, { id: 4242, attempt: 1, commit: COMMIT, workflowSha: null });
  const [failure] = written.files[0].runs[0].failures;
  assert.equal(failure.test, 'signs in');
  assert.doesNotMatch(failure.message, /abcdefghijklmnop|anna@example\.com/);
  assert.match(failure.at, /sign-in\.test\.js:40:9/);
  // A result that would be over its bound keeps its files' states and drops their failures' words.
  const many = Array.from({ length: 400 }, (_, at) => ({ kind: 'file', file: C, result: 'red', ms: 1000, budget: 1_200_000, reports: Array.from({ length: 5 }, (__, one) => `failures/${at}-${one}.json`) }));
  const long = Object.fromEntries(many.flatMap(({ reports: paths }) => paths).map((path) => [path, { verdict: 'test failed', failing: { test: 'x'.repeat(300), error: { message: 'y'.repeat(400) } } }]));
  const bounded = resultOf({ plan, group: groupOf(C), identity, phases: [], disk: {}, run: { id: 4242, attempt: 1, commit: COMMIT }, events: many, reports: long });
  assert.ok(Buffer.byteLength(JSON.stringify(bounded)) <= 256 * 1024);
  assert.equal(bounded.files[0].state, 'failed');
});

test("reads the tests a run failed from the end its spec reporter writes, each name and its error's first line", () => {
  const output = [
    '✔ passes (12ms)',
    '✖ fails (40ms)',
    'ℹ tests 2',
    'ℹ fail 1',
    '',
    '✖ failing tests:',
    '',
    'test at acceptance/field.test.js:200:5',
    '✖ the body field, alone > keeps a paste in chromium (40.1ms)',
    '  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:',
    '  + actual - expected',
    '',
  ].join('\n');
  assert.deepEqual(failedIn(output), ['✖ the body field, alone > keeps a paste in chromium (40.1ms)', '  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:']);
  assert.deepEqual(failedIn('✔ passes\nℹ fail 0\n'), []);
});
