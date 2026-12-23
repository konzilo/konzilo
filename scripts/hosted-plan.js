// The hosted trial's plan (ADR 0109), with no reading of its own: of the acceptance files of one
// commit, which the gate's selection keeps, which stay on the Mac, each with its owner, and the
// rest, the portable work still due, split into groups of whole files for GitHub's standard
// runners, one group a runner, its files one after another as the gate runs them.

import { createHash } from 'node:crypto';

import { budgetOf } from './gate-budgets.js';

// At most five runners at once, the bound the trial is held to.
export const WORKERS = 5;
// The setup each runner repeats before its first file: its tools, the browsers and the images,
// which a group's work must at least match to be worth a runner of its own.
export const SETUP = 6 * 60_000;

// The pilot: one file that makes one site and drives one engine, which tries the route, the
// image build and a runner's setup before any group is spread over five.
export const PILOT = 'acceptance/deleted.test.js';

// Each acceptance file that stays on the Mac, with its owner and why, which no group takes: each
// red on a runner, twice, where the Mac's engines pass it, or over its budget there twice.
const MAC = 'the gate on the Mac';
const CONSOLE = "WebKit on Linux logs a message for the viewport's interactive-widget key, which the editor sets, and the file counts what a page logs";
const POLICY = 'on a runner its check that nothing was asked outside, refused or logged fails, in all three engines';
export const LOCAL = {
  'acceptance/compose.test.js': { owner: MAC, why: CONSOLE },
  'acceptance/field-look.test.js': { owner: MAC, why: CONSOLE },
  'acceptance/local-names.test.js': { owner: MAC, why: CONSOLE },
  'acceptance/form-refusals.test.js': { owner: MAC, why: CONSOLE },
  'acceptance/history.test.js': { owner: MAC, why: CONSOLE },
  'acceptance/preview.test.js': { owner: MAC, why: CONSOLE },
  'acceptance/preview-refused.test.js': { owner: MAC, why: CONSOLE },
  'acceptance/purge-passage.test.js': { owner: MAC, why: CONSOLE },
  'acceptance/searches.test.js': { owner: MAC, why: CONSOLE },
  'acceptance/structure-refusals.test.js': { owner: MAC, why: CONSOLE },
  'acceptance/users.test.js': { owner: MAC, why: CONSOLE },
  'acceptance/structure-markdown.test.js': { owner: MAC, why: 'in WebKit on Linux a page of Sveltia reports something, where the file holds that it reports nothing' },
  'acceptance/post-status-form.test.js': { owner: MAC, why: POLICY },
  'acceptance/publishing-sets.test.js': { owner: MAC, why: POLICY },
  'acceptance/triggers.test.js': { owner: MAC, why: POLICY },
  'acceptance/form.test.js': { owner: MAC, why: "on a runner a scroll to a field under Search times out, and its check that nothing was asked outside, refused or logged fails" },
  'acceptance/reading-fields.test.js': { owner: MAC, why: "on a runner a form moves while a post's status is read, and its check that nothing was asked outside, refused or logged fails" },
  'acceptance/field.test.js': { owner: MAC, why: "in WebKit on Linux the body field's layout is not the one it holds: its line with the title, its place at the top, its blocks told to the preview" },
  'acceptance/preview-toolbar.test.js': { owner: MAC, why: "on a runner a finger's drag of the toolbar on a phone's screen waits 30 seconds for what never comes" },
  'acceptance/sign-in.test.js': { owner: MAC, why: "on a runner its window's way to Forgejo's page fails its check, with each picture held 0 ms" },
  'acceptance/lock.test.js': { owner: MAC, why: 'it ran over its time budget in both runs on a runner, at about 1.9 times its time on the Mac' },
};

// The checks that no runner of the trial takes, each with its owner, which a merge and a release
// rest on (ADR 0010).
export const CHECKS = [
  { check: 'the unit suite on macOS, and each acceptance file the plan leaves on the Mac', owner: 'the gate on the Mac' },
  { check: 'npm ci, the audit, one copy of the Markdown reader and the unit suite in Linux on the pinned Node', owner: 'the workflow Linux' },
  { check: 'sign-in, a save and a publish in Google Chrome, Firefox and Safari as installed', owner: 'the release, on the Mac' },
  { check: "the server test: a release installed, served over HTTPS, updated, rolled back and restored, and a site's budgets on a server", owner: 'the release, on a throwaway server of the lab' },
];

// What a group's deadline allows for its runner's setup, beyond its files' budgets.
export const SETUP_ALLOWANCE = 20 * 60_000;

// A group's deadline in whole minutes: each of its files' budgets, or its weight where it has
// none, the longest once more for a run over its budget, and the setup's allowance.
const deadlineOf = (files, { budgets, weights }) => {
  const allowed = files.map((file) => budgetOf(budgets, file) ?? weights[file].ms);
  return Math.ceil((allowed.reduce((sum, ms) => sum + ms, 0) + Math.max(0, ...allowed) + SETUP_ALLOWANCE) / 60_000);
};

