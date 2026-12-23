#!/usr/bin/env node
// The checks a commit must pass on this machine before it joins main: from a fresh clone, so
// nothing depends on what lies around in this checkout; the unit suite on this machine, since a
// site's developer runs the core's code on a Mac too, on a file system that ignores case; and in a
// real Compose project, with real browsers. The Linux part, the unit suite in Linux on the pinned
// Node with the audit and the check for one copy of the Markdown reader, runs here too, as the
// workflow .github/workflows/linux.yml runs it at every push, unless --linux-by-workflow says that
// the workflow runs on the commit, since a merge rests on it (ADR 0010).
//
//   gate            check the current commit; the working tree must be clean
//   gate --whole    the same, keeping no pass
//   gate --release  a release's gate, as a gate is on a commit whose message begins
//                   `Release X.Y.Z`, which runs what the release's changes reach and keeps
//                   the other passes of the gate before it
//   gate --checks   the checks alone, with no acceptance file, which earns no gate's green: what
//                   the rule for a red gate settled in part asks of the commit that merges
//   gate --short acceptance/<file>.test.js…
//                   an author's short check: the files given, from a fresh clone, as the gate
//                   runs them, with no checks, which earns no gate's green, keeps no pass and
//                   writes nothing to the gate record
//   gate --linux-by-workflow
//                   with any but --short: the Linux part left to the workflow `Linux`, which runs
//                   on the commit; without it, the gate runs that part in a container on this
//                   machine, as the workflow runs it (scripts/linux.sh), which --linux says outright
//
// It exits 0 where the gate passed, 1 where it is red, its line stays red, it is incomplete or it
// cannot run, 2 where it was used wrongly, and 128 and the signal's number where a signal stopped it.
//
// Each acceptance file runs alone, timed by the gate, and keeps its pass from an earlier gate
// while nothing it runs on has changed, which the gate record tells (scripts/gate-passes.js,
// scripts/gate-record.js, ADR 0102): among it, what its last run reached of the tree, which every
// Node of the run records (scripts/gate-reach.js, ADR 0103). Each phase is timed too, and the
// summary names each file as ran, with why, or kept. Each file is held to its time budget
// (scripts/gate-budgets.js, ADR 0106): a file without one stops the gate before any file runs, and
// a file over it runs once more after the others, which fails the gate where it is over it again.
// Docker is required: a gate that skipped a step when a tool was missing would report a pass it
// never earned.

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { candidateImages } from './candidate-images.js';
import { BUDGETS_FILE, OVERRUNS, overrunsOf, readBudgets, unbudgeted, withBudgets } from './gate-budgets.js';
import { parsersAt } from './gate-effect.js';
import { runChild, runFiles } from './gate-files.js';
import { dockerOf, identityOf, nodeEntry, treeOf } from './gate-identity.js';
import { linuxSaid, optionsOf } from './gate-options.js';
import { driftOf, linesOf as machineLines, readMachine, readinessOf, toolchainOf } from './machine-check.js';
import { lineOf, outcomeOf, ranNothing, selectFiles, summaryOf, took } from './gate-passes.js';
import { collectReach, reachEnv, reachInputs, reachStore, storePath } from './gate-reach.js';
import { lineIn, readOnly, recordAt, recordPath } from './gate-record.js';
import { startSampler } from './gate-sampler.js';
import { liveCopyRefusal, owedSince, serverRunFor } from './live-run.js';
import { onPinnedNode } from './pinned-node.js';
import { removeByName } from './teardown.js';
import { takeTurn } from './turn.js';

// The Node the gate runs on, and everything it starts (ADR 0012).
const node = await onPinnedNode();

const root = fileURLToPath(new URL('../', import.meta.url));

// A signal to the gate reaches the command it runs, which ends as it will; Ctrl-C reaches it from
// the terminal by itself. The gate then marks itself incomplete and ends.
let child = null;
let stoppedBy = null;
let finish = null;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    stoppedBy ??= signal;
    if (child && signal !== 'SIGINT') child.kill(signal);
    else if (!child) {
      if (finish) finish();
      process.exit(128 + constants.signals[signal]);
    }
  });
}
const running = (one) => {
  child = one;
};

const run = async (command, args, cwd, env) => {
  const { status } = await runChild([command, ...args], { cwd, env: { ...process.env, ...env }, running });
  return status === 0;
};

const read = (command, args, cwd) => spawnSync(command, args, { cwd, encoding: 'utf8' });

// Ends the gate before it ran anything, 1 where it cannot run and 2 where it was used wrongly.
const stop = (message, status = 1) => {
  console.error(`gate: ${message}`);
  process.exit(status);
};

const install = async (cwd) => (await run('npm', ['ci', '--no-fund'], cwd)) || 'npm ci failed';

