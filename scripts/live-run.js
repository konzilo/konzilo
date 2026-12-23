// When a gate owes the runs on a throwaway server (ADR 0014): the live run, the acceptance suite
// against a live copy, which `npm run server -- --focus live` makes and removes, and the exit test,
// a site taken off its server. A release's `npm run server` runs both on the release's commit; any
// other change owes them where it touches what a site on a server stands on: the Compose files, the
// suite's library, the server test or the archive's code. A gate reads that from the changes since
// `main`, a change to comments or prose alone being none, and settles each by a pass on the same
// line of commits since which nothing of that has changed.
//
// It needs no lab: where the environment names no servers, the gate says that the run is owed and
// by which command, and is no redder for it.

import { spawnSync } from 'node:child_process';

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

// What a gate does with the live run, `owed` as owedBy() gives it, in `environment`, on a release's
// commit or not: { run, said }, whether it starts it, and what it says.
export function liveRunFor({ owed, environment, release = false }) {
  if (release) return { run: false, said: 'the release\'s server test, `npm run server`, runs the live run on this commit' };
  if (!owed.owed) return { run: false, said: `no live run is owed: ${owed.why}` };
  if (!environment.KONZILO_TEST_SERVERS || !environment.KONZILO_TEST_DNS) return { run: false, said: `a live run is owed, since ${owed.why}, and the environment names no servers to run it on (server/lib/lab.js): run it by \`npm run server -- --focus live\` where it does` };
  return { run: true, said: `the live run, since ${owed.why}` };
}

// What a server test with the focus `focus`, or none, null, on what `input` says its checkout holds,
// { commit, clean }, tells the gate record of the live run, by whether it passed; or null where it
// ran none, or on changes no commit holds.
export function ranLive({ focus, input, passed }) {
  return input.clean && (focus === null || focus === 'live') ? { kind: 'live', commit: input.commit, passed } : null;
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
  const left = git(['merge-base', 'origin/main', head], cwd) ?? git(['merge-base', 'main', head], cwd);
  const since = changed(left);
  return Object.fromEntries(RUNS.map((run) => {
    if (!since) return [run, { owed: true, why: 'what it changes since main cannot be told' }];
    if (!since[run].owed) return [run, since[run]];
    const passed = runs.findLast(({ kind, commit, passed: ok }) => kind === run && ok === true && git(['merge-base', '--is-ancestor', commit, head], cwd) !== null);
    if (passed && changed(passed.commit)?.[run].owed === false) return [run, { owed: false, why: `the ${run === 'live' ? 'live run' : 'exit test'} passed on ${passed.commit.slice(0, 8)}, and nothing it is owed for changed since` }];
    return [run, since[run]];
  }));
}
