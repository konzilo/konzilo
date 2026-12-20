// The gate's acceptance phase, file by file (ADR 0102): each file the gate runs, alone, in a process
// of its own, riding on the gate's turn, timed by the gate itself, its result written to the gate
// record as it ends, so that a gate cut short leaves what it did. A gate runs to its end after a
// red, so that its other files give evidence of their own; it stops where it is stopped, or where
// Docker no longer answers, which loses the rest to the machine.

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Runs `command` in `cwd` with `env`: { status, signal, tail }, the command's own end and, where
// `tee`, the end of what it wrote, which goes on to `to`, the gate's own output, as it comes.
// `running` is told of the child, so that a signal to the gate reaches it; `quiet` keeps all it
// writes.
export const runChild = ([program, ...args], { cwd, env, running = () => {}, tee = false, to = process.stdout, quiet = false }) => new Promise((done) => {
  const child = spawn(program, args, { cwd, env, stdio: quiet ? 'ignore' : ['inherit', tee ? 'pipe' : 'inherit', 'inherit'] });
  let tail = '';
  child.stdout?.on('data', (chunk) => {
    to.write(chunk);
    tail = (tail + chunk).slice(-8192);
  });
  running(child);
  child.on('error', () => done({ status: 127, signal: null, tail }));
  // Its end, once its output is read, or a few seconds after it, where a process it left holds that.
  child.on('exit', (status, signal) => {
    running(null);
    const ended = () => done({ status, signal, tail });
    if (!child.stdout || child.stdout.readableEnded) ended();
    else {
      const late = setTimeout(ended, 5000);
      child.stdout.on('end', () => {
        clearTimeout(late);
        ended();
      });
    }
  });
});

// The counts a run of node --test ends its output with, by the spec reporter: { tests, passed,
// failed, cancelled, skipped }, or null where it ended without them.
export function countsOf(tail) {
  const count = (name) => Number(new RegExp(`^ℹ ${name} (\\d+)$`, 'm').exec(tail)?.[1] ?? NaN);
  const counts = { tests: count('tests'), passed: count('pass'), failed: count('fail'), cancelled: count('cancelled'), skipped: count('skipped') };
  return Object.values(counts).some(Number.isNaN) ? null : counts;
}

// Whether Docker answers within half a minute.
const dockerAnswers = () => spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { stdio: 'ignore', timeout: 30_000 }).status === 0;

// What the run's marks say of `file`'s last run: the sites it made, the profiles they ran under,
// the engines it launched its browsers in, and its failure reports.
const marksOf = (report, file) => {
  let lines = [];
  try {
    lines = readFileSync(join(report, 'marks.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  } catch {
    return { sites: 0, profiles: [], engines: [], reports: [] };
  }
  const start = lines.findLastIndex((mark) => mark.mark === 'file' && mark.step === 'start' && mark.file === file);
  const since = start === -1 ? [] : lines.slice(start);
  const made = since.filter((mark) => mark.mark === 'site' && mark.step === 'made');
  return {
    sites: made.length,
    profiles: [...new Set(made.map((mark) => mark.profile).filter(Boolean))],
    engines: [...new Set(since.filter((mark) => mark.mark === 'browser' && mark.file === file).map((mark) => mark.engine))].sort(),
    reports: since.filter((mark) => mark.mark === 'failure' && mark.file === file && mark.report).map((mark) => mark.report),
  };
};

// `env` with what `added` sets, Node's options of both kept, each once: those that record the
// file's reach first, so that the recorder sees what the rest loads, then the gate's, which mark
// each file's run in its report.
const withOptions = (env, added = {}) => {
  const options = [...new Set([added?.NODE_OPTIONS, env.NODE_OPTIONS].filter(Boolean).join(' ').split(/\s+/).filter(Boolean))].join(' ');
  return { ...env, ...added, ...(options ? { NODE_OPTIONS: options } : {}) };
};

// Runs each file of `selection` that is to run, in `clone`, one after another, with `env`, the
// gate's report given by it, and adds each result to `record` under the gate `gate`: 'passed',
// 'red', 'lost' where Docker no longer answers after it, or 'interrupted'. `stopped()` says whether
// the gate was told to stop, `answers()` whether Docker answers, and `to` takes what each file
// writes. `reach`, where given, has each file's run record what it reaches (scripts/gate-reach.js):
// `env(file)` gives what its environment adds, and `collect(file)` what it reached, { reach,
// unmeasured, ms }, which goes into the file's event. Gives { interrupted, lost }.
export async function runFiles({ selection, clone, env, record, gate, report, stopped = () => false, running, answers = dockerAnswers, say = (line) => console.log(line), to = process.stdout, reach = null }) {
  const toRun = selection.filter(({ run }) => run);
  for (const [at, { file, why }] of toRun.entries()) {
    if (stopped()) return { interrupted: true, lost: false };
    say(`\n=== ${file}, ${at + 1} of ${toRun.length}: ${why}\n`);
    const began = Date.now();
    const { status, signal, tail } = await runChild([process.execPath, 'scripts/acceptance.js', file], { cwd: clone, env: withOptions(env, reach?.env(file)), running, tee: true, to });
    const ms = Date.now() - began;
    // An end by a signal, or by the status a signal gives, is a stop, not a red.
    const interrupted = stopped() || signal !== null || [129, 130, 143].includes(status);
    const result = status === 0 && !interrupted ? 'passed' : interrupted ? 'interrupted' : answers() ? 'red' : 'lost';
    const reached = reach ? reach.collect(file) : null;
    record.append({ kind: 'file', gate, file, result, ms, code: status, tests: countsOf(tail), ...marksOf(report, file), ...(reached ? { reach: reached.reach, unmeasured: reached.unmeasured, reachMs: reached.ms } : {}) });
    if (result === 'interrupted') return { interrupted: true, lost: false };
    if (result === 'lost') {
      say(`gate: Docker no longer answers after ${file}; the rest of the files are lost to the machine, and the gate is incomplete`);
      return { interrupted: false, lost: true };
    }
  }
  return { interrupted: false, lost: false };
}
