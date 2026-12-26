// What a gate runs and what it keeps (scripts/gate-passes.js), from the record of the gates before
// it: a file's pass is kept while nothing it runs on has changed, what its run reached of the tree
// among it, with no limit of time; a file is passed, passed with an open red, or its red came
// again; a red gate holds back no pass of a file that passed in it; and a red gate is settled,
// passing with its reds filed open, only where every condition of waves.md's rule holds. Each
// history here is made up for the test.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { modeOf } from '../scripts/gate-options.js';
import { historyOf, lineOf, outcomeOf, ranNothing, selectFiles, settlementOf, summaryOf } from '../scripts/gate-passes.js';

const A = 'acceptance/archive.test.js';
const B = 'acceptance/backup.test.js';
const C = 'acceptance/compose.test.js';
const FILES = [A, B, C];

// What a file runs on, as the gate reads it: each part a value, or null where it cannot be told.
const machine = {
  shared: 'tree-1',
  resolved: 'resolved-1',
  images: 'images-1',
  packages: 'packages-1',
  node: 'v26.15.1',
  docker: '29.9.3',
  browsers: 'chromium-1200 firefox-1500 webkit-2300',
  system: '26.2 arm64',
};
const own = { [A]: 'a-1', [B]: 'b-1', [C]: 'c-1' };

// The events of a gate that ran `results`, each file's 'passed' or 'red', and ended `outcome`.
let clock = Date.parse('2026-12-01T08:00:00Z');
const gate = (id, { commit = `commit-${id}`, parts = machine, owns = own, results, outcome, mode = 'gate', phases = true, reach = {} }) => {
  const at = () => new Date((clock += 60_000)).toISOString();
  return [
    { kind: 'gate', gate: id, at: at(), commit, mode, identity: parts, own: owns },
    ...(phases ? ['clone', 'install', 'mac', 'linux'].map((name) => ({ kind: 'phase', gate: id, at: at(), name, ms: 1000, ok: true })) : []),
    ...Object.entries(results).map(([file, result]) => ({ kind: 'file', gate: id, at: at(), file, result, ms: 120_000, ...(result === 'kept' ? {} : { tests: { tests: 10, passed: result === 'red' ? 9 : 10, failed: result === 'red' ? 1 : 0, cancelled: 0, skipped: 0 } }), ...(file in reach ? { reach: reach[file], unmeasured: reach[file] ? [] : ['docker run, whose Node records nothing'], reachMs: 500 } : {}) })),
    ...(outcome ? [{ kind: 'end', gate: id, at: at(), outcome }] : []),
  ];
};
const allPassed = { [A]: 'passed', [B]: 'passed', [C]: 'passed' };

// The paths a history names as changed, as git's changes; one said to have changed in comments alone
// ends with ` (comments)`.
const asChanges = (paths) => paths?.map((path) => ({ status: 'M', path: path.replace(' (comments)', ''), effect: !path.endsWith(' (comments)') })) ?? null;

const run = (selection) => selection.filter((one) => one.run).map((one) => one.file);
const kept = (selection) => selection.filter((one) => !one.run).map((one) => one.file);

test('a change to one acceptance file runs that file, and keeps the passes of the others', () => {
  const history = historyOf(gate('g1', { results: allPassed, outcome: 'passed' }));
  const selection = selectFiles({ files: FILES, history, current: { parts: machine, own: { ...own, [B]: 'b-2' } }, line: 'passed' });
  assert.deepEqual(run(selection), [B]);
  assert.deepEqual(kept(selection), [A, C]);
  assert.equal(selection.find((one) => one.file === A).from.gate, 'g1');
  assert.match(selection.find((one) => one.file === B).why, /changed: the file itself/);
});

test('a gate whose live run failed is cleared by a live run passed later, by hand or by a gate, on a commit that holds it', () => {
  const contains = (earlier, later) => earlier <= later;
  const upTo = (head) => ({ onLine: (commit) => commit <= head, contains });
  const at = () => new Date((clock += 60_000)).toISOString();
  const live = (commit, passed) => ({ kind: 'live', at: at(), commit, passed });
  const failed = [
    ...gate('g1', { commit: 'c1', results: allPassed }),
    live('c1', false),
    { kind: 'phase', gate: 'g1', at: at(), name: 'live run', ms: 1000, ok: false },
    { kind: 'end', gate: 'g1', at: at(), outcome: 'red' },
  ];
  const line = (...more) => lineOf(historyOf([...failed, ...more.flat()]), upTo('c2'));
  const green = () => gate('g2', { commit: 'c2', results: allPassed, outcome: 'passed' });
  assert.equal(line(green()), 'red', 'nothing passed it since');
  assert.equal(line(live('c1', true), green()), 'passed', 'by hand, on the same commit');
  assert.equal(line(green(), live('c2', true)), 'passed', 'or on a later one, after the gate too');
  assert.equal(line(live('c1', true), live('c2', false), green()), 'red', 'the latest decides');
  assert.equal(line(live('c0', true), green()), 'red', 'on a commit that does not hold it');
  assert.equal(line(live('c3', true), green()), 'red', 'on another line');
  // It clears that phase alone.
  const both = failed.map((event) => (event.kind === 'phase' && event.name === 'mac' ? { ...event, ok: false } : event));
  const without = green().filter(({ name }) => name !== 'mac');
  assert.equal(lineOf(historyOf([...both, live('c2', true), ...without]), upTo('c2')), 'red');
});

test('a gate whose exit test failed is cleared by an exit test passed later, and one that ran both runs on one server by each of them that failed', () => {
  const at = () => new Date((clock += 60_000)).toISOString();
  const ran = (kind, commit, passed) => ({ kind, at: at(), commit, passed });
  const red = (name, ...runs) => [
    ...gate('g1', { commit: 'c1', results: allPassed }),
    ...runs.map((run) => run()),
    { kind: 'phase', gate: 'g1', at: at(), name, ms: 1000, ok: false },
    { kind: 'end', gate: 'g1', at: at(), outcome: 'red' },
  ];
  const green = () => gate('g2', { commit: 'c2', results: allPassed, outcome: 'passed' });
  const line = (...events) => lineOf(historyOf(events.flat()), { onLine: (commit) => commit <= 'c2', contains: (earlier, later) => earlier <= later });
  const exit = () => red('exit test', () => ran('exit', 'c1', false));
  assert.equal(line(exit(), ran('live', 'c2', true), green()), 'red', 'a live run is no exit test');
  assert.equal(line(exit(), ran('exit', 'c2', true), green()), 'passed');
  const both = () => red('live run and exit test', () => ran('live', 'c1', true), () => ran('exit', 'c1', false));
  assert.equal(line(both(), green()), 'red');
  assert.equal(line(both(), ran('live', 'c2', true), green()), 'red', 'the one that failed is still red');
  assert.equal(line(both(), ran('exit', 'c2', true), green()), 'passed', 'the other passed in that very gate');
  assert.equal(line(both(), ran('exit', 'c2', true), ran('live', 'c2', false), green()), 'red', 'the latest of each decides');
  const before = ran('exit', 'c1', true);
  assert.equal(line(before, red('exit test'), green()), 'red', 'one that passed before the gate says nothing of it');
});

