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
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readBudgets } from './gate-budgets.js';
import { treeOf } from './gate-identity.js';
import { LOCAL, PILOT, planOf, WORKERS } from './hosted-plan.js';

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
    inputs: { scope, own: tree.own, shared: tree.shared, playwright: playwrightOf(clone), node: pinned(clone, 'NODE_RELEASE') },
  });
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
  } else fail(`no command ${command ?? ''}: plan or check`);
}
