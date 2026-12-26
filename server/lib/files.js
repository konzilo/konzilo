// Runs the server test's files for its invocation (scripts/server.js), one after the other, and any
// that shares nothing with the first beside it, each in a process of its own, by Node's runner, and
// gives what they came to together.

import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { PassThrough } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';

import { duration } from './record.js';

// How long each file may run, in milliseconds, by its name, since a file that hangs between its tests
// has no test whose own limit ends it: twice the longest its runs have taken, 37 minutes for the
// site's, 42 for the raise's, 55 for the budgets', 138 for the timer's, which waits for a night's
// window, and 3 for the exit's, in whole half hours.
export const LIMITS = Object.freeze(Object.fromEntries(Object.entries({ site: 90, raise: 90, budgets: 120, timer: 300, exit: 30 }).map(([name, minutes]) => [name, minutes * 60_000])));

// How long a file that is stopped has to remove what it made, in milliseconds, before it is killed:
// half as long again as the ten minutes each gives its own cleanup.
export const REMOVAL = 15 * 60_000;

// The numbers of the children of the process `parent` whose command names `file`, or of all of them:
// from Linux's /proc where it is there, since a small system may have no pgrep, and by pgrep on a Mac.
function childrenOf(parent, file = '') {
  if (!existsSync('/proc/self/stat')) {
    const { error, stdout } = spawnSync('pgrep', ['-P', String(parent), ...(file ? ['-f', file.replace(/[.[\]()*+?{}|^$\\]/g, '\\$&')] : [])], { encoding: 'utf8' });
    if (error) throw error;
    return stdout.split('\n').filter(Boolean).map(Number);
  }
  return readdirSync('/proc').filter((pid) => {
    if (!/^\d+$/.test(pid)) return false;
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      // The parent's number is the second field after the command's name, which may hold anything.
      return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]) === parent && readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(file);
    } catch {
      return false;
    }
  }).map(Number);
}
const treeOf = (pid) => [pid, ...childrenOf(pid).flatMap(treeOf)];

