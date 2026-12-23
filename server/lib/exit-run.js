// How the server test's invocation runs the exit test's second half (scripts/server.js, ADR 0014): the
// import on this machine, server/exit.test.js, once its other files are done, the server the archive
// came from given back, so that the lab holds nothing while this machine's turn is waited for. The
// export left the archive in a folder of the invocation's, which goes with its releases.
//
// It runs whatever the files before it came to, a release's run among them, since it makes no server
// and takes no certificate, and is evidence of its own; and a red of it is a red of the run.

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { takeTurn } from '../../scripts/turn.js';
import { runFiles } from './files.js';
import { duration, span, timerOf } from './record.js';
import { outside } from './scenarios.js';

// Where the export leaves the archive, beside the invocation's `releases`, as makeReleases() and
// handedReleases() give them (server/lib/release.js, server/lib/candidate.js).
export const archiveFolder = (releases) => join(dirname(releases.releases), 'exit');

// The file in that folder that says what the site held, written last, so that where it is there the
// archive is whole.
export const LEFT = 'left.json';

// Runs `file`, which imports what is in `folder`, after files that came to `before`, as runFiles()
// gives it, and gives the same of them all, with `exit`, whether the exit test passed, or null where
// it was never come to. It takes this machine's turn first, by `turn`, and notes how long it waited
// by itself in the run's record `run`, since the machine's queue is none of the test's own time.
// `signal` stops the wait, and the file. It never throws: what keeps it from running, such as a full
// disk, is a red of it, since the files before it have passed and would else be all the run says.
export async function thenExit(before, given) {
  try {
    return await importsAfter(before, given);
  } catch (error) {
    given.say(`the exit test could not be run: ${error.message}`);
    return { ...before, success: false, first: before.first ?? `the exit test, which could not be run: ${error.message}`, exit: null };
  }
}

// Whether a run with the focus `focus`, or none, null, whose files came to `ran`, stands by its exit
// test: where it owes one, only once that has said that it passed.
export const exitStands = (focus, ran) => Boolean(outside(focus, 'budgets', 'exit')) || ran?.exit === true;

async function importsAfter(before, { file, folder, signal, say, out, run = null, turn = takeTurn }) {
  const red = (exit) => ({ ...before, success: false, first: before.first ?? 'the export for leaving, which left no archive', exit });
  if (!existsSync(join(folder, LEFT))) {
    say('the exit test imports nothing: the export left no archive');
    return red(existsSync(folder) ? false : null);
  }
  const stopped = new Promise((done) => {
    if (signal?.aborted) done(null);
    signal?.addEventListener('abort', () => done(null), { once: true });
  });
  const held = await timerOf({ file: 'exit', run }).time('wait', 'the turn', () => Promise.race([signal?.aborted ? null : turn(), stopped]));
  if (!held) return { ...before, success: false, exit: null };
  process.env.KONZILO_EXIT_ARCHIVE = folder;
  try {
    const ran = await runFiles({ files: [file], production: false, signal, say, out });
    const counts = Object.fromEntries(Object.entries(before.counts).map(([kind, count]) => [kind, count + ran.counts[kind]]));
    const exit = ran.success && ran.counts.skipped === 0;
    return { ...before, counts, success: before.success && exit, first: before.first ?? ran.first, exit };
  } finally {
    held.release();
  }
}

// A line of what the exit test came to, `exit` as thenExit() gives it, with the time its halves took by
// the run's marks, `marks`, and what it waited for this machine's turn, which is none of either's.
export function exitLine(exit, marks) {
  if (exit === null) return 'the exit test: never come to, so nothing says that a site can leave its server';
  const took = (file, part) => marks.filter((mark) => mark.mark === 'step' && mark.file === file && mark.part === part);
  const [exported, waited, imported] = [took('budgets', 'export'), took('exit', 'wait'), took('exit', 'import')];
  const halves = [
    exported.length > 0 && `the export ${duration(span(exported))}`,
    imported.length > 0 && `the import on this machine ${duration(span(imported))}`,
  ].filter(Boolean).join(' and ');
  return `the exit test: ${exit ? 'passed' : 'failed'}${halves ? `, ${halves}` : ''}${waited.length > 0 ? `, after a wait of ${duration(span(waited))} for the machine's turn` : ''}`;
}
