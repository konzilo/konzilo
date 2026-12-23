// The hosted trial's plan (scripts/hosted-plan.js, ADR 0109): of an integration commit's
// acceptance files, which passes the gate keeps, which files stay on the Mac and who owns each,
// and the rest split into at most five groups of whole files, the longest first into the lightest
// group, so that the groups, the files kept on the Mac and the kept passes are the required set,
// each file once.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { historyOf, selectFiles } from '../scripts/gate-passes.js';
import { planOf } from '../scripts/hosted-plan.js';

const A = 'acceptance/archive.test.js';
const B = 'acceptance/backup.test.js';
const C = 'acceptance/compose.test.js';
const D = 'acceptance/documents.test.js';
const E = 'acceptance/event.test.js';
const F = 'acceptance/feeds.test.js';
const G = 'acceptance/field.test.js';

const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const minutes = (count) => count * 60_000;
// Budgets in seconds, as acceptance/budgets.json gives them.
const budgets = (seconds) => ({ setOn: '2026-12-20', seconds });

// Each file once, and nothing else: the groups, the local files and the kept passes together.
// The groups without their deadlines.
const groupsIn = (plan) => plan.groups.map(({ group, files, ms }) => ({ group, files, ms }));

const accounted = (plan) => [...plan.groups.flatMap(({ files }) => files), ...plan.local.map(({ file }) => file), ...plan.kept.map(({ file }) => file)].sort();

test('plans no group where no file is due, and says so', () => {
  const plan = planOf({ commit: COMMIT, files: [], budgets: budgets({}) });
  assert.deepEqual(plan.groups, []);
  assert.deepEqual(plan.required, []);
  assert.equal(plan.due, 0);
  assert.match(plan.says, /^no acceptance file is due/);
});

test('plans one group for one file due, weighed by its measured time', () => {
  const plan = planOf({ commit: COMMIT, files: [A], budgets: budgets({ [A]: 1110 }), times: { [A]: minutes(8) } });
  assert.deepEqual(groupsIn(plan), [{ group: 'g1', files: [A], ms: minutes(8) }]);
  assert.equal(plan.due, 1);
  assert.deepEqual(plan.weights[A], { ms: minutes(8), from: 'measured' });
  assert.deepEqual(accounted(plan), [A]);
});

test('puts the longest file first into the lightest group, and never splits a file', () => {
  // Seven files of 18, 12, 9, 8, 6, 4 and 2 minutes in three groups, worked by hand: C 18 → g1,
  // F 12 → g2, A 9 → g3, B 8 → g3 (17), D 6 → g2 (18), G 4 → g3 (21), the lightest at 17, and E 2
  // → g1 (20), the first of the two at 18.
  const times = { [C]: minutes(18), [F]: minutes(12), [A]: minutes(9), [B]: minutes(8), [D]: minutes(6), [G]: minutes(4), [E]: minutes(2) };
  const plan = planOf({ commit: COMMIT, files: [A, B, C, D, E, F, G], budgets: budgets({}), times, workers: 3, setup: minutes(1) });
  assert.deepEqual(groupsIn(plan), [
    { group: 'g1', files: [C, E], ms: minutes(20) },
    { group: 'g2', files: [F, D], ms: minutes(18) },
    { group: 'g3', files: [A, B, G], ms: minutes(21) },
  ]);
  assert.deepEqual(accounted(plan), [A, B, C, D, E, F, G]);
});

test('plans at most five groups however many files are due, and no more groups than files', () => {
  const many = Array.from({ length: 12 }, (_, at) => `acceptance/f${String(at).padStart(2, '0')}.test.js`);
  const times = Object.fromEntries(many.map((file) => [file, minutes(10)]));
  const plan = planOf({ commit: COMMIT, files: many, budgets: budgets({}), times, setup: minutes(1) });
  assert.equal(plan.groups.length, 5);
  assert.deepEqual(plan.groups.map(({ files }) => files.length), [3, 3, 2, 2, 2]);
  assert.deepEqual(accounted(plan), many);
  const two = planOf({ commit: COMMIT, files: [A, B], budgets: budgets({}), times: { [A]: minutes(30), [B]: minutes(30) }, setup: minutes(1) });
  assert.equal(two.groups.length, 2);
});