const refused = liveCopyRefusal(process.env);
if (refused) stop(refused, 2);
const given = process.argv.slice(2);
// `linux`: 'here', where the gate runs the Linux part itself, 'workflow', or null for a short check.
const { short, linux, usage } = optionsOf(given);
if (usage) stop(usage, 2);

if (read('git', ['status', '--porcelain'], root).stdout !== '') stop('commit first: the gate checks commits, not a working tree');
if (!await run('docker', ['info', '--format', 'Docker {{.ServerVersion}}'], root)) stop('Docker is not running');
// The machine's one turn (scripts/turn.js), taken before anything starts and given back as the gate ends.
const turn = await takeTurn({ command: ['npm run gate', ...given].join(' '), worktree: root });
// The machine, ready for the gate once it holds the turn, and its toolchain, read again as the gate
// ends, which says what changed meanwhile (scripts/machine-check.js).
const purpose = short ? 'acceptance' : 'gate';
const machine = await readMachine({ purpose });
const readiness = readinessOf(machine.facts, { purpose });
console.log(machineLines(readiness, purpose).join('\n'));
if (!readiness.ready) stop(`the machine is not ready: ${readiness.stops.map(({ what, found }) => `${what}, ${found}`).join('; ')}`);

const full = read('git', ['rev-parse', 'HEAD'], root).stdout.trim();
const commit = read('git', ['rev-parse', '--short', 'HEAD'], root).stdout.trim();
// A release's commit runs what its changes reach, as any commit does, and is named so.
const release = given.includes('--release') || /^Release \d+\.\d+\.\d+/.test(read('git', ['log', '-1', '--format=%s'], root).stdout);
const mode = short ? 'short' : given.includes('--checks') ? 'checks' : release ? 'release' : given.includes('--whole') ? 'whole' : 'gate';
// The machine before the gate's first clone, and samples of it until its end, in its report (ADR 0101).
const sampler = startSampler({ commit, label: mode === 'short' ? 'short-check' : 'gate' });
const folder = mkdtempSync(join(realpathSync(tmpdir()), 'konzilo-gate-'));
const container = `konzilo-gate-${process.pid}`;
// The gate's clones and its container in Linux, removed by name as it ends, before the turn is given back.
process.prependListener('exit', () => removeByName({ containers: [container], folders: [folder] }));
// The five images the reading builds, kept for every site the files make that would build them
// alike, and removed by name as the gate ends (ADR 0105).
const candidate = candidateImages({ folder });
process.prependListener('exit', () => removeByName({ images: candidate.tags() }));

// The gate record, which the next gate reads (ADR 0102): the gate goes by its report's name.
const record = mode === 'short' ? readOnly(recordAt(recordPath())) : recordAt(recordPath());
const gate = basename(sampler.run.path);
const began = Date.now();
if (mode !== 'checks') record.append({ kind: 'gate', gate, commit: full, mode, linux, ...nodeEntry(node) });
const phases = [];
// Runs the phase `name` by `work`, which gives true or why it failed; timed by the gate, marked in
// its report, and added to the record.
const phase = async (name, work) => {
  sampler.phase(name);
  const start = Date.now();
  const done = await work();
  // A signal that came while the phase's work held the gate is answered here.
  await new Promise((go) => setImmediate(go));
  const ok = done === true && !stoppedBy;
  const ms = Date.now() - start;
  phases.push({ name, ms, ok });
  if (!stoppedBy && mode !== 'checks') record.append({ kind: 'phase', gate, name, ms, ok });
  return done;
};

