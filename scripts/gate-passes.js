// What a gate runs and what it keeps, from the record of the gates before it (ADR 0102), with no
// reading of its own: every function here takes what the record and the machine say, and gives
// back what follows from them, so that a history made up for a test decides as a real one does.
//
// A file's pass is kept while nothing it runs on has changed: its own text, with the acceptance
// files it imports; what its run reached of the tree (scripts/gate-reach.js, ADR 0103), or, where
// its reach was not recorded, the rest of the tree, the other acceptance files apart; the versions
// a site's install resolved; the images' distribution packages, and, where its reach was not
// recorded, the images' digests; Node's, Docker's and the browsers' versions; and the system. It
// is kept for as long as these are unchanged, with no limit of time, and where any of them cannot
// be told, or an earlier entry names a part that no gate reads any more, the file runs. A red ends
// a pass. A change to comments or layout alone changes nothing a file runs on (scripts/gate-effect.js):
// where nothing else changed in the tree, a file whose reach was not recorded is held to the
// images' packages too, and not to their digests, which a comment in a file they hold changes.
//
// A file is in one of three states: passed, whose pass may be kept; passed with an open red, which
// runs at every gate until the red is explained and closed, and keeps no pass; and the red came
// again, which holds every gate red until the red is explained and fixed.

import { BUDGETS_FILE, FILE_PHASES, budgetFrom, budgetOf, isOver, timeOf } from './gate-budgets.js';
import { ACCEPTANCE_FILE } from './gate-identity.js';
import { reachedBy } from './gate-reach.js';
import { SERVER_PHASES } from './live-run.js';

// What a pass is kept on, each a part of what the gate reads of a file and of the machine, in the
// order a summary names them. `own` is the file's; the rest are the gate's, the same for every file.
export const PARTS = [
  ['own', 'the file itself'],
  ['shared', 'the tree beside the acceptance files'],
  ['resolved', 'the versions a site resolves'],
  ['images', "the images' digests"],
  ['packages', "the images' distribution packages"],
  ['node', 'Node'],
  ['docker', 'Docker'],
  ['browsers', 'the browsers'],
  ['system', 'the system'],
];

const named = Object.fromEntries(PARTS);
const nameOf = (part) => named[part] ?? `${part}, which no gate reads any more`;

// The parts a recorded reach stands in for: the tree, which it measures path by path, and the
// images' digests, which change with every file of the tree an image holds, where their packages
// stay as the gate reads them.
const BESIDE_REACH = new Set(['shared', 'images']);

// What differs between the parts a pass was earned on and those of now: { changed, unknown }, each a
// list of part names. A part that either side could not tell is unknown, never the same, and so is
// one that an earlier entry was earned on and no gate reads any more.
export function changesOf(earned, now, { leave = new Set() } = {}) {
  const changed = [];
  const unknown = [];
  for (const [part] of PARTS) {
    if (leave.has(part)) continue;
    const before = earned?.[part] ?? null;
    const after = now?.[part] ?? null;
    if (before === null || after === null) unknown.push(part);
    else if (before !== after) changed.push(part);
  }
  for (const part of Object.keys(earned ?? {})) if (!(part in named)) unknown.push(part);
  return { changed, unknown };
}

// The parts of `file` in a gate's reading, `identity` the gate's and `own` each file's.
export const partsOf = (identity, own, file) => ({ ...identity, own: own?.[file] ?? null });