test('plans fewer groups for a small selection, none lighter than the setup it repeats', () => {
  // 14 minutes of work and a setup of 6 minutes a runner: two groups, not five.
  const times = { [A]: minutes(5), [B]: minutes(4), [D]: minutes(3), [E]: minutes(2) };
  const plan = planOf({ commit: COMMIT, files: [A, B, D, E], budgets: budgets({}), times, setup: minutes(6) });
  assert.equal(plan.groups.length, 2);
  // Less work than one setup still runs, in one group.
  const small = planOf({ commit: COMMIT, files: [E], budgets: budgets({}), times: { [E]: minutes(1) }, setup: minutes(6) });
  assert.equal(small.groups.length, 1);
});

test('weighs a file with no measured time by its budget, and a file new to both as the heaviest', () => {
  const plan = planOf({ commit: COMMIT, files: [A, B, E], budgets: budgets({ [B]: 880 }), times: { [A]: minutes(8) }, workers: 1 });
  assert.deepEqual(plan.weights, {
    [A]: { ms: minutes(8), from: 'measured' },
    [B]: { ms: 880_000, from: 'budget' },
    [E]: { ms: 880_000, from: 'new' },
  });
});

// The gate's selection (scripts/gate-passes.js, selectFiles) of A, B and C: A's pass kept, B and C to run.
const kept = { gate: '20270104T135000Z-gate-42', at: '2027-01-04T13:50:00Z', commit: COMMIT, ms: minutes(8), tests: { tests: 9, passed: 9 } };
const selection = [
  { file: A, run: false, why: 'nothing it reached has changed', from: kept },
  { file: B, run: true, why: 'reached: src/backup.js' },
  { file: C, run: true, why: 'it has an open red' },
];

test('keeps the passes the gate keeps, and plans only the files it runs', () => {
  const plan = planOf({ commit: COMMIT, files: [A, B, C], selection, budgets: budgets({}), times: { [A]: minutes(8), [B]: minutes(9), [C]: minutes(18) }, setup: minutes(1) });
  assert.deepEqual(plan.kept, [{ file: A, from: kept }]);
  assert.deepEqual(plan.groups.flatMap(({ files }) => files).sort(), [B, C]);
  assert.deepEqual(plan.why, { [B]: 'reached: src/backup.js', [C]: 'it has an open red' });
  assert.deepEqual(accounted(plan), [A, B, C]);
});

test('runs every file where no selection is given, since what it would keep cannot be told', () => {
  const plan = planOf({ commit: COMMIT, files: [A, B], budgets: budgets({}), times: { [A]: minutes(8), [B]: minutes(9) }, setup: minutes(1) });
  assert.deepEqual(plan.kept, []);
  assert.deepEqual(plan.why, { [A]: 'no selection: every file runs', [B]: 'no selection: every file runs' });
});

test('leaves each file that stays on the Mac to its owner, and plans the rest', () => {
  const local = { [C]: { owner: 'the gate on the Mac', why: 'it reads the kernel log of Docker Desktop' } };
  const plan = planOf({ commit: COMMIT, files: [A, B, C], selection, budgets: budgets({}), times: { [B]: minutes(9) }, local, setup: minutes(1) });
  assert.deepEqual(plan.local, [{ file: C, owner: 'the gate on the Mac', why: 'it reads the kernel log of Docker Desktop' }]);
  assert.deepEqual(groupsIn(plan), [{ group: 'g1', files: [B], ms: minutes(9) }]);
  assert.deepEqual(accounted(plan), [A, B, C]);
  // A kept pass stays kept, wherever the file would run.
  const keptLocal = planOf({ commit: COMMIT, files: [A, B, C], selection, budgets: budgets({}), local: { [A]: local[C] }, setup: minutes(1) });
  assert.deepEqual(keptLocal.local, []);
  assert.deepEqual(accounted(keptLocal), [A, B, C]);
});

