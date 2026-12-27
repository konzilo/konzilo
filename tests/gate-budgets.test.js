// Each acceptance file's time budget (scripts/gate-budgets.js, ADR 0106): set from a file's recorded
// times with room for what varies, a run over it judged once more before it fails the gate, and
// every acceptance file of the repository named in acceptance/budgets.json. The times here are
// recorded ones, each file's slowest of the gates it ran in whole.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { budgetFrom, lowered, orphaned, overrunsOf, proposalsOf, readBudgets, unbudgeted, withBudgets } from '../scripts/gate-budgets.js';
import { historyOf, lineOf, outcomeOf, selectFiles, summaryOf } from '../scripts/gate-passes.js';

const A = 'acceptance/archive.test.js';
const B = 'acceptance/backup.test.js';
const C = 'acceptance/compose.test.js';
const D = 'acceptance/documents.test.js';

// What every file runs on, the same in each gate here.
const machine = { shared: 't', resolved: 'r', images: 'i', packages: 'p', node: 'v26', docker: '29', browsers: 'b', system: 's' };
const own = { [A]: 'a', [B]: 'b', [C]: 'c', [D]: 'd' };

// The events of the gate `id`: each run of `runs` a file's [file, result, seconds, budget in
// seconds, second], as the gate records it, and its end where `outcome` is given.
let clock = Date.parse('2026-12-20T08:00:00Z');
const gate = (id, runs, outcome) => {
  const at = () => new Date((clock += 60_000)).toISOString();
  return [
    { kind: 'gate', gate: id, at: at(), commit: `commit-${id}`, mode: 'gate' },
    { kind: 'select', gate: id, at: at(), identity: machine, own, selected: [...new Set(runs.map(([file]) => file))].map((file) => ({ file, run: true, why: 'it has no pass' })) },
    ...runs.map(([file, result, seconds, budget, second]) => ({ kind: 'file', gate: id, at: at(), file, result, ms: seconds * 1000, budget: budget * 1000, ...(second ? { second: true } : {}) })),
    ...(outcome ? [{ kind: 'end', gate: id, at: at(), outcome }] : []),
  ];
};

