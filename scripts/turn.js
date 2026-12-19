#!/usr/bin/env node
// The machine's one turn (ADR 0014): every run that starts Compose, a browser or an image build of
// the core takes it first, so that no two such runs share the machine, whichever clone or session
// each comes from. The turn is a folder outside any clone, ~/.konzilo/turn unless
// KONZILO_TURN_FOLDER names another, where each run that holds it or waits for it keeps a file
// naming its process, its worktree, its command and since when.
//
// A run that finds the turn taken waits, with no limit of its own, says so as it starts to wait
// and again at most once a minute, naming the run that holds it, and takes it by itself once it is
// free; the runs waiting take it in the order they came. A run gives it back however it ends; a
// holder whose process is gone, with no run it started still riding on its turn, is released by
// the next run that looks, which says so. A waiting run stopped takes only its own place away.
//
// Who goes first is Lamport's bakery: each run takes a number one above every number it sees,
// while a file says that it is choosing one, and goes once no run with a lower number, or the same
// number and a lower name, is left, and no other run is choosing. Each file is one process's own,
// written whole by a rename, and another run removes it only once that process is gone, so that
// no lock of the system's is needed and none is left held by a run that was killed.
//
// A run started within the run that holds the turn, such as the acceptance suite the gate starts,
// rides on that turn: KONZILO_TURN names it to every process the holder starts.
//
//   node scripts/turn.js <command> [<argument>…]   runs the command in the turn, and ends as it ends
//   node scripts/turn.js                           says who holds the turn and who waits for it

import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { constants, homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The clone this file is in, as a run names its worktree.
const ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));

// The folder of the turn: the setting's, else one in the home folder, outside any clone.
export const folderOf = (env = process.env) => env.KONZILO_TURN_FOLDER || join(homedir(), '.konzilo', 'turn');

// Whether this machine tells of its processes in /proc, as Linux does.
const PROC = existsSync('/proc/self/stat');

// The process `pid` as this machine knows it: null where it is gone, or left as a zombie, else
// when it started, or '' where that cannot be told. Read in one locale and zone, so that every
// run reads one process's start alike.
function processOf(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const [state, , , , , , , , , , , , , , , , , , , start] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return state === 'Z' ? null : start;
  } catch {
    if (PROC) return null;
  }
  const read = spawnSync('ps', ['-o', 'stat=,lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } });
  if (read.error) return '';
  if (read.status !== 0) return null;
  const [state = '', ...start] = read.stdout.trim().split(/\s+/);
  return state.startsWith('Z') || state === '' ? null : start.join(' ');
}

// The processes of this machine: this one, and whether one a file names still runs, the same
// process and not a later one given its number.
export const MACHINE = {
  self: () => ({ pid: process.pid, start: processOf(process.pid) ?? '' }),
  alive({ pid, start }) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error.code === 'ESRCH') return false;
    }
    const now = processOf(pid);
    if (now === null) return false;
    return !start || !now || now === start;
  },
};

const TICKET = /^ticket-(\d{9})-(.+)\.json$/;
const CHOOSING = /^choosing-.+\.json$/;
const RIDER = /^rider-.+\.json$/;

// A moment as this machine's clock shows it, to the second.
const shown = (iso) => {
  const at = new Date(iso);
  const two = (n) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;
};