test('a pass days old is kept while nothing it runs on has changed, with no limit of time', () => {
  clock = Date.parse('2026-09-01T08:00:00Z');
  const history = historyOf(gate('g-old', { results: allPassed, outcome: 'passed' }));
  clock = Date.parse('2026-12-01T08:00:00Z');
  const selection = selectFiles({ files: FILES, history, current: { parts: machine, own }, line: 'passed' });
  assert.deepEqual(run(selection), []);
  assert.deepEqual(selection.map((one) => one.from.gate), ['g-old', 'g-old', 'g-old']);
});

test('a change to a shared helper runs every file', () => {
  const history = historyOf(gate('g1', { results: allPassed, outcome: 'passed' }));
  const selection = selectFiles({ files: FILES, history, current: { parts: { ...machine, shared: 'tree-2' }, own }, line: 'passed' });
  assert.deepEqual(run(selection), FILES);
  assert.match(selection[0].why, /changed: the tree beside the acceptance files/);
});

test('an earlier entry that names a part no gate reads any more is still read, and keeps no pass, since that part cannot be compared', () => {
  const history = historyOf([
    ...gate('g1', { parts: { ...machine, limits: 'limits-1' }, results: { ...allPassed, [B]: 'red' }, outcome: 'red' }),
    ...gate('g2', { results: { [A]: 'kept', [B]: 'passed', [C]: 'passed' }, outcome: 'passed' }),
  ]);
  // What it says of the file's red and its time stands.
  assert.deepEqual([history.files[A].pass.gate, history.files[B].red.gate, history.files[C].pass.gate], ['g1', 'g1', 'g2']);
  const selection = selectFiles({ files: FILES, history, current: { parts: machine, own }, line: 'passed' });
  assert.deepEqual(kept(selection), [C]);
  assert.equal(selection[0].why, 'cannot tell: limits, which no gate reads any more');
});

