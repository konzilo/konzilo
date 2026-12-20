// What a gate runs and what it keeps (scripts/gate-passes.js), from the record of the gates before
// it: a file's pass is kept while nothing it runs on has changed, with no limit of time; a file is
// passed, passed with an open red, or its red came again; and a red gate is settled in part only
// where every condition of waves.md's rule holds. Each history here is made up for the test.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { historyOf, lineOf, outcomeOf, selectFiles, settlementOf, summaryOf } from '../scripts/gate-passes.js';

const A = 'acceptance/archive.test.js';
const B = 'acceptance/backup.test.js';
const C = 'acceptance/compose.test.js';
const FILES = [A, B, C];

// What a file runs on, as the gate reads it: each part a value, or null where it cannot be told.
const machine = {
  shared: 'tree-1',
  resolved: 'resolved-1',
  images: 'images-1',
  node: 'v26.15.1',
  docker: '29.9.3',
  browsers: 'chromium-1200 firefox-1500 webkit-2300',
  system: '26.2 arm64',
  profile: 'ceilings',
};
const own = { [A]: 'a-1', [B]: 'b-1', [C]: 'c-1' };

// The events of a gate that ran `results`, each file's 'passed' or 'red', and ended `outcome`.
let clock = Date.parse('2026-12-01T08:00:00Z');
const gate = (id, { commit = `commit-${id}`, parts = machine, owns = own, results, outcome, mode = 'gate', phases = true }) => {
  const at = () => new Date((clock += 60_000)).toISOString();
  return [
    { kind: 'gate', gate: id, at: at(), commit, mode, identity: parts, own: owns },
    ...(phases ? ['clone', 'install', 'mac', 'linux'].map((name) => ({ kind: 'phase', gate: id, at: at(), name, ms: 1000, ok: true })) : []),
    ...Object.entries(results).map(([file, result]) => ({ kind: 'file', gate: id, at: at(), file, result, ms: 120_000, ...(result === 'kept' ? {} : { tests: { tests: 10, passed: result === 'red' ? 9 : 10, failed: result === 'red' ? 1 : 0, cancelled: 0, skipped: 0 } }) })),
    ...(outcome ? [{ kind: 'end', gate: id, at: at(), outcome }] : []),
  ];
};
const allPassed = { [A]: 'passed', [B]: 'passed', [C]: 'passed' };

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

