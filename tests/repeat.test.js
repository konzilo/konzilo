// An acceptance file run alone again and again (scripts/repeat.js): each run from a fresh clone of
// the commit, with a folder of its own, stopping at the first red, and what a run left in Docker
// or its folder named. The repository, its file and Docker here are stand-ins.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { repeatFile } from '../scripts/repeat.js';

// A repository whose acceptance runner runs the file given by node --test, and whose one file
// notes where it ran, in `notes`, and fails at the run `failAt`, if any.
const repository = (notes) => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-repeat-repo-'));
  const files = {
    'package.json': '{ "name": "stand-in", "version": "1.0.0", "private": true, "type": "module", "dependencies": { "helper": "file:helper" } }\n',
    'helper/package.json': '{ "name": "helper", "version": "1.0.0" }\n',
    // The recorder, as a stand-in that records nothing, which the runs load as a gate's runs do.
    'scripts/reach-recorder.js': '',
    'scripts/acceptance.js': "import { spawnSync } from 'node:child_process';\nconst { NODE_TEST_CONTEXT, ...env } = process.env;\nprocess.exit(spawnSync(process.execPath, ['--test', ...process.argv.slice(2)], { stdio: 'inherit', env }).status ?? 1);\n",
    'acceptance/one.test.js': [
      "import { existsSync, readdirSync, writeFileSync } from 'node:fs';",
      "import { join } from 'node:path';",
      "import { test } from 'node:test';",
      'test("runs from a fresh clone", () => {',
      '  const notes = process.env.REPEAT_NOTES;',
      '  const run = readdirSync(notes).length + 1;',
      "  writeFileSync(join(notes, String(run)), JSON.stringify({ cwd: process.cwd(), tmp: process.env.TMPDIR, seen: existsSync('left-by-a-run'), installed: existsSync('node_modules/helper/package.json'), reach: process.env.KONZILO_REACH ?? null, recorder: (process.env.NODE_OPTIONS ?? '').includes('reach-recorder') }));",
      "  writeFileSync('left-by-a-run', '');",
      "  if (String(run) === process.env.REPEAT_FAIL_AT) throw new Error('red');",
      '});',
      '',
    ].join('\n'),
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(folder, path, '..'), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  // Its lock, of a dependency in the repository itself, which an install needs no network for.
  execFileSync('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: folder });
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: folder });
  execFileSync('git', ['add', '--all'], { cwd: folder });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '--message=stand-in'], { cwd: folder });
  return folder;
};

// Docker, as a stand-in that holds nothing, or what `after` adds once a run has been.
const docker = (added = () => []) => {
  let calls = 0;
  return (args) => {
    if (args[0] === 'compose') return { status: 0, stdout: '' };
    calls += 1;
    const kind = { ps: 'container', volume: 'volume', network: 'network', image: 'image' }[args[0]];
    return { status: 0, stdout: [...added(calls, kind)].map((name) => `${name}\n`).join('') };
  };
};

const setUp = () => {
  const notes = mkdtempSync(join(tmpdir(), 'konzilo-repeat-notes-'));
  const root = repository(notes);
  const work = mkdtempSync(join(tmpdir(), 'konzilo-repeat-work-'));
  const { KONZILO_GATE_RUN, ...env } = process.env;
  return { notes, root, work, env: { ...env, REPEAT_NOTES: notes }, done: () => [notes, root, work].forEach((path) => rmSync(path, { recursive: true, force: true })) };
};

test('runs the file the times asked, each from a fresh clone of the commit with a folder of its own, and leaves no clone', async () => {
  const { notes, root, work, env, done } = setUp();
  try {
    const result = await repeatFile({ root, file: 'acceptance/one.test.js', times: 3, work, env, docker: docker(), say: () => {}, quiet: true });
    assert.equal(result.passed, 3);
    assert.equal(result.reds, 0);
    assert.equal(result.clean, true);
    assert.equal(result.commit, execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim());
    const runs = readdirSync(notes).sort().map((name) => JSON.parse(readFileSync(join(notes, name), 'utf8')));
    assert.equal(new Set(runs.map(({ cwd }) => cwd)).size, 3);
    assert.equal(new Set(runs.map(({ tmp }) => tmp)).size, 3);
    // What one run wrote in its clone, the next never sees.
    assert.deepEqual(runs.map(({ seen }) => seen), [false, false, false]);
    // Each run has the first clone's install, copied.
    assert.deepEqual(runs.map(({ installed }) => installed), [true, true, true]);
    // Each records what it reaches, as a gate's run does, in a folder of its own that goes with it.
    assert.deepEqual(runs.map(({ recorder }) => recorder), [true, true, true]);
    assert.equal(new Set(runs.map(({ reach }) => reach)).size, 3);
    assert.ok(runs.every(({ reach }) => reach?.startsWith(work) && !existsSync(reach)));
    assert.deepEqual(readdirSync(work).sort(), ['base']);
    assert.ok(!existsSync(join(root, 'left-by-a-run')));
  } finally {
    done();
  }
});