test('a changed resolved dependency, a browser or a part that cannot be told runs every file', () => {
  const history = historyOf(gate('g1', { results: allPassed, outcome: 'passed' }));
  const resolved = selectFiles({ files: FILES, history, current: { parts: { ...machine, resolved: 'resolved-2' }, own }, line: 'passed' });
  assert.deepEqual(run(resolved), FILES);
  assert.match(resolved[0].why, /the versions a site resolves/);
  const browsers = selectFiles({ files: FILES, history, current: { parts: { ...machine, browsers: 'chromium-1201 firefox-1500 webkit-2300' }, own }, line: 'passed' });
  assert.deepEqual(run(browsers), FILES);
  assert.match(browsers[0].why, /changed: the browsers/);
  const unknown = selectFiles({ files: FILES, history, current: { parts: { ...machine, images: null }, own }, line: 'passed' });
  assert.deepEqual(run(unknown), FILES);
  assert.match(unknown[0].why, /cannot tell: the images' digests/);
});

test("a gate asked to runs whole, and a release's gate keeps passes as any gate does", () => {
  const history = historyOf(gate('g1', { results: allPassed, outcome: 'passed' }));
  const current = { parts: machine, own };
  assert.deepEqual(run(selectFiles({ files: FILES, history, current, mode: 'whole', line: 'passed' })), FILES);
  assert.match(selectFiles({ files: FILES, history, current, mode: 'whole', line: 'passed' })[0].why, /the whole gate was asked for/);
  assert.deepEqual(run(selectFiles({ files: FILES, history, current, mode: 'release', line: 'passed' })), []);
  // On a release's commit too, by its message.
  const onRelease = (given) => run(selectFiles({ files: FILES, history, current, mode: modeOf(given, 'Release 0.45.0: Mend a wait').mode, line: 'passed' }));
  assert.deepEqual([onRelease(['--whole']), onRelease([])], [FILES, []]);
});

test('after a red gate on its line a gate keeps the passes of the files that passed; with no gate on its line ended, it runs whole', () => {
  const history = historyOf(gate('g1', { results: { [A]: 'red', [B]: 'passed', [C]: 'passed' }, outcome: 'red' }));
  const current = { parts: machine, own };
  const selection = selectFiles({ files: FILES, history, current, line: 'red' });
  assert.deepEqual(run(selection), [A]);
  assert.equal(selection[0].why, 'it has an open red');
  assert.deepEqual(run(selectFiles({ files: FILES, history, current, line: null })), FILES);
  assert.match(selectFiles({ files: FILES, history, current, line: null })[0].why, /no gate before it on this line ran to its end/);
  assert.deepEqual(run(selectFiles({ files: FILES, history, current, line: 'settled' })), [A]);
});

// A line of commits, each holding those before it: c1, c2, c3, c4; x1 lies beside it.
const order = ['c1', 'c2', 'c3', 'c4'];
const contains = (earlier, later) => order.includes(earlier) && order.includes(later) && order.indexOf(earlier) <= order.indexOf(later);
const upTo = (head) => ({ onLine: (commit) => contains(commit, head), contains });

test('a red gate on the line holds a pass back until a green gate on a commit that holds it', () => {
  const history = historyOf([
    ...gate('g1', { commit: 'c1', results: allPassed, outcome: 'passed' }),
    ...gate('g2', { commit: 'c2', results: { [A]: 'red' }, outcome: 'red' }),
    ...gate('g3', { commit: 'c3', results: { [A]: 'passed' }, outcome: 'incomplete' }),
    ...gate('elsewhere', { commit: 'x1', results: allPassed, outcome: 'passed' }),
  ]);
  assert.equal(lineOf(history, upTo('c3')), 'red');
  assert.equal(lineOf(history, upTo('c1')), 'passed');
  assert.equal(lineOf(history, { onLine: () => false, contains }), null);
  // A green gate after the red one, on an earlier commit, clears nothing; one on a later commit
  // that holds the red one's, and the fix of a red found in its test, does.
  const fixed = { kind: 'look', at: '2026-12-02T00:00:00Z', gate: 'g2', file: A, cause: 'test' };
  const older = historyOf([...gate('g2', { commit: 'c2', results: { [A]: 'red' }, outcome: 'red' }), fixed, ...gate('g4', { commit: 'c1', results: allPassed, outcome: 'passed' })]);
  assert.equal(lineOf(older, upTo('c3')), 'red');
  const cleared = historyOf([...gate('g2', { commit: 'c2', results: { [A]: 'red' }, outcome: 'red' }), fixed, ...gate('g4', { commit: 'c3', results: allPassed, outcome: 'passed' })]);
  assert.equal(lineOf(cleared, upTo('c4')), 'passed');
  const settled = historyOf([...gate('g1', { commit: 'c1', results: { [A]: 'red' }, outcome: 'red' }), { kind: 'settled', at: '2026-12-02T00:00:00Z', gate: 'g1', commit: 'c2', files: [A] }]);
  assert.equal(lineOf(settled, upTo('c2')), 'settled');
});

test('a red not fixed is cleared by no later green gate, only by its settlement after its ten runs alone', () => {
  // F red in g1; g2 runs it on the same commit, with no fix, and it passes once.
  const red = gate('g1', { commit: 'c2', results: { [A]: 'red', [B]: 'passed', [C]: 'passed' }, outcome: 'red' });
  const again = gate('g2', { commit: 'c2', results: { [A]: 'passed', [B]: 'kept', [C]: 'kept' }, outcome: 'passed' });
  const look = (cause) => [{ kind: 'look', at: '2026-12-02T00:00:00Z', gate: 'g1', file: A, cause }];
  assert.equal(lineOf(historyOf([...red, ...again]), upTo('c2')), 'red', 'no look');
  for (const cause of ['unexplained', 'machine', 'test', 'product']) assert.equal(lineOf(historyOf([...red, ...look(cause), ...again]), upTo('c2')), 'red', `${cause}, on the same commit`);
  // On a later commit, a red found in its test or the product is fixed there, and a green gate clears it.
  const later = gate('g2', { commit: 'c3', results: { [A]: 'passed', [B]: 'kept', [C]: 'kept' }, outcome: 'passed' });
  for (const cause of ['test', 'product']) assert.equal(lineOf(historyOf([...red, ...look(cause), ...later]), upTo('c3')), 'passed', cause);
  for (const cause of ['unexplained', 'machine']) assert.equal(lineOf(historyOf([...red, ...look(cause), ...later]), upTo('c3')), 'red', cause);
  // Settled, the line is clear, and its latest green word is the green gate after it.
  assert.equal(lineOf(historyOf([...red, ...look('unexplained'), ...later, { kind: 'settled', at: '2026-12-03T00:00:00Z', gate: 'g1', commit: 'c3', files: [A] }]), upTo('c3')), 'passed');
  assert.equal(lineOf(historyOf([...red, ...look('unexplained'), { kind: 'settled', at: '2026-12-03T00:00:00Z', gate: 'g1', commit: 'c2', files: [A] }]), upTo('c2')), 'settled');
  // A gate red in the Linux part is cleared by no green gate that did not run it, on its commit or
  // a later one.
  const linux = [...gate('g1', { commit: 'c2', results: allPassed, outcome: 'red', phases: false }), ...['clone', 'install', 'mac'].map((name) => ({ kind: 'phase', gate: 'g1', at: '2026-12-01T00:00:00Z', name, ms: 1000, ok: true })), { kind: 'phase', gate: 'g1', at: '2026-12-01T00:01:00Z', name: 'linux', ms: 1000, ok: false }];
  const without = (commit) => [...gate('g2', { commit, results: allPassed, outcome: 'passed', phases: false }), ...['clone', 'install', 'mac'].map((name) => ({ kind: 'phase', gate: 'g2', at: '2026-12-02T00:00:00Z', name, ms: 1000, ok: true }))];
  assert.equal(lineOf(historyOf([...linux, ...without('c2')]), upTo('c2')), 'red');
  assert.equal(lineOf(historyOf([...linux, ...without('c3')]), upTo('c3')), 'red');
  // A gate red for a check alone is cleared by a green gate on any commit that holds it.
  const check = [...gate('g1', { commit: 'c2', results: allPassed, outcome: 'red' }), { kind: 'phase', gate: 'g1', at: '2026-12-01T00:00:00Z', name: 'mac', ms: 1000, ok: false }];
  assert.equal(lineOf(historyOf([...check, ...again]), upTo('c2')), 'passed');
});

test('a red gate with reds of both kinds is settled once the fixed ones passed in a gate on a later commit, and the others ran ten times alone', () => {
  const events = [
    ...gate('g1', { commit: 'c1', results: { [A]: 'red', [B]: 'red', [C]: 'passed' }, outcome: 'red' }),
    { kind: 'look', at: '2026-12-02T00:00:00Z', gate: 'g1', file: A, cause: 'product' },
    { kind: 'look', at: '2026-12-02T00:00:00Z', gate: 'g1', file: B, cause: 'unexplained', issue: '#9001' },
    ...gate('g2', { commit: 'c2', results: { [A]: 'passed', [B]: 'passed', [C]: 'kept' }, outcome: 'passed' }),
    { kind: 'checks', at: '2026-12-03T01:00:00Z', commit: 'c3', passed: true },
    { kind: 'repeat', at: '2026-12-03T02:00:00Z', file: B, commit: 'c3', browsers: machine.browsers, times: 10, passed: 10, reds: 0, clean: true },
  ];
  const changed = { c1: ['src/service/index.js'], c2: ['docs/agents/waves.md'] };
  const result = settlementOf({ history: historyOf(events), gate: 'g1', commit: 'c3', changedSince: (commit) => asChanges(changed[commit]), contains });
  assert.deepEqual(unmet(result), [], result.conditions.map(({ says }) => says).join('\n'));
  assert.deepEqual(result.files, [B]);
  assert.deepEqual(result.gates, ['g1', 'g2']);
  // With no green gate on a later commit, the fix is not gated, and the change since is the product's.
  const ungated = settlementOf({ history: historyOf(events.filter(({ gate: name }) => name !== 'g2')), gate: 'g1', commit: 'c3', changedSince: (commit) => asChanges(changed[commit]), contains });
  assert.deepEqual(unmet(ungated), [2, 3]);
});

test('a file with an open red runs at every gate and keeps no pass, until the red is closed', () => {
  const history = historyOf([
    ...gate('g1', { results: { [A]: 'red', [B]: 'passed', [C]: 'passed' }, outcome: 'red' }),
    ...gate('g2', { results: allPassed, outcome: 'passed' }),
  ]);
  assert.equal(history.files[A].pass, null);
  assert.equal(history.files[A].red.gate, 'g1');
  const selection = selectFiles({ files: FILES, history, current: { parts: machine, own }, line: 'passed' });
  assert.deepEqual(run(selection), [A]);
  assert.equal(selection[0].why, 'it has an open red');
  assert.deepEqual(outcomeOf(historyOf([...gate('g1', { results: { [A]: 'red', [B]: 'passed', [C]: 'passed' }, outcome: 'red' }), ...gate('g2', { results: allPassed })]), 'g2').open, [A]);
  const closed = historyOf([...gate('g1', { results: { [A]: 'red', [B]: 'passed', [C]: 'passed' }, outcome: 'red' }), ...gate('g2', { results: allPassed, outcome: 'passed' }), { kind: 'close', at: '2026-12-03T00:00:00Z', file: A, because: 'the test waited for the wrong message' }]);
  assert.equal(closed.files[A].red, null);
  // Its pass from while the red was open is no pass to keep.
  assert.equal(selectFiles({ files: FILES, history: closed, current: { parts: machine, own }, line: 'passed' })[0].run, true);
});

test('a red that comes again holds every gate red until it is explained and fixed', () => {
  const events = [
    ...gate('g1', { results: { [A]: 'passed', [B]: 'passed', [C]: 'red' }, outcome: 'red' }),
    ...gate('g2', { results: { [A]: 'passed', [B]: 'passed', [C]: 'red' } }),
  ];
  const history = historyOf(events);
  assert.equal(history.files[C].red.again, true);
  assert.equal(history.files[C].red.gate, 'g1');
  const second = outcomeOf(history, 'g2');
  assert.equal(second.outcome, 'red');
  assert.deepEqual(second.again, [C]);
  const third = historyOf([...events, { kind: 'end', gate: 'g2', at: '2026-12-02T00:00:00Z', outcome: 'red' }, ...gate('g3', { results: allPassed })]);
  assert.equal(outcomeOf(third, 'g3').outcome, 'red');
  assert.equal(selectFiles({ files: FILES, history: third, current: { parts: machine, own }, line: 'passed' })[2].why, 'its red came again');
  const fixed = historyOf([...events, { kind: 'end', gate: 'g2', at: '2026-12-02T00:00:00Z', outcome: 'red' }, { kind: 'close', at: '2026-12-02T01:00:00Z', file: C, because: 'fixed' }, ...gate('g3', { results: allPassed })]);
  assert.equal(outcomeOf(fixed, 'g3').outcome, 'passed');
});

test('a red in the runs alone of a file with a kept pass ends the pass and opens a red, the runs its evidence', () => {
  const runs = (reds) => ({ kind: 'repeat', at: '2026-12-02T00:00:00Z', file: B, commit: 'commit-g1', times: 10, passed: 10 - reds * 7, reds, clean: true, browsers: machine.browsers, report: '/home/a/.konzilo/gate-reports/20261202T000000Z-repeat-backup.test.js-4242' });
  const events = [...gate('g1', { results: allPassed, outcome: 'passed' }), runs(1)];
  const history = historyOf(events);
  assert.equal(history.files[B].pass, null);
  assert.deepEqual(history.files[B].red, { gate: '20261202T000000Z-repeat-backup.test.js-4242', at: '2026-12-02T00:00:00Z', commit: 'commit-g1', again: false, settled: false, repeat: true });
  const selection = selectFiles({ files: FILES, history, current: { parts: machine, own }, line: 'passed' });
  assert.deepEqual(run(selection), [B]);
  assert.equal(selection[1].why, 'it has an open red');
  assert.deepEqual(outcomeOf(historyOf([...events, ...gate('g2', { results: { [A]: 'kept', [B]: 'passed', [C]: 'kept' } })]), 'g2').open, [B]);
  // Clean runs alone change nothing; a red of the file in a gate after them is its red come again.
  assert.equal(historyOf([...gate('g1', { results: allPassed, outcome: 'passed' }), runs(0)]).files[B].pass.gate, 'g1');
  const again = historyOf([...events, ...gate('g2', { results: { [A]: 'kept', [B]: 'red', [C]: 'kept' } })]);
  assert.equal(again.files[B].red.again, true);
  assert.equal(outcomeOf(again, 'g2').outcome, 'red');
});

test('a change to one test file after a red gate runs that file and the red one, and a red in another file is a first', () => {
  // The first gate is red; the commit after it changes one test file alone; the gate on it runs
  // that file and the red one, keeps the third's pass, and the red is the red file's first.
  const history = historyOf(gate('g1', { commit: 'c1', results: { [A]: 'red', [B]: 'passed', [C]: 'passed' }, outcome: 'red' }));
  const selection = selectFiles({ files: FILES, history, current: { parts: machine, own: { ...own, [B]: 'b-2' } }, line: lineOf(history, upTo('c4')) });
  assert.deepEqual(run(selection), [A, B]);
  assert.deepEqual(kept(selection), [C]);
  const after = historyOf([
    ...gate('g1', { results: { [A]: 'red', [B]: 'passed', [C]: 'passed' }, outcome: 'red' }),
    ...gate('g2', { owns: { ...own, [B]: 'b-2' }, results: { [A]: 'passed', [B]: 'passed', [C]: 'red' } }),
  ]);
  const outcome = outcomeOf(after, 'g2');
  assert.equal(outcome.outcome, 'red');
  assert.deepEqual(outcome.failed, [C]);
  assert.deepEqual(outcome.again, []);
  assert.deepEqual(outcome.open, [A, C]);
  assert.equal(after.files[C].red.gate, 'g2');
});

test('an interrupted run is incomplete: what it did not run stays unrun, and its passes stand', () => {
  const events = [
    ...gate('g1', { results: allPassed, outcome: 'passed' }),
    { kind: 'gate', gate: 'g2', at: '2026-12-05T00:00:00Z', commit: 'c2', mode: 'gate', identity: { ...machine, shared: 'tree-2' }, own, selected: FILES.map((file) => ({ file, run: true })) },
    { kind: 'file', gate: 'g2', at: '2026-12-05T00:10:00Z', file: A, result: 'passed', ms: 1000 },
    { kind: 'file', gate: 'g2', at: '2026-12-05T00:20:00Z', file: B, result: 'interrupted', ms: 1000 },
  ];
  const history = historyOf(events);
  const outcome = outcomeOf(history, 'g2', { interrupted: true });
  assert.equal(outcome.outcome, 'incomplete');
  assert.deepEqual(outcome.unrun, [B, C]);
  assert.deepEqual(outcome.ran, [A]);
  // Unended, it is no gate of the line; a gate after it keeps what it passed.
  const ended = historyOf([...events, { kind: 'end', gate: 'g2', at: '2026-12-05T00:21:00Z', outcome: 'incomplete' }]);
  assert.equal(lineOf(ended, { onLine: () => true, contains: () => true }), 'passed');
  const selection = selectFiles({ files: FILES, history: ended, current: { parts: { ...machine, shared: 'tree-2' }, own }, line: 'passed' });
  assert.deepEqual(kept(selection), [A]);
  assert.equal(selection[0].from.gate, 'g2');
});

test('a gate whose checks failed is red, and a gate lost to the machine is incomplete', () => {
  const failed = historyOf([{ kind: 'gate', gate: 'g1', at: '2026-12-05T00:00:00Z', commit: 'c1', identity: machine, own, selected: FILES.map((file) => ({ file, run: true })) }, { kind: 'phase', gate: 'g1', at: '2026-12-05T00:01:00Z', name: 'mac', ms: 60_000, ok: false }]);
  assert.equal(outcomeOf(failed, 'g1').outcome, 'red');
  const lost = historyOf(gate('g1', { results: { [A]: 'passed', [B]: 'lost' } }));
  assert.equal(outcomeOf(lost, 'g1').outcome, 'incomplete');
  assert.deepEqual(outcomeOf(lost, 'g1').lost, [B]);
});

// A red gate settled (waves.md, The rules of a run; Thomas, 2026-12-20): the gate red in the
// acceptance suite alone after running to its end, each red looked into and its cause the
// machine's or not found, nothing but red test files and prose changed since, the checks and ten
// runs alone of each red file on the commit that merges, and an unexplained red filed open.
const settling = ({ later = { [A]: 'passed', [B]: 'red', [C]: 'passed' }, laterKept = false, outcome = 'red', look = { cause: 'unexplained', issue: '#9001' }, repeat = { times: 10, passed: 10, reds: 0, clean: true }, checks = true, extra = [], failedPhase = false } = {}) => [
  ...gate('l', { commit: 'c-l', results: laterKept ? { ...later, [A]: 'kept' } : later, outcome }),
  ...(failedPhase ? [{ kind: 'phase', gate: 'l', at: '2026-12-09T00:00:00Z', name: 'linux', ms: 1000, ok: false }] : []),
  ...(look ? [{ kind: 'look', at: '2026-12-10T00:00:00Z', gate: 'l', file: B, ...look }] : []),
  ...(checks ? [{ kind: 'checks', at: '2026-12-10T01:00:00Z', commit: 'c-m', passed: true }] : []),
  ...(repeat ? [{ kind: 'repeat', at: '2026-12-10T02:00:00Z', file: B, commit: 'c-m', browsers: machine.browsers, ...repeat }] : []),
  ...extra,
];
const prose = { 'c-l': ['docs/agents/waves.md'] };
const settle = (events, changed = prose) => settlementOf({ history: historyOf(events), gate: 'l', commit: 'c-m', changedSince: (commit) => asChanges(changed[commit]) });
const unmet = (result) => result.conditions.filter(({ met }) => !met).map(({ rule }) => rule);

test('a red gate is settled, passing with its red filed open, where every condition holds', () => {
  const result = settle(settling());
  assert.deepEqual(unmet(result), []);
  assert.equal(result.settled, true);
  assert.deepEqual(result.files, [B]);
  assert.deepEqual(result.gates, ['l']);
});

test('a red gate needs no second whole gate: one that kept passes is settled as one that ran whole', () => {
  assert.deepEqual(unmet(settle(settling({ laterKept: true }))), []);
  // A red the machine caused, with nothing to fix, is settled as an unexplained one is.
  assert.deepEqual(unmet(settle(settling({ look: { cause: 'machine' } }))), []);
});

test('a gate is settled only where it ran to its end red in the acceptance suite alone', () => {
  assert.deepEqual(unmet(settle(settling({ outcome: 'incomplete' }))), [1]);
  assert.deepEqual(unmet(settle(settling({ failedPhase: true }))), [1]);
});

test('a red gate stays red where a red lies in its test or the product, came again or was not looked into: those are fixed and gated', () => {
  assert.deepEqual(unmet(settle(settling({ look: { cause: 'product' } }))), [2]);
  assert.deepEqual(unmet(settle(settling({ look: { cause: 'test' } }))), [2]);
  assert.deepEqual(unmet(settle(settling({ look: null }))), [2]);
  // A red in its ten runs alone is the red come again.
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 10, passed: 3, reds: 1, clean: true } }))), [2, 4]);
});

