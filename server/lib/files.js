// Runs the server test's files for its invocation (scripts/server.js), one after the other, and any
// that shares nothing with them beside them, each in a process of its own, by Node's runner, and
// gives what they came to together.

import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';

// How one file ended: { counts, success, first }, `counts` its tests { passed, failed, skipped },
// one that never ran, since its setup failed, counted as failed, and `first` the first that failed
// by a fault of its own, by its name, or null.
async function runFile(file, { signal, out }) {
  let summary = null;
  let first = null;
  const stream = run({ files: [file], concurrency: 1, timeout: 7_200_000, signal });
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
  await once(printed, 'end');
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
// `beside`: files that begin with the first of `files` and go on beside them, on servers of their
// own, so that they add no time but what they take longer than the others. What each did is printed
// once it has ended, in one piece, and it counts with the rest from then on.
export async function runFiles({ files, beside = [], production, signal, say = () => {}, out = process.stdout }) {
  const all = { counts: { passed: 0, failed: 0, skipped: 0 }, success: true, first: null, held: null };
  const count = ({ counts, success, first }) => {
    for (const key of Object.keys(all.counts)) all.counts[key] += counts[key];
    all.success &&= success;
    all.first ??= first;
  };
  const others = Promise.all(beside.map(async (file) => {
    const kept = new PassThrough();
    const printed = buffer(kept);
    const ran = await runFile(file, { signal, out: kept });
    kept.end();
    out.write(await printed);
    count(ran);
  }));
  // Whether each of `files` so far passed whole.
  let passed = true;
  for (const file of files) {
    if (signal?.aborted) {
      all.success = false;
      break;
    }
    if (production && !(all.success && all.counts.skipped === 0)) {
      all.held = `${passed ? 'the raise' : 'the site test'} did not pass whole, so this run can certify no release, and the budgets are not measured: no server is made for them, and no certificate taken for their names`;
      say(all.held);
      break;
    }
    const ran = await runFile(file, { signal, out });
    passed &&= ran.success && ran.counts.skipped === 0;
    count(ran);
  }
  await others;
  return all;
}