test("a release's gate, and a gate asked to, runs whole", () => {
  const history = historyOf(gate('g1', { results: allPassed, outcome: 'passed' }));
  const current = { parts: machine, own };
  assert.deepEqual(run(selectFiles({ files: FILES, history, current, mode: 'release', line: 'passed' })), FILES);
  assert.match(selectFiles({ files: FILES, history, current, mode: 'release', line: 'passed' })[0].why, /a release's gate runs whole/);
  assert.deepEqual(run(selectFiles({ files: FILES, history, current, mode: 'whole', line: 'passed' })), FILES);
});

test('after a red gate on its line, or none, a gate runs whole', () => {
  const history = historyOf(gate('g1', { results: allPassed, outcome: 'passed' }));
  const current = { parts: machine, own };
  assert.match(selectFiles({ files: FILES, history, current, line: 'red' })[0].why, /the gate before it on this line was red/);
  assert.deepEqual(run(selectFiles({ files: FILES, history, current, line: null })), FILES);
  assert.deepEqual(run(selectFiles({ files: FILES, history, current, line: 'settled' })), []);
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
  // A green gate after the red one, on an earlier commit, clears nothing; one on a commit that
  // holds the red one's does.
  const older = historyOf([...gate('g2', { commit: 'c2', results: { [A]: 'red' }, outcome: 'red' }), ...gate('g4', { commit: 'c1', results: allPassed, outcome: 'passed' })]);
  assert.equal(lineOf(older, upTo('c3')), 'red');
  const cleared = historyOf([...gate('g2', { commit: 'c2', results: { [A]: 'red' }, outcome: 'red' }), ...gate('g4', { commit: 'c3', results: allPassed, outcome: 'passed' })]);
  assert.equal(lineOf(cleared, upTo('c4')), 'passed');
  const settled = historyOf([...gate('g1', { commit: 'c1', results: { [A]: 'red' }, outcome: 'red' }), { kind: 'settled', at: '2026-12-02T00:00:00Z', gate: 'g1', commit: 'c2', files: [A] }]);
  assert.equal(lineOf(settled, upTo('c2')), 'settled');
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
  const runs = (reds) => ({ kind: 'repeat', at: '2026-12-02T00:00:00Z', file: B, commit: 'commit-g1', times: 10, passed: 10 - reds * 7, reds, clean: true, profile: 'ceilings', browsers: machine.browsers, report: '/home/a/.konzilo/gate-reports/20261202T000000Z-repeat-backup.test.js-4242' });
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

test('a change to one test file, then reds in another, unchanged file: the gate after a red runs whole, and the red is a first', () => {
  // The first gate is red; the commit after it changes one test file alone; the gate on it runs
  // every file, as after any red gate, and an unchanged file goes red in it for the first time.
  const history = historyOf(gate('g1', { results: { [A]: 'red', [B]: 'passed', [C]: 'passed' }, outcome: 'red' }));
  const selection = selectFiles({ files: FILES, history, current: { parts: machine, own: { ...own, [B]: 'b-2' } }, line: lineOf(history, upTo('c4')) });
  assert.deepEqual(run(selection), FILES);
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

// A red gate settled in part (waves.md, The rules of a run): two whole gates on the product as it
// stands, the later red in the acceptance suite alone, each red looked into, nothing but red test
// files and prose changed since, the checks and ten runs alone of each red file on the commit that
// merges, and an unexplained red filed open.
const settling = ({ earlier = allPassed, later = { [A]: 'passed', [B]: 'red', [C]: 'passed' }, earlierParts = machine, laterKept = false, look = { cause: 'unexplained', issue: '#9001' }, repeat = { times: 10, passed: 10, reds: 0, clean: true }, checks = true, between = [], extra = [] } = {}) => [
  ...gate('e', { commit: 'c-e', parts: earlierParts, results: earlier, outcome: Object.values(earlier).includes('red') ? 'red' : 'passed' }),
  ...between,
  ...gate('l', { commit: 'c-l', results: laterKept ? { ...later, [A]: 'kept' } : later, outcome: 'red' }),
  ...(look ? [{ kind: 'look', at: '2026-12-10T00:00:00Z', gate: 'l', file: B, ...look }] : []),
  ...(checks ? [{ kind: 'checks', at: '2026-12-10T01:00:00Z', commit: 'c-m', passed: true }] : []),
  ...(repeat ? [{ kind: 'repeat', at: '2026-12-10T02:00:00Z', file: B, commit: 'c-m', profile: 'ceilings', browsers: machine.browsers, ...repeat }] : []),
  ...extra,
];
const prose = { 'c-e': ['docs/agents/waves.md'], 'c-l': ['docs/agents/waves.md'] };
const settle = (events, changed = prose, now = { node: machine.node, docker: machine.docker }) => settlementOf({ history: historyOf(events), gate: 'l', commit: 'c-m', changedSince: (commit) => changed[commit] ?? null, now });
const unmet = (result) => result.conditions.filter(({ met }) => !met).map(({ rule }) => rule);

test('a red gate is settled in part where every condition of the rule holds', () => {
  const result = settle(settling());
  assert.deepEqual(unmet(result), []);
  assert.equal(result.settled, true);
  assert.deepEqual(result.files, [B]);
});

test('a red gate stays red without a second whole gate on the product as it stands', () => {
  // Neither gate passed the red file, whose red in the earlier gate was closed as the machine's;
  // the earlier gate ran on other product code; the later gate kept passes; Node has changed since.
  const closed = [{ kind: 'close', at: '2026-12-09T00:00:00Z', file: B, because: 'the machine' }];
  assert.deepEqual(unmet(settle(settling({ earlier: { [A]: 'passed', [B]: 'red', [C]: 'passed' }, between: closed }))), [1]);
  assert.deepEqual(unmet(settle(settling(), { ...prose, 'c-e': ['src/build/roles.js'] })), [1]);
  assert.deepEqual(unmet(settle(settling({ laterKept: true }))), [1]);
  assert.deepEqual(unmet(settle(settling(), prose, { node: 'v26.16.0', docker: machine.docker })), [1]);
  assert.equal(settle(settling({ laterKept: true })).settled, false);
});

test('a red gate stays red where a red lies in the product, came again or was not looked into', () => {
  assert.deepEqual(unmet(settle(settling({ look: { cause: 'product' } }))), [2]);
  assert.deepEqual(unmet(settle(settling({ look: null }))), [2]);
  // A red in its ten runs alone is the red come again.
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 10, passed: 3, reds: 1, clean: true } }))), [2, 4]);
});

test('a red gate stays red where anything but its red files and prose changed since', () => {
  assert.deepEqual(unmet(settle(settling(), { ...prose, 'c-l': [B, 'docs/agents/waves.md', 'README.md', 'compose/accepted-vulnerabilities.json'] })), []);
  assert.deepEqual(unmet(settle(settling(), { ...prose, 'c-l': ['acceptance/lib/site.js'] })), [3]);
  assert.deepEqual(unmet(settle(settling(), { ...prose, 'c-l': [A] })), [3]);
  assert.deepEqual(unmet(settle(settling(), { ...prose, 'c-l': null })), [3]);
});

test('a red gate stays red without the checks and ten clean runs alone on the commit that merges', () => {
  assert.deepEqual(unmet(settle(settling({ checks: false }))), [4]);
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 3, passed: 3, reds: 0, clean: true } }))), [4]);
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 10, passed: 10, reds: 0, clean: false } }))), [4]);
  assert.deepEqual(unmet(settle(settling({ repeat: { times: 10, passed: 10, reds: 0, clean: true, profile: 'free' } }))), [4]);
  assert.deepEqual(unmet(settle(settling({ repeat: null }))), [4]);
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

test('an unexplained red is settled in part only once it is filed open', () => {
  assert.deepEqual(unmet(settle(settling({ look: { cause: 'unexplained', issue: null } }))), [5]);
  assert.deepEqual(unmet(settle(settling({ look: { cause: 'test', issue: null } }))), []);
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