test('a red gate stays red where anything but its red files, prose and comments changed since', () => {
  assert.deepEqual(unmet(settle(settling(), { 'c-l': [B, 'docs/agents/waves.md', 'README.md', 'compose/accepted-vulnerabilities.json'] })), []);
  assert.deepEqual(unmet(settle(settling(), { 'c-l': ['acceptance/lib/site.js'] })), [3]);
  assert.deepEqual(unmet(settle(settling(), { 'c-l': [A] })), [3]);
  assert.deepEqual(unmet(settle(settling(), { 'c-l': null })), [3]);
  // Comments alone changed run nothing, and are named so.
  const reworded = settle(settling(), { 'c-l': ['README.md', 'acceptance/lib/site.js (comments)'] });
  assert.deepEqual(unmet(reworded), []);
  assert.match(reworded.conditions.find(({ rule }) => rule === 3).says, /README\.md, comments or layout alone in acceptance\/lib\/site\.js$/);
});

test('a red gate stays red without the checks and ten clean runs alone on the commit that merges', () => {
  assert.deepEqual(unmet(settle(settling({ checks: false }))), [4]);
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 3, passed: 3, reds: 0, clean: true } }))), [4]);
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 10, passed: 10, reds: 0, clean: false } }))), [4]);
  // Runs in other browsers than the gate's, on another Node, or that name anything else the gate
  // read otherwise, as an earlier entry may, are not the runs of what went red.
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 10, passed: 10, reds: 0, clean: true, browsers: 'chromium-1100' } }))), [4]);
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 10, passed: 10, reds: 0, clean: true, system: '25.6 arm64' } }))), [4]);
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 10, passed: 10, reds: 0, clean: true, node: 'v26.15.2' } }))), [4]);
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 10, passed: 10, reds: 0, clean: true, node: machine.node } }))), []);
  // Ten runs of the tests a name picks out are not ten runs of the file.
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 10, passed: 10, reds: 0, clean: true, pattern: 'in chromium$' } }))), [4]);
  assert.deepEqual(unmet(settle(settling({ repeat: null }))), [4]);
});