test('refuses a selection or a local file that is not among the required files, or a required file the selection leaves out', () => {
  assert.throws(() => planOf({ commit: COMMIT, files: [A, B], selection, budgets: budgets({}) }), /not among the acceptance files: acceptance\/compose\.test\.js/);
  assert.throws(() => planOf({ commit: COMMIT, files: [A, B, C, D], selection, budgets: budgets({}) }), /the selection leaves out acceptance\/documents\.test\.js/);
  assert.throws(() => planOf({ commit: COMMIT, files: [A], budgets: budgets({}), local: { [D]: { owner: 'x', why: 'y' } } }), /not among the acceptance files: acceptance\/documents\.test\.js/);
});

// What the gate's selection reads now, and a record in which A and B passed on the Mac, their
// reach not recorded, on the same parts.
const parts = { shared: 't', resolved: 'r', images: 'i', packages: 'p', node: 'v26.15.0', docker: '29', browsers: 'b', system: 'macOS 26.2 (25C56) arm64' };
const own = { [A]: 'a', [B]: 'b' };
const passedOn = (identity) => historyOf([
  { kind: 'gate', gate: 'g-1', at: '2026-12-20T08:00:00Z', commit: COMMIT, mode: 'gate' },
  { kind: 'select', gate: 'g-1', at: '2026-12-20T08:01:00Z', identity, own, selected: [{ file: A, run: true, why: 'it has no pass' }, { file: B, run: true, why: 'it has no pass' }] },
  { kind: 'file', gate: 'g-1', at: '2026-12-20T08:10:00Z', file: A, result: 'passed', ms: minutes(8), budget: minutes(20) },
  { kind: 'file', gate: 'g-1', at: '2026-12-20T08:20:00Z', file: B, result: 'passed', ms: minutes(9), budget: minutes(20) },
  { kind: 'end', gate: 'g-1', at: '2026-12-20T08:21:00Z', outcome: 'passed' },
]);
const selected = (now) => selectFiles({ files: [A, B], history: passedOn(parts), current: { parts: now, own }, line: 'passed' });
const due = (now) => planOf({ commit: COMMIT, files: [A, B], selection: selected(now), budgets: budgets({}), setup: minutes(1) }).groups.flatMap(({ files }) => files).sort();

