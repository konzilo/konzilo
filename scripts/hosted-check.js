// The hosted trial's results (ADR 0109), with no reading of its own: what a group's job writes of
// its run, and what the check on the Mac makes of every job's result against the plan it was given
// and the run GitHub says it was, so that nothing a runner writes can make a pass the plan did not
// ask for, nor hide a failure. A result is data: it is read as JSON, held to its shape and bounds,
// and never run.

import { timeOf } from './gate-budgets.js';
import { sanitisedValue } from './sanitise.js';

// What a result says it is, and the most it may hold.
export const KIND = 'konzilo-hosted-result';
export const LIMIT = 256 * 1024;

const ENGINES = ['chromium', 'firefox', 'webkit'];
const short = (text, most = 400) => (typeof text === 'string' && text.length > most ? `${text.slice(0, most)}…` : text);

// A file's state from its runs in one gate, as the gate judges it: passed, within its budget or
// within it when run once more; red; over its budget in both runs; or incomplete, lost to the
// machine, stopped or not run.
export function stateOf(entry) {
  const runs = entry?.runs ?? [];
  if (runs.length === 0) return { state: 'incomplete', why: 'it did not run' };
  if (runs.some(({ result }) => result === 'red')) return { state: 'failed', why: 'red' };
  if (runs.some(({ result }) => result !== 'passed')) return { state: 'incomplete', why: runs.find(({ result }) => result !== 'passed').result };
  const { state } = timeOf(entry);
  if (state === 'over') return { state: 'failed', why: 'over its time budget in both runs' };
  if (state === 'over, unconfirmed') return { state: 'incomplete', why: 'over its time budget, and not run once more' };
  return { state: 'passed', why: state === 'over once' ? 'over its time budget once, within it when run once more' : state === 'unbudgeted' ? 'with no time budget' : 'within its time budget' };
}

// What a failure report says in a few words (acceptance/lib/failure-report.js): its verdict, the
// test, its error's message and where it was thrown.
export const failureOf = (report) => ({
  verdict: report?.verdict ?? null,
  step: report?.failing?.step ?? null,
  test: short(report?.failing?.test ?? null, 300),
  message: short(report?.failing?.error?.message ?? null),
  at: short(report?.failing?.error?.stack?.[0]?.trim() ?? null, 200),
});

// The result a group's job writes, from its record's events and what it read: { kind, plan, group,
// run, identity, tools, phases, disk, files }, each of `files` { file, state, why, budget, runs }, a
// run's engines those its browsers were launched in, and its failures what `reports` holds of each
// of its failure reports by its path; sanitised, and its failures left out where the result would
// be over LIMIT.
export function resultOf({ plan, group, events, identity, phases, disk, run, tools = {}, reports = {} }) {
  const planned = plan.groups.find((one) => one.group === group)?.files ?? [];
  const byFile = new Map();
  for (const event of events.filter(({ kind }) => kind === 'file')) {
    const entry = byFile.get(event.file) ?? { file: event.file, budget: event.budget ?? null, runs: [] };
    entry.runs.push({
      result: event.result, ms: event.ms ?? null, second: Boolean(event.second), code: event.code ?? null, tests: event.tests ?? null,
      engines: event.engines ?? null, sites: event.sites ?? null, profiles: event.profiles ?? null, reach: event.reach ?? null,
      unmeasured: (event.unmeasured ?? []).slice(0, 3).map((line) => short(line, 200)), failures: (event.reports ?? []).slice(0, 5).map((path) => failureOf(reports[path])),
    });
    byFile.set(event.file, entry);
  }
  const files = [...new Set([...planned, ...byFile.keys()])].map((file) => {
    const entry = byFile.get(file) ?? { file, budget: null, runs: [] };
    return { ...entry, ...stateOf(entry) };
  });
  const result = sanitisedValue({ kind: KIND, version: 1, plan: plan.hash, commit: plan.commit, group, run, identity: identity ? { parts: identity.parts, own: identity.own } : null, tools, phases, disk, files });
  // Within its bound, by its failures' texts first.
  if (Buffer.byteLength(JSON.stringify(result)) > LIMIT) for (const entry of result.files) for (const one of entry.runs) one.failures = [];
  return result;
}

const took = (ms) => (typeof ms === 'number' ? `${Math.round(ms / 1000)} s` : '?');
const gib = (kib) => (typeof kib === 'number' ? `${(kib / 1024 / 1024).toFixed(1)} GiB` : '?');

// What a public log shows of a result: the group, its phases and free disk, and each file's state.
export function linesOf(result) {
  if (result?.kind !== KIND) return ['hosted-job: the result is not one of the hosted trial'];
  const lines = [`hosted-job: group ${result.group} of plan ${String(result.plan).slice(0, 12)} on ${String(result.commit).slice(0, 12)}`];
  lines.push(`  phases: ${(result.phases ?? []).map(({ name, ms, ok }) => `${name} ${took(ms)}${ok ? '' : ' (failed)'}`).join(', ')}`);
  lines.push(`  free disk: ${Object.entries(result.disk ?? {}).map(([at, kib]) => `${at} ${gib(kib)}`).join(', ')}`);
  for (const { file, state, why, runs } of result.files ?? []) lines.push(`  ${file}: ${state}, ${why}, ${runs.map(({ ms, engines }) => `${took(ms)}${engines?.length ? ` in ${engines.join(', ')}` : ''}`).join(' then ')}`);
  return lines;
}

export { ENGINES };