// The record's events folded into what they say, in the order they were written:
//
//   gates   each gate by its name: when, on which commit, in which mode, what it read and chose,
//           its phases, each file's result and how long it took, with the budget it was held to,
//           each of its runs and what its latest run reached, and its outcome, null while it has none
//   files   each file's pass that may be kept, { gate, at, commit, parts, ms, tests, reach }, `reach`
//           the hash of what the run it was kept from reached, or null where it was not recorded;
//           its red, { gate, at, commit, again, settled, repeat }, or null, `repeat` where runs
//           alone opened it, `gate` then their report's name; and its last result
//   looks   what was found of each red, by gate and file
//   checks  the runs of the gate's checks alone, repeats the runs of a file alone, settlements, and
//           onServer the live runs and the exit tests, a gate's or by hand (scripts/live-run.js)
export function historyOf(events) {
  const gates = new Map();
  const files = {};
  const looks = {};
  const checks = [];
  const repeats = [];
  const settlements = [];
  const onServer = [];
  const fileOf = (file) => (files[file] ??= { pass: null, red: null, last: null });
  for (const event of events) {
    if (event.kind === 'gate') {
      gates.set(event.gate, { id: event.gate, at: event.at, commit: event.commit, mode: event.mode ?? 'gate', linux: event.linux ?? null, identity: event.identity ?? {}, own: event.own ?? {}, selected: event.selected ?? null, phases: [], files: {}, outcome: null, ended: null });
      continue;
    }
    const one = gates.get(event.gate);
    if (event.kind === 'select' && one) {
      // What the gate read and chose, once it has read it.
      one.identity = event.identity ?? {};
      one.own = event.own ?? {};
      one.selected = event.selected ?? null;
    } else if (event.kind === 'phase' && one) one.phases.push({ name: event.name, ms: event.ms, ok: event.ok });
    else if (event.kind === 'end' && one) {
      one.outcome = event.outcome;
      one.ended = event.at;
    } else if (event.kind === 'file' && one) {
      // Each run of the file in the gate, a second run where its first took longer than its budget
      // (ADR 0106); the reach is the latest run's, which a pass is kept from, and reading the
      // records of both runs counts.
      const earlier = one.files[event.file];
      const runs = [...(earlier?.runs ?? []), ...(event.result === 'kept' ? [] : [{ result: event.result, ms: event.ms ?? null, second: Boolean(event.second) }])];
      const reachMs = earlier?.reachMs == null ? event.reachMs ?? null : earlier.reachMs + (event.reachMs ?? 0);
      one.files[event.file] = { result: event.result, ms: event.ms ?? null, at: event.at, from: event.from ?? null, tests: event.tests ?? null, budget: event.budget, runs, reach: event.reach ?? null, unmeasured: event.unmeasured ?? null, unrecorded: event.unrecorded ?? null, reachMs };
      const state = fileOf(event.file);
      if (event.result !== 'kept') state.last = { gate: one.id, result: event.result, ms: event.ms ?? null, at: event.at, over: isOver(event) };
      if (event.result === 'passed') {
        // A file with an open red keeps no pass, nor one whose run took longer than its budget.
        state.pass = state.red || isOver(event) ? null : { gate: one.id, at: event.at, commit: one.commit, parts: partsOf(one.identity, one.own, event.file), ms: event.ms ?? null, tests: event.tests ?? null, reach: event.reach ?? null, unmeasured: event.unmeasured ?? null };
      } else if (event.result === 'red') {
        state.pass = null;
        if (state.red) state.red.again = true;
        else state.red = { gate: one.id, at: event.at, commit: one.commit, again: false, settled: false };
      }
    } else if (event.kind === 'look') {
      ((looks[event.gate] ??= {})[event.file] = { cause: event.cause, issue: event.issue ?? null, note: event.note ?? null, at: event.at });
    } else if (event.kind === 'close') {
      const state = fileOf(event.file);
      state.red = null;
      state.pass = null;
    } else if (event.kind === 'checks') checks.push(event);
    else if (event.kind === 'live' || event.kind === 'exit') onServer.push(event);
    else if (event.kind === 'repeat') {
      repeats.push(event);
      // A red in the runs alone ends the file's pass: with an open red, it is that red come again,
      // and with none, it opens one, the runs its evidence, by the name of their report.
      if (event.reds > 0) {
        const state = fileOf(event.file);
        state.pass = null;
        if (state.red) state.red.again = true;
        else state.red = { gate: event.report?.split('/').filter(Boolean).at(-1) ?? null, at: event.at, commit: event.commit ?? null, again: false, settled: false, repeat: true };
      }
    } else if (event.kind === 'settled') {
      settlements.push(event);
      for (const file of event.files ?? []) if (files[file]?.red) files[file].red.settled = true;
    }
  }
  return { gates, files, looks, checks, repeats, settlements, onServer };
}

// The paths of `changes` where comments or layout alone changed, and, where the file's `reach` is
// given, only those its run reached, or no measure does.
const effectless = (changes, reach = null) => {
  const words = changes.filter(({ effect }) => effect === false);
  if (!reach) return words.map(({ path }) => path);
  const { always, reached } = reachedBy(reach, words.map((one) => ({ ...one, effect: true })));
  return [...always, ...reached];
};

// What a file's pass need not be held to, by what changed `since` it: its own text, of the
// acceptance files `texts`, where comments alone changed in them; and, for a file with no reach, the
// rest of the tree where comments alone changed in it, the images then held to their packages, since
// a comment in a file an image holds changes its digest.
function partsUntouched({ since, texts, reach }) {
  if (!since) return new Set();
  const alone = (changes) => changes.length > 0 && changes.every(({ effect }) => effect === false);
  const leave = new Set();
  if (alone(since.filter(({ path }) => texts.includes(path)))) leave.add('own');
  if (!reach && alone(since.filter(({ path }) => !ACCEPTANCE_FILE.test(path) && path !== BUDGETS_FILE))) for (const part of BESIDE_REACH) leave.add(part);
  return leave;
}

