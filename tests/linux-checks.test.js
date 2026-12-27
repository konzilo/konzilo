// The gate's Linux part (scripts/linux-checks.js, scripts/linux.sh, .github/workflows/linux.yml):
// one copy of the Markdown reader in what `npm ci` installs, since two could read a file
// differently (ADR 0016); the checks run in the pinned Node's image, as a user who is not root, on
// a copy of the checkout; and the workflow that runs them at every push reads only, with no secret,
// on GitHub's standard runners (ADR 0010).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { readerVersions } from '../scripts/linux-checks.js';

// An `npm ls satteri --all --json` tree as npm prints it, trimmed to what the check reads.
const tree = (dependencies) => ({ name: '@konzilo/core', version: '0.41.0', dependencies });

test('finds the one version of the Markdown reader, however deep it is installed', () => {
  assert.deepEqual(readerVersions(tree({ satteri: { version: '0.11.7' } })), ['0.11.7']);
  assert.deepEqual(readerVersions(tree({
    satteri: { version: '0.11.7' },
    astro: { version: '7.4.13', dependencies: { 'a-plugin': { version: '1.0.0', dependencies: { satteri: { version: '0.11.7', deduped: true } } } } },
  })), ['0.11.7']);
});

test('finds each version where two copies of the Markdown reader are installed, and none where none is', () => {
  assert.deepEqual(readerVersions(tree({
    satteri: { version: '0.11.7' },
    'a-plugin': { version: '1.0.0', dependencies: { satteri: { version: '0.10.2' } } },
  })), ['0.10.2', '0.11.7']);
  assert.deepEqual(readerVersions(tree({})), []);
  assert.deepEqual(readerVersions({ name: '@konzilo/core' }), []);
});

const core = fileURLToPath(new URL('../', import.meta.url));
const pin = (key) => spawnSync('sh', [join(core, 'scripts/versions'), key], { encoding: 'utf8' }).stdout.trim();

// scripts/linux.sh run with a stand-in for Docker first on the path, which writes the arguments it
// was given, each ended by a NUL, and exits with `status`.
const linux = (args, { status = 0 } = {}) => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-linux-${process.pid}-`)));
  try {
    mkdirSync(join(folder, 'bin'));
    mkdirSync(join(folder, 'checkout'));
    writeFileSync(join(folder, 'bin/docker'), `#!/bin/sh\nfor arg in "$@"; do printf '%s\\0' "$arg"; done > "${join(folder, 'docker-args')}"\nexit ${status}\n`, { mode: 0o755 });
    const run = spawnSync('sh', [join(core, 'scripts/linux.sh'), ...args], { cwd: folder, encoding: 'utf8', env: { ...process.env, PATH: `${join(folder, 'bin')}:${process.env.PATH}` } });
    const given = existsSync(join(folder, 'docker-args')) ? readFileSync(join(folder, 'docker-args'), 'utf8').split('\0').slice(0, -1) : null;
    return { status: run.status, stderr: run.stderr, given, folder };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

test('runs the checks in the pinned Node image by its digest, on a copy of the checkout, as a user who is not root', () => {
  const { status, given, folder } = linux(['checkout']);
  assert.equal(status, 0);
  const image = `node:${pin('NODE_RELEASE')}-bookworm-slim@sha256:${pin('NODE_DIGEST')}`;
  assert.match(image, /^node:\d+\.\d+\.\d+-bookworm-slim@sha256:[0-9a-f]{64}$/);
  assert.deepEqual(given.slice(0, given.indexOf(image) + 1), ['run', '--rm', '--volume', `${join(folder, 'checkout')}:/source:ro`, image]);
  const [shell, flag, inside] = given.slice(given.indexOf(image) + 1);
  assert.deepEqual([shell, flag], ['sh', '-c']);
  assert.match(inside, /^cp -a \/source \/home\/node\/konzilo && chown -R node:node \/home\/node\/konzilo$/m);
  assert.match(inside, /^su node -s \/bin\/sh -c "cd \/home\/node\/konzilo && node scripts\/linux-checks\.js"$/m);
});

test('names its container where asked, so that the gate removes it by name, and fails as the checks fail', () => {
  const named = linux(['--name', 'konzilo-gate-4242', 'checkout']);
  assert.deepEqual(named.given.slice(0, 6), ['run', '--rm', '--volume', `${join(named.folder, 'checkout')}:/source:ro`, '--name', 'konzilo-gate-4242']);
  assert.equal(linux(['checkout'], { status: 1 }).status, 1);
  assert.equal(linux([]).status, 2);
  assert.equal(linux(['no-such-checkout']).given, null);
});

// The workflow as GitHub reads it.
const workflowFile = join(core, '.github/workflows/linux.yml');
const workflow = () => parse(readFileSync(workflowFile, 'utf8'));
const steps = () => Object.values(workflow().jobs).flatMap((job) => job.steps);

test('the workflow runs at every push to a branch, on the standard runners, through the same script as the gate', () => {
  assert.deepEqual(workflow().on.push, { branches: ['**'] });
  for (const job of Object.values(workflow().jobs)) assert.equal(job['runs-on'], 'ubuntu-latest');
  assert.deepEqual(steps().filter((step) => step.run).map((step) => step.run.trim()), ['sh scripts/linux.sh "$GITHUB_WORKSPACE"']);
});

test("the workflow can only read, uses no secret, and takes only actions of GitHub's own, each by its commit", () => {
  assert.deepEqual(workflow().permissions, { contents: 'read' });
  for (const job of Object.values(workflow().jobs)) assert.equal(job.permissions, undefined);
  assert.doesNotMatch(readFileSync(workflowFile, 'utf8'), /secrets\.|github\.token|GITHUB_TOKEN/);
  const used = steps().filter((step) => step.uses);
  assert.ok(used.length > 0);
  for (const step of used) assert.match(step.uses, /^actions\/[a-z-]+@[0-9a-f]{40}$/);
  // The checkout leaves the job's token out of the copy the checks run on.
  for (const step of used.filter((one) => one.uses.startsWith('actions/checkout@'))) assert.equal(step.with['persist-credentials'], false);
});

test('the workflow checks the commit out by the commit of GitHub\'s checkout action that versions.env pins', () => {
  assert.deepEqual(steps().filter((step) => step.uses).map((step) => step.uses), [`actions/checkout@${pin('CHECKOUT_ACTION')}`]);
  assert.match(pin('CHECKOUT_ACTION'), /^[0-9a-f]{40}$/);
});

// On the Node the tests run on, so that none is looked for or fetched.
const gate = (...args) => spawnSync(process.execPath, [join(core, 'scripts/gate.js'), ...args], { encoding: 'utf8', env: { ...process.env, KONZILO_NODE: process.execPath } });

test('the gate refuses to leave the Linux part to the workflow beside a short check, which runs no checks, before it reads anything', () => {
  assert.match(gate('--no-such-option').stderr, /^gate: no option --no-such-option: .*--linux-by-workflow$/m);
  assert.equal(gate('--no-such-option').status, 2);
  const short = gate('--short', 'acceptance/field.test.js', '--linux-by-workflow');
  assert.equal(short.status, 2);
  assert.match(short.stderr, /^gate: --short runs no checks, so no --linux-by-workflow$/m);
});
