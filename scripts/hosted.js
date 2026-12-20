#!/usr/bin/env node
// The hosted trial's controller (ADR 0109): the plan of a commit's acceptance files for GitHub's
// standard runners, which the workflow `Hosted trial` makes on the commit it runs and every group
// takes; and the check on the Mac of a run's results against that plan and the run GitHub says it
// was. No result of the trial counts toward any gate: the check writes its verdict outside any
// clone, in ~/.konzilo/hosted-trials/ unless KONZILO_HOSTED_TRIALS names another, and never in the
// gate record.
//
//   node scripts/hosted.js plan [--scope pilot|due] [--files "<file> …"] [--workers <n>] [--out <plan.json>]
//            the plan of the checkout's commit: the pilot's one file, or every file due, those
//            given or, with none given, every file the plan does not leave on the Mac, in at most
//            <n> groups, five by default; with --out, written there, and the workflow's outputs
//            printed
//   node scripts/hosted.js check <run> [--attempt <n>]
//            the verdict of the run <run> of the workflow, each attempt up to <n>, the latest by
//            default, against the plan made again from its commit

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readBudgets } from './gate-budgets.js';
import { treeOf } from './gate-identity.js';
import { recordAt, recordPath } from './gate-record.js';
import { combinedOf, LIMIT, retryOf, timingsOf, verdictOf, WORKFLOW } from './hosted-check.js';
import { hashOf, LOCAL, PILOT, planOf, WORKERS } from './hosted-plan.js';

const root = fileURLToPath(new URL('../', import.meta.url));

// The playwright-core the commit's lock pins, whose browsers every group installs.
const playwrightOf = (clone) => {
  try {
    return JSON.parse(readFileSync(join(clone, 'package-lock.json'), 'utf8')).packages['node_modules/playwright-core'].version;
  } catch {
    return null;
  }
};
const pinned = (clone, key) => spawnSync('sh', [join(clone, 'scripts/versions'), key], { encoding: 'utf8' }).stdout?.trim() || null;

// The plan of the commit checked out in `clone`, as the workflow makes it: `scope` 'pilot' or
// 'due', `files` those due, or null for every portable file, `workers` the most groups.
export function planIn(clone, { scope = 'due', files = null, workers = WORKERS } = {}) {
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: clone, encoding: 'utf8' }).stdout.trim();
  const tree = treeOf(clone);
  if (!tree) throw new Error('the acceptance files cannot be listed');
  const asked = scope === 'pilot' ? [PILOT] : files;
  const missing = (asked ?? []).filter((file) => !tree.files.includes(file));
  if (missing.length > 0) throw new Error(`no acceptance file ${missing.join(', ')} in ${commit.slice(0, 12)}`);
  const selection = asked === null ? null : tree.files.map((file) => (asked.includes(file) ? { file, run: true, why: scope === 'pilot' ? 'the pilot' : 'given as due' } : { file, run: false, why: 'not given as due', from: null }));
  return planOf({
    commit,
    files: tree.files,
    selection,
    local: scope === 'pilot' ? {} : LOCAL,
    budgets: readBudgets(clone),
    workers,
    inputs: { scope, files: asked, own: tree.own, shared: tree.shared, playwright: playwrightOf(clone), node: pinned(clone, 'NODE_RELEASE') },
  });
}

// Where the check writes each verdict: outside any clone, and never in the gate record.
export const trialsFolder = (env = process.env) => env.KONZILO_HOSTED_TRIALS || join(homedir(), '.konzilo', 'hosted-trials');

const REPOSITORY = 'konzilo/konzilo';
const api = (path) => {
  const run = spawnSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`gh api ${path}: ${(run.stderr || '').trim().split('\n')[0]}`);
  return JSON.parse(run.stdout);
};

// An artifact's one JSON file, `name` in its zip, read as data within LIMIT, or null.
const artifactJson = (artifact, name, folder) => {
  if (artifact.expired || artifact.size_in_bytes > LIMIT) return null;
  const zip = join(folder, `${artifact.id}.zip`);
  const got = spawnSync('gh', ['api', `repos/${REPOSITORY}/actions/artifacts/${artifact.id}/zip`], { maxBuffer: 4 * LIMIT });
  if (got.status !== 0) return null;
  writeFileSync(zip, got.stdout);
  const text = spawnSync('unzip', ['-p', zip, name], { maxBuffer: 2 * LIMIT });
  if (text.status !== 0 || text.stdout.length > LIMIT) return null;
  try {
    return JSON.parse(text.stdout.toString('utf8'));
  } catch {
    return null;
  }
};