test('ten runs alone without the reach recorded settle no red, since the gate ran it under the recorder', () => {
  const without = settle(settling({ repeat: { times: 10, passed: 10, reds: 0, clean: true, reach: false } }));
  assert.deepEqual(unmet(without), [4]);
  assert.match(without.conditions.find(({ rule }) => rule === 4).says, /without the reach recorded/);
  // With it, said or not, they settle it: runs alone record the reach unless told not to.
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 10, passed: 10, reds: 0, clean: true, reach: true } }))), []);
});

test('a settled red stays open: no later green gate or clean runs alone close it, and its file runs at every gate until it is closed', () => {
  const later = [
    { kind: 'settled', at: '2026-12-10T03:00:00Z', gate: 'l', commit: 'c-m', files: [B] },
    ...gate('n', { commit: 'c-n', results: allPassed, outcome: 'passed' }),
    { kind: 'repeat', at: '2026-12-11T02:00:00Z', file: B, commit: 'c-n', browsers: machine.browsers, times: 10, passed: 10, reds: 0, clean: true },
  ];
  const history = historyOf([...settling(), ...later]);
  assert.equal(history.files[B].red?.settled, true);
  assert.equal(history.files[B].pass, null);
  const selection = selectFiles({ files: FILES, history, current: { parts: machine, own }, line: 'passed' });
  assert.deepEqual(run(selection), [B]);
  assert.equal(selection.find(({ file }) => file === B).why, 'it has an open red');
  // Only a close, with its reason, ends it.
  const closed = historyOf([...settling(), ...later, { kind: 'close', at: '2026-12-12T00:00:00Z', file: B, because: 'the machine ran out of memory, as its report shows' }]);
  assert.equal(closed.files[B].red, null);
});