// Which of `files` a gate runs and which passes it keeps, as [{ file, run, why, from }], `from` the
// pass kept, { gate, at, commit, ms, tests }. `current` is what the gate reads now, { parts, own,
// texts }, `texts` the acceptance files each one's own text is of, itself alone where not given;
// `mode` is 'gate', 'release' or 'whole', of which a whole gate keeps no pass; `line` is the word
// of the gates on this line of commits (lineOf), where null, no gate on it having run to its end,
// runs the gate whole. A red gate on the line holds back no pass of a file that passed in it
// (Thomas, 2026-12-20). `changes` gives, for each commit a pass was earned on, what changed from it
// to the commit gated, [{ status, path, version, gate, effect }], or null where that cannot be told;
// `reaches` each such reach by its hash, or null where it cannot be read.
export function selectFiles({ files, history, current, mode = 'gate', line = null, changes = {}, reaches = {} }) {
  const whole = mode === 'whole' ? 'the whole gate was asked for' : line === null ? 'no gate before it on this line ran to its end' : null;
  const listed = (paths) => `${paths.slice(0, 3).join(', ')}${paths.length > 3 ? ` and ${paths.length - 3} more` : ''}`;
  return [...files].sort().map((file) => {
    const state = history.files[file] ?? { pass: null, red: null };
    if (whole) return { file, run: true, why: whole };
    if (state.red?.again) return { file, run: true, why: 'its red came again' };
    if (state.red) return { file, run: true, why: 'it has an open red' };
    if (!state.pass) return { file, run: true, why: state.last?.over ? 'its last run was over its time budget' : state.last ? `its last run was ${state.last.result}` : 'it has no pass' };
    const { gate, at, commit, ms, tests, reach } = state.pass;
    const from = { gate, at, commit, ms, tests };
    const since = changes[commit] ?? null;
    const texts = current.texts?.[file] ?? [file];
    // With a recorded reach, the tree is compared path by path, and the images by their packages.
    const untouched = partsUntouched({ since, texts, reach });
    const { changed, unknown } = changesOf(state.pass.parts, partsOf(current.parts, current.own, file), { leave: new Set([...(reach ? BESIDE_REACH : []), ...untouched]) });
    if (changed.length > 0) return { file, run: true, why: `changed: ${changed.map((part) => named[part]).join(', ')}${reach || !changed.includes('shared') ? '' : ', and its reach was not recorded'}` };
    if (unknown.length > 0) return { file, run: true, why: `cannot tell: ${unknown.map(nameOf).join(', ')}` };
    // What of the change is in comments or layout alone, which the pass is kept across.
    const but = (paths) => (paths.length === 0 ? '' : ` but comments or layout, in ${listed([...new Set(paths)])}`);
    const own = untouched.has('own') ? effectless(since.filter(({ path }) => texts.includes(path))) : [];
    if (!reach) return { file, run: false, why: `nothing it runs on has changed${but([...own, ...(untouched.has('shared') ? effectless(since.filter(({ path }) => !ACCEPTANCE_FILE.test(path))) : [])])}`, from };
    const recorded = reaches[reach] ?? null;
    if (!recorded) return { file, run: true, why: 'its reach cannot be read' };
    if (!since) return { file, run: true, why: `what changed since ${commit.slice(0, 8)}, which it passed on, cannot be told` };
    const { always, reached } = reachedBy(recorded, since);
    if (always.length > 0) return { file, run: true, why: `changed: ${listed(always)}, which no measure reaches` };
    if (reached.length > 0) return { file, run: true, why: `reached: ${listed(reached)}` };
    return { file, run: false, why: since.length === 0 ? 'nothing it runs on has changed' : `nothing it reached has changed${but([...own, ...effectless(since, recorded)])}`, from };
  });
}

// The files that changed since the passes of `files` and run nothing, each kind sorted: `comments`,
// where comments or layout alone changed, and `prose`, Markdown that no file's run read. A file
// whose reach was not recorded, or cannot be read, runs for a change to prose too.
export function ranNothing({ files, history, changes = {}, reaches = {} }) {
  const comments = new Set();
  const prose = new Set();
  const read = new Set();
  for (const file of files) {
    const pass = history.files[file]?.pass;
    const since = (pass && changes[pass.commit]) || [];
    const markdown = since.filter(({ path, effect }) => effect !== false && path.endsWith('.md'));
    for (const path of effectless(since)) comments.add(path);
    for (const { path } of markdown) prose.add(path);
    const reach = reaches[pass?.reach] ?? null;
    for (const path of reach ? reachedBy(reach, markdown).reached : markdown.map(({ path }) => path)) read.add(path);
  }
  return { comments: SORTED(comments), prose: SORTED(prose).filter((path) => !read.has(path)) };
}

// The causes of a red that is fixed in the repository, whose fix a gate then runs.
const FIXED = new Set(['test', 'product']);