// Each file's engines in its last run on the Mac that recorded them, from the gate record.
const enginesOnTheMac = () => {
  const engines = {};
  for (const event of recordAt(recordPath()).events()) if (event.kind === 'file' && event.result === 'passed' && Array.isArray(event.engines) && event.engines.length > 0) engines[event.file] = event.engines;
  return engines;
};

// The check of the run `id` of the workflow, its attempts up to `upTo`, or all: the plan made again
// from the run's commit in a clone of its own and held to the plan the run kept, each attempt's
// verdict, the attempts together, what a retry runs, and the run's times.
export function checkRun(id, { upTo = null } = {}) {
  const run = api(`repos/${REPOSITORY}/actions/runs/${id}`);
  const attempts = Math.min(upTo ?? run.run_attempt, run.run_attempt);
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-hosted-check-')));
  try {
    const artifacts = api(`repos/${REPOSITORY}/actions/runs/${id}/artifacts?per_page=100`).artifacts;
    const kept = artifacts.find(({ name }) => name === 'hosted-plan-attempt-1');
    const given = kept ? artifactJson(kept, 'plan.json', work) : null;
    // The plan made again from the run's commit, which must be the plan the run kept, whole.
    const clone = join(work, 'clone');
    spawnSync('git', ['clone', '--quiet', '--no-local', '--no-checkout', root, clone]);
    if (spawnSync('git', ['-C', clone, 'cat-file', '-e', run.head_sha]).status !== 0) spawnSync('git', ['-C', clone, 'fetch', '--quiet', 'origin', run.head_sha]);
    spawnSync('git', ['-C', clone, 'checkout', '--quiet', '--detach', run.head_sha]);
    // By the commit's own planner, as its run's controller made it.
    const made = spawnSync(process.execPath, [join(clone, 'scripts/hosted.js'), 'plan', '--scope', given?.inputs?.scope ?? 'due', '--files', (given?.inputs?.files ?? []).join(' '), '--workers', String(given?.workers ?? WORKERS), '--out', join(work, 'plan.json')], { cwd: clone, encoding: 'utf8' });
    if (made.status !== 0) throw new Error(`the commit's planner made no plan: ${(made.stderr || '').trim()}`);
    const plan = JSON.parse(readFileSync(join(work, 'plan.json'), 'utf8'));
    const problems = [];
    if (!given) problems.push('the run kept no plan');
    else if (given.hash !== plan.hash || hashOf(given) !== given.hash) problems.push(`the plan the run kept, ${String(given.hash).slice(0, 12)}, is not the plan its commit makes, ${plan.hash.slice(0, 12)}`);
    if (run.path !== WORKFLOW) problems.push(`the run is of ${run.path}`);
    const results = artifacts.filter(({ name }) => /^hosted-g\d+-attempt-\d+$/.test(name)).map((artifact) => artifactJson(artifact, 'result.json', work));
    const expected = enginesOnTheMac();
    const verdicts = [];
    let jobs = [];
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const these = api(`repos/${REPOSITORY}/actions/runs/${id}/attempts/${attempt}/jobs?per_page=100`).jobs;
      jobs = these;
      const verdict = verdictOf({ plan, run: { id: run.id, attempt, commit: run.head_sha, path: run.path }, jobs: these.map(({ name, conclusion, run_attempt: of }) => ({ name, conclusion, attempt: of })), results: results.filter(Boolean), expected });
      verdict.problems.unshift(...problems);
      if (problems.length > 0) for (const file of verdict.files) Object.assign(file, { state: 'incomplete', why: problems[0], doubt: true });
      verdict.outcome = verdict.files.some(({ state }) => state === 'failed') ? 'failed' : verdict.files.every(({ state }) => state === 'passed') ? 'passed' : 'incomplete';
      verdicts.push(verdict);
    }
    const lastResults = results.filter((one) => one?.run?.attempt === attempts);
    return { run: { id: run.id, commit: run.head_sha, branch: run.head_branch, event: run.event, attempts, conclusion: run.conclusion }, plan: { hash: plan.hash, says: plan.says, groups: plan.groups, kept: plan.kept.length, local: plan.local }, verdicts, combined: combinedOf(plan, verdicts), retry: retryOf(plan, verdicts), timings: timingsOf({ run, jobs, results: lastResults }), results: lastResults };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const here = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === here) {
  const [command, ...rest] = process.argv.slice(2);
  const option = (name) => {
    const at = rest.indexOf(`--${name}`);
    return at === -1 ? null : rest[at + 1] ?? null;
  };
  const fail = (message) => {
    console.error(`hosted: ${message}`);
    process.exit(2);
  };
  if (command === 'plan') {
    const scope = option('scope') || 'due';
    if (!['pilot', 'due'].includes(scope)) fail('--scope is pilot or due');
    const words = (option('files') ?? '').split(/\s+/).filter(Boolean);
    const workers = Number(option('workers') || WORKERS);
    if (!Number.isInteger(workers) || workers < 1 || workers > WORKERS) fail(`--workers is a whole number from 1 to ${WORKERS}`);
    let plan;
    try {
      plan = planIn(root, { scope, files: words.length > 0 ? words : null, workers });
    } catch (error) {
      fail(error.message);
    }
    const out = option('out');
    if (out) {
      writeFileSync(out, `${JSON.stringify(plan, null, 2)}\n`);
      // The workflow's outputs: its matrix, each group with its deadline, and the plan each takes.
      console.log(`count=${plan.groups.length}`);
      console.log(`matrix=${JSON.stringify({ include: plan.groups.map(({ group, deadline }) => ({ group, deadline })) })}`);
      console.log(`plan=${JSON.stringify(plan)}`);
    } else {
      console.log(`plan ${plan.hash.slice(0, 12)} of ${plan.commit.slice(0, 12)}: ${plan.says}; ${plan.kept.length} kept, ${plan.local.length} on the Mac`);
      for (const { group, files, ms } of plan.groups) console.log(`  ${group}, about ${Math.round(ms / 60_000)} min: ${files.join(', ')}`);
      for (const { file, owner, why } of plan.local) console.log(`  ${file}: ${owner}, since ${why}`);
    }
  } else if (command === 'check') {
    const id = rest[0];
    if (!/^\d+$/.test(id ?? '')) fail('check <run> [--attempt <n>]');
    const checked = checkRun(id, { upTo: option('attempt') ? Number(option('attempt')) : null });
    const { combined, retry, timings } = checked;
    const min = (ms) => (typeof ms === 'number' ? `${(ms / 60_000).toFixed(1)} min` : '?');
    console.log(`hosted trial ${checked.run.id} on ${checked.run.commit.slice(0, 12)}, ${checked.run.attempts} attempt${checked.run.attempts === 1 ? '' : 's'}: ${combined.outcome}, which counts toward no gate`);
    console.log(`  plan ${checked.plan.hash.slice(0, 12)}: ${checked.plan.says}; ${checked.plan.kept} kept, ${checked.plan.local.length} on the Mac; account ${JSON.stringify(combined.account)}`);
    for (const verdict of checked.verdicts) for (const problem of verdict.problems) console.log(`  attempt ${verdict.attempt}: ${problem}`);
    console.log(`  wall ${min(timings.wall)}, compute ${min(timings.compute)}, plan ${min(timings.plan?.ms)}, slowest ${timings.slowest?.group} ${min(timings.slowest?.ms)}`);
    for (const one of timings.groups) console.log(`  ${one.group}: queued ${min(one.queued)}, ${min(one.ms)} in all, setup ${min(one.setup)}, files ${min(one.execution)}, result kept in ${min(one.report)}, least free ${one.leastFreeKiB === null ? '?' : `${(one.leastFreeKiB / 1024 / 1024).toFixed(1)} GiB`}`);
    for (const { file, state, why, attempt } of combined.files) if (state !== 'passed') console.log(`  ${file}: ${state} in attempt ${attempt ?? '?'}, ${why}`);
    console.log(`  passed ${combined.files.filter(({ state }) => state === 'passed').length}, failed ${combined.files.filter(({ state }) => state === 'failed').length}, incomplete ${combined.files.filter(({ state }) => state === 'incomplete').length}; a retry runs ${retry.files.length}${retry.broad ? ', every planned file, since a result is in doubt' : ''}`);
    mkdirSync(trialsFolder(), { recursive: true });
    const file = join(trialsFolder(), `${checked.run.id}-${checked.run.attempts}.json`);
    writeFileSync(file, `${JSON.stringify(checked, null, 2)}\n`);
    console.log(`  the verdict: ${file}`);
    process.exit(combined.outcome === 'passed' ? 0 : 1);
  } else fail(`no command ${command ?? ''}: plan or check`);
}