// A time waited, in seconds, minutes, or hours and minutes.
const lasted = (ms) => {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

const named = (run) => `'${run.command}' in ${run.worktree}`;

// The turn kept in `folder`, as the run of `processes.self()` sees it. `now` and `sleep` are the
// clock's, `say` gets each line the run says, `every` is how often a waiting run looks again, and
// `remind` how long it waits before it says again that it waits.
export function turnAt(folder, {
  processes = MACHINE,
  now = Date.now,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
  say = (line) => process.stderr.write(`turn: ${line}\n`),
  every = 1000,
  remind = 60_000,
} = {}) {
  // The files this run wrote and has not removed, which it removes whenever it leaves.
  const mine = new Set();
  let left = false;

  const path = (name) => join(folder, name);
  const names = () => {
    mkdirSync(folder, { recursive: true });
    return readdirSync(folder).filter((name) => !name.startsWith('.'));
  };
  const read = (name) => {
    try {
      return JSON.parse(readFileSync(path(name), 'utf8'));
    } catch {
      return null;
    }
  };
  const remove = (name) => {
    try {
      unlinkSync(path(name));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  };
  // A file of this run's, written whole, so that no run reads a part of it.
  const own = (name, record) => {
    mkdirSync(folder, { recursive: true });
    const written = path(`.${name}.${randomBytes(4).toString('hex')}`);
    writeFileSync(written, `${JSON.stringify(record)}\n`);
    renameSync(written, path(name));
    mine.add(name);
  };
  const drop = (name) => {
    remove(name);
    mine.delete(name);
  };
  const tickets = (list) => list.map((name) => TICKET.exec(name)).filter(Boolean)
    .map(([name, number, id]) => ({ name, number: Number(number), id }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  const iso = () => new Date(now()).toISOString();
  const self = () => {
    const { pid, start } = processes.self();
    return { pid, start, id: `${pid}-${randomBytes(4).toString('hex')}` };
  };

  // The runs riding on the turn `id` whose processes still run; the files of those gone go.
  const ridersOf = (list, id) => list.filter((name) => RIDER.test(name)).filter((name) => {
    const rider = read(name);
    if (rider?.of !== id) return false;
    if (processes.alive(rider)) return true;
    remove(name);
    return false;
  }).length;

  // The run of each ticket in `list` that `before` lets through, still there: with `gone` where
  // its own process is gone and `riding`, the runs riding on it that still run. A ticket whose
  // run is gone altogether is removed, and `released` told of it.
  const runsOf = (list, { before = () => true, released = () => {} } = {}) => {
    const runs = [];
    for (const ticket of tickets(list).filter(before)) {
      const run = read(ticket.name);
      if (!run) continue;
      const gone = !processes.alive(run);
      const riding = ridersOf(list, ticket.id);
      if (gone && riding === 0) {
        remove(ticket.name);
        released(run);
      } else {
        runs.push({ ...run, gone, riding });
      }
    }
    return runs;
  };

  // Whether another run, whose process still runs, is choosing its number now.
  const choosing = (list) => list.filter((name) => CHOOSING.test(name) && !mine.has(name)).some((name) => {
    const run = read(name);
    if (run && processes.alive(run)) return true;
    remove(name);
    return false;
  });

  const waitingLine = (runs, waited) => {
    const [holder] = runs;
    const since = holder.since ? `since ${shown(holder.since)}` : `about to take it, waiting since ${shown(holder.queued)}`;
    const gone = holder.gone ? `, which has ended, though ${holder.riding === 1 ? 'one process it started still runs' : `${holder.riding} processes it started still run`}` : '';
    const before = runs.length > 1 ? `; ${runs.length - 1 === 1 ? 'one more run waits' : `${runs.length - 1} more runs wait`} before this one` : '';
    const head = waited === null ? 'waiting: the turn on this machine is held by' : `still waiting after ${lasted(waited)}: the turn is held by`;
    return `${head} ${named(holder)} ${since} (process ${holder.pid}${gone})${before}`;
  };

  return {
    // Waits for the turn and takes it, as `command` in `worktree`: { id, release() }.
    async take({ worktree, command }) {
      left = false;
      const { pid, start, id } = self();
      const run = { id, pid, start, worktree, command, queued: iso(), since: null };
      const door = `choosing-${id}.json`;
      own(door, run);
      const number = 1 + Math.max(0, ...tickets(names()).map((ticket) => ticket.number));
      const ticket = `ticket-${String(number).padStart(9, '0')}-${id}.json`;
      own(ticket, run);
      drop(door);

      const began = now();
      let told = null;
      for (;;) {
        if (left) throw new Error('the run left its place in the queue for the turn');
        // A run choosing its number may have read the folder before this one's ticket was there,
        // and so take the same number, so the comparison waits until it has one.
        if (!choosing(names())) {
          const ahead = runsOf(names(), {
            before: (other) => other.name < ticket,
            released: (gone) => {
              if (gone.since) say(`released the turn held by ${named(gone)} since ${shown(gone.since)}: its process ${gone.pid} is gone`);
            },
          });
          if (ahead.length === 0) {
            own(ticket, { ...run, since: iso() });
            if (told !== null) say(`the turn is free, and taken after ${lasted(now() - began)}`);
            return { id, release: () => drop(ticket) };
          }
          if (told === null || now() - told >= remind) {
            say(waitingLine(ahead, told === null ? null : now() - began));
            told = now();
          }
        }
        await sleep(every);
      }
    },

    // Rides on the turn `of`, held by the run that started this one, as `command` in `worktree`:
    // { id, release() }, or null where no run holds that turn.
    ride(of, { worktree, command }) {
      const held = () => tickets(names()).some((ticket) => ticket.id === of);
      if (!held()) return null;
      const { pid, start, id } = self();
      const name = `rider-${id}.json`;
      own(name, { of, id, pid, start, worktree, command, since: iso() });
      if (held()) return { id: of, release: () => drop(name) };
      drop(name);
      return null;
    },

    // Who holds the turn and who waits for it, in their order, each with `gone` and `riding`.
    state() {
      const runs = runsOf(names());
      return { holder: runs[0]?.since ? runs[0] : null, waiting: runs.filter((run) => !run.since) };
    },

    // Removes every file of this run's at once, as it ends however it ends: its place in the
    // queue, the turn it holds or the turn it rides on.
    leave() {
      left = true;
      for (const name of [...mine]) drop(name);
    },
  };
}

// This process's turn, kept from its first take to its end, and what it holds.
let ours = null;
let holding = null;

// Gives the turn back however the process ends: at its exit, and at a signal that nothing else of
// the process answers, after which it ends as the signal would have it end. Where something else
// answers the signal, that ends the process in its own time, and the exit gives the turn back.
const givenBackAtTheEnd = (turn) => {
  process.on('exit', () => turn.leave());
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    const answer = () => {
      if (process.listenerCount(signal) > 1) return;
      turn.leave();
      process.exit(128 + constants.signals[signal]);
    };
    process.on(signal, answer);
  }
  return turn;
};

// The command this process was started with, its paths within `worktree` as they are below it.
const commandOf = (worktree) => ['node', ...process.argv.slice(1).map((part) => (part.startsWith(`${worktree}/`) ? relative(worktree, part) : part))].join(' ');

// Takes the machine's turn for this process, as `command` in `worktree`, the clone it runs from by
// default, waiting while another run holds it: { release() }, which gives it back before the
// process ends, where it should not hold it to its end. A process started within a run that holds
// the turn rides on that turn, which KONZILO_TURN in `env` names, and gives that name to every
// process it starts in turn; a process that holds or rides on it already takes nothing more.
// `options` are turnAt()'s, for the first take of the process.
export async function takeTurn({ worktree = ROOT, command = commandOf(worktree), env = process.env, ...options } = {}) {
  if (holding) return { release() {} };
  ours ??= givenBackAtTheEnd(turnAt(folderOf(env), options));
  const rode = env.KONZILO_TURN ? ours.ride(env.KONZILO_TURN, { worktree, command }) : null;
  const held = rode ?? await ours.take({ worktree, command });
  if (!rode) env.KONZILO_TURN = held.id;
  holding = held;
  return {
    release() {
      if (holding !== held) return;
      held.release();
      if (!rode) delete env.KONZILO_TURN;
      holding = null;
    },
  };
}

// Runs `command`, a program and its arguments, in the machine's turn, which it takes first, as
// `as` says, the command itself by default: the status the command ended with, or 128 and the
// signal's number where a signal ended it. An interrupt from the terminal reaches the command
// itself, which ends as it will; a signal sent to this process alone is passed on to it.
export async function runInTurn([program, ...args], { as = [program, ...args].join(' '), worktree = ROOT, env = process.env, ...options } = {}) {
  let child = null;
  const answers = ['SIGINT', 'SIGTERM', 'SIGHUP'].map((signal) => [signal, () => {
    if (!child) process.exit(128 + constants.signals[signal]);
    else if (signal !== 'SIGINT') child.kill(signal);
  }]);
  for (const [signal, answer] of answers) process.on(signal, answer);
  const turn = await takeTurn({ worktree, command: as, env, ...options });
  const ended = (status) => {
    turn.release();
    for (const [signal, answer] of answers) process.removeListener(signal, answer);
    return status;
  };
  return new Promise((done) => {
    child = spawn(program, args, { stdio: 'inherit', env });
    child.on('error', (error) => {
      process.stderr.write(`turn: ${program}: ${error.message}\n`);
      done(ended(127));
    });
    child.on('exit', (code, signal) => done(ended(code ?? 128 + constants.signals[signal])));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv.slice(2);
  if (command[0] === '--') command.shift();
  if (command.length > 0) process.exit(await runInTurn(command));
  const { holder, waiting } = turnAt(folderOf()).state();
  const line = (run) => `${named(run)}, process ${run.pid}${run.gone ? `, which has ended, though ${run.riding === 1 ? 'one process it started still runs' : `${run.riding} processes it started still run`}` : ''}`;
  console.log(holder ? `held since ${shown(holder.since)} by ${line(holder)}` : 'free');
  for (const run of waiting) console.log(`waiting since ${shown(run.queued)}: ${line(run)}`);
}