test('keeps a pass only while nothing it ran on has changed, a site\'s lock and the core\'s images each on its own', () => {
  assert.deepEqual(due(parts), []);
  // The versions a site's install resolves moved, and the images did not; then the images'
  // packages moved, and the lock did not.
  assert.deepEqual(due({ ...parts, resolved: 'r2' }), [A, B]);
  assert.deepEqual(due({ ...parts, packages: 'p2' }), [A, B]);
  assert.match(selected({ ...parts, resolved: 'r2' })[0].why, /the versions a site resolves/);
  assert.match(selected({ ...parts, packages: 'p2' })[0].why, /the images' distribution packages/);
});

test('keeps no pass on the Mac for a runner of another platform, nor one whose parts cannot be told', () => {
  const runner = { ...parts, system: 'linux 6.11.0-1018-azure x64', docker: '28.0.4 Docker Engine - Community; Compose 2.38.2; Ubuntu 24.04.3 LTS; kernel 6.11.0-1018-azure; 4 processors; 16772956160 bytes' };
  assert.deepEqual(due(runner), [A, B]);
  assert.match(selected(runner)[0].why, /changed: Docker, the system/);
  assert.deepEqual(due({ ...parts, resolved: null, images: null, packages: null }), [A, B]);
  assert.match(selected({ ...parts, resolved: null, images: null, packages: null })[0].why, /^cannot tell/);
});

test('names its inputs by a hash, which changes with any of them and with nothing else', () => {
  const inputs = { own: { [A]: 'a', [B]: 'b' }, shared: 't', playwright: '1.64.1' };
  const plan = (more = {}) => planOf({ commit: COMMIT, files: [A, B], budgets: budgets({ [A]: 600, [B]: 600 }), inputs, setup: minutes(1), ...more });
  assert.match(plan().hash, /^[0-9a-f]{64}$/);
  assert.equal(plan().hash, plan().hash);
  assert.notEqual(plan({ inputs: { ...inputs, own: { [A]: 'a2', [B]: 'b' } } }).hash, plan().hash);
  assert.notEqual(plan({ commit: 'f'.repeat(40) }).hash, plan().hash);
  assert.notEqual(plan({ workers: 1 }).hash, plan().hash);
  assert.deepEqual(plan().inputs, inputs);
});

test('gives every check that stays off the runners its owner', () => {
  const { checks } = planOf({ commit: COMMIT, files: [], budgets: budgets({}) });
  assert.deepEqual(checks.map(({ owner }) => owner), ['the gate on the Mac', 'the workflow Linux', 'the release, on the Mac', 'the release, on the Mac', 'the release, on a throwaway server of the lab']);
  for (const { check } of checks) assert.ok(check.length > 0);
});

test("gives each group a deadline: its files' budgets, the longest once more, and the runner's setup", () => {
  const plan = planOf({ commit: COMMIT, files: [A, B, E], budgets: budgets({ [A]: 1110, [B]: 880 }), times: { [A]: minutes(8), [B]: minutes(9), [E]: minutes(1) }, workers: 2, setup: minutes(6) });
  // g1: B 9 min, budget 880 s; g2: A 8 + E 1, budgets 1110 s and none, E then weighed by its time.
  assert.deepEqual(plan.groups.map(({ group, files }) => [group, files]), [['g1', [B]], ['g2', [A, E]]]);
  // In whole minutes up: 880 + 880 + 1200 s for the setup = 49 min 20 s; 1110 + 60 + 1110 + 1200
  // = 58 min.
  assert.deepEqual(plan.groups.map(({ deadline }) => deadline), [50, 58]);
});

test("plans this commit's own files: the pilot's one file, or every file, each once, and nothing on the Mac that is not a file", async () => {
  const { planIn } = await import('../scripts/hosted.js');
  const { LOCAL, PILOT } = await import('../scripts/hosted-plan.js');
  const core = new URL('../', import.meta.url).pathname;
  const pilot = planIn(core, { scope: 'pilot' });
  assert.deepEqual(pilot.groups.map(({ files }) => files), [[PILOT]]);
  assert.deepEqual(pilot.local, []);
  const all = planIn(core);
  assert.deepEqual(accounted(all), all.required);
  assert.ok(all.required.includes(PILOT));
  for (const file of Object.keys(LOCAL)) assert.ok(all.required.includes(file), file);
  assert.ok(all.groups.length > 0 && all.groups.length <= 5);
  assert.match(all.inputs.playwright, /^\d+\.\d+\.\d+$/);
  assert.match(all.inputs.node, /^\d+\.\d+\.\d+$/);
  assert.throws(() => planIn(core, { files: ['acceptance/no-such.test.js'] }), /no acceptance file acceptance\/no-such\.test\.js/);
});

test("leaves on the Mac each file that LOCAL names, with the gate on the Mac its owner and its reason given, and plans the rest", async () => {
  const { planIn } = await import('../scripts/hosted.js');
  const { LOCAL } = await import('../scripts/hosted-plan.js');
  const core = new URL('../', import.meta.url).pathname;
  const plan = planIn(core);
  assert.deepEqual(plan.local.map(({ file }) => file).sort(), Object.keys(LOCAL).sort());
  for (const { owner, why } of plan.local) {
    assert.equal(owner, 'the gate on the Mac');
    assert.ok(why.length > 20, why);
  }
  const grouped = plan.groups.flatMap(({ files }) => files);
  for (const file of Object.keys(LOCAL)) assert.ok(!grouped.includes(file), file);
  assert.equal(grouped.length + plan.local.length + plan.kept.length, plan.required.length);
});