test('the checks on the commit that merges are those on this machine, with the Linux part where the gate ran it', () => {
  // A gate on the commit that merges, whose phases ran as `phases`, each a name and whether it passed.
  const ran = (phases) => [{ kind: 'gate', gate: 'm', at: '2026-12-10T01:30:00Z', commit: 'c-m', mode: 'gate', identity: machine, own }, ...phases.map(([name, ok]) => ({ kind: 'phase', gate: 'm', at: '2026-12-10T01:31:00Z', name, ms: 1000, ok }))];
  // What the condition says of the Linux part: run here, or the workflow's.
  const four = (events) => settle(events).conditions.find(({ rule }) => rule === 4).says;
  const mac = [['clone', true], ['install', true], ['mac', true]];
  assert.deepEqual(unmet(settle(settling({ checks: false, extra: ran(mac) }))), []);
  assert.match(four(settling({ checks: false, extra: ran(mac) })), /^the checks passed on c-m, not in Linux here: that part rests on the workflow `Linux` green on c-m; /);
  assert.deepEqual(unmet(settle(settling({ checks: false, extra: ran([...mac, ['linux', true]]) }))), []);
  assert.match(four(settling({ checks: false, extra: ran([...mac, ['linux', true]]) })), /^the checks passed on c-m, in Linux here too; /);
  // A run of the checks alone tells it by its phases as well.
  assert.match(four(settling()), /not in Linux here: that part rests on the workflow `Linux`/);
  assert.match(four(settling({ checks: false, extra: [{ kind: 'checks', at: '2026-12-10T01:00:00Z', commit: 'c-m', passed: true, linux: 'here', phases: [{ name: 'linux', ms: 1000, ok: true }] }] })), /in Linux here too/);
  assert.deepEqual(unmet(settle(settling({ checks: false, extra: ran([['clone', true], ['install', true], ['mac', true], ['linux', false]]) }))), [4]);
  assert.deepEqual(unmet(settle(settling({ checks: false, extra: ran([['clone', true], ['install', true], ['mac', false]]) }))), [4]);
});

test('an unexplained red is settled only once it is filed open', () => {
  assert.deepEqual(unmet(settle(settling({ look: { cause: 'unexplained', issue: null } }))), [5]);
  assert.deepEqual(unmet(settle(settling({ look: { cause: 'machine', issue: null } }))), []);
});

// What each file's run reached, as the gate records it (scripts/gate-reach.js): archive's run read
// the core's version and the builder's roles, and drove a browser, which loads the editor; backup's
// read a data file the builder reads, the roles too, and listed the migrations; compose's run
// loaded the service alone.
const REACHES = {
  'r-a': { files: ['src/archive/version.js', 'package.json', 'src/build/roles.js'], lists: [], trees: ['src/cms'] },
  'r-b': { files: ['src/backup/run.js', 'site-template/demo-content/settings.json', 'src/build/roles.js'], lists: ['src/migrations'], trees: [] },
  'r-c': { files: ['src/service/index.js'], lists: [], trees: [] },
};
const measured = { [A]: 'r-a', [B]: 'r-b', [C]: 'r-c' };
// A product change changes the tree beside the acceptance files and the images' digests, never
// their packages; the selection compares a reach in place of both.
const product = { ...machine, shared: 'tree-2', images: 'images-2' };
const select = (changes, { reach = measured, parts = product, mode, reaches = REACHES } = {}) => selectFiles({ files: FILES, history: historyOf(gate('g1', { results: allPassed, outcome: 'passed', reach })), current: { parts, own }, line: 'passed', mode, changes: { 'commit-g1': changes }, reaches });
const changed = (...paths) => paths.map((path) => ({ status: 'M', path, version: false }));

test('a change to a module one file reached runs that file alone, and keeps the others', () => {
  const selection = select(changed('src/archive/version.js'));
  assert.deepEqual(run(selection), [A]);
  assert.equal(selection[0].why, 'reached: src/archive/version.js');
  assert.equal(selection[1].why, 'nothing it reached has changed');
  assert.equal(selection[1].from.gate, 'g1');
  assert.deepEqual(run(select(changed('src/service/index.js', 'docs/x.md'))), [C]);
  // A change to the editor runs what drove a browser, which loads its bundle.
  assert.deepEqual(run(select(changed('src/cms/editor.js'))), [A]);
});

test('a change to a data file the builder read runs the files whose runs read it', () => {
  assert.deepEqual(run(select(changed('site-template/demo-content/settings.json'))), [B]);
  assert.deepEqual(run(select(changed('src/build/roles.js'))), [A, B]);
  // A migration added runs what listed their folder.
  assert.deepEqual(run(select([{ status: 'A', path: 'src/migrations/0099-new.js', version: false }])), [B]);
});

test("a change under compose/, to the lock, to acceptance/lib/ or to the gate's code runs every file", () => {
  for (const path of ['compose/compose.yaml', 'compose/web/Caddyfile', 'package-lock.json', 'acceptance/lib/site.js', 'tests/lib/astro.js', 'versions.env']) {
    const selection = select(changed(path));
    assert.deepEqual(run(selection), FILES, path);
    assert.equal(selection[0].why, `changed: ${path}, which no measure reaches`);
  }
  // The gate's code is what the gate imports, as the change says.
  const selection = select([{ status: 'M', path: 'scripts/candidate-images.js', version: false, gate: true }]);
  assert.deepEqual(run(selection), FILES);
  assert.equal(selection[0].why, 'changed: scripts/candidate-images.js, which no measure reaches');
});

