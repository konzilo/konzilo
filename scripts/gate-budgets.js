// Each acceptance file's time budget (ADR 0106), which the gate holds the file to, so that the suite
// cannot grow back unseen: acceptance/budgets.json gives each file its seconds, and a file without
// one stops the gate before any file runs, naming it. A run over its budget is reported, and the
// file runs once more, alone, after the gate's other files; over it again, it fails the gate. Its
// pass is kept only from a run within its budget, and a kept pass gives no timing sample.
//
// A budget is set from a file's recorded times: the slowest of them, half as much again and at
// least half a minute more, in whole ten seconds. It is lowered from the gate record, and raised
// by hand alone, in the change that adds the work which needs it, never to let a slow run through.
//
// `node scripts/gate-record.js budgets` says each file's budget beside its times in the record and
// the budget the rule gives from them, and with `--lower` lowers each to that.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The budgets' file, beside the suite, which nothing a file runs on includes.
export const BUDGETS_FILE = 'acceptance/budgets.json';

// The gate's phases that run the acceptance files: the files, and each file over its budget run
// again (scripts/gate.js).
export const OVERRUNS = 'overruns';
export const FILE_PHASES = ['acceptance', OVERRUNS];

// What a budget has above the slowest of the runs it is set from, since a file's time varies from
// one run to the next, a site's start by half a minute.
const MARGIN = 1.5;
const LEAST = 30_000;
const STEP = 10;

// The budget, in seconds, that the recorded runs `times` set, each in milliseconds.
export function budgetFrom(times) {
  if (times.length === 0) throw new Error('no run sets a budget');
  const slowest = Math.max(...times);
  const wanted = Math.max(slowest * MARGIN, slowest + LEAST) / 1000;
  return Math.ceil(Number((wanted / STEP).toFixed(6))) * STEP;
}

// The budgets of the clone at `root`: { setOn, seconds }, `setOn` the day they were last set and
// `seconds` each file's budget by its path, or null where the file is missing or cannot be read.
export function readBudgets(root) {
  try {
    const budgets = JSON.parse(readFileSync(join(root, BUDGETS_FILE), 'utf8'));
    return budgets && typeof budgets.seconds === 'object' && budgets.seconds !== null ? budgets : null;
  } catch {
    return null;
  }
}

// A file's budget in milliseconds, or null where it has none: a whole number of seconds above nought.
export const budgetOf = (budgets, file) => {
  const seconds = budgets?.seconds?.[file];
  return Number.isInteger(seconds) && seconds > 0 ? seconds * 1000 : null;
};

// Which of `files` have no budget in `budgets`, and which budgets name no file of `files`.
export const unbudgeted = (files, budgets) => files.filter((file) => budgetOf(budgets, file) === null);
export const orphaned = (files, budgets) => Object.keys(budgets?.seconds ?? {}).filter((file) => !files.includes(file)).sort();

// Whether the run `run`, a file event of the gate record or one of a file's runs, took longer than
// the budget it was held to.
export const isOver = (run, budget = run?.budget) => typeof budget === 'number' && typeof run?.ms === 'number' && run.ms > budget;

// What a file's runs in one gate, its entry in the record's history, say of its time against its
// budget: { state, budget, first, second }, the two runs' times, and `state` one of
//
//   within             its run took no longer than its budget
//   over, unconfirmed  its run took longer, and it has not run again
//   over once          its run took longer, and its run again did not
//   over               both took longer, which fails the gate
//   unbudgeted         it ran with no budget, as a short check may run a new file
//   unjudged           no run of it passed, or it ran before the gate held files to budgets
export function timeOf(entry) {
  const runs = entry?.runs ?? [];
  const first = runs.find((run) => !run.second) ?? null;
  const second = runs.find((run) => run.second) ?? null;
  const budget = entry?.budget;
  const said = (state) => ({ state, budget: budget ?? null, first: first?.ms ?? null, second: second?.ms ?? null });
  if (budget === undefined || first?.result !== 'passed' || (second && second.result !== 'passed')) return said('unjudged');
  if (budget === null) return said('unbudgeted');
  if (!isOver(first, budget)) return said('within');
  if (!second) return said('over, unconfirmed');
  return said(isOver(second, budget) ? 'over' : 'over once');
}

// The files of the gate `id` in `history` whose run took longer than its budget and has not run
// again, which the gate runs once more, alone, after its other files.
export function overrunsOf(history, id) {
  const one = history.gates.get(id);
  return Object.keys(one?.files ?? {}).filter((file) => timeOf(one.files[file]).state === 'over, unconfirmed').sort();
}

// `record` with each file event it is given carrying the budget of its file in `budgets`, in
// milliseconds, or null where it has none, and, where `second`, that it is the run once more of a
// file over its budget.
export const withBudgets = (record, budgets, { second = false } = {}) => ({
  append: (event) => record.append(event.kind === 'file' ? { ...event, budget: budgetOf(budgets, event.file), ...(second ? { second: true } : {}) } : event),
});

// Each of `files` beside the passed runs the gate record's `history` holds of it, from the gate
// `since` on, or all: [{ file, budget, times, proposed }], `budget` its budget in `budgets` in
// seconds, or null, `times` each passed run's time, the latest first, and `proposed` the budget
// the rule gives from them, or null where there are none.
export function proposalsOf({ files, budgets, history, since = null }) {
  const gates = [...history.gates.values()];
  const from = since === null ? 0 : gates.findIndex((one) => one.id === since);
  const counted = from === -1 ? [] : gates.slice(from).reverse();
  return [...files].sort().map((file) => {
    const times = counted.flatMap((one) => (one.files[file]?.runs ?? []).filter((run) => run.result === 'passed' && typeof run.ms === 'number').map((run) => run.ms).reverse());
    const budget = budgetOf(budgets, file);
    return { file, budget: budget === null ? null : budget / 1000, times, proposed: times.length === 0 ? null : budgetFrom(times) };
  });
}

// `budgets` with each budget lowered to the one `proposals` gives, where that is lower, and one
// added for a file that has none, where it gives one; never raised, since a budget is raised by
// hand alone. `today` is the day they are set, which changes only where a budget does.
export function lowered(budgets, proposals, today) {
  const seconds = { ...(budgets?.seconds ?? {}) };
  let changed = false;
  for (const { file, proposed } of proposals) {
    if (proposed === null) continue;
    const now = budgetOf(budgets, file);
    if (now !== null && proposed * 1000 >= now) continue;
    seconds[file] = proposed;
    changed = true;
  }
  if (!changed) return budgets;
  return { ...budgets, setOn: today, seconds: Object.fromEntries(Object.entries(seconds).sort(([one], [other]) => one.localeCompare(other))) };
}