// A clone whose acceptance/budgets.json holds `text`, or none.
const clone = (text) => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-gate-budgets-${process.pid}-`));
  mkdirSync(join(folder, 'acceptance'));
  if (text !== undefined) writeFileSync(join(folder, 'acceptance/budgets.json'), text);
  return folder;
};

test('a budget is the slowest recorded run and half as much again, at least half a minute more, in whole ten seconds', () => {
  // compose: 1,183 s to 1,335 s in eight gates.
  assert.equal(budgetFrom([1_215_004, 1_335_480, 1_183_219]), 2010);
  // image-sizes: 6 s from Docker's cache, 172 s once with none.
  assert.equal(budgetFrom([6_120, 172_410, 7_002]), 260);
  // print: 5 s, where half as much again is less than the half minute a site's start may vary by.
  assert.equal(budgetFrom([5_382, 4_901]), 40);
  // One that ends on the ten seconds keeps them.
  assert.equal(budgetFrom([20_000]), 50);
  assert.throws(() => budgetFrom([]), /no run/);
});

test('a file without a budget of whole seconds above nought is named, and so is every file where the budgets cannot be read', () => {
  const folder = clone(JSON.stringify({ setOn: '2026-12-20', seconds: { [A]: 1110, [B]: 0, [C]: 'long', 'acceptance/gone.test.js': 60 } }));
  const none = clone();
  const broken = clone('{ "seconds": ');
  try {
    const budgets = readBudgets(folder);
    assert.equal(budgets.setOn, '2026-12-20');
    assert.deepEqual(unbudgeted([A, B, C, D], budgets), [B, C, D]);
    assert.deepEqual(orphaned([A, B, C, D], budgets), ['acceptance/gone.test.js']);
    assert.equal(readBudgets(none), null);
    assert.equal(readBudgets(broken), null);
    assert.deepEqual(unbudgeted([A, B], readBudgets(none)), [A, B]);
  } finally {
    for (const one of [folder, none, broken]) rmSync(one, { recursive: true, force: true });
  }
});

test('a file over its budget once is run again and reported; over it again, it fails the gate', () => {
  const first = gate('g1', [[A, 'passed', 130, 120], [B, 'passed', 100, 120], [C, 'passed', 135, 120]]);
  assert.deepEqual(overrunsOf(historyOf(first), 'g1'), [A, C]);
  const history = historyOf([...first, ...gate('g1', [[A, 'passed', 110, 120, true], [C, 'passed', 125, 120, true]]).slice(2)]);
  assert.deepEqual(overrunsOf(history, 'g1'), []);
  const outcome = outcomeOf(history, 'g1');
  assert.equal(outcome.outcome, 'red');
  assert.deepEqual(outcome.overOnce, [A]);
  assert.deepEqual(outcome.overBudget, [C]);
  assert.deepEqual(outcome.failed, []);
  assert.deepEqual(outcome.ran, [A, B, C]);
  // Over once alone, the gate passes.
  const once = historyOf([...gate('g2', [[A, 'passed', 130, 120], [B, 'passed', 100, 120]]), ...gate('g2', [[A, 'passed', 119, 120, true]]).slice(2)]);
  assert.equal(outcomeOf(once, 'g2').outcome, 'passed');
  assert.deepEqual(outcomeOf(once, 'g2').overOnce, [A]);
});

test('a pass is kept only from a run within its budget, so that a file over it runs at the next gate', () => {
  const history = historyOf([
    ...gate('g1', [[A, 'passed', 130, 120], [B, 'passed', 100, 120], [C, 'passed', 135, 120], [D, 'passed', 140, 120]]),
    ...gate('g1', [[A, 'passed', 110, 120, true], [C, 'passed', 125, 120, true]], 'red').slice(2),
  ]);
  // D's run again never came, as where the gate was stopped before it.
  assert.equal(history.files[A].pass.ms, 110_000);
  assert.equal(history.files[B].pass.ms, 100_000);
  assert.equal(history.files[C].pass, null);
  assert.equal(history.files[D].pass, null);
  const selection = selectFiles({ files: [A, B, C, D], history, current: { parts: machine, own }, line: 'passed' });
  assert.deepEqual(selection.filter(({ run }) => run).map(({ file, why }) => [file, why]), [[C, 'its last run was over its time budget'], [D, 'its last run was over its time budget']]);
});

test("a pass kept from a file's run once more holds that run's reach, and reading both runs' records counts", () => {
  // A's first run reached r-1 over its budget, its run once more r-2 within it; C's both over.
  const withReach = (events, reaches) => events.map((event) => (event.kind === 'file' ? { ...event, ...reaches.shift() } : event));
  const history = historyOf([
    ...withReach(gate('g1', [[A, 'passed', 130, 120], [C, 'passed', 135, 120]]), [{ reach: 'r-1', reachMs: 400 }, { reach: 'r-3', reachMs: 300 }]),
    ...withReach(gate('g1', [[A, 'passed', 110, 120, true], [C, 'passed', 125, 120, true]], 'red').slice(2), [{ reach: 'r-2', reachMs: 500 }, { reach: 'r-4', reachMs: 200 }]),
  ]);
  assert.equal(history.files[A].pass.reach, 'r-2');
  assert.equal(history.gates.get('g1').files[A].reachMs, 900);
  assert.equal(history.files[C].pass, null);
  // A run once more that could not be followed leaves the pass with no reach, kept as one without.
  const unfollowed = historyOf([
    ...withReach(gate('g2', [[A, 'passed', 130, 120]]), [{ reach: 'r-1', reachMs: 400 }]),
    ...withReach(gate('g2', [[A, 'passed', 110, 120, true]], 'passed').slice(2), [{ reach: null, unmeasured: ['docker run, whose Node records nothing'], reachMs: 100 }]),
  ]);
  assert.equal(unfollowed.files[A].pass.reach, null);
});

test('a gate red on time alone is cleared by no green gate on its own commit, only by one on a later commit that holds it', () => {
  // g1 on commit-g1 is red for C over its budget twice; the change that made C faster, or gave it
  // more, is a later commit.
  const contains = (earlier, later) => earlier === later || (earlier === 'commit-g1' && later === 'commit-g3');
  const onLine = (head) => ({ onLine: (commit) => contains(commit, head), contains });
  const red = [...gate('g1', [[A, 'passed', 100, 120], [C, 'passed', 135, 120]]), ...gate('g1', [[C, 'passed', 125, 120, true]], 'red').slice(2)];
  const again = gate('g2', [[C, 'passed', 110, 120]], 'passed').map((event) => (event.kind === 'gate' ? { ...event, commit: 'commit-g1' } : event));
  assert.equal(outcomeOf(historyOf(red), 'g1').outcome, 'red');
  assert.equal(lineOf(historyOf([...red, ...again]), onLine('commit-g1')), 'red');
  // A later commit clears it only where the file was looked into as made faster or given more, in
  // its test, or as the product's: a commit of prose alone, with no look, leaves the line red.
  assert.equal(lineOf(historyOf([...red, ...gate('g3', [[C, 'passed', 110, 120]], 'passed')]), onLine('commit-g3')), 'red');
  const looked = { kind: 'look', at: '2026-12-02T00:00:00Z', gate: 'g1', file: C, cause: 'test', note: 'its budget raised' };
  assert.equal(lineOf(historyOf([...red, looked, ...gate('g3', [[C, 'passed', 110, 120]], 'passed')]), onLine('commit-g3')), 'passed');
});

test('a red, and a run of a record without budgets, is not judged by time', () => {
  const red = historyOf([...gate('g1', [[A, 'red', 300, 120]]), ...gate('g1', [], 'red').slice(2)]);
  assert.deepEqual(overrunsOf(red, 'g1'), []);
  assert.deepEqual(outcomeOf(red, 'g1').overOnce, []);
  const before = historyOf([
    { kind: 'gate', gate: 'g0', at: '2026-12-19T08:00:00Z', commit: 'c0', mode: 'gate' },
    { kind: 'file', gate: 'g0', at: '2026-12-19T08:05:00Z', file: A, result: 'passed', ms: 900_000 },
  ]);
  assert.deepEqual(overrunsOf(before, 'g0'), []);
  assert.equal(before.files[A].pass.ms, 900_000);
});

test("the summary gives each file's time against its budget, with its times before, and a whole gate's time against the target", () => {
  clock = Date.parse('2026-12-20T08:00:00Z');
  const phases = (id) => [['clone', 10], ['install', 20], ['mac', 300], ['linux', 400], ['browsers', 5], ['reading', 25], ['acceptance', 990], ['overruns', 520]].map(([name, seconds]) => ({ kind: 'phase', gate: id, at: '2026-12-20T09:00:00Z', name, ms: seconds * 1000, ok: true }));
  const events = [
    ...gate('g1', [[A, 'passed', 110, 300], [B, 'passed', 200, 240], [D, 'passed', 60, 120]], 'passed'),
    ...gate('g2', [[A, 'passed', 100, 300]], 'passed'),
    ...gate('g3', [[A, 'passed', 130, 300], [B, 'passed', 250, 240], [C, 'passed', 300, 240]]).map((event) => (event.kind === 'select' ? { ...event, selected: [...event.selected, { file: D, run: false, why: 'nothing it runs on has changed' }] } : event)),
    { kind: 'file', gate: 'g3', at: '2026-12-20T09:00:00Z', file: D, result: 'kept', from: { gate: 'g1', at: '2026-12-20T08:06:00Z', commit: 'commit-g1', ms: 60_000 } },
    ...gate('g3', [[B, 'passed', 230, 240, true], [C, 'passed', 290, 240, true]]).slice(2),
    ...phases('g3'),
  ];
  const history = historyOf(events);
  const outcome = outcomeOf(history, 'g3');
  const budgets = { setOn: '2026-12-20', seconds: { [A]: 300, [B]: 240, [C]: 240, [D]: 120 } };
  const lines = summaryOf({ history, id: 'g3', outcome, ms: 2_270_000, budgets });
  assert.equal(lines[0], 'gate: red on commit-g, 3 files ran and 1 kept, in 37 min 50 s');
  assert.ok(lines.includes(`  ${A}: ran, passed in 2 min 10 s, within its 5 min (1 min 40 s and 1 min 50 s in the 2 gates before, the latest first); it has no pass`), lines.join('\n'));
  assert.ok(lines.includes(`  ${B}: ran, passed in 4 min 10 s, over its 4 min, and within it in 3 min 50 s when run once more (3 min 20 s before); it has no pass`));
  assert.ok(lines.includes(`  ${C}: ran, passed in 5 min, over its 4 min, and over it again in 4 min 50 s when run once more: over its budget; it has no pass`));
  assert.ok(lines.includes(`  ${D}: kept from g1 on commit-g, 2026-12-20 08:06 UTC (1 min when it ran, of its 2 min); nothing it runs on has changed`));
  // The phases but the acceptance files' own, 760 s, and each file's first run or kept time, 740 s.
  assert.ok(lines.includes("  a whole gate: about 25 min by this gate's phases and each file's time, a kept file's when it ran, against the target of two hours; the files' budgets come to 15 min"));
  assert.ok(lines.includes('  over budget 1: compose'));
  assert.ok(lines.includes('  over once 1: backup'));
  assert.ok(lines.includes(`  over its budget in both runs: compose; such a file keeps no pass and runs again at the next gate, and is made faster, or its budget raised in acceptance/budgets.json with the work that needs it`));
});

test('a short check of a file with no budget says what the rule gives from its run, and one stopped before its run again says so', () => {
  clock = Date.parse('2026-12-20T08:00:00Z');
  const events = [
    ...gate('s1', [[A, 'passed', 52, 300], [B, 'passed', 250, 240]]).map((event) => (event.file === A ? { ...event, budget: null } : event.kind === 'gate' ? { ...event, mode: 'short' } : event)),
  ];
  const history = historyOf(events);
  const outcome = outcomeOf(history, 's1', { interrupted: true });
  const lines = summaryOf({ history, id: 's1', outcome, ms: 400_000, budgets: { seconds: { [B]: 240 } } });
  assert.ok(lines.includes(`  ${A}: ran, passed in 52 s, with no time budget, for which the rule gives 1 min 30 s from this run; it has no pass`), lines.join('\n'));
  assert.ok(lines.includes(`  ${B}: ran, passed in 4 min 10 s, over its 4 min, and not run once more; it has no pass`));
  assert.ok(lines.includes('  over once 1: backup'));
  // A short check runs the files given, with none of the checks, which is no whole gate.
  assert.ok(!lines.some((line) => line.startsWith('  a whole gate')));
});

test('each file event the gate records carries the budget its run was held to, and a run once more says so', () => {
  const events = [];
  const record = { append: (event) => events.push(event) };
  const budgets = { seconds: { [A]: 300 } };
  withBudgets(record, budgets).append({ kind: 'file', gate: 'g1', file: A, result: 'passed', ms: 310_000 });
  withBudgets(record, budgets, { second: true }).append({ kind: 'file', gate: 'g1', file: A, result: 'passed', ms: 290_000 });
  withBudgets(record, budgets).append({ kind: 'file', gate: 'g1', file: B, result: 'passed', ms: 1000 });
  withBudgets(record, budgets).append({ kind: 'phase', gate: 'g1', name: 'acceptance', ms: 1000, ok: true });
  assert.deepEqual(events, [
    { kind: 'file', gate: 'g1', file: A, result: 'passed', ms: 310_000, budget: 300_000 },
    { kind: 'file', gate: 'g1', file: A, result: 'passed', ms: 290_000, budget: 300_000, second: true },
    { kind: 'file', gate: 'g1', file: B, result: 'passed', ms: 1000, budget: null },
    { kind: 'phase', gate: 'g1', name: 'acceptance', ms: 1000, ok: true },
  ]);
  assert.deepEqual(overrunsOf(historyOf([{ kind: 'gate', gate: 'g1', commit: 'c', mode: 'gate' }, ...events]), 'g1'), []);
});

test("budgets are lowered from the record's passed runs, added for a file that has none, and never raised", () => {
  const E = 'acceptance/event.test.js';
  const history = historyOf([
    ...gate('g1', [[A, 'passed', 100, 300], [B, 'passed', 200, 240], [E, 'passed', 50, 999]]),
    ...gate('g2', [[A, 'passed', 130, 300], [B, 'red', 500, 240]]),
    ...gate('g3', [[A, 'passed', 120, 300]]),
  ]);
  const budgets = { setOn: '2026-12-01', seconds: { [A]: 300, [B]: 240, [C]: 100 } };
  const files = [A, B, C, D, E];
  const all = proposalsOf({ files, budgets, history });
  assert.deepEqual(all.map(({ file, budget, times, proposed }) => [file, budget, times, proposed]), [
    [A, 300, [120_000, 130_000, 100_000], 200],
    [B, 240, [200_000], 300],
    [C, 100, [], null],
    [D, null, [], null],
    [E, null, [50_000], 80],
  ]);
  const since = proposalsOf({ files, budgets, history, since: 'g2' });
  assert.deepEqual(since.map(({ file, proposed }) => [file, proposed]), [[A, 200], [B, null], [C, null], [D, null], [E, null]]);
  const lower = lowered(budgets, all, '2026-12-21');
  assert.deepEqual(lower, { setOn: '2026-12-21', seconds: { [A]: 200, [B]: 240, [C]: 100, [E]: 80 } });
  assert.deepEqual(lowered(budgets, since.map((one) => ({ ...one, proposed: one.file === A ? 300 : null })), '2026-12-21'), budgets);
});

test("every acceptance file of the repository has a budget, and every budget names one of its files", () => {
  const core = fileURLToPath(new URL('../', import.meta.url));
  const files = readdirSync(join(core, 'acceptance')).filter((name) => /\.test\.[cm]?js$/.test(name)).map((name) => `acceptance/${name}`);
  const budgets = readBudgets(core);
  assert.ok(budgets, 'acceptance/budgets.json can be read');
  assert.match(budgets.setOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(unbudgeted(files, budgets), [], 'each of these needs a budget: node scripts/gate-record.js budgets says what the rule gives');
  assert.deepEqual(orphaned(files, budgets), [], 'each of these budgets names a file that is gone');
});