test('a file with no recorded reach runs on any change beside the acceptance files, and one whose change cannot be told runs', () => {
  const selection = select(changed('src/archive/version.js'), { reach: { [A]: 'r-a', [B]: 'r-b', [C]: null } });
  assert.deepEqual(run(selection), [A, C]);
  assert.equal(selection[2].why, "changed: the tree beside the acceptance files, the images' digests, and its reach was not recorded");
  // Its pass is kept across a change to other acceptance files alone, as a pass with no reach is.
  assert.deepEqual(run(select([], { reach: { [A]: 'r-a', [B]: 'r-b', [C]: null }, parts: machine })), []);
  const untold = selectFiles({ files: FILES, history: historyOf(gate('g1', { results: allPassed, outcome: 'passed', reach: measured })), current: { parts: product, own }, line: 'passed', changes: { 'commit-g1': null }, reaches: REACHES });
  assert.deepEqual(run(untold), FILES);
  assert.match(untold[0].why, /what changed since commit-g, which it passed on, cannot be told/);
  assert.deepEqual(run(select(changed('docs/x.md'), { reaches: { ...REACHES, 'r-b': null } })), [B]);
  assert.equal(select(changed('docs/x.md'), { reaches: { ...REACHES, 'r-b': null } })[1].why, 'its reach cannot be read');
});

test("a release's commit runs only the files that reached what it changed, and keeps the others' passes", () => {
  const release = [
    { status: 'M', path: 'package.json', version: true },
    { status: 'M', path: 'package-lock.json', version: true },
    ...changed('CHANGELOG.md', 'compose/README.md', 'server/site.test.js'),
  ];
  const selection = select(release, { mode: 'release' });
  assert.deepEqual(run(selection), [A]);
  assert.equal(selection[0].why, 'reached: package.json');
  assert.deepEqual(kept(selection), [B, C]);
  // A change to the manifests beyond the version runs every file.
  assert.deepEqual(run(select(changed('package.json'), { mode: 'release' })), FILES);
});