test('without the reach recorded, each run loads no recorder and is given no record, though the caller had one, and the result says so', async () => {
  const { notes, root, work, env, done } = setUp();
  try {
    const caller = { ...env, KONZILO_REACH: join(work, 'callers-record'), KONZILO_REACH_ROOTS: root, KONZILO_REACH_CARRIED: '1' };
    const result = await repeatFile({ root, file: 'acceptance/one.test.js', times: 2, work, env: caller, reach: false, docker: docker(), say: () => {}, quiet: true });
    assert.equal(result.passed, 2);
    assert.equal(result.reach, false);
    const runs = readdirSync(notes).sort().map((name) => JSON.parse(readFileSync(join(notes, name), 'utf8')));
    assert.deepEqual(runs.map(({ recorder }) => recorder), [false, false]);
    assert.deepEqual(runs.map(({ reach }) => reach), [null, null]);
    assert.deepEqual(readdirSync(work).sort(), ['base']);
    // With it, as by default, the result says that the reach was recorded.
    const other = mkdtempSync(join(tmpdir(), 'konzilo-repeat-work-'));
    try {
      assert.equal((await repeatFile({ root, file: 'acceptance/one.test.js', times: 1, work: other, env, docker: docker(), say: () => {}, quiet: true })).reach, true);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  } finally {
    done();
  }
});

test('stops at the first red', async () => {
  const { root, work, env, done } = setUp();
  try {
    const result = await repeatFile({ root, file: 'acceptance/one.test.js', times: 10, work, env: { ...env, REPEAT_FAIL_AT: '2' }, docker: docker(), say: () => {}, quiet: true });
    assert.equal(result.passed, 1);
    assert.equal(result.reds, 1);
    assert.equal(result.runs.length, 2);
  } finally {
    done();
  }
});

test('names what a run left in Docker, and the runs are not clean', async () => {
  const { root, work, env, done } = setUp();
  try {
    // A container there from the second listing on: after the first run.
    const said = [];
    const result = await repeatFile({ root, file: 'acceptance/one.test.js', times: 2, work, env, docker: docker((call, kind) => (kind === 'container' && call > 4 ? ['accept-1-web-1'] : [])), say: (line) => said.push(line), quiet: true });
    assert.equal(result.passed, 2);
    assert.equal(result.clean, false);
    assert.deepEqual(result.runs[0].left, ['container accept-1-web-1']);
    assert.ok(said.some((line) => line.includes('left behind container accept-1-web-1')));
  } finally {
    done();
  }
});

test('runs only the tests a name picks out, where one is given, and says which in its result', async () => {
  const { notes, root, work, env, done } = setUp();
  // Each call's work in a folder of its own, as each command's is.
  const own = (name) => {
    mkdirSync(join(work, name));
    return join(work, name);
  };
  try {
    const none = await repeatFile({ root, file: 'acceptance/one.test.js', times: 2, pattern: 'no test is called this', work: own('none'), env, docker: docker(), say: () => {}, quiet: true });
    assert.equal(none.passed, 2);
    assert.equal(none.pattern, 'no test is called this');
    assert.deepEqual(readdirSync(notes), []);
    const picked = await repeatFile({ root, file: 'acceptance/one.test.js', times: 2, pattern: 'from a fresh clone$', work: own('picked'), env, docker: docker(), say: () => {}, quiet: true });
    assert.equal(picked.passed, 2);
    assert.equal(picked.pattern, 'from a fresh clone$');
    assert.equal(readdirSync(notes).length, 2);
    // Without a name, every test of the file runs, and the result names none.
    const whole = await repeatFile({ root, file: 'acceptance/one.test.js', times: 1, work: own('whole'), env, docker: docker(), say: () => {}, quiet: true });
    assert.equal(whole.pattern, null);
    assert.equal(readdirSync(notes).length, 3);
  } finally {
    done();
  }
});

test('refuses, before taking any turn, a run with no acceptance file or no number of runs', async () => {
  const { spawnSync } = await import('node:child_process');
  const script = new URL('../scripts/repeat.js', import.meta.url).pathname;
  const { KONZILO_TURN, ...given } = process.env;
  // On the Node the tests run on, so that none is looked for or fetched.
  const env = { ...given, KONZILO_NODE: process.execPath };
  for (const args of [[], ['README.md'], ['acceptance/no-such-file.test.js'], ['acceptance/compose.test.js', '--times', '0'], ['acceptance/compose.test.js', '--test-name-pattern'], ['acceptance/compose.test.js', '--no-such-option'], ['--no-reach'], ['acceptance/compose.test.js', '--no-record']]) {
    const run = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env });
    assert.equal(run.status, 2, args.join(' '));
    assert.match(run.stderr, /^repeat: /);
    assert.match(run.stderr, /--no-reach/, args.join(' '));
  }
});