// Whether `later`, a green gate after the red gate `one`, clears it, by `contains(earlier, later)`:
// it ran each check that failed in `one` and passed it, on a commit that holds `one`'s; and where
// `one` has red files, or files over their time budget in both runs, it is on a later commit, which
// holds the fix, and each of them was looked into as its test's, a budget raised or a test made
// faster among it, or the product's (ADR 0106). A red not looked into, found in the machine or
// unexplained is cleared only by its gate's settlement, after its ten runs alone: passing once
// again says nothing of a red that comes and goes, nor of two overruns in a row. A live run or an exit
// test that failed in it is cleared by a run on a server and no other file of a gate, so the latest of
// each since `one` began, whoever ran it, on a commit of the line, by `onLine`, that holds `one`'s,
// decides that.
function clears(history, one, later, { onLine, contains }) {
  if (!contains(one.commit, later.commit)) return false;
  const failedChecks = one.phases.filter(({ ok }) => !ok).map(({ name }) => name);
  const latest = (run) => history.onServer.findLast(({ kind, at, commit }) => kind === run && at > one.at && onLine(commit) && contains(one.commit, commit));
  const passedSince = (name) => (SERVER_PHASES[name]?.every(latest) ? SERVER_PHASES[name].every((run) => latest(run).passed) : later.phases.some((phase) => phase.name === name && phase.ok));
  if (!failedChecks.every(passedSince)) return false;
  const { failed: reds, overBudget } = outcomeOf(history, one.id);
  const files = [...new Set([...reds, ...overBudget])];
  if (files.length === 0) return true;
  const looks = history.looks[one.id] ?? {};
  return later.commit !== one.commit && files.every((file) => FIXED.has(looks[file]?.cause));
}

// Whether a pass may be kept on this line of commits, by the gates on it that ran to their end:
// 'red' where a red one, not settled in part, has no green gate after it on a commit that holds
// its commit; else 'settled' where the latest green word on the line is a settlement in part,
// 'passed' where it is a green gate, and null where no gate on the line ran to its end. Only null
// runs a gate whole: a red gate holds back no pass of a file that passed in it (ADR 0103), and its
// state tells whether the line may merge. `onLine(commit)` says whether a gate's commit is the commit gated or one before it, and
// `contains(earlier, later)` whether the commit `later` holds the commit `earlier`.
export function lineOf(history, { onLine, contains }) {
  const settled = new Set(history.settlements.map(({ gate }) => gate));
  const ended = [...history.gates.values()].filter((one) => (one.outcome === 'passed' || one.outcome === 'red') && onLine(one.commit));
  const green = (one) => one.outcome === 'passed' || settled.has(one.id);
  for (const [at, one] of ended.entries()) {
    if (green(one)) continue;
    if (!ended.slice(at + 1).some((later) => green(later) && clears(history, one, later, { onLine, contains }))) return 'red';
  }
  const latest = ended.filter(green).at(-1);
  return latest ? (latest.outcome === 'red' ? 'settled' : 'passed') : null;
}

const SORTED = (list) => [...list].sort();

// What the gate `id` of `history` came to, the gate's own events among it: { outcome, whole, ran,
// kept, failed, lost, unrun, open, again, overBudget, overOnce, checksFailed }. `interrupted` says
// that it was stopped. It is incomplete where it was stopped, lost a file to the machine, or left
// a file unrun with no red to stop it; red where a check failed, a file went red, a red came
// again, or a file was over its time budget in both its runs; else passed, and passed with open
// reds where `open` names any.
export function outcomeOf(history, id, { interrupted = false } = {}) {
  const one = history.gates.get(id);
  const list = one.selected ? one.selected.map(({ file }) => file) : Object.keys(one.own);
  const toRun = new Set(one.selected ? one.selected.filter(({ run }) => run).map(({ file }) => file) : list);
  const result = (file) => one.files[file]?.result ?? null;
  const ran = list.filter((file) => ['passed', 'red'].includes(result(file)));
  const kept = list.filter((file) => result(file) === 'kept');
  const failed = list.filter((file) => result(file) === 'red');
  const lost = list.filter((file) => ['lost', 'interrupted'].includes(result(file)));
  const unrun = list.filter((file) => toRun.has(file) && result(file) === null || lost.includes(file));
  const again = list.filter((file) => history.files[file]?.red?.again);
  const open = list.filter((file) => history.files[file]?.red && !history.files[file].red.again);
  const checksFailed = one.phases.filter(({ ok }) => !ok).map(({ name }) => name);
  // A file over its time budget in its run again fails the gate; over it once, it is reported.
  const timed = (states) => list.filter((file) => states.includes(timeOf(one.files[file]).state));
  const overBudget = timed(['over']);
  const overOnce = timed(['over once', 'over, unconfirmed']);
  let outcome = 'passed';
  if (interrupted || lost.length > 0) outcome = 'incomplete';
  else if (checksFailed.length > 0 || failed.length > 0 || again.length > 0 || overBudget.length > 0) outcome = 'red';
  else if (unrun.length > 0) outcome = 'incomplete';
  return { outcome, whole: kept.length === 0, ran: SORTED(ran), kept: SORTED(kept), failed: SORTED(failed), lost: SORTED(lost), unrun: SORTED(unrun), open: SORTED(open), again: SORTED(again), overBudget: SORTED(overBudget), overOnce: SORTED(overOnce), checksFailed };
}

