// Runs the server test's files for its invocation (scripts/server.js), one after the other, and any
// that shares nothing with the first beside it, each in a process of its own, by Node's runner, and
// gives what they came to together.

import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';

// The numbers of this process's own children whose command names `file`: from Linux's /proc where it
// is there, since a small system may have no pgrep, and by pgrep on a Mac.
function childrenNaming(file) {
  if (!existsSync('/proc/self/stat')) {
    const { error, stdout } = spawnSync('pgrep', ['-P', String(process.pid), '-f', file.replace(/[.[\]()*+?{}|^$\\]/g, '\\$&')], { encoding: 'utf8' });
    if (error) throw error;
    return stdout.split('\n').filter(Boolean);
  }
  return readdirSync('/proc').filter((pid) => {
    if (!/^\d+$/.test(pid)) return false;
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      // The parent's number is the second field after the command's name, which may hold anything.
      const parent = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
      return parent === process.pid && readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(file);
    } catch {
      return false;
    }
  });
}

// How one file ended: { counts, success, first }, `counts` its tests { passed, failed, skipped },
// one that never ran, since its setup failed, counted as failed, and `first` the first that failed
// by a fault of its own, by its name, or null. Where `signal` stops it, its process gets a SIGTERM,
// by which it removes what it made, and is waited for. The runner's own `signal` sends the same and
// waits for nothing, so that what its cleanup needs would be gone under it.
async function runFile(file, { signal, out }) {
  let summary = null;
  let first = null;
  const stream = run({ files: [file], concurrency: 1, timeout: 7_200_000 });
  // Looked for again, since a run may be stopped before the runner has started the file's process.
  const told = new Set();
  const stopping = setInterval(() => {
    if (!signal?.aborted) return;
    for (const pid of childrenNaming(file).filter((one) => !told.has(one))) {
      told.add(pid);
      process.kill(Number(pid), 'SIGTERM');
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
  await once(printed, 'end').finally(() => clearInterval(stopping));
  const { passed = 0, failed = 0, cancelled = 0, skipped = 0 } = summary?.counts ?? {};
  return { counts: { passed, failed: failed + cancelled, skipped }, success: Boolean(summary?.success), first };
}

// Runs `files`, their paths, the site test's first where it is among them: { counts, success, first,
// held }, the files' together, `held` why a file after the site test's was not run, or null. With
// the production CA, `production`, a run is made to certify a release, which takes every file green
// in one run, so none is run after one that did not pass whole: it would make a server, and take
// certificates that count against the test zone's week, for a run that certifies nothing whatever
// it finds. With the staging CA each file gives evidence of its own and costs no name. `signal`
// stops the file that runs, after which none is run; `say` is told what is held, and `out` takes
// what the tests did.
//
// `beside`: files that run beside the first of `files`, on servers of their own, so that they add no
// time but what they take longer than it. They begin once `room(signal)` has settled, which waits,
// until `signal` stops it, for the first file to have the servers it needs, so that none of theirs
// takes the room of one of its; and they have ended before the next of `files` begins, so that
// nothing of theirs competes with what that measures, and a red of theirs is known before it takes
// any certificate. Where the first file ended before it had its servers, they begin after it, as any
// file does. What each did is printed once it has ended, in one piece.
export async function runFiles({ files, beside = [], room = async () => {}, production, signal, say = () => {}, out = process.stdout }) {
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
      const ran = await runFile(file, { signal, out: kept });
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
    const first = runFile(file, { signal, out }).then((ran) => {
      passed &&= ran.success && ran.counts.skipped === 0;
      count(ran);
    });
    await Promise.all([first, ...(at === 0 && beside.length > 0 ? [besideThem(first)] : [])]);
  }
  return all;
}