// The gate's end: its outcome in the record and its report, its summary, and its status.
const end = ({ interrupted = Boolean(stoppedBy), failed = null } = {}) => {
  const ms = Date.now() - began;
  const drift = driftOf(machine.toolchain, toolchainOf());
  const changed = drift.map(({ part, from, to, means }) => `  the machine changed during the gate: ${part} from ${from} to ${to}; ${means}`);
  if (mode === 'checks') {
    const passed = !interrupted && failed === null;
    record.append({ kind: 'checks', commit: full, passed, linux, ...nodeEntry(node), docker: dockerOf(), phases });
    console.log(`\ngate --checks: ${interrupted ? 'stopped' : passed ? 'passed' : `red: ${failed}`} on ${commit}, in ${took(ms)}; the checks alone, which earn no gate's green${passed ? `; ${linuxSaid(linux, commit)}` : ''}`);
    console.log(`  phases: ${phases.map(({ name, ms: spent, ok }) => `${name} ${took(spent)}${ok ? '' : ' (failed)'}`).join(', ')}`);
    for (const line of changed) console.log(line);
    sampler.end(interrupted ? 'incomplete' : passed ? 'passed' : 'failed');
    process.exit(interrupted ? 128 + constants.signals[stoppedBy] : passed ? 0 : 1);
  }
  // A gate that ended before its acceptance files names them all, unrun.
  if (!record.history().gates.get(gate)?.selected && first) {
    const tree = treeOf(first);
    if (tree) record.append({ kind: 'select', gate, identity: {}, own: tree.own, selected: (short ?? tree.files).map((file) => ({ file, run: true, why: 'the gate ended before it' })) });
  }
  const history = record.history();
  const outcome = outcomeOf(history, gate, { interrupted });
  record.append({ kind: 'end', gate, outcome: outcome.outcome, ms });
  const lines = summaryOf({ history, id: gate, outcome, ms, budgets });
  if (mode === 'short') lines[0] = lines[0].replace(/^gate:/, "gate --short: a short check, which earns no gate's green and keeps no pass,");
  console.log(`\n${lines.join('\n')}`);
  if (failed) console.log(`  stopped at: ${failed}`);
  for (const line of changed) console.log(line);
  sampler.run.write('results.json', { gate, commit: full, mode, outcome, phases, record: record.path, drift });
  sampler.end(outcome.outcome === 'passed' ? 'passed' : outcome.outcome === 'incomplete' ? 'incomplete' : 'failed');
  // A gate that passed leaves its line red where a red gate before it is neither fixed and gated
  // nor settled: a red that passes once again is no red explained (waves.md, A red gate).
  const red = outcome.outcome === 'passed' && mode !== 'short' && lineOf(history, lineIn(root, full)) === 'red';
  if (red) console.log(`\ngate passed on its own files, but its line stays red: a red gate before it on this line is neither fixed and gated on a later commit nor settled; \`node scripts/gate-record.js\` says its open reds, and \`settle\` what it lacks`);
  else if (outcome.outcome === 'passed' && mode !== 'short') console.log(`\ngate passed: ${commit}, on this machine and in Compose with three browser engines${outcome.whole ? '' : `, ${outcome.kept.length} of its files' passes kept`}; ${linuxSaid(linux, commit)}`);
  if (serverOwed) console.log(`gate: ${serverOwed}`);
  process.exit(stoppedBy ? 128 + constants.signals[stoppedBy] : outcome.outcome === 'passed' && !red ? 0 : 1);
};
let identity = null;
let budgets = null;
let serverOwed = null;
let first = null;
finish = () => end({ interrupted: true });

const clone = async (name) => {
  const target = join(folder, name);
  if (!await run('git', ['clone', '--quiet', '--no-local', root, target], root)) return null;
  // The gate checks the commit it named, in each clone.
  const cloned = read('git', ['rev-parse', 'HEAD'], target).stdout.trim();
  if (cloned !== full) {
    console.error(`gate: the clone ${name} is at ${cloned.slice(0, 8)}, not ${commit}`);
    return null;
  }
  return target;
};

console.log(`\n=== ${commit} on this machine, Node ${process.version}${mode === 'gate' ? '' : `, ${mode}`}\n`);
let second = null;
const steps = [
  ['clone', async () => {
    first = await clone('here');
    second = linux === 'here' ? first && await clone('linux') : first;
    return Boolean(first && second) || 'the clone failed';
  }],
  ['install', () => install(first)],
  // A short check runs none of the checks.
  ...(mode === 'short' ? [] : [['mac', async () => (await run('npm', ['test'], first)) || 'the tests failed']]),
  // The Linux part, as the workflow runs it, unless it is left to the workflow.
  ...(linux === 'here' ? [['linux', async () => {
    console.log(`\n=== ${commit} in Linux\n`);
    return (await run('sh', [join(second, 'scripts/linux.sh'), '--name', container, second], root)) || 'the checks failed in Linux';
  }]] : []),
];
for (const [name, work] of steps) {
  const done = await phase(name, work);
  if (stoppedBy) end();
  if (done !== true) end({ failed: done });
}
if (mode === 'checks') end();

// Compose and real browsers, which only this machine can run: a container here has no
// Docker of its own.
console.log(`\n=== ${commit} in Compose and three browser engines\n`);
for (const [name, work] of [
  ['browsers', async () => (await run('npx', ['playwright-core', 'install', 'chromium', 'firefox', 'webkit'], first)) || 'the browsers did not install'],
  // What each file runs on, and so which passes the gate keeps.
  ['reading', () => {
    identity = identityOf(first, { keep: candidate.keep });
    if (identity.files.length === 0) return 'the acceptance files could not be listed';
    // A file needs a time budget before the gate takes it; a short check runs one without.
    budgets = readBudgets(first);
    const missing = unbudgeted(identity.files, budgets);
    return missing.length === 0 || mode === 'short' || `no time budget in ${BUDGETS_FILE} for ${missing.join(', ')}: a file needs one before the gate takes it, as node scripts/gate-record.js budgets says`;
  }],
]) {
  const done = await phase(name, work);
  if (stoppedBy) end();
  if (done !== true) end({ failed: done });
}
const history = record.history();
const line = lineOf(history, lineIn(root, full));
// What each file reached when it passed, and what changed since (ADR 0103), a change to comments or
// layout alone told by the parsers the clone installed.
const store = reachStore(storePath(recordPath()));
const { changes, reaches } = reachInputs({ history, files: identity.files, cwd: root, head: full, store, parsers: parsersAt(first) });
const chosen = selectFiles({ files: identity.files, history, current: { parts: identity.parts, own: identity.own, texts: identity.texts }, mode: mode === 'short' ? 'gate' : mode, line, changes, reaches });
// A short check runs the files given, and says what a gate now would run.
let selection = chosen;
if (mode === 'short') {
  const missing = short.filter((file) => !identity.files.includes(file));
  if (missing.length > 0) stop(`no acceptance file ${missing.join(', ')} in ${commit}`, 2);
  console.log(`gate --short: a gate now would run ${chosen.filter(({ run: runs }) => runs).length} of ${chosen.length} acceptance files`);
  selection = short.map((file) => ({ file, run: true, why: 'given to the short check' }));
}
record.append({ kind: 'select', gate, identity: identity.parts, own: identity.own, selected: selection });
for (const { file, from } of selection.filter(({ run: runs }) => !runs)) record.append({ kind: 'file', gate, file, result: 'kept', from });
const toRun = selection.filter(({ run: runs }) => runs);
console.log(`gate: runs ${toRun.length} of ${selection.length} acceptance files${toRun.length < selection.length ? ` and keeps ${selection.length - toRun.length} passes` : ''}`);
for (const { file, run: runs, why, from } of selection) console.log(`  ${file}: ${runs ? `runs, ${why}` : `kept from ${from.gate}, ${why}`}`);
// Each file whose change runs nothing, so that a kept pass can be followed to its reason.
if (toRun.length < selection.length) {
  const { comments, prose } = ranNothing({ files: identity.files, history, changes, reaches });
  if (comments.length > 0) console.log(`gate: comments or layout alone changed, which runs nothing, in ${comments.join(', ')}`);
  if (prose.length > 0) console.log(`gate: prose that no file's run read changed, which runs nothing, in ${prose.join(', ')}`);
}

// Each file that is to run, alone and timed; a red or a file lost to the machine is the file's,
// in the record, and the phase itself has run.
let ended = { interrupted: false, lost: false };
// Each file's run records what it reaches, in a folder of its own, which a short check leaves out;
// its run once more for its budget records it afresh, since its pass is kept from that run alone.
const reachOf = (file) => join(folder, 'reach', file.replace(/[^a-z0-9.-]+/gi, '-'));
const reach = mode === 'short' ? null : {
  env: (file) => {
    mkdirSync(reachOf(file), { recursive: true });
    return reachEnv({ folder: reachOf(file), clone: first });
  },
  collect: (file) => collectReach({ folder: reachOf(file), clone: first, store }),
};
await phase('acceptance', async () => {
  ended = await runFiles({ selection, clone: first, env: { ...process.env, ...sampler.env, ...candidate.env() }, record: withBudgets(record, budgets), gate, report: sampler.run.path, stopped: () => Boolean(stoppedBy), running, reach });
  return true;
});
// Each file over its time budget runs once more, alone, after the others; over it again, it fails
// the gate (ADR 0106).
const overruns = overrunsOf(record.history(), gate);
if (overruns.length > 0 && !stoppedBy && !ended.interrupted && !ended.lost) {
  await phase(OVERRUNS, async () => {
    const again = overruns.map((file) => ({ file, run: true, why: 'it took longer than its time budget, and runs once more' }));
    await runFiles({ selection: again, clone: first, env: { ...process.env, ...sampler.env, ...candidate.env() }, record: withBudgets(record, budgets, { second: true }), gate, report: sampler.run.path, stopped: () => Boolean(stoppedBy), running, reach });
    return true;
  });
}
// The live run and the exit test, on one server where both are to run, where the change owes them, the
// environment names a lab and nothing of the gate has failed (scripts/live-run.js). They need this
// machine for the images, and the exit test for its import, for which they take turns of their own,
// so the gate gives its back first.
if (mode !== 'short' && !stoppedBy && !ended.interrupted) {
  const owedNow = owedSince({ cwd: root, head: full, runs: record.events(), parsers: parsersAt(first) });
  const { focus, called, owed, said } = serverRunFor({ owed: owedNow, environment: process.env, release: mode === 'release', red: outcomeOf(record.history(), gate).outcome !== 'passed' });
  serverOwed = owed;
  console.log(`\ngate: ${said}`);
  if (focus) {
    turn.release();
    await phase(called, async () => (await run('npm', ['run', 'server', '--', '--focus', focus], first)) || `the ${called} failed`);
  }
}
end();
