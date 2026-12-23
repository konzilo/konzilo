// When a gate owes the runs on a throwaway server (ADR 0014): the live run, the acceptance suite
// against a live copy, which `npm run server -- --focus live` makes and removes; and the exit test,
// that copy's site taken off its server and brought up on this machine, `--focus exit`; or both, on
// one server, `--focus live-exit`. A release's `npm run server` runs both on the release's
// commit; any other change owes them where it touches what a site on a server stands on: the Compose
// files, the suite's library, the server test or the archive's code. A gate reads that from the
// changes since `main`, a change to comments or prose alone being none. The latest run on the line of
// commits decides: a pass settles what came before it, until something of that changes again, and a
// failure owes the run whatever passed before.
//
// It needs no lab: where the environment names no servers, the gate says that the run is owed and
// by which command, and is no redder for it.

import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

import { outside } from '../server/lib/scenarios.js';
import { changesBetween } from './gate-reach.js';

const TREES = ['compose/', 'acceptance/lib/', 'server/', 'src/archive/'];
// What is under them and no run on a server reads: prose, and the vulnerabilities a scan accepts.
const UNREAD = (path) => path.endsWith('.md') || path === 'compose/accepted-vulnerabilities.json';
// The runs, by what each is called, which is the gate's phase of it too.
const CALLED = Object.freeze({ live: 'live run', exit: 'exit test' });
const RUNS = Object.keys(CALLED);
const calledOf = (runs) => runs.map((run) => CALLED[run]).join(' and ');
// The gate's phase of the runs it starts on one server, by its name: which they are.
export const SERVER_PHASES = Object.freeze(Object.fromEntries([['live'], ['exit'], RUNS].map((runs) => [calledOf(runs), runs])));

const named = (paths) => (paths.length <= 3 ? paths.join(', ') : `${paths.slice(0, 3).join(', ')} and ${paths.length - 3} more`);

// Whether the live run and the exit test are owed by a change to `paths`, each changed with effect
// (scripts/gate-effect.js): { live, exit }, each { owed, why }.
export function owedBy(paths) {
  const reached = paths.filter((path) => TREES.some((tree) => path.startsWith(tree)) && !UNREAD(path));
  const owed = reached.length > 0
    ? { owed: true, why: `it changes ${named(reached)}` }
    : { owed: false, why: `nothing it changes is in ${TREES.slice(0, -1).join(', ')} or ${TREES.at(-1)}` };
  return Object.fromEntries(RUNS.map((run) => [run, owed]));
}

// Why a run of this machine's does not start in `environment`, or null: with KONZILO_LIVE_COPY set
// every acceptance file it starts would run against that copy, without the tests that need the
// machine, and be recorded as passed here.
export const liveCopyRefusal = (environment) => (environment.KONZILO_LIVE_COPY
  ? `the environment names a live copy, KONZILO_LIVE_COPY=${environment.KONZILO_LIVE_COPY}, so the acceptance files would run there and not on this machine, and what needs the machine would be left out: unset it first`
  : null);