// How many groups `due` files of `weights` make: none for none, else as many as their work holds
// setups, at least one, and at most `workers` and the files.
export function countOf(due, weights, { workers = WORKERS, setup = SETUP } = {}) {
  if (due.length === 0) return 0;
  const work = due.reduce((sum, file) => sum + weights[file].ms, 0);
  return Math.max(1, Math.min(workers, due.length, Math.floor(work / setup)));
}

// What each file due weighs, in milliseconds: its measured time, else its time budget, which is
// half as much again as its slowest run and more, else, for a file new to both, the heaviest
// weight of the others, so that a file nothing has timed is never taken for a light one.
export function weightsOf(files, { budgets, times = {} }) {
  const weights = {};
  for (const file of files) {
    if (typeof times[file] === 'number') weights[file] = { ms: times[file], from: 'measured' };
    else if (budgetOf(budgets, file) !== null) weights[file] = { ms: budgetOf(budgets, file), from: 'budget' };
  }
  const heaviest = Math.max(0, ...Object.values(weights).map(({ ms }) => ms));
  for (const file of files) weights[file] ??= { ms: heaviest, from: 'new' };
  return weights;
}

// `files` in `count` groups, the heaviest first into the lightest group, the first such group
// where two weigh the same, each file whole, so that one runner runs it alone as the gate does.
export function groupsOf(files, weights, count) {
  const groups = Array.from({ length: count }, (_, at) => ({ group: `g${at + 1}`, files: [], ms: 0 }));
  const order = [...files].sort((one, other) => weights[other].ms - weights[one].ms || (one < other ? -1 : 1));
  for (const file of order) {
    const lightest = groups.reduce((best, group) => (group.ms < best.ms ? group : best));
    lightest.files.push(file);
    lightest.ms += weights[file].ms;
  }
  return groups;
}

const listed = (files) => files.join(', ');

// `value` as JSON, each object's keys in order, so that one plan gives one text.
const canonical = (value) => JSON.stringify(value, (key, held) => (held && typeof held === 'object' && !Array.isArray(held) ? Object.fromEntries(Object.entries(held).sort(([one], [other]) => (one < other ? -1 : 1))) : held));

// The hash a plan goes by: of all it holds but its hash.
export const hashOf = (plan) => {
  const { hash, ...rest } = plan;
  return createHash('sha256').update(canonical(rest)).digest('hex');
};

// The plan of `commit`'s acceptance files `files`, the required set: `selection` the gate's, as
// selectFiles() gives it, whose kept passes stand and whose files to run are due, or null, where
// every file is due; `local` each file that stays on the Mac, { owner, why }; `budgets` the gate's
// time budgets; `times` each file's measured time; `workers` the most runners; `setup` what each
// repeats; `inputs` what the files run on that the commit fixes, which a group's result must
// match. Gives { commit, inputs, required, kept, local, checks, groups, weights, budgets, why, due,
// workers, says, hash }: the groups, the local files and the kept passes are the required set, each file once.
export function planOf({ commit, files, selection = null, local = {}, budgets, times = {}, workers = WORKERS, setup = SETUP, inputs = {} }) {
  const required = [...files].sort();
  const known = new Set(required);
  const strangers = [...new Set([...(selection ?? []).map(({ file }) => file), ...Object.keys(local)])].filter((file) => !known.has(file)).sort();
  if (strangers.length > 0) throw new Error(`not among the acceptance files: ${listed(strangers)}`);
  const chosen = new Map((selection ?? required.map((file) => ({ file, run: true, why: 'no selection: every file runs' }))).map((one) => [one.file, one]));
  const left = required.filter((file) => !chosen.has(file));
  if (left.length > 0) throw new Error(`the selection leaves out ${listed(left)}`);
  const kept = required.filter((file) => !chosen.get(file).run).map((file) => ({ file, from: chosen.get(file).from }));
  const toRun = required.filter((file) => chosen.get(file).run);
  const stays = toRun.filter((file) => local[file]).map((file) => ({ file, owner: local[file].owner, why: local[file].why }));
  const due = toRun.filter((file) => !local[file]);
  const weights = weightsOf(due, { budgets, times });
  const groups = groupsOf(due, weights, countOf(due, weights, { workers, setup })).map((group) => ({ ...group, deadline: deadlineOf(group.files, { budgets, weights }) }));
  const why = Object.fromEntries(due.map((file) => [file, chosen.get(file).why]));
  const says = due.length === 0 ? 'no acceptance file is due, so no group runs' : `${due.length} files due in ${groups.length} groups`;
  // Each file's budget, which its runs are held to wherever they run, and not what a result says.
  const allowed = Object.fromEntries(due.map((file) => [file, budgetOf(budgets, file)]));
  const plan = { commit, inputs, required, kept, local: stays, checks: CHECKS, groups, weights, budgets: allowed, why, due: due.length, workers, says };
  return { ...plan, hash: hashOf(plan) };
}
