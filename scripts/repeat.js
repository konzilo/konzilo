#!/usr/bin/env node
// An acceptance file run alone again and again, each run from a fresh clone of the commit, in the
// machine's one turn, taken once around them all so that no other run comes between (ADR 0102):
// the ten runs in a row that the rule for a red gate settled in part asks of each red file, by one
// command. Each run gets a clone of its own, its node_modules copied from the first clone's
// install, a temporary folder of its own, and the gate's browsers; after each, what it
// left in Docker or in its folder is named, and what is named after its own sites is removed. The
// runs stop at the first red, which ends the file's pass and is the red come again where the file
// has one open, or opens one, and the result goes to the gate record, which tells whether a red
// gate is settled in part (scripts/gate-record.js). Fewer than ten runs are a short check, which
// settles nothing, and so are runs of the tests a name picks out of the file, such as one engine's
// of a test run in each, which a red of the file ends all the same.
//
//   node scripts/repeat.js acceptance/<file>.test.js [--times <n>] [--test-name-pattern <pattern>] [--no-reach]
//
// ten runs by default, of every test of the file, or of those whose name the pattern matches, as
// node --test matches it, each recording what it reaches into a folder thrown away, as a gate's
// run records it; with --no-reach, none records it, to measure what recording costs a file's run
// beside its runs with it, and such runs settle no red (ADR 0103).

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { runChild } from './gate-files.js';
import { ACCEPTANCE_FILE, browsersOf, nodeEntry } from './gate-identity.js';
import { TIMES, took } from './gate-passes.js';
import { reachEnv } from './gate-reach.js';
import { recordAt, recordPath } from './gate-record.js';
import { openRun } from './gate-report.js';
import { liveCopyRefusal } from './live-run.js';
import { onPinnedNode } from './pinned-node.js';
import { removeByName } from './teardown.js';
import { takeTurn } from './turn.js';

const onThisMachine = (args) => spawnSync('docker', args, { encoding: 'utf8' });

// What Docker holds, each kind by its names, or null where Docker did not answer.
const dockerHolds = (docker) => {
  const listed = (args) => {
    const run = docker(args);
    return run.status === 0 ? run.stdout.split('\n').filter(Boolean) : null;
  };
  const holds = {
    container: listed(['ps', '-a', '--format', '{{.Names}}']),
    volume: listed(['volume', 'ls', '--format', '{{.Name}}']),
    network: listed(['network', 'ls', '--format', '{{.Name}}']),
    image: listed(['image', 'ls', '--format', '{{.Repository}}:{{.Tag}}']),
  };
  return Object.values(holds).some((names) => names === null) ? null : holds;
};

// What `after` holds that `before` did not, each as `<kind> <name>`.
const newIn = (before, after) => Object.entries(after).flatMap(([kind, names]) => names.filter((name) => !before[kind].includes(name)).map((name) => `${kind} ${name}`));