// Whether runs alone, `one`, ran on what the gate whose red they settle read, `identity`: in its
// browsers, on its Node, and the same in every other part they name, as an earlier entry may name
// one. Each part is a text or null, in the one form the gate reads it in (scripts/gate-identity.js).
const ranOn = (one, identity) => one.browsers === identity.browsers && Object.keys(identity).every((part) => !(part in one) || one[part] === identity[part]);

// The ten runs in a row, alone, from a fresh clone, of a file whose red is unexplained.
export const TIMES = 10;

// What changes nothing a gate's acceptance files run on: prose under docs/ and in Markdown at the
// root, and the vulnerabilities a release's scan accepts, which only that scan and the unit tests
// read.
const PROSE = (path) => /^docs\/.+\.md$/.test(path) || /^[^/]+\.md$/.test(path) || path === 'compose/accepted-vulnerabilities.json';
const CAUSES = ['test', 'machine', 'unexplained', 'product'];
export { CAUSES };

// Whether the red gate `id` of `history` is settled on `commit`, the commit that merges, so that it
// passes with its reds filed open (Thomas, 2026-12-20; waves.md, *The rules of a run*):
// { settled, files, conditions: [{ rule, met, says }] }, `files` the red files. A red whose cause
// was found in its test or the product is fixed instead, and the next gate runs it with what the
// fix reaches; one that came again holds every gate red. `changedSince(commit)` gives what
// changed from a gate's commit to `commit`, [{ path, effect }], or null where that cannot be told.
export function settlementOf({ history, gate: id, commit, changedSince, contains = null }) {
  const later = history.gates.get(id);
  const conditions = [];
  const say = (rule, met, says) => conditions.push({ rule, met, says });
  if (!later) {
    say(1, false, `no gate ${id} in the record`);
    return { settled: false, files: [], gates: [], conditions };
  }
  const reds = outcomeOf(history, id).failed;
  const looks = history.looks[id] ?? {};
  // The latest green gate after it on a later commit that holds it and that the commit merging
  // holds: it ran the fix of each red found in its test or the product, and what else changed.
  const settled = new Set(history.settlements.map(({ gate }) => gate));
  const fix = contains ? [...history.gates.values()].filter((one) => one.at > later.at && one.commit !== later.commit && (one.outcome === 'passed' || settled.has(one.id)) && contains(later.commit, one.commit) && contains(one.commit, commit)).at(-1) ?? null : null;
  const since = fix ?? later;
  const sinceLater = changedSince(since.commit);

  // 1. The gate ran to its end, red in the acceptance suite alone.
  const failedChecks = later.phases.filter(({ ok }) => !ok).map(({ name }) => name);
  if (later.outcome !== 'red') say(1, false, `${id} ${later.outcome === null ? 'has not ended' : `ended ${later.outcome}`}, not red after running to its end`);
  else if (reds.length === 0) say(1, false, `${id} has no red file`);
  else if (failedChecks.length > 0) say(1, false, `${id} failed outside the acceptance suite: ${failedChecks.join(', ')}, which is fixed and gated again`);
  else say(1, true, `${id} on ${later.commit} ran to its end, red in ${reds.length === 1 ? 'one file' : `${reds.length} files`} of the acceptance suite alone`);

  // 2. Each red looked into, its cause the machine's or looked for and not found, and none come
  // again: a red in its test or the product is fixed, and passed in a green gate on the fix.
  const unlooked = reds.filter((file) => !looks[file]);
  const fixed = reds.filter((file) => FIXED.has(looks[file]?.cause));
  const again = reds.filter((file) => history.files[file]?.red?.again);
  if (reds.length === 0) say(2, false, 'no red to look into');
  else if (unlooked.length > 0 || (fixed.length > 0 && !fix) || again.length > 0) {
    say(2, false, [
      unlooked.length > 0 ? `not looked into: ${unlooked.join(', ')}` : null,
      fixed.length > 0 && !fix ? `found in its test or the product, and its fix passed in no green gate on a later commit: ${fixed.map((file) => `${file} (${looks[file].cause})`).join(', ')}` : null,
      again.length > 0 ? `the red came again: ${again.join(', ')}` : null,
    ].filter(Boolean).join('; '));
  } else say(2, true, reds.map((file) => `${file}: ${FIXED.has(looks[file].cause) ? `in ${looks[file].cause === 'test' ? 'its test' : 'the product'}, fixed, and passed in ${fix.id} on ${fix.commit}` : looks[file].cause === 'unexplained' ? 'its first red, its cause looked for and not found' : 'in the machine'}`).join('; '));
  const open = reds.filter((file) => !FIXED.has(looks[file]?.cause));

  // 3. Nothing but red files, prose, comments or layout, and the accepted vulnerabilities changed
  // since the gate: any other change is gated, which runs what it reaches.
  if (sinceLater === null) say(3, false, `what changed from ${since.commit} to ${commit} cannot be told`);
  else {
    const words = effectless(sinceLater).filter((path) => !reds.includes(path));
    const paths = sinceLater.map(({ path }) => path).filter((path) => !words.includes(path));
    const other = paths.filter((path) => !reds.includes(path) && !PROSE(path));
    const said = [...paths, ...(words.length > 0 ? [`comments or layout alone in ${words.join(', ')}`] : [])];
    say(3, other.length === 0, other.length === 0 ? `since ${since.commit}: ${said.length === 0 ? 'nothing' : said.join(', ')}` : `changed since ${since.commit}, which a gate runs what it reaches of: ${other.join(', ')}`);
  }

  // 4. The checks on this machine, and in Linux where the gate ran them (ADR 0010), beside the
  // workflow green that every merge needs, and ten clean runs in a row alone of each red file from
  // a fresh clone, in the browsers it went red in, with the reach recorded as the gate records it,
  // on the commit that merges: of the whole file, not of the tests a name picks out of it.
  const gates = [...history.gates.values()];
  const checked = history.checks.some((one) => one.commit === commit && one.passed) || gates.some((one) => one.commit === commit && ['install', 'mac'].every((name) => one.phases.some((phase) => phase.name === name && phase.ok)) && !one.phases.some((phase) => phase.name === 'linux' && !phase.ok));
  const runs = open.map((file) => {
    const done = history.repeats.filter((one) => one.file === file && one.commit === commit);
    const good = done.find((one) => !one.pattern && one.times >= TIMES && one.passed === one.times && one.reds === 0 && one.clean && one.reach !== false && ranOn(one, later.identity));
    if (good) return { file, ok: true, says: `${file}: ${good.passed} of ${good.times} alone, clean` };
    const last = done.at(-1);
    return { file, ok: false, says: `${file}: ${last ? `${last.passed} of ${last.times} passed${last.pattern ? `, of the tests named by ${last.pattern} alone` : ''}${last.clean ? '' : ', leaving something behind'}${last.reach === false ? ', without the reach recorded' : ''}${ranOn(last, later.identity) ? '' : ', in other browsers or on another Node than its red, or on something else the gate read otherwise'}` : 'not run alone'} on ${commit}, where ${TIMES} in a row, clean, are asked` };
  });
  // Whether the Linux part ran here, in a run of the checks on that commit, or is the workflow's.
  const inLinux = [...history.checks.filter((one) => one.commit === commit && one.passed), ...gates.filter((one) => one.commit === commit)].some((one) => one.phases?.some((phase) => phase.name === 'linux' && phase.ok));
  const four = [checked ? `the checks passed on ${commit}, ${inLinux ? 'in Linux here too' : `not in Linux here: that part rests on the workflow \`Linux\` green on ${commit}`}` : `the checks on this machine have not passed on ${commit}`, ...runs.map(({ says }) => says)];
  say(4, checked && runs.every(({ ok }) => ok), four.join('; '));

  // 5. Each unexplained red filed open, with its evidence, in an issue.
  const unfiled = reds.filter((file) => looks[file]?.cause === 'unexplained' && !looks[file].issue);
  say(5, unfiled.length === 0, unfiled.length === 0 ? reds.filter((file) => looks[file]?.issue).map((file) => `${file}: ${looks[file].issue}`).join('; ') || 'no red left unexplained' : `unexplained and filed in no issue: ${unfiled.join(', ')}`);

  conditions.sort((a, b) => a.rule - b.rule);
  return { settled: conditions.every(({ met }) => met), files: open, gates: fix ? [later.id, fix.id] : [later.id], conditions };
}

// A length of time as a person reads it: 12 s, 4 min 12 s, 2 h 41 min.
export function took(ms) {
  if (typeof ms !== 'number') return '?';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return seconds % 60 === 0 ? `${minutes} min` : `${minutes} min ${seconds % 60} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const short = (commit) => (commit ?? '?').slice(0, 8);
const when = (at) => (at ? `${at.slice(0, 10)} ${at.slice(11, 16)} UTC` : '?');
const bare = (file) => file.replace(/^acceptance\//, '').replace(/\.test\.[cm]?js$/, '');
const listed = (name, files, said = bare) => `  ${name} ${files.length}${files.length > 0 ? `: ${files.map(said).join(', ')}` : ''}`;
const and = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

// A file's first run in a gate, its entry in the history, which a run again for its budget follows.
const firstOf = (entry) => entry?.runs?.find((run) => !run.second) ?? (entry ? { result: entry.result, ms: entry.ms } : null);

// What a file's runs in a gate say of its time against its budget (ADR 0106), as a summary says it.
const budgetSaid = (entry) => {
  const { state, budget, first, second } = timeOf(entry);
  const again = entry?.runs?.find((run) => run.second);
  if (state === 'within') return `, within its ${took(budget)}`;
  if (state === 'over, unconfirmed') return `, over its ${took(budget)}, and not run once more`;
  if (state === 'over once') return `, over its ${took(budget)}, and within it in ${took(second)} when run once more`;
  if (state === 'over') return `, over its ${took(budget)}, and over it again in ${took(second)} when run once more: over its budget`;
  if (state === 'unbudgeted') return `, with no time budget, for which the rule gives ${took(budgetFrom([first]) * 1000)} from this run`;
  return again ? `, and ${again.result} in ${took(again.ms)} when run once more` : '';
};

// The summary of the gate `id` of `history`, as lines: its outcome, commit, what ran and what was
// kept, and its time, `ms`, in all; each phase's time; each file as ran, with its time against its
// budget and the times it took in the three gates before that ran it, or kept from a gate, with
// when; a whole gate's time by these, against the target of two hours, and the budgets', of
// `budgets` (scripts/gate-budgets.js); and the files executed, kept, failed, over their budget,
// over it once, open and unrun, each kind apart.
export function summaryOf({ history, id, outcome, ms, budgets = null }) {
  const one = history.gates.get(id);
  const gates = [...history.gates.values()];
  const earlier = gates.slice(0, gates.indexOf(one)).reverse();
  // A file's time in each gate before that ran it, the latest first.
  const before = (file) => earlier.filter((gate) => ['passed', 'red'].includes(gate.files[file]?.result)).map((gate) => firstOf(gate.files[file]).ms);
  const trend = (file) => {
    const times = before(file).slice(0, 3).map(took);
    return times.length === 0 ? '' : times.length === 1 ? ` (${times[0]} before)` : ` (${and(times)} in the ${times.length} gates before, the latest first)`;
  };
  const list = one.selected ? one.selected.map(({ file }) => file) : Object.keys(one.own);
  const ran = `${outcome.ran.length} ${outcome.ran.length === 1 ? 'file' : 'files'} ran`;
  const counts = one.mode === 'short' ? ran : outcome.whole ? 'whole' : `${ran} and ${outcome.kept.length} kept`;
  const lines = [`gate: ${outcome.outcome} on ${short(one.commit)}, ${counts}, in ${took(ms)}`];
  // Each phase's time, beside its time in the gate before that ran it.
  const phaseBefore = (name) => earlier.flatMap((gate) => gate.phases.filter((phase) => phase.name === name))[0]?.ms;
  if (one.phases.length > 0) lines.push(`  phases: ${one.phases.map(({ name, ms: spent, ok }) => `${name} ${took(spent)}${ok ? '' : ' (failed)'}${phaseBefore(name) === undefined ? '' : ` (${took(phaseBefore(name))} before)`}`).join(', ')}`);
  if (outcome.ran.length === 0 && outcome.kept.length === 0 && outcome.lost.length === 0) {
    lines.push(`  no acceptance file ran: the gate ended before ${list.length === 0 ? 'them' : `its ${list.length}`}`);
    return lines;
  }
  for (const file of [...list].sort()) {
    const result = one.files[file];
    // A file unrun is in the list of those below.
    if (!result) continue;
    if (result.result === 'kept') {
      const from = result.from ?? history.files[file]?.pass;
      const budget = budgetOf(budgets, file);
      const why = one.selected?.find((chosen) => chosen.file === file)?.why;
      lines.push(`  ${file}: kept from ${from?.gate ?? '?'} on ${short(from?.commit)}, ${when(from?.at)} (${took(from?.ms)} when it ran${budget === null ? '' : `, of its ${took(budget)}`})${why ? `; ${why}` : ''}`);
    } else {
      const first = firstOf(result);
      const why = one.selected?.find((chosen) => chosen.file === file)?.why;
      lines.push(`  ${file}: ran, ${first.result} in ${took(first.ms)}${budgetSaid(result)}${trend(file)}${why ? `; ${why}` : ''}`);
    }
  }
  // The tests of the files that ran, and of those kept, as they ran.
  const sum = (files, of) => files.reduce((total, file) => {
    const tests = of(file);
    return tests && total ? { tests: total.tests + tests.tests, passed: total.passed + tests.passed } : null;
  }, { tests: 0, passed: 0 });
  const ranTests = sum(outcome.ran, (file) => one.files[file]?.tests);
  const keptTests = sum(outcome.kept, (file) => one.files[file]?.from?.tests ?? history.files[file]?.pass?.tests);
  lines.push(`  tests: ${ranTests ? `${ranTests.passed} of ${ranTests.tests} passed in the files that ran` : 'not all counted in the files that ran'}${outcome.kept.length === 0 ? '' : keptTests ? `, and ${keptTests.passed} of ${keptTests.tests} in the files kept, when they ran` : ', and not all counted in the files kept'}`);
  // A whole gate's time, nothing kept: this gate's phases but the files' own, and each file's first
  // run, or a kept file's time when it ran; a kept pass gives no sample of its own.
  const times = list.map((file) => {
    const result = one.files[file];
    if (result?.result === 'kept') return (result.from ?? history.files[file]?.pass)?.ms ?? null;
    return ['passed', 'red'].includes(result?.result) ? firstOf(result).ms ?? null : null;
  });
  const phases = one.phases.filter(({ name }) => !FILE_PHASES.includes(name)).reduce((total, { ms: spent }) => total + (spent ?? 0), 0);
  const allowed = list.map((file) => budgetOf(budgets, file));
  const allowance = budgets && allowed.every((budget) => budget !== null) ? `; the files' budgets come to ${took(allowed.reduce((total, budget) => total + budget, 0))}` : '';
  const unknown = times.filter((spent) => typeof spent !== 'number').length;
  // A short check runs the files given, with none of the checks, and tells nothing of a whole gate.
  if (one.mode !== 'short') lines.push(unknown > 0 ? `  a whole gate: not told, since ${unknown} of its files have no time in the record${allowance}` : `  a whole gate: about ${took(phases + times.reduce((total, spent) => total + spent, 0))} by this gate's phases and each file's time, a kept file's when it ran, against the target of two hours${allowance}`);
  // What recording each file's reach cost: the time its records took to read, and the files that
  // ran with it recorded against their last run without it.
  const measured = outcome.ran.filter((file) => one.files[file]?.reach || one.files[file]?.unmeasured);
  if (measured.length > 0) {
    const incomplete = measured.filter((file) => !one.files[file].reach);
    const whole = measured.filter((file) => one.files[file].reach && one.files[file].unrecorded);
    const without = (file) => firstOf(earlier.find((gate) => ['passed', 'red'].includes(gate.files[file]?.result) && !gate.files[file].reach && !gate.files[file].unmeasured)?.files[file])?.ms;
    const pairs = measured.map((file) => [firstOf(one.files[file]).ms, without(file)]).filter(([now, then]) => typeof now === 'number' && typeof then === 'number');
    const total = (values) => values.reduce((all, value) => all + value, 0);
    lines.push(`  reach: recorded for ${measured.length - incomplete.length} of the ${outcome.ran.length} files that ran${incomplete.length > 0 ? `, incomplete for ${incomplete.map(bare).join(', ')}` : ''}${whole.length > 0 ? `, with all that the core's images hold for ${whole.map(bare).join(', ')}, which ran containers that recorded nothing` : ''}; its records read in ${took(total(measured.map((file) => one.files[file].reachMs ?? 0)))}${pairs.length > 0 ? `; ${pairs.length === 1 ? 'the file' : `the ${pairs.length} files`} that ran before without it took ${took(total(pairs.map(([now]) => now)))}, against ${took(total(pairs.map(([, then]) => then)))} then` : ''}`);
  }
  lines.push(listed('executed', outcome.ran), listed('kept', outcome.kept), listed('failed', outcome.failed));
  lines.push(listed('over budget', outcome.overBudget ?? []), listed('over once', outcome.overOnce ?? []));
  lines.push(listed('open', outcome.open, (file) => `${bare(file)}, red since ${history.files[file].red.gate}`));
  lines.push(listed('unrun', outcome.unrun));
  if (outcome.overBudget?.length > 0) lines.push(`  over its budget in both runs: ${outcome.overBudget.map(bare).join(', ')}; such a file keeps no pass and runs again at the next gate, and is made faster, or its budget raised in ${BUDGETS_FILE} with the work that needs it`);
  if (outcome.again.length > 0) lines.push(`  the red came again: ${outcome.again.map(bare).join(', ')}; every gate stays red until it is explained and fixed, and closed in the record`);
  if (outcome.lost.length > 0) lines.push(`  lost to the machine or stopped: ${outcome.lost.map(bare).join(', ')}`);
  return lines;
}