// Sends `signal` to the process `pid`, which may have ended since it was looked for.
function send(pid, signal) {
  try {
    process.kill(pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

// How one file ended: { counts, success, first }, `counts` its tests { passed, failed, skipped },
// one that never ran, since its setup failed, counted as failed, and `first` the first that failed
// by a fault of its own, by its name, or null. Where `signal` stops it, or it has run for its limit
// in `limits`, which is a red of it that `say` is told of, its process gets a SIGTERM, by which it
// removes what it made, and is waited for, `removal` milliseconds at most: one that has not ended by
// then, as one in the middle of a command it waits for cannot, is killed with every process it
// started, any of which would hold the run by what it still may write, and `say` is told that what
// the file made may be left. The runner's own `signal` sends a SIGTERM too and waits for nothing, so
// that what the cleanup needs would be gone under it.
async function runFile(file, { signal, out, limits, removal, say }) {
  let summary = null;
  let first = null;
  let overLimit = false;
  const name = basename(file);
  const limit = limits[name.split('.')[0]];
  const limited = limit && setTimeout(() => {
    overLimit = true;
    first ??= `${name}, stopped at its limit of ${duration(limit)}`;
    say(`${name} has run for its limit, ${duration(limit)}, and is stopped, so that it removes what it made`);
  }, limit);
  const stream = run({ files: [file], concurrency: 1, timeout: 7_200_000 });
  // Looked for again, since a run may be stopped before the runner has started the file's process.
  // Each, by its number, with when it was told to stop.
  const told = new Map();
  const stopping = setInterval(() => {
    if (!signal?.aborted && !overLimit) return;
    for (const pid of childrenOf(process.pid, file)) {
      if (!told.has(pid)) {
        told.set(pid, performance.now());
        send(pid, 'SIGTERM');
      } else if (performance.now() - told.get(pid) > removal) {
        say(`${name} has not ended ${duration(removal)} after it was stopped, and is killed: what it made may be left, and the end of the run names what the lab still holds`);
        for (const one of treeOf(pid)) send(one, 'SIGKILL');
        told.set(pid, Infinity);
      }
    }
  }, 250);
  stream.on('test:summary', (data) => {
    if (!data.file) summary = data;
  });
  stream.on('test:fail', ({ name, details }) => {
    const fault = details.error?.failureType;
    if (['cancelledByParent', 'subtestsFailed'].includes(fault)) return;
    first ??= fault === 'hookFailed' ? `the setup or the cleanup of "${name}"` : name;
  });
  const printed = stream.compose(new spec());
  printed.pipe(out, { end: false });
  await once(printed, 'end').finally(() => {
    clearInterval(stopping);
    clearTimeout(limited);
  });
  const { passed = 0, failed = 0, cancelled = 0, skipped = 0 } = summary?.counts ?? {};
  return { counts: { passed, failed: failed + cancelled, skipped }, success: Boolean(summary?.success) && !overLimit, first };
}

// Runs `files`, their paths, the site test's first where it is among them: { counts, success, first,
// held }, the files' together, `held` why a file after the site test's was not run, or null. With
// the production CA, `production`, a run is made to certify a release, which takes every file green
// in one run, so none is run after one that did not pass whole: it would make a server, and take
// certificates that count against the test zone's week, for a run that certifies nothing whatever
// it finds. With the staging CA each file gives evidence of its own and costs no name. `signal`
// stops the file that runs, after which none is run; `limits` is how long each may run, by its name,
// and a file that reaches its limit is stopped the same way and red; `removal` is how long one that is
// stopped has to end before it is killed; `say` is told what is held, stopped and killed, and `out`
// takes what the tests did.
//
// `beside`: files that run beside the first of `files`, on servers of their own, so that they add no
// time but what they take longer than it. They begin once `room(signal)` has settled, which waits,
// until `signal` stops it, for the first file to have the servers it needs, so that none of theirs
// takes the room of one of its; and they have ended before the next of `files` begins, so that
// nothing of theirs competes with what that measures, and a red of theirs is known before it takes
// any certificate. Where the first file ended before it had its servers, they begin after it, as any
// file does. What each did is printed once it has ended, in one piece.
export async function runFiles({ files, beside = [], room = async () => {}, production, signal, limits = LIMITS, removal = REMOVAL, say = () => {}, out = process.stdout }) {
  const all = { counts: { passed: 0, failed: 0, skipped: 0 }, success: true, first: null, held: null };
  const count = ({ counts, success, first }) => {
    for (const key of Object.keys(all.counts)) all.counts[key] += counts[key];
    all.success &&= success;
    all.first ??= first;
  };
  // Why nothing more is run, or null: a run with the production CA certifies nothing after a file that
  // did not pass whole, the first of `files` or, that one having passed, one beside it.
  let passed = true;
  const heldBy = () => (production && !(all.success && all.counts.skipped === 0) ? `${passed ? 'the raise' : 'the site test'} did not pass whole, so this run can certify no release` : null);

  const besideThem = async (first) => {
    const waited = new AbortController();
    const over = () => waited.abort();
    first.then(over, over);
    signal?.addEventListener('abort', over, { once: true });
    await room(waited.signal);
    if (signal?.aborted || heldBy()) return;
    await Promise.all(beside.map(async (file) => {
      const kept = new PassThrough();
      const printed = buffer(kept);
      const ran = await runFile(file, { signal, out: kept, limits, removal, say });
      kept.end();
      out.write(await printed);
      count(ran);
    }));
  };

  for (const [at, file] of files.entries()) {
    if (signal?.aborted) {
      all.success = false;
      break;
    }
    if (heldBy()) {
      all.held = `${heldBy()}, and the budgets are not measured: no server is made for them, and no certificate taken for their names`;
      say(all.held);
      break;
    }
    const first = runFile(file, { signal, out, limits, removal, say }).then((ran) => {
      passed &&= ran.success && ran.counts.skipped === 0;
      count(ran);
    });
    await Promise.all([first, ...(at === 0 && beside.length > 0 ? [besideThem(first)] : [])]);
  }
  return all;
}
