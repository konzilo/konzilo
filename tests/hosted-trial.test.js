// The workflow of the hosted trial (.github/workflows/hosted-trial.yml, ADR 0109): it runs only
// where asked, never at every push, on GitHub's standard runners, at most five at once, each group
// to its end whatever another does; it can only read, uses no secret, keeps the token out of the
// checkout, takes only GitHub's own actions by the commits versions.env pins, and keeps each
// result for three days.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

const core = fileURLToPath(new URL('../', import.meta.url));
const pin = (key) => spawnSync('sh', [join(core, 'scripts/versions'), key], { encoding: 'utf8' }).stdout.trim();
const file = join(core, '.github/workflows/hosted-trial.yml');
const workflow = () => parse(readFileSync(file, 'utf8'));
const jobs = () => Object.values(workflow().jobs);
const steps = () => jobs().flatMap((job) => job.steps);

test('runs at a push to a trial branch alone, or by hand, and never at every push', () => {
  assert.deepEqual(workflow().on.push, { branches: ['**-trial-*'] });
  assert.deepEqual(Object.keys(workflow().on).sort(), ['push', 'workflow_dispatch']);
  assert.deepEqual(Object.keys(workflow().on.workflow_dispatch.inputs).sort(), ['files', 'workers']);
});

test("runs on the standard runners, at most five groups at once, each to its end, each by its plan's deadline", () => {
  for (const job of jobs()) assert.equal(job['runs-on'], 'ubuntu-latest');
  const { group } = workflow().jobs;
  assert.equal(group.strategy['fail-fast'], false);
  assert.ok(group.strategy['max-parallel'] <= 5);
  assert.equal(group.strategy.matrix, '${{ fromJSON(needs.plan.outputs.matrix) }}');
  assert.equal(group['timeout-minutes'], '${{ matrix.deadline }}');
  assert.equal(group.if, "needs.plan.outputs.count != '0'");
  assert.deepEqual(steps().filter((step) => step.run).map((step) => step.run.trim()), ['sh scripts/hosted-trial.sh plan', 'sh scripts/hosted-trial.sh group']);
});

test("can only read, uses no secret, and takes only GitHub's own actions, each by the commit versions.env pins", () => {
  assert.deepEqual(workflow().permissions, { contents: 'read' });
  for (const job of jobs()) assert.equal(job.permissions, undefined);
  assert.doesNotMatch(readFileSync(file, 'utf8'), /secrets\.|github\.token|GITHUB_TOKEN/);
  const pins = { 'actions/checkout': pin('CHECKOUT_ACTION'), 'actions/upload-artifact': pin('UPLOAD_ARTIFACT_ACTION') };
  for (const step of steps().filter((one) => one.uses)) {
    const [action, commit] = step.uses.split('@');
    assert.equal(commit, pins[action], step.uses);
    assert.match(commit, /^[0-9a-f]{40}$/);
  }
  for (const step of steps().filter((one) => one.uses?.startsWith('actions/checkout@'))) assert.equal(step.with['persist-credentials'], false);
});

test('keeps each plan and result for three days, by its attempt, and a group\'s result even where it failed', () => {
  const uploads = steps().filter((step) => step.uses?.startsWith('actions/upload-artifact@'));
  assert.equal(uploads.length, 2);
  for (const step of uploads) {
    assert.equal(step.with['retention-days'], 3);
    assert.match(step.with.name, /-attempt-\$\{\{ github\.run_attempt \}\}$/);
  }
  assert.equal(workflow().jobs.group.steps.find((step) => step.uses?.startsWith('actions/upload-artifact@')).if, 'always()');
});

test('hands the inputs a person gives to the plan as settings, never into a command', () => {
  for (const step of steps().filter((one) => one.run)) assert.doesNotMatch(step.run, /\$\{\{/);
});
