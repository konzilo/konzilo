#!/usr/bin/env node
// One group of the hosted trial on a runner of GitHub's (ADR 0109), as the gate's acceptance phase
// runs its files on the Mac: the checkout's dependencies and the three engines installed, the five
// images built once in the gate's reading and shared by every site, then each of the group's files
// alone, in the machine's turn, its reach recorded, held to its time budget and run once more after
// the others where it was over it, its result in a record of the job's own, never the gate's. The
// job then writes its result, sanitised and bounded, which is all of it that leaves the runner.
//
//   node scripts/hosted-job.js --plan <plan.json> --group <g1…> --out <folder>
//                                        run the group, and write <folder>/result.json
//   node scripts/hosted-job.js --print <result.json>
//                                        what a public log may show of a result
//
// Everything the job's commands write goes to the job's own output, which the workflow keeps in
// a file on the runner; only --print's lines reach the workflow's public log. It exits 0 where
// every file passed, 1 where one did not or the job could not run them, and 2 where it was used
// wrongly.

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, statfsSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { candidateImages } from './candidate-images.js';
import { overrunsOf, readBudgets, withBudgets } from './gate-budgets.js';
import { runChild, runFiles } from './gate-files.js';
import { identityOf } from './gate-identity.js';
import { collectReach, reachEnv, reachStore } from './gate-reach.js';
import { recordAt } from './gate-record.js';
import { startSampler } from './gate-sampler.js';
import { failedIn, linesOf, resultOf } from './hosted-check.js';
import { removeByName } from './teardown.js';
import { takeTurn } from './turn.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const given = process.argv.slice(2);
const option = (name) => {
  const at = given.indexOf(`--${name}`);
  return at === -1 ? null : given[at + 1] ?? null;
};
const stop = (message, status = 2) => {
  console.error(`hosted-job: ${message}`);
  process.exit(status);
};

if (option('print')) {
  let result = null;
  try {
    result = JSON.parse(readFileSync(option('print'), 'utf8'));
  } catch {
    console.log('hosted-job: no result was written');
    process.exit(1);
  }
  for (const line of linesOf(result)) console.log(line);
  process.exit(0);
}

const planFile = option('plan');
const group = option('group');
const out = option('out');
if (!planFile || !group || !out) stop('--plan <plan.json> --group <group> --out <folder>');
const plan = JSON.parse(readFileSync(planFile, 'utf8'));
const files = plan.groups.find((one) => one.group === group)?.files;
if (!files) stop(`no group ${group} in the plan`);
mkdirSync(out, { recursive: true });

// The free space of the file system that holds Docker's data and the checkout, in KiB.
const freeKiB = (path = '/') => {
  try {
    const { bavail, bsize } = statfsSync(path);
    return Math.round((bavail * bsize) / 1024);
  } catch {
    return null;
  }
};
// Where the job's progress goes as it happens, the public log's descriptor that the workflow gives
// it beside its own output, in words of the job's own alone: a phase, a file, a state and a time.
const progressFd = Number(process.env.HOSTED_PROGRESS_FD) || null;
const progress = (line) => {
  if (!progressFd) return;
  try {
    writeSync(progressFd, `hosted-job: ${line}\n`);
  } catch {
    // The log is gone: the result still says it all.
  }
};
const seconds = (ms) => `${Math.round(ms / 1000)} s`;
const disk = { start: freeKiB() };
const phases = [];
const phase = async (name, work) => {
  const began = Date.now();
  progress(`${name} begins`);
  const done = await work();
  phases.push({ name, ms: Date.now() - began, ok: done === true, ...(done === true ? {} : { why: String(done) }) });
  disk[name] = freeKiB();
  progress(`${name} ${done === true ? 'done' : 'failed'} in ${seconds(Date.now() - began)}, ${disk[name] === null ? '?' : (disk[name] / 1024 / 1024).toFixed(1)} GiB free`);
  return done === true;
};
const run = async (args) => (await runChild(args, { cwd: root, env: process.env })).status === 0;
const versionOf = (args) => spawnSync(args[0], args.slice(1), { encoding: 'utf8' }).stdout?.trim() || null;

// Its record, never the gate's, and the reaches it measures, beside its result.
const record = recordAt(join(out, 'record.jsonl'));
const store = reachStore(join(out, 'reach'));
const sampler = startSampler({ commit: plan.commit, label: `hosted-${group}` });
const folder = join(out, 'work');
mkdirSync(folder, { recursive: true });
const candidate = candidateImages({ folder });
process.prependListener('exit', () => removeByName({ images: candidate.tags() }));
const id = `hosted-${group}-${process.env.GITHUB_RUN_ATTEMPT ?? '0'}`;
let identity = null;
let budgets = null;

