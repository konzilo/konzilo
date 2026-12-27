// The machine's one turn (scripts/turn.js, ADR 0014): every run that starts Compose, a browser or
// an image build of the core takes it first, from a folder outside any clone. Stand-in processes
// and a stand-in clock answer here, each run of a test a turn of its own on one folder, as runs in
// two worktrees are; real processes run scripts/turn.js's command at the end.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { MACHINE, turnAt } from '../scripts/turn.js';

// What the runs say is read as this machine's local time; here that is UTC.
process.env.TZ = 'UTC';

const core = fileURLToPath(new URL('../', import.meta.url));
const folders = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});
const folderOfTurn = () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-turn-${process.pid}-`));
  folders.push(folder);
  return join(folder, 'turn');
};

// A machine of stand-in processes, whose clock moves only as a run waits, by what it waits.
const machine = () => {
  const running = new Set();
  let next = 100;
  let time = Date.parse('2026-12-20T10:00:00Z');
  const clock = { now: () => time, sleep: async (ms) => { time += ms; await new Promise(setImmediate); } };
  return {
    clock,
    running,
    // A run of its own: a process, its turn on `folder` and what it said.
    run(folder, options = {}) {
      const pid = next++;
      running.add(pid);
      const said = [];
      const processes = { self: () => ({ pid, start: `started-${pid}` }), alive: ({ pid: other, start }) => running.has(other) && start === `started-${other}` };
      return { pid, said, turn: turnAt(folder, { processes, ...clock, say: (line) => said.push(line), ...options }), end: () => running.delete(pid) };
    },
    // Moves the clock on by `ms`.
    pass: (ms) => { time += ms; },
  };
};

// Gives the runs waiting a chance to look again, `times` times.
const settle = async (times = 20) => {
  for (let i = 0; i < times; i += 1) await new Promise(setImmediate);
};

test('a run that finds the turn free takes it at once, says nothing, and is named as its holder', async () => {
  const folder = folderOfTurn();
  const { said, turn } = machine().run(folder);
  await turn.take({ worktree: '/work/one', command: 'npm run gate' });
  assert.deepEqual(said, []);
  const { holder, waiting } = turn.state();
  assert.equal(holder.worktree, '/work/one');
  assert.equal(holder.command, 'npm run gate');
  assert.equal(holder.since, '2026-12-20T10:00:00.000Z');
  assert.deepEqual(waiting, []);
});

test('a run that finds the turn taken waits, names who holds it, from where and since when, and takes it by itself once it is free', async () => {
  const folder = folderOfTurn();
  const runs = machine();
  const first = runs.run(folder);
  const held = await first.turn.take({ worktree: '/work/one', command: 'npm run gate' });
  runs.pass(5 * 60_000);
  const second = runs.run(folder);
  let taken = false;
  const waiting = second.turn.take({ worktree: '/work/two', command: 'npm run acceptance -- acceptance/lock.test.js' }).then(() => { taken = true; });
  await settle();
  assert.equal(taken, false);
  assert.deepEqual(second.said, [`waiting: the turn on this machine is held by 'npm run gate' in /work/one since 2026-12-20 10:00 UTC (process ${first.pid})`]);
  assert.equal(second.turn.state().waiting[0].worktree, '/work/two');

  held.release();
  await waiting;
  assert.match(second.said.at(-1), /^the turn is free, and taken after \d+ s$/);
  assert.equal(second.turn.state().holder.worktree, '/work/two');
});

test('a waiting run says again at most once a minute that it waits', async () => {
  const folder = folderOfTurn();
  const runs = machine();
  await runs.run(folder).turn.take({ worktree: '/work/one', command: 'npm run gate' });
  const second = runs.run(folder, { every: 10_000 });
  second.turn.take({ worktree: '/work/two', command: 'npm run acceptance' }).catch(() => {});
  // The clock moves ten seconds each time the run looks again.
  await settle(200);
  const lines = second.said.slice(0, 4);
  assert.match(lines[0], /^waiting: the turn on this machine is held by 'npm run gate' in \/work\/one since 2026-12-20 10:00 UTC \(process \d+\)$/);
  assert.match(lines[1], /^still waiting after 1 min: the turn is held by 'npm run gate' in \/work\/one since 2026-12-20 10:00 UTC/);
  assert.match(lines[2], /^still waiting after 2 min: /);
  assert.match(lines[3], /^still waiting after 3 min: /);
  second.turn.leave();
});

test('runs waiting for the turn take it in the order they came', async () => {
  const folder = folderOfTurn();
  const runs = machine();
  const held = await runs.run(folder).turn.take({ worktree: '/work/one', command: 'npm run gate' });
  const order = [];
  const taking = ['/work/two', '/work/three', '/work/four'].map((worktree) => {
    const run = runs.run(folder);
    return run.turn.take({ worktree, command: 'npm run acceptance' }).then((turn) => { order.push(worktree); return turn; });
  });
  await settle();
  assert.deepEqual(order, []);
  assert.match(runs.run(folder).turn.state().waiting.map((run) => run.worktree).join(' '), /^\/work\/two \/work\/three \/work\/four$/);
  held.release();
  (await taking[0]).release();
  (await taking[1]).release();
  await taking[2];
  assert.deepEqual(order, ['/work/two', '/work/three', '/work/four']);
});

test('a run behind others says how many wait before it', async () => {
  const folder = folderOfTurn();
  const runs = machine();
  await runs.run(folder).turn.take({ worktree: '/work/one', command: 'npm run gate' });
  const before = ['/work/two', '/work/three'].map((worktree) => {
    const run = runs.run(folder);
    run.turn.take({ worktree, command: 'npm run acceptance' }).catch(() => {});
    return run;
  });
  await settle();
  const last = runs.run(folder);
  last.turn.take({ worktree: '/work/four', command: 'npm run server' }).catch(() => {});
  await settle();
  assert.match(last.said[0], /held by 'npm run gate' in \/work\/one .*; 2 more runs wait before this one$/);
  for (const run of [...before, last]) run.turn.leave();
});

test('a holder whose process is gone is released, and the waiting run says so', async () => {
  const folder = folderOfTurn();
  const runs = machine();
  const first = runs.run(folder);
  await first.turn.take({ worktree: '/work/one', command: 'npm run gate' });
  const second = runs.run(folder);
  const waiting = second.turn.take({ worktree: '/work/two', command: 'npm run acceptance' });
  await settle();
  first.end();
  await waiting;
  assert.equal(second.said[1], `released the turn held by 'npm run gate' in /work/one since 2026-12-20 10:00 UTC: its process ${first.pid} is gone`);
  assert.match(second.said[2], /^the turn is free, and taken after \d+ s$/);
  assert.equal(second.said.length, 3);
});

test('a holder whose process is gone, found by a run that comes later, is released by it', async () => {
  const folder = folderOfTurn();
  const runs = machine();
  const first = runs.run(folder);
  await first.turn.take({ worktree: '/work/one', command: 'npm run gate' });
  first.end();
  const second = runs.run(folder);
  await second.turn.take({ worktree: '/work/two', command: 'npm run acceptance' });
  assert.deepEqual(second.said, [`released the turn held by 'npm run gate' in /work/one since 2026-12-20 10:00 UTC: its process ${first.pid} is gone`]);
});

test('a waiting run that leaves takes away its own place alone, and the holder and the runs behind it keep theirs', async () => {
  const folder = folderOfTurn();
  const runs = machine();
  const held = await runs.run(folder).turn.take({ worktree: '/work/one', command: 'npm run gate' });
  const leaving = runs.run(folder);
  const left = leaving.turn.take({ worktree: '/work/two', command: 'npm run acceptance' });
  const behind = runs.run(folder);
  const waiting = behind.turn.take({ worktree: '/work/three', command: 'npm run acceptance' });
  await settle();
  leaving.turn.leave();
  await assert.rejects(left, /left its place in the queue/);
  await settle();
  const { holder, waiting: still } = behind.turn.state();
  assert.equal(holder.worktree, '/work/one');
  assert.deepEqual(still.map((run) => run.worktree), ['/work/three']);
  held.release();
  await waiting;
  assert.equal(behind.turn.state().holder.worktree, '/work/three');
});

test('a run started within the run that holds the turn rides on it without waiting', async () => {
  const folder = folderOfTurn();
  const runs = machine();
  const gate = runs.run(folder);
  const held = await gate.turn.take({ worktree: '/work/one', command: 'npm run gate' });
  const suite = runs.run(folder);
  const ridden = suite.turn.ride(held.id, { worktree: '/tmp/gate/here', command: 'npm run acceptance' });
  assert.equal(ridden.id, held.id);
  assert.deepEqual(suite.said, []);
});

test('the turn stays held while a run riding on it still runs, though the holder\'s own process is gone', async () => {
  const folder = folderOfTurn();
  const runs = machine();
  const gate = runs.run(folder);
  const held = await gate.turn.take({ worktree: '/work/one', command: 'npm run gate' });
  const suite = runs.run(folder);
  suite.turn.ride(held.id, { worktree: '/tmp/gate/here', command: 'npm run acceptance' });
  gate.end();
  const other = runs.run(folder);
  let taken = false;
  const waiting = other.turn.take({ worktree: '/work/two', command: 'npm run acceptance' }).then(() => { taken = true; });
  await settle();
  assert.equal(taken, false);
  assert.equal(other.said[0], `waiting: the turn on this machine is held by 'npm run gate' in /work/one since 2026-12-20 10:00 UTC (process ${gate.pid}, which has ended, though one process it started still runs)`);
  suite.end();
  await waiting;
  assert.equal(other.said.at(-2), `released the turn held by 'npm run gate' in /work/one since 2026-12-20 10:00 UTC: its process ${gate.pid} is gone`);
});

test('a run started within a turn no longer held does not ride on it', async () => {
  const folder = folderOfTurn();
  const runs = machine();
  const held = await runs.run(folder).turn.take({ worktree: '/work/one', command: 'npm run gate' });
  held.release();
  assert.equal(runs.run(folder).turn.ride(held.id, { worktree: '/tmp/gate/here', command: 'npm run acceptance' }), null);
});

test('a process of this machine is gone once it has ended, and when its number is another\'s, started later', async () => {
  const self = MACHINE.self();
  assert.equal(self.pid, process.pid);
  assert.ok(self.start);
  assert.equal(MACHINE.alive(self), true);
  assert.equal(MACHINE.alive({ ...self, start: 'Thu Jan  1 00:00:00 1970' }), false);
  const child = spawn(process.execPath, ['-e', '']);
  const { pid } = child;
  await new Promise((done) => child.on('exit', done));
  assert.equal(MACHINE.alive({ pid, start: '' }), false);
});

// scripts/turn.js run as a command in a process of its own, with the turn in `folder`: the process,
// and what it has written to standard output and standard error so far.
const command = (folder, args) => {
  const env = { ...process.env, KONZILO_TURN_FOLDER: folder };
  delete env.KONZILO_TURN;
  const child = spawn(process.execPath, [join(core, 'scripts/turn.js'), ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const out = { stdout: '', stderr: '' };
  child.stdout.on('data', (data) => { out.stdout += data; });
  child.stderr.on('data', (data) => { out.stderr += data; });
  const ended = new Promise((done) => child.on('exit', (code, signal) => done({ code, signal, ...out })));
  return { child, out, ended };
};
// A program that holds on for `ms`, by Node.
const holdingOn = (ms) => [process.execPath, '-e', `setTimeout(() => {}, ${ms})`];

// Waits until `ready()` is so, looking every 50 ms, for at most ten seconds.
const until = async (what, ready) => {
  for (const deadline = Date.now() + 10_000; Date.now() < deadline;) {
    if (ready()) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  assert.fail(`not within ten seconds: ${what}`);
};

test('a command run in the turn waits while another holds it, names that run, and starts by itself once it has ended', async () => {
  const folder = folderOfTurn();
  const first = command(folder, holdingOn(1500));
  await until('the first holds the turn', () => turnAt(folder).state().holder);
  const second = command(folder, [process.execPath, '-e', 'console.log("ran")']);
  await until('the second waits', () => second.out.stderr.includes('waiting'));
  assert.equal(second.out.stdout, '');
  assert.match(second.out.stderr, new RegExp(`^turn: waiting: the turn on this machine is held by '${process.execPath} -e setTimeout\\(\\(\\) => \\{\\}, 1500\\)' in ${core.replace(/\/$/, '')} since \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d UTC \\(process ${first.child.pid}\\)\\n`));
  assert.equal((await first.ended).code, 0);
  const { code, stdout } = await second.ended;
  assert.equal(code, 0);
  assert.equal(stdout, 'ran\n');
  assert.equal(turnAt(folder).state().holder, null);
});

test('Ctrl-C on a waiting run leaves the turn of the run that holds it untouched', async () => {
  const folder = folderOfTurn();
  const first = command(folder, holdingOn(30_000));
  await until('the first holds the turn', () => turnAt(folder).state().holder);
  const { id } = turnAt(folder).state().holder;
  const second = command(folder, [process.execPath, '-e', 'console.log("ran")']);
  await until('the second waits', () => turnAt(folder).state().waiting.length === 1);
  second.child.kill('SIGINT');
  const stopped = await second.ended;
  assert.equal(stopped.code, 130);
  assert.equal(stopped.stdout, '');
  const { holder, waiting } = turnAt(folder).state();
  assert.equal(holder.id, id);
  assert.deepEqual(waiting, []);
  first.child.kill('SIGTERM');
  await first.ended;
  assert.equal(turnAt(folder).state().holder, null);
});

test('a holder killed with SIGKILL is released at the next attempt, which says so', async () => {
  const folder = folderOfTurn();
  const env = { ...process.env, KONZILO_TURN_FOLDER: folder };
  delete env.KONZILO_TURN;
  const holder = spawn(process.execPath, ['--input-type=module', '-e', `import { takeTurn } from ${JSON.stringify(join(core, 'scripts/turn.js'))}; await takeTurn({ command: 'a run to be killed' }); setTimeout(() => {}, 30_000);`], { env, stdio: 'ignore' });
  await until('the run holds the turn', () => turnAt(folder).state().holder);
  holder.kill('SIGKILL');
  await new Promise((done) => holder.on('exit', done));
  const next = command(folder, [process.execPath, '-e', 'console.log("ran")']);
  const { code, stdout, stderr } = await next.ended;
  assert.equal(code, 0);
  assert.equal(stdout, 'ran\n');
  assert.match(stderr, new RegExp(`^turn: released the turn held by 'a run to be killed' in .+ since .+: its process ${holder.pid} is gone\\n$`));
});

test('a command started within a run that holds the turn rides on it, and does not wait', async () => {
  const folder = folderOfTurn();
  const { code, stdout, stderr } = await command(folder, [process.execPath, join(core, 'scripts/turn.js'), process.execPath, '-e', 'console.log("inner")']).ended;
  assert.equal(code, 0);
  assert.equal(stdout, 'inner\n');
  assert.equal(stderr, '');
});

test('runs started at once hold the turn one at a time, each in its turn', async () => {
  const folder = folderOfTurn();
  const log = join(folder, '..', 'log');
  writeFileSync(log, '');
  const step = `const { appendFileSync } = require('node:fs'); appendFileSync(${JSON.stringify(log)}, 'in\\n'); setTimeout(() => appendFileSync(${JSON.stringify(log)}, 'out\\n'), 150);`;
  const runs = Array.from({ length: 4 }, () => command(folder, [process.execPath, '-e', step]));
  const ended = await Promise.all(runs.map((run) => run.ended));
  assert.deepEqual(ended.map(({ code }) => code), [0, 0, 0, 0]);
  assert.equal(readFileSync(log, 'utf8'), 'in\nout\n'.repeat(4));
});