// The Compose projects a run's sites were made under, from its report's marks since `since`.
const projectsOf = (report, since) => {
  try {
    return readFileSync(join(report, 'marks.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
      .filter((mark) => mark.mark === 'site' && mark.step === 'made' && Date.parse(mark.at) >= since).map((mark) => mark.project);
  } catch {
    return [];
  }
};

// The variables that have a run record what it reaches (scripts/gate-reach.js), which a run
// without the record is given none of, whatever its caller had.
const RECORD = ['KONZILO_REACH', 'KONZILO_REACH_ROOTS', 'KONZILO_REACH_CARRIED'];

// Runs `file` of the repository at `root`, at its commit, `times` times in a row alone, each from a
// fresh clone in `work`: { commit, pattern, runs: [{ ms, code, passed, left }], passed, reds,
// clean, interrupted, browsers, reach }; only the tests whose name `pattern` matches,
// where it is given. `docker` runs Docker's command, `env` is given each run,
// `stopped()` says whether the runs were told to stop, `say` gets what is said, and `quiet` keeps
// what the commands write. `reach`, true by default, has each run record what it reaches, as a
// gate's run does; false runs it without the record, to measure what recording costs a run.
export async function repeatFile({ root, file, times = TIMES, pattern = null, work, env: given = process.env, reach = true, docker = onThisMachine, stopped = () => false, running, say = (line) => console.log(line), quiet = false }) {
  const env = reach ? given : Object.fromEntries(Object.entries(given).filter(([name]) => !RECORD.includes(name)));
  const stdio = quiet ? 'ignore' : 'inherit';
  const git = (args, cwd) => spawnSync('git', args, { cwd, encoding: 'utf8' });
  const commit = git(['rev-parse', 'HEAD'], root).stdout.trim();
  const cloneInto = (target) => {
    if (git(['clone', '--quiet', '--no-local', root, target], root).status !== 0) throw new Error(`the clone into ${target} failed`);
    const at = git(['rev-parse', 'HEAD'], target).stdout.trim();
    if (at !== commit) throw new Error(`the clone ${target} is at ${at.slice(0, 8)}, not ${commit.slice(0, 8)}`);
    return target;
  };
  const base = cloneInto(join(work, 'base'));
  if (spawnSync('npm', ['ci', '--no-fund', '--no-audit', '--loglevel=error'], { cwd: base, stdio, env }).status !== 0) throw new Error('npm ci failed');
  if (existsSync(join(base, 'node_modules/playwright-core')) && spawnSync('npx', ['playwright-core', 'install', 'chromium', 'firefox', 'webkit'], { cwd: base, stdio, env }).status !== 0) throw new Error('the browsers did not install');
  const result = { commit, pattern, runs: [], passed: 0, reds: 0, clean: true, interrupted: false, browsers: browsersOf(base), reach };
  for (let at = 1; at <= times; at += 1) {
    if (stopped()) {
      result.interrupted = true;
      break;
    }
    say(`\n=== ${file}${pattern === null ? '' : `, the tests named by ${pattern}`}, run ${at} of ${times}, alone, from a fresh clone of ${commit.slice(0, 8)}\n`);
    const clone = cloneInto(join(work, `run-${at}`));
    // The first clone's install, copied by the file system's own clone where it has one: macOS's
    // own cp, since a GNU cp first on the path has no -c.
    if (existsSync(join(base, 'node_modules'))) {
      const [program, ...flags] = process.platform === 'darwin' ? ['/bin/cp', '-cR'] : ['cp', '-R'];
      if (spawnSync(program, [...flags, join(base, 'node_modules'), join(clone, 'node_modules')], { stdio }).status !== 0) throw new Error('the first clone\'s install could not be copied');
    }
    const temporary = join(work, `tmp-${at}`);
    mkdirSync(temporary);
    const before = dockerHolds(docker);
    // Each run records what it reaches, as a gate's run does, so that it runs under the harness the
    // gate's runs ran under, every container's Node loading the recorder; the record is thrown away.
    // Without it, the run loads no recorder, here or in its sites' containers.
    const reached = join(work, `reach-${at}`);
    const recording = reach && existsSync(join(clone, 'scripts/reach-recorder.js')) ? reachEnv({ folder: reached, clone, env }) : {};
    if (recording.KONZILO_REACH) mkdirSync(reached, { recursive: true });
    const began = Date.now();
    const { status, signal } = await runChild([process.execPath, 'scripts/acceptance.js', ...(pattern === null ? [] : [`--test-name-pattern=${pattern}`]), file], { cwd: clone, env: { ...env, ...recording, TMPDIR: temporary }, running, quiet });
    rmSync(reached, { recursive: true, force: true });
    const ms = Date.now() - began;
    const interrupted = stopped() || signal !== null || [129, 130, 143].includes(status);
    // What the run left: in Docker, what is there now and was not before; in its folder, anything.
    const after = dockerHolds(docker);
    const left = before && after ? newIn(before, after) : ['unchecked: Docker did not answer'];
    left.push(...readdirSync(temporary).map((name) => `folder ${join(temporary, name)}`));
    // What is named after the run's own sites goes, by those names, so that the next run starts as
    // this one did; anything else is named and left.
    const own = env.KONZILO_GATE_RUN ? projectsOf(env.KONZILO_GATE_RUN, began) : [];
    const ours = (entry) => {
      const name = entry.slice(entry.indexOf(' ') + 1);
      return own.some((project) => name.startsWith(`${project}-`) || name.startsWith(`${project}_`) || name.endsWith(`:${project}`));
    };
    if (left.some(ours)) {
      for (const project of own) docker(['compose', '-p', project, 'down', '--volumes', '--remove-orphans', '--timeout', '2']);
      removeByName({
        containers: left.filter((entry) => entry.startsWith('container ') && ours(entry)).map((entry) => entry.slice('container '.length)),
        images: left.filter((entry) => entry.startsWith('image ') && ours(entry)).map((entry) => entry.slice('image '.length)),
        folders: [],
      }, { docker: (args) => docker(args) });
    }
    removeByName({ folders: [clone, temporary] }, { docker: () => ({ status: 0, stdout: '' }) });
    const passed = status === 0 && !interrupted;
    result.runs.push({ ms, code: status, passed, left });
    if (left.length > 0) {
      result.clean = false;
      say(`repeat: run ${at} left behind ${left.join(', ')}`);
    }
    if (interrupted) {
      result.interrupted = true;
      break;
    }
    if (!passed) {
      result.reds += 1;
      say(`repeat: ${file} went red in run ${at} of ${times}`);
      break;
    }
    result.passed += 1;
  }
  return result;
}

const here = fileURLToPath(import.meta.url);

if (process.argv[1] && resolve(process.argv[1]) === here) {
  const node = await onPinnedNode();
  const root = fileURLToPath(new URL('../', import.meta.url));
  const usage = 'usage: node scripts/repeat.js acceptance/<file>.test.js [--times <n>] [--test-name-pattern <pattern>] [--no-reach]';
  const fail = (message) => {
    console.error(`repeat: ${message}`);
    process.exit(2);
  };
  const refused = liveCopyRefusal(process.env);
  if (refused) fail(refused);
  let given;
  try {
    given = parseArgs({ options: { times: { type: 'string' }, 'test-name-pattern': { type: 'string' }, 'no-reach': { type: 'boolean' } }, allowPositionals: true });
  } catch (error) {
    fail(`${error.message}; ${usage}`);
  }
  const times = given.values.times === undefined ? TIMES : Number(given.values.times);
  const pattern = given.values['test-name-pattern'] ?? null;
  const reach = !given.values['no-reach'];
  const file = given.positionals.map((arg) => arg.replace(/^\.\//, ''))[0];
  if (!file || given.positionals.length > 1 || !ACCEPTANCE_FILE.test(file) || !existsSync(join(root, file))) fail(usage);
  if (!Number.isInteger(times) || times < 1) fail(`--times is a whole number above nought; ${usage}`);
  if (pattern === '') fail(`--test-name-pattern names the tests to run; ${usage}`);
  if (spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).stdout !== '') fail('commit first: the runs are of a commit, not a working tree');

  // A signal reaches the run, which ends as it will; Ctrl-C reaches it from the terminal by itself.
  let child = null;
  let stoppedBy = null;
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      stoppedBy ??= signal;
      if (child && signal !== 'SIGINT') child.kill(signal);
      if (!child) process.exit(128 + constants.signals[signal]);
    });
  }
  const turn = await takeTurn({ command: `${times} runs of ${file}${pattern === null ? '' : `, the tests named by ${pattern}`}, alone, each from a fresh clone${reach ? '' : ', without the reach recorded'}`, worktree: root });
  const work = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'konzilo-repeat-')));
  process.prependListener('exit', () => removeByName({ folders: [work] }));
  // The runs' own report, which their marks and failure reports go to (ADR 0101), named apart from
  // a run of the file by npm run acceptance, whose report takes the file's name.
  const report = openRun({ label: `repeat-${basename(file)}` });
  const marker = join(work, 'base/scripts/gate-mark.js');
  const env = { ...process.env, ...report.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${new URL(`file://${marker}`).href}`].filter(Boolean).join(' ') };
  if (times < TIMES) console.log(`repeat: a short check, ${times} runs; the rule for a red gate settled in part asks ${TIMES} in a row, and this earns no gate's green`);
  if (pattern !== null) console.log(`repeat: the tests named by ${pattern} alone, a short check; the rule for a red gate settled in part asks ${TIMES} runs of the whole file, and this settles nothing`);
  if (!reach) console.log("repeat: without the reach recorded, a measure of what recording costs, whose runs settle no red, since the gate's runs record it");
  const began = Date.now();
  let result;
  try {
    result = await repeatFile({ root, file, times, pattern, work, env, reach, stopped: () => Boolean(stoppedBy), running: (one) => { child = one; } });
  } catch (error) {
    fail(error.message);
  }
  turn.release();
  const record = recordAt(recordPath());
  record.append({ kind: 'repeat', file, times, ...nodeEntry(node), ...result, report: report.path });
  const ran = result.runs.length;
  const words = result.interrupted ? `stopped after ${ran} of ${times} runs` : result.reds > 0 ? `went red in run ${ran} of ${times}, after ${result.passed} in a row` : `passed ${result.passed} of ${times} runs in a row`;
  console.log(`\nrepeat: ${file}${pattern === null ? '' : `, the tests named by ${pattern},`} ${words}, alone, each from a fresh clone of ${result.commit.slice(0, 8)}${result.reach ? '' : ', without the reach recorded'}, ${result.clean ? 'leaving nothing behind' : 'leaving something behind'}, in ${took(Date.now() - began)}`);
  console.log(`  each run: ${result.runs.map(({ ms, passed }) => `${took(ms)}${passed ? '' : ' (red)'}`).join(', ')}`);
  console.log(`  in the gate record, ${record.path}; its report, ${report.path}`);
  process.exit(stoppedBy ? 128 + constants.signals[stoppedBy] : result.passed === times && result.clean ? 0 : 1);
}