// Each failure report the record names, by its path in the job's report, as it was written.
const reportsOf = (events) => {
  const reports = {};
  for (const path of events.flatMap((event) => event.reports ?? [])) {
    try {
      reports[path] = JSON.parse(readFileSync(join(sampler.run.path, path), 'utf8'));
    } catch {
      reports[path] = null;
    }
  }
  return reports;
};

const write = () => {
  const events = record.events();
  const result = resultOf({
    plan, group, identity, phases, disk, events,
    reports: reportsOf(events),
    run: {
      id: process.env.GITHUB_RUN_ID ?? null,
      attempt: Number(process.env.GITHUB_RUN_ATTEMPT ?? 0) || null,
      commit: process.env.GITHUB_SHA ?? null,
      workflow: process.env.GITHUB_WORKFLOW_REF ?? null,
      workflowSha: process.env.GITHUB_WORKFLOW_SHA ?? null,
      runner: [process.env.ImageOS, process.env.ImageVersion].filter(Boolean).join(' ') || null,
    },
    tools: { compose: versionOf(['docker', 'compose', 'version', '--short']), npm: versionOf(['npm', '--version']) },
  });
  writeFileSync(join(out, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
  return result;
};

const ok = await phase('install', async () => (await run(['npm', 'ci', '--no-fund', '--no-audit'])) || 'npm ci failed')
  && await phase('browsers', async () => (await run(['npx', 'playwright-core', 'install', '--with-deps', 'chromium', 'firefox', 'webkit'])) || 'the browsers did not install');
if (!ok) {
  write();
  process.exit(1);
}
await takeTurn({ command: `hosted-job ${group}`, worktree: root });
const read = await phase('reading', () => {
  identity = identityOf(root, { keep: candidate.keep });
  budgets = readBudgets(root);
  return identity.files.length > 0 || 'the acceptance files could not be listed';
});
if (!read) {
  write();
  process.exit(1);
}
record.append({ kind: 'gate', gate: id, commit: plan.commit, mode: 'hosted' });
const selection = files.map((file) => ({ file, run: true, why: plan.why?.[file] ?? 'planned' }));
record.append({ kind: 'select', gate: id, identity: identity.parts, own: identity.own, selected: selection });
const reachOf = (file) => join(folder, 'reach', file.replace(/[^a-z0-9.-]+/gi, '-'));
const reach = {
  env: (file) => {
    mkdirSync(reachOf(file), { recursive: true });
    return reachEnv({ folder: reachOf(file), clone: root });
  },
  collect: (file) => collectReach({ folder: reachOf(file), clone: root, store }),
};
const env = { ...process.env, ...sampler.env, ...candidate.env() };
delete env.HOSTED_PROGRESS_FD;
// What each file's run writes, to the job's own output, its end kept for the tests it failed.
let tail = '';
const to = {
  write(chunk) {
    tail = (tail + chunk).slice(-64 * 1024);
    return process.stdout.write(chunk);
  },
};
// `record`, telling the progress of each file as its result is added, with the tests its run
// failed, as the spec reporter lists them at its end, which a result keeps where a file has no
// failure report.
const tellingOf = (record) => ({
  append: (event) => {
    if (event.kind !== 'file') return record.append(event);
    const failed = failedIn(tail);
    tail = '';
    progress(`${event.file}: ${event.result} in ${seconds(event.ms ?? 0)}${event.engines?.length ? `, in ${event.engines.join(', ')}` : ''}`);
    return record.append({ ...event, ...(failed.length > 0 ? { failed } : {}) });
  },
});
await phase('acceptance', async () => {
  await runFiles({ selection, clone: root, env, record: tellingOf(withBudgets(record, budgets)), gate: id, report: sampler.run.path, reach, to });
  return true;
});
const overruns = overrunsOf(record.history(), id);
if (overruns.length > 0) {
  await phase('overruns', async () => {
    const again = overruns.map((file) => ({ file, run: true, why: 'it took longer than its time budget, and runs once more' }));
    await runFiles({ selection: again, clone: root, env, record: tellingOf(withBudgets(record, budgets, { second: true })), gate: id, report: sampler.run.path, reach, to });
    return true;
  });
}
const result = write();
process.exit(result.files.every(({ state }) => state === 'passed') ? 0 : 1);
