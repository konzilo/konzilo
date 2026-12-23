// When a gate owes the runs on a throwaway server (ADR 0014): the live run, the acceptance suite
// against a live copy, which `npm run server -- --focus live` makes and removes, and the exit test,
// a site taken off its server. A release's `npm run server` runs the live run on the release's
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

import { changesBetween } from './gate-reach.js';

const TREES = ['compose/', 'acceptance/lib/', 'server/', 'src/archive/'];
// What is under them and no run on a server reads: prose, and the vulnerabilities a scan accepts.
const UNREAD = (path) => path.endsWith('.md') || path === 'compose/accepted-vulnerabilities.json';
const RUNS = ['live', 'exit'];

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

export const LIVE_RUN = 'npm run server -- --focus live';

// Why a run of this machine's does not start in `environment`, or null: with KONZILO_LIVE_COPY set
// every acceptance file it starts would run against that copy, without the tests that need the
// machine, and be recorded as passed here.
export const liveCopyRefusal = (environment) => (environment.KONZILO_LIVE_COPY
  ? `the environment names a live copy, KONZILO_LIVE_COPY=${environment.KONZILO_LIVE_COPY}, so the acceptance files would run there and not on this machine, and what needs the machine would be left out: unset it first`
  : null);

// What a gate does with the live run, `owed` as owedBy() gives it, in `environment`, on a release's
// commit or not, `red` where something in the gate failed already: { run, owed, said }, whether it
// starts it, whether it leaves it owed, and what it says.
export function liveRunFor({ owed, environment, release = false, red = false }) {
  if (release) return { run: false, owed: false, said: 'the release\'s server test, `npm run server`, runs the live run on this commit' };
  if (!owed.owed) return { run: false, owed: false, said: `no live run is owed: ${owed.why}` };
  const left = (why) => ({ run: false, owed: true, said: `a live run is owed, since ${owed.why}, and ${why}` });
  if (!environment.KONZILO_TEST_SERVERS || !environment.KONZILO_TEST_DNS) return left(`the environment names no servers to run it on (server/lib/lab.js): run it by \`${LIVE_RUN}\` where it does`);
  if (red) return left(`this gate is red already, so it starts none: the next one does, or \`${LIVE_RUN}\``);
  return { run: true, owed: false, said: `the live run, since ${owed.why}` };
}

// What a server test with the focus `focus`, or none, null, tells the gate record of the live run:
// `input` what its checkout held as it began and `now` as it ended, each as inputOf() gives it
// (server/lib/candidate.js), `passed` whether the whole of it passed, and `live` whether its live
// part did, null where it never came to it. Null where it ran none, or ran files that are not those
// of the commit it began on.
export function ranLive({ focus, input, now, passed, live }) {
  if (!input.clean || !isDeepStrictEqual(input, now)) return null;
  if (focus === 'live') return { kind: 'live', commit: input.commit, passed };
  return focus === null && live !== null ? { kind: 'live', commit: input.commit, passed: live } : null;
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
    const named = run === 'live' ? 'live run' : 'exit test';
    const latest = runs.findLast(({ kind, commit }) => kind === run && holds(commit, head));
    // One that failed on what `main` held already is this change's to run again only where the
    // change owes the run by itself.
    if (latest && !latest.passed && (since[run].owed || !holds(latest.commit, left))) return [run, { owed: true, why: `the latest ${named} failed, on ${latest.commit.slice(0, 8)}` }];
    if (since[run].owed && latest?.passed && changed(latest.commit)?.[run].owed === false) return [run, { owed: false, why: `the ${named} passed on ${latest.commit.slice(0, 8)}, and nothing it is owed for changed since` }];
    return [run, since[run]];
  }));
}
