#!/usr/bin/env node
// The checks a commit must pass before it joins main, as thoroughly as a CI run
// would make them: from a fresh clone, so nothing depends on what lies around in
// this checkout; in a Linux container on the pinned Node as well, since this
// machine's Node and its file system's handling of case can differ from a server's;
// and in a real Compose project, with real browsers.
//
//   gate          check the current commit; the working tree must be clean
//   gate --here   run the checks where it stands, which is what a CI job would call
//
// Docker is required: a gate that skipped a step when a tool was missing would
// report a pass it never earned.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { startSampler } from './gate-sampler.js';
import { removeByName } from './teardown.js';
import { takeTurn } from './turn.js';

const root = fileURLToPath(new URL('../', import.meta.url));

const run = (command, args, cwd, env) => {
  const { status } = spawnSync(command, args, { cwd, stdio: 'inherit', ...(env ? { env: { ...process.env, ...env } } : {}) });
  return status === 0;
};

const read = (command, args, cwd) => spawnSync(command, args, { cwd, encoding: 'utf8' });

const stop = (message) => {
  console.error(`gate: ${message}`);
  process.exit(1);
};

// Exactly one copy of the Markdown reader, since two could read a file differently
// (ADR 0016).
const oneReader = (cwd) => {
  const { stdout } = read('npm', ['ls', 'satteri', '--all', '--json'], cwd);
  const versions = new Set();
  const walk = (node) => {
    for (const [name, child] of Object.entries(node.dependencies ?? {})) {
      if (name === 'satteri') versions.add(child.version);
      walk(child);
    }
  };
  walk(JSON.parse(stdout));
  if (versions.size !== 1) console.error(`gate: Sätteri in ${versions.size} versions: ${[...versions].join(', ')}`);
  return versions.size === 1;
};

const here = (cwd) => {
  if (!run('npm', ['ci', '--no-fund'], cwd)) stop('npm ci failed');
  if (!run('npm', ['audit', '--audit-level=high'], cwd)) stop('a known vulnerability');
  if (!oneReader(cwd)) stop('more than one copy of the Markdown reader');
  if (!run('npm', ['test'], cwd)) stop('the tests failed');
};

if (process.argv[2] === '--here') {
  here(process.cwd());
  process.exit(0);
}

if (read('git', ['status', '--porcelain'], root).stdout !== '') stop('commit first: the gate checks commits, not a working tree');
if (!run('docker', ['info', '--format', 'Docker {{.ServerVersion}}'], root)) stop('Docker is not running');
// The machine's one turn (scripts/turn.js), taken before anything starts and given back as the gate ends.
await takeTurn({ command: ['npm run gate', ...process.argv.slice(2)].join(' '), worktree: root });

const commit = read('git', ['rev-parse', '--short', 'HEAD'], root).stdout.trim();
// The machine before the gate's first clone, and samples of it until its end, in its report (ADR 0101).
const sampler = startSampler({ commit });
const node = read('sh', [join(root, 'scripts/versions'), 'NODE_RELEASE'], root).stdout.trim();
const folder = mkdtempSync(join(realpathSync(tmpdir()), 'konzilo-gate-'));
const container = `konzilo-gate-${process.pid}`;
// The gate's clones and its container in Linux, removed by name as it ends, before the turn is given back.
process.prependListener('exit', () => removeByName({ containers: [container], folders: [folder] }));

const clone = (name) => {
  const target = join(folder, name);
  if (!run('git', ['clone', '--quiet', '--no-local', root, target], root)) stop('the clone failed');
  return target;
};

console.log(`\n=== ${commit} on this machine, Node ${process.version}\n`);
sampler.phase('clone');
const first = clone('here');
sampler.phase('mac');
here(first);

console.log(`\n=== ${commit} in Linux, Node ${node}\n`);
const inside = [
  'set -e',
  // What a CI runner has and the slim image lacks: git; curl, which new-site fetches a release's
  // package with; and ssh-keygen, which the install line makes and reads SSH keys with.
  'apt-get update -qq && apt-get install -qq --no-install-recommends git ca-certificates curl openssh-client >/dev/null',
  'cp -a /source /home/node/konzilo && chown -R node:node /home/node/konzilo',
  // A CI runner is no root either, and a test of a refusal on permissions would pass as root.
  'su node -s /bin/sh -c "cd /home/node/konzilo && node scripts/gate.js --here"',
].join('\n');
sampler.phase('linux');
const linux = run('docker', ['run', '--rm', '--name', container, '--volume', `${clone('linux')}:/source:ro`, `node:${node}-bookworm-slim`, 'sh', '-c', inside], root);
if (!linux) stop('the checks failed in Linux');

// Compose and real browsers, which only this machine can run: a container here has no
// Docker of its own.
console.log(`\n=== ${commit} in Compose and three browser engines\n`);
sampler.phase('browsers');
if (!run('npx', ['playwright-core', 'install', 'chromium', 'firefox', 'webkit'], first)) stop('the browsers did not install');
sampler.phase('acceptance');
if (!run('npm', ['run', 'acceptance'], first, sampler.env)) stop('the acceptance suite failed');

console.log(`\ngate passed: ${commit}, on this machine, in Linux, and in Compose with three browser engines`);