// What a gate does with the runs on a server, `owed` as owedBy() gives them, in `environment`, on a
// release's commit or not, `red` where something in the gate failed already: { focus, called, owed,
// said }, the focused check of the server test it starts, or null, and what that is called; the line that
// says at its end what it leaves owed, or null; and what it says as it comes to them.
export function serverRunFor({ owed, environment, release = false, red = false }) {
  const none = { focus: null, called: null, owed: null };
  if (release) return { ...none, said: 'the release\'s server test, `npm run server`, runs the live run and the exit test on this commit' };
  const due = RUNS.filter((run) => owed[run].owed);
  // The runs `runs`, those with one reason together, each as `as(called, why)` says it.
  const each = (runs, as) => [...new Set(runs.map((run) => owed[run].why))].map((why) => as(runs.filter((run) => owed[run].why === why).map((run) => CALLED[run]), why));
  const others = each(RUNS.filter((run) => !due.includes(run)), (called, why) => `${called.map((one) => `no ${one}`).join(' and ')} is owed: ${why}`);
  if (due.length === 0) return { ...none, said: others.join('; ') };
  const focus = due.join('-');
  const command = `\`npm run server -- --focus ${focus}\``;
  const several = due.length > 1;
  const starts = each(due, (called, why) => `${called.map((one) => `the ${one}`).join(' and ')}, since ${why}`).join('; ');
  const left = (why) => ({ ...none, owed: `${due.map((run) => `the ${CALLED[run]}`).join(' and ')} ${several ? 'are' : 'is'} owed, and no gate's green stands in for ${several ? 'them' : 'it'}: ${command}`, said: `owed: ${[starts, ...others].join('; ')}; and ${why}` });
  if (!environment.KONZILO_TEST_SERVERS || !environment.KONZILO_TEST_DNS) return left(`the environment names no servers to run ${several ? 'them' : 'it'} on (server/lib/lab.js): run ${several ? 'them' : 'it'} by ${command} where it does`);
  if (red) return left(`this gate is red already, so it starts none: the next one does, or ${command}`);
  return { focus, called: calledOf(due), owed: null, said: [starts, ...others].join('; ') };
}

// What a server test with the focus `focus`, or none, null, tells the gate record of the runs on a
// server, an event each: `input` what its checkout held as it began and `now` as it ended, each as
// inputOf() gives it (server/lib/candidate.js), `passed` whether the whole of it passed, and `came`
// whether each run in it did, { live, exit }, null where it never came to it. A focused check that
// did not come to a run it was for is a red of that run; and one that is red with none of its runs
// red, as by its cleanup, is a red of each. None where it ran neither, or ran files that are not
// those of the commit it began on.
export function ranOnServer({ focus, input, now, passed, came }) {
  if (!input.clean || !isDeepStrictEqual(input, now)) return [];
  const runs = focus === null ? RUNS.filter((run) => came[run] !== null) : RUNS.filter((run) => !outside(focus, 'budgets', run));
  const alone = focus !== null && !passed && runs.every((run) => came[run] === true);
  return runs.map((run) => ({ kind: run, commit: input.commit, passed: came[run] === true && !alone }));
}

// I/O

const git = (args, cwd) => {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return run.status === 0 ? run.stdout.trim() : null;
};

// What the commit `head` of the repository at `cwd` owes, as owedBy() gives it, by what changed
// since it left `main`, but what `runs`, the gate record's events, say passed since. `parsers` as
// changesBetween() takes them.
export function owedSince({ cwd, head, runs = [], parsers }) {
  const changed = (from) => {
    const changes = from && changesBetween(cwd, from, head, { parsers });
    return changes && owedBy(changes.filter(({ effect }) => effect).map(({ path }) => path));
  };
  const holds = (one, other) => git(['merge-base', '--is-ancestor', one, other], cwd) !== null;
  const left = git(['merge-base', 'origin/main', head], cwd) ?? git(['merge-base', 'main', head], cwd);
  const since = changed(left);
  return Object.fromEntries(RUNS.map((run) => {
    if (!since) return [run, { owed: true, why: 'what it changes since main cannot be told' }];
    const named = CALLED[run];
    const latest = runs.findLast(({ kind, commit }) => kind === run && holds(commit, head));
    // One that failed on what `main` held already is this change's to run again only where the
    // change owes the run by itself.
    if (latest && !latest.passed && (since[run].owed || !holds(latest.commit, left))) return [run, { owed: true, why: `the latest ${named} failed, on ${latest.commit.slice(0, 8)}` }];
    if (since[run].owed && latest?.passed && changed(latest.commit)?.[run].owed === false) return [run, { owed: false, why: `the ${named} passed on ${latest.commit.slice(0, 8)}, and nothing it is owed for changed since` }];
    return [run, since[run]];
  }));
}