test("a reach stands in for the tree and the images' digests, never for the images' packages, the machine or the file itself", () => {
  assert.deepEqual(run(select([], { parts: product })), []);
  assert.match(select([], { parts: { ...product, packages: 'packages-2' } })[0].why, /changed: the images' distribution packages/);
  assert.deepEqual(run(select([], { parts: { ...product, node: 'v26.16.0' } })), FILES);
  assert.deepEqual(run(selectFiles({ files: FILES, history: historyOf(gate('g1', { results: allPassed, outcome: 'passed', reach: measured })), current: { parts: product, own: { ...own, [B]: 'b-2' } }, line: 'passed', changes: { 'commit-g1': [] }, reaches: REACHES })), [B]);
});

// The same changes, each to comments or layout alone, as the change says.
const reworded = (...paths) => changed(...paths).map((one) => ({ ...one, effect: false }));

test('a change to comments alone keeps every pass, whatever it is in, and says so', () => {
  const selection = select(reworded('src/archive/version.js', 'src/build/roles.js'));
  assert.deepEqual(run(selection), []);
  assert.equal(selection[0].why, 'nothing it reached has changed but comments or layout, in src/archive/version.js, src/build/roles.js');
  assert.equal(selection[1].why, 'nothing it reached has changed but comments or layout, in src/build/roles.js');
  assert.equal(selection[2].why, 'nothing it reached has changed');
  // The Compose files, the shared harness, the dependencies' manifests and the gate's own code among it.
  assert.deepEqual(run(select(reworded('compose/compose.yaml', 'acceptance/lib/site.js', 'package.json'))), []);
  assert.deepEqual(run(select([{ status: 'M', path: 'scripts/gate-passes.js', version: false, gate: true, effect: false }])), []);
  // Beside a change of code, only that one runs what it reaches.
  const beside = select([...reworded('src/archive/version.js'), ...changed('src/service/index.js')]);
  assert.deepEqual(run(beside), [C]);
  assert.equal(beside[2].why, 'reached: src/service/index.js');
});

test('a file with no recorded reach keeps its pass where comments alone changed, its images held to their packages', () => {
  const reach = { [A]: 'r-a', [B]: 'r-b', [C]: null };
  const selection = select(reworded('src/archive/version.js', 'acceptance/lib/site.js'), { reach });
  assert.deepEqual(run(selection), []);
  assert.equal(selection[2].why, 'nothing it runs on has changed but comments or layout, in src/archive/version.js, acceptance/lib/site.js');
  assert.deepEqual(run(select(reworded('src/archive/version.js'), { reach, parts: { ...product, packages: 'packages-2' } })), FILES);
  // Another change beside them, prose too, which it may read, runs it.
  assert.deepEqual(run(select([...reworded('src/archive/version.js'), ...changed('docs/x.md')], { reach })), [C]);
  // Images that changed with no change of the tree are held to their digests.
  assert.deepEqual(run(select([], { reach, parts: { ...machine, images: 'images-2' } })), [C]);
});

test("a comment alone in an acceptance file, or in one it imports, keeps the file's pass", () => {
  const texts = { [A]: [A], [B]: [B, A], [C]: [C] };
  const choose = (changes, owns) => selectFiles({ files: FILES, history: historyOf(gate('g1', { results: allPassed, outcome: 'passed', reach: { ...measured, [B]: null } })), current: { parts: machine, own: owns, texts }, line: 'passed', changes: { 'commit-g1': changes }, reaches: REACHES });
  const both = { ...own, [A]: 'a-2', [B]: 'b-2' };
  const selection = choose(reworded(A), both);
  assert.deepEqual(run(selection), []);
  assert.equal(selection[0].why, `nothing it reached has changed but comments or layout, in ${A}`);
  assert.equal(selection[1].why, `nothing it runs on has changed but comments or layout, in ${A}`);
  assert.equal(selection[2].why, 'nothing it reached has changed');
  assert.deepEqual(run(choose(changed(A), both)), [A, B]);
  assert.deepEqual(run(choose([...reworded(A), ...changed(B)], both)), [B]);
  // A file whose own text differs with no such change named runs.
  assert.deepEqual(run(choose([], { ...own, [C]: 'c-2' })), [C]);
});

test('a gate names each file where comments or prose alone changed, and prose a run read as neither', () => {
  const words = (changes, reaches = REACHES) => ranNothing({ files: FILES, history: historyOf(gate('g1', { results: allPassed, outcome: 'passed', reach: measured })), changes: { 'commit-g1': changes }, reaches });
  const read = { ...REACHES, 'r-b': { ...REACHES['r-b'], trees: ['site-template/demo-content'] } };
  assert.deepEqual(words([...reworded('src/z.js', 'src/archive/version.js'), ...changed('compose/README.md', 'docs/a.md', 'src/b.js', 'site-template/demo-content/articles/a.md')], read), { comments: ['src/archive/version.js', 'src/z.js'], prose: ['compose/README.md', 'docs/a.md'] });
  assert.deepEqual(words([]), { comments: [], prose: [] });
  assert.deepEqual(words(null), { comments: [], prose: [] });
  // A file with no reach, or one that cannot be read, runs for a change to prose.
  const without = (reach, reaches) => ranNothing({ files: FILES, history: historyOf(gate('g1', { results: allPassed, outcome: 'passed', reach })), changes: { 'commit-g1': [...changed('docs/a.md'), ...reworded('src/z.js')] }, reaches });
  assert.deepEqual(without({ ...measured, [B]: null }, REACHES), { comments: ['src/z.js'], prose: [] });
  assert.deepEqual(without(measured, { ...REACHES, 'r-b': null }), { comments: ['src/z.js'], prose: [] });
});

test('the summary names a file that ran with the change it reached, and says what recording the reach cost', () => {
  clock = Date.parse('2026-12-21T08:00:00Z');
  const events = [
    ...gate('20261221T080000Z-gate-1', { commit: 'aaaaaaaa1111', results: allPassed, outcome: 'passed' }),
    ...gate('20261221T120000Z-gate-2', { commit: 'bbbbbbbb2222', results: { [A]: 'passed', [B]: 'kept', [C]: 'passed' }, reach: { [A]: 'r-a', [C]: null } }),
    { kind: 'select', gate: '20261221T120000Z-gate-2', at: '2026-12-21T12:00:00Z', identity: product, own, selected: [{ file: A, run: true, why: 'reached: src/archive/version.js' }, { file: B, run: false, why: 'nothing it reached has changed', from: { gate: '20261221T080000Z-gate-1' } }, { file: C, run: true, why: 'changed: compose/compose.yaml, which no measure reaches' }] },
  ];
  const history = historyOf(events);
  const lines = summaryOf({ history, id: '20261221T120000Z-gate-2', outcome: outcomeOf(history, '20261221T120000Z-gate-2'), ms: 600_000 });
  assert.ok(lines.includes(`  ${A}: ran, passed in 2 min (2 min before); reached: src/archive/version.js`), lines.join('\n'));
  assert.ok(lines.includes(`  ${C}: ran, passed in 2 min (2 min before); changed: compose/compose.yaml, which no measure reaches`));
  assert.ok(lines.some((line) => line.startsWith(`  ${B}: kept from 20261221T080000Z-gate-1`) && line.endsWith('; nothing it reached has changed')), lines.join('\n'));
  assert.ok(lines.includes('  reach: recorded for 1 of the 2 files that ran, incomplete for compose; its records read in 1 s; the 2 files that ran before without it took 4 min, against 4 min then'), lines.join('\n'));
});

test("the summary names the files whose reach is all that the core's images hold", () => {
  const events = gate('g1', { results: { [A]: 'passed', [B]: 'passed' }, reach: { [A]: 'r-a', [B]: 'r-b' }, outcome: 'passed' }).map((event) => (event.kind === 'file' && event.file === B ? { ...event, unrecorded: ['docker run konzilo-backup:x'] } : event));
  const history = historyOf(events);
  const lines = summaryOf({ history, id: 'g1', outcome: outcomeOf(history, 'g1'), ms: 60_000 });
  assert.ok(lines.includes("  reach: recorded for 2 of the 2 files that ran, with all that the core's images hold for backup, which ran containers that recorded nothing; its records read in 1 s"), lines.join('\n'));
});

test('the summary names each file as ran or kept from its gate, and lists the files of each kind apart', () => {
  clock = Date.parse('2026-12-20T08:00:00Z');
  const events = [
    ...gate('20261220T080000Z-gate-1', { commit: 'aaaaaaaa1111', results: { [A]: 'passed', [B]: 'passed', [C]: 'red' }, outcome: 'red' }),
    ...gate('20261220T120000Z-gate-2', { commit: 'bbbbbbbb2222', results: { [B]: 'kept', [A]: 'passed', [C]: 'passed' } }),
  ];
  const history = historyOf(events);
  const lines = summaryOf({ history, id: '20261220T120000Z-gate-2', outcome: outcomeOf(history, '20261220T120000Z-gate-2'), ms: 2_520_000 });
  assert.equal(lines[0], 'gate: passed on bbbbbbbb, 2 files ran and 1 kept, in 42 min');
  assert.equal(lines[1], '  phases: clone 1 s (1 s before), install 1 s (1 s before), mac 1 s (1 s before), linux 1 s (1 s before)');
  assert.ok(lines.includes(`  ${A}: ran, passed in 2 min (2 min before)`));
  assert.ok(lines.includes(`  ${B}: kept from 20261220T080000Z-gate-1 on aaaaaaaa, 2026-12-20 08:07 UTC (2 min when it ran)`));
  assert.ok(lines.includes('  tests: 20 of 20 passed in the files that ran, and 10 of 10 in the files kept, when they ran'));
  assert.ok(lines.includes('  executed 2: archive, compose'));
  assert.ok(lines.includes('  kept 1: backup'));
  assert.ok(lines.includes('  failed 0'));
  assert.ok(lines.includes('  open 1: compose, red since 20261220T080000Z-gate-1'));
  assert.ok(lines.includes('  unrun 0'));
});

test('a gate that ended before its acceptance files is incomplete, or red where a check failed, and says so in one line', () => {
  const stopped = historyOf([
    { kind: 'gate', at: '2026-12-01T00:00:00Z', gate: 'g1', commit: 'c1', mode: 'gate' },
    { kind: 'phase', at: '2026-12-01T00:01:00Z', gate: 'g1', name: 'clone', ms: 2000, ok: true },
    { kind: 'select', at: '2026-12-01T00:01:00Z', gate: 'g1', identity: {}, own: { [A]: 'a', [B]: 'b' }, selected: [A, B].map((file) => ({ file, run: true, why: 'the gate ended before it' })) },
  ]);
  const outcome = outcomeOf(stopped, 'g1', { interrupted: true });
  assert.equal(outcome.outcome, 'incomplete');
  assert.deepEqual(outcome.unrun, [A, B]);
  assert.deepEqual(summaryOf({ history: stopped, id: 'g1', outcome, ms: 61000 }).slice(1), ['  phases: clone 2 s', '  no acceptance file ran: the gate ended before its 2']);
  const red = historyOf([{ kind: 'gate', at: '2026-12-01T00:00:00Z', gate: 'g1', commit: 'c1', mode: 'gate' }, { kind: 'phase', at: '2026-12-01T00:01:00Z', gate: 'g1', name: 'mac', ms: 9000, ok: false }]);
  assert.equal(outcomeOf(red, 'g1').outcome, 'red');
});
